#!/usr/bin/env bats

# Bats is a testing framework for Bash
# Documentation https://bats-core.readthedocs.io/en/stable/
# Bats libraries documentation https://github.com/ztombol/bats-docs

# For local tests, install bats-core, bats-assert, bats-file, bats-support
# And run this in the add-on root directory:
#   bats ./tests/test.bats
# To exclude release tests:
#   bats ./tests/test.bats --filter-tags '!release'
# For debugging:
#   bats ./tests/test.bats --show-output-of-passing-tests --verbose-run --print-output-on-failure

setup() {
  set -eu -o pipefail

  bats_require_minimum_version 1.5.0

  # Override this variable for your add-on:
  export GITHUB_REPO=${GITHUB_REPO:-ochorocho/ddev-playwright}

  TEST_BREW_PREFIX="$(brew --prefix 2>/dev/null || true)"
  export BATS_LIB_PATH="${BATS_LIB_PATH:-}:${TEST_BREW_PREFIX}/lib:/usr/lib/bats"
  bats_load_library bats-assert
  bats_load_library bats-file
  bats_load_library bats-support

  export DIR="$(cd "$(dirname "${BATS_TEST_FILENAME}")/.." >/dev/null 2>&1 && pwd)"
  export PROJNAME="test-$(basename "${GITHUB_REPO}")"
  mkdir -p ~/tmp
  export TESTDIR=$(mktemp -d ~/tmp/${PROJNAME}.XXXXXX)
  export DDEV_NONINTERACTIVE=true
  export DDEV_NO_INSTRUMENTATION=true
  ddev delete -Oy "${PROJNAME}" >/dev/null 2>&1 || true
  cd "${TESTDIR}"

  # Copy test data fixtures (package.json, playwright.config.ts, tests/)
  cp -r "${DIR}/tests/testdata/." "${TESTDIR}/"

  run ddev config --project-name="${PROJNAME}" --project-tld=ddev.site
  assert_success
  run ddev start -y
  assert_success
}

health_checks() {
  echo "Check playwright container is running" >&3
  run ddev exec -s playwright node --version
  assert_success

  echo "Install npm dependencies in playwright container" >&3
  run ddev exec -s playwright npm install
  assert_success

  echo "Check @playwright/test is available" >&3
  run ddev exec -s playwright npx playwright --version
  assert_success

  echo "Check ddev playwright --help works" >&3
  run ddev playwright --help
  assert_success
  assert_output --partial "Playwright for DDEV"
  assert_output --partial "ddev playwright test"
  assert_output --partial "ddev playwright browser"

  echo "Check ddev playwright --version works" >&3
  run ddev playwright --version
  assert_success

  echo "Check playwright container can reach web container" >&3
  run ddev exec -s playwright bash -c "curl -s -o /dev/null -w '%{http_code}' http://web"
  assert_success

  echo "Check ddev playwright test runs successfully" >&3
  run ddev playwright test
  assert_success
  assert_output --partial "passed"

  echo "Check ddev describe shows playwright service" >&3
  run ddev describe
  assert_success
  assert_output --partial "playwright"

  echo "Check UI mode starts via direct exec" >&3
  # Start UI mode in the background using setsid (same technique as the host command)
  ddev exec -s playwright bash -c "setsid npx playwright test --ui --ui-host=0.0.0.0 --ui-port=8077 > /tmp/playwright-ui.log 2>&1 < /dev/null &"
  # Wait for the UI to become available
  local attempts=0
  while ! ddev exec -s playwright curl -s -o /dev/null -w '%{http_code}' http://localhost:8077 2>/dev/null | grep -qE "^(200|302)$"; do
    attempts=$((attempts + 1))
    if [ "$attempts" -ge 30 ]; then
      echo "UI mode did not start within 30 seconds" >&3
      ddev exec -s playwright cat /tmp/playwright-ui.log >&3 || true
      false
    fi
    sleep 1
  done

  echo "Kill UI mode after test" >&3
  ddev exec -s playwright bash -c "pkill -f 'playwright.*--ui' 2>/dev/null; exit 0" 2>/dev/null || true

  echo "Check show-report starts report server" >&3
  # Generate an HTML report first (test already ran above, re-run with html reporter)
  ddev exec -s playwright bash -c "cd /var/www/html && npx playwright test --reporter=html" || true
  # Start report server in background
  ddev exec -s playwright bash -c "setsid npx playwright show-report --host=0.0.0.0 --port=9323 > /tmp/playwright-report.log 2>&1 < /dev/null &"
  local attempts2=0
  while ! ddev exec -s playwright curl -s -o /dev/null -w '%{http_code}' http://localhost:9323 2>/dev/null | grep -qE "^(200|302)$"; do
    attempts2=$((attempts2 + 1))
    if [ "$attempts2" -ge 15 ]; then
      echo "Report server did not start within 15 seconds" >&3
      ddev exec -s playwright cat /tmp/playwright-report.log >&3 || true
      false
    fi
    sleep 1
  done

  echo "Kill report server after test" >&3
  ddev exec -s playwright bash -c "pkill -f 'playwright.*show-report' 2>/dev/null; exit 0" 2>/dev/null || true

  echo "Remove addon - verify files are cleaned up" >&3
  expected_files=("docker-compose.playwright.yaml" "commands/host/playwright")
  for file in "${expected_files[@]}"; do
    assert_file_exist "$TESTDIR/.ddev/$file"
  done
  run ddev add-on remove playwright
  assert_success
  for file in "${expected_files[@]}"; do
    assert_file_not_exist "$TESTDIR/.ddev/$file"
  done
}

teardown() {
  set -eu -o pipefail
  ddev delete -Oy ${PROJNAME} >/dev/null 2>&1
  # node_modules may be owned by root (created inside container), use sudo on Linux CI
  [ "${TESTDIR}" != "" ] && (rm -rf "${TESTDIR}" 2>/dev/null || sudo rm -rf "${TESTDIR}")
}

@test "install from directory" {
  set -eu -o pipefail
  echo "# ddev add-on get ${DIR} with project ${PROJNAME} in $(pwd)" >&3
  run ddev add-on get "${DIR}"
  assert_success
  run ddev restart -y
  assert_success
  health_checks
}

# Replace the flat-layout fixture copied by setup() with the nested fixture
# under test/Playwright/.
use_subdir_fixture() {
  rm -f "${TESTDIR}/package.json" "${TESTDIR}/playwright.config.ts"
  rm -rf "${TESTDIR}/tests"
  cp -r "${DIR}/tests/testdata-subdir/." "${TESTDIR}/"
}

@test "PLAYWRIGHT_TEST_DIR from .env.playwright is respected for subdirectory installs" {
  set -eu -o pipefail
  use_subdir_fixture

  echo "# ddev add-on get ${DIR} with project ${PROJNAME} in $(pwd)" >&3
  run ddev add-on get "${DIR}"
  assert_success

  echo "# Configure PLAYWRIGHT_TEST_DIR via ddev dotenv set" >&3
  run ddev dotenv set .ddev/.env.playwright --playwright-test-dir=test/Playwright
  assert_success
  assert_file_exist "${TESTDIR}/.ddev/.env.playwright"

  run ddev restart -y
  assert_success

  echo "# Install npm deps inside the playwright container (working_dir is the subdir)" >&3
  run ddev exec -s playwright npm install
  assert_success

  echo "# ddev playwright --version must resolve @playwright/test under the subdir" >&3
  run ddev playwright --version
  assert_success

  echo "# ddev playwright test must execute from the configured subdir and pass" >&3
  run ddev playwright test
  assert_success
  assert_output --partial "passed"
}

@test "--dir flag overrides project root without .env.playwright" {
  set -eu -o pipefail
  use_subdir_fixture

  echo "# ddev add-on get ${DIR} with project ${PROJNAME} in $(pwd)" >&3
  run ddev add-on get "${DIR}"
  assert_success
  run ddev restart -y
  assert_success

  echo "# Install npm deps in the subdir manually (container working_dir defaults to project root)" >&3
  run ddev exec -s playwright bash -c 'cd /var/www/html/test/Playwright && npm install'
  assert_success

  echo "# Without --dir or PLAYWRIGHT_TEST_DIR, command must fail with the @playwright/test missing error" >&3
  run ddev playwright --version
  assert_failure
  assert_output --partial "@playwright/test is not installed"

  echo "# --dir=test/Playwright must take effect for --version" >&3
  run ddev playwright --dir=test/Playwright --version
  assert_success

  echo "# --dir=test/Playwright must take effect for test and pass" >&3
  run ddev playwright --dir=test/Playwright test
  assert_success
  assert_output --partial "passed"
}

@test "--slow-mo flag is forwarded as PLAYWRIGHT_SLOWMO" {
  set -eu -o pipefail
  run ddev add-on get "${DIR}"
  assert_success
  run ddev restart -y
  assert_success
  run ddev exec -s playwright npm install
  assert_success

  run ddev playwright --slow-mo=abc test
  assert_failure
  assert_output --partial "--slow-mo expects a non-negative integer"

  run ddev playwright --slow-mo=50 test -g "slowmo env"
  assert_success
  assert_output --partial "SLOWMO=50"
}

@test "follow runs tests one by one with a live viewer" {
  set -eu -o pipefail
  run ddev add-on get "${DIR}"
  assert_success
  run ddev restart -y
  assert_success
  run ddev exec -s playwright npm install
  assert_success
  assert_file_exist "${TESTDIR}/.ddev/playwright/follow-fixture.cjs"
  cp "${DIR}/tests/testdata-follow/follow.spec.ts" "${TESTDIR}/tests/"

  run ddev playwright --test-delay=abc follow
  assert_failure
  assert_output --partial "--test-delay expects a non-negative integer"

  echo "# follow streams frames and waits --test-delay between tests" >&3
  run ddev playwright --slow-mo=10 --test-delay=1500 follow -g "follow "
  assert_success
  assert_output --partial "2 passed"
  assert_output --regexp "Viewer received [1-9][0-9]* frames"

  echo "# viewer is stopped after a non-interactive run" >&3
  run ddev exec -s playwright curl -sf http://localhost:9325/status
  assert_failure

  echo "# the viewer lists the tests and runs a single one" >&3
  ddev exec -s playwright bash -c "setsid node /mnt/ddev_config/playwright/follow-viewer.cjs > /tmp/follow-viewer.log 2>&1 < /dev/null &" < /dev/null
  for _ in 1 2 3 4 5 6 7 8 9 10; do ddev exec -s playwright curl -sf -o /dev/null localhost:9325/status && break; sleep 1; done
  run ddev exec -s playwright curl -sf localhost:9325/tests
  assert_success
  assert_output --partial '"follow first"'
  key=$(echo "${output}" | node -e 'const { tests } = JSON.parse(require("fs").readFileSync(0)); console.log(tests.find((t) => t.titles.at(-1) === "follow first").key)')
  printf '{"tests":["%s"]}' "${key}" > "${TESTDIR}/.ddev/run-one.json"
  run ddev exec -s playwright curl -sf -X POST --data-binary @/mnt/ddev_config/run-one.json localhost:9325/run
  assert_success
  for _ in $(seq 60); do
    ddev exec -s playwright curl -s localhost:9325/status | grep -q '"running":false' && break
    sleep 1
  done
  run ddev exec -s playwright curl -s localhost:9325/status
  assert_output --partial '"exitCode":0'
  assert_output --partial '"title":"follow first"'
  run ddev exec -s playwright cat /tmp/follow-viewer.log
  assert_output --partial "1 passed"
  ddev exec -s playwright pkill -f follow-viewer.cjs || true

  echo "# Without follow, the fixture is inert (no viewer needed)" >&3
  run ddev playwright test -g "follow "
  assert_success
  refute_output --partial "[follow-along]"

  run ddev describe
  assert_output --partial "playwright:9325"

  run ddev playwright --help
  assert_output --partial "ddev playwright follow"

  run ddev add-on remove playwright
  assert_success
  assert_file_not_exist "${TESTDIR}/.ddev/playwright/follow-viewer.cjs"
  assert_file_not_exist "${TESTDIR}/.ddev/playwright/follow-fixture.cjs"
}

# bats test_tags=release
@test "install from release" {
  set -eu -o pipefail
  echo "# ddev add-on get ${GITHUB_REPO} with project ${PROJNAME} in $(pwd)" >&3
  run ddev add-on get "${GITHUB_REPO}"
  assert_success
  run ddev restart -y
  assert_success
  health_checks
}
