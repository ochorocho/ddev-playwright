# ddev-playwright <!-- omit in toc -->

[![add-on registry](https://img.shields.io/badge/DDEV-Add--on_Registry-blue)](https://addons.ddev.com)
[![tests](https://github.com/ochorocho/ddev-playwright/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/<owner>/ddev-playwright/actions/workflows/tests.yml)
[![last commit](https://img.shields.io/github/last-commit/<owner>/ddev-playwright)](https://github.com/ochorocho/ddev-playwright/commits)
[![release](https://img.shields.io/github/v/release/ochorocho/ddev-playwright)](https://github.com/<owner>/ddev-playwright/releases)

A DDEV add-on that provides [Playwright](https://playwright.dev/) end-to-end testing in an isolated Docker container. Uses the official Microsoft Playwright Docker image with all browsers and system dependencies pre-installed, and Playwright's native UI mode for interactive debugging — no VNC required.

- [Installation](#installation)
- [Prerequisites](#prerequisites)
- [Usage](#usage)
- [Accessing Your Web Application from Tests](#accessing-your-web-application-from-tests)
- [Configuration](#configuration)
- [Troubleshooting](#troubleshooting)

## Installation

```bash
ddev add-on get ochorocho/ddev-playwright
ddev restart
```

After installation, the `.ddev` directory should be committed to version control.

## Prerequisites

Your project must have `@playwright/test` installed as an npm dependency:

```bash
npm install -D @playwright/test
```

The version of `@playwright/test` in your `package.json` **must match** the Docker image version. The default Docker image is `mcr.microsoft.com/playwright:v1.65.1-noble`, which matches `@playwright/test@1.65.1`.

If you use a different version, update the Docker image accordingly (see [Configuration](#configuration)).

## Usage

| Command | Description |
|---------|-------------|
| `ddev playwright test` | Run all Playwright tests headlessly |
| `ddev playwright test --project=chromium` | Run tests in Chromium only |
| `ddev playwright test -g "login"` | Run tests matching a name pattern |
| `ddev playwright test --reporter=html` | Run tests and generate an HTML report |
| `ddev playwright test --workers=4` | Run tests with 4 parallel workers |
| `ddev playwright test --retries=2` | Retry failed tests up to 2 times |
| `ddev playwright browser` | Launch the interactive Playwright UI mode |
| `ddev playwright show-report` | Open the last HTML test report in your browser |
| `ddev playwright follow [test options]` | Run tests one by one and watch them live (see [Follow-Along Mode](#follow-along-mode)) |
| `ddev playwright popcorn [test options]` | Alias for `follow` |
| `ddev playwright --version` | Show the installed Playwright version |
| `ddev playwright install` | Install browser binaries (usually not needed) |
| `ddev playwright --dir=<path> test` | Run tests from a different directory |
| `ddev playwright --slow-mo=<ms> test` | Delay every action by `<ms>` (needs config snippet, see below) |
| `ddev playwright --help` | Show all available commands |

Any `npx playwright` command and option can be passed through:

```bash
ddev playwright test --trace on --timeout 60000
ddev playwright test --shard 1/4
ddev playwright test --last-failed
```

### Playwright UI Mode

The `ddev playwright browser` command starts Playwright's native [UI mode](https://playwright.dev/docs/test-ui-mode), which provides:

- Time-travel debugging with DOM snapshots
- Watch mode for automatic re-runs on file changes
- Test filtering by name, project, tags, or status
- Built-in trace viewer with network and console logs
- Locator picker for identifying elements

The UI is accessible at `https://<DDEV_SITENAME>.ddev.site:8078` (shown in `ddev describe`).

### HTML Test Reports

After running tests with `--reporter=html`, view the report with:

```bash
ddev playwright show-report
```

The report is accessible at `https://<DDEV_SITENAME>.ddev.site:9324` (shown in `ddev describe`).

### Follow-Along Mode

`ddev playwright follow` runs the selected tests one at a time, slowly, and streams the browser to a live viewer page in your own browser. You can watch a demo, an onboarding walkthrough or a failing flow as it happens. Each action highlights its target element and shows its name (for example "Fill" or "Click"). The viewer's header shows the current test, its project and its result.

The viewer is the npm package [@ochorocho/playwright-popcorn](https://github.com/ochorocho/playwright-popcorn), which also works without DDEV. The add-on runs it inside the Playwright container and opens it for you: no VNC, and nothing to install on your machine.

#### Setup (once per project)

1. Install the package in your Playwright project:

   ```bash
   ddev exec -s playwright npm install -D @ochorocho/playwright-popcorn
   ```

2. Read `PLAYWRIGHT_SLOWMO` in `playwright.config.ts` (see [Slow Motion](#slow-motion)):

   ```ts
   use: {
     launchOptions: { slowMo: Number(process.env.PLAYWRIGHT_SLOWMO ?? 0) },
   },
   ```

3. Wrap your `test` with the package's fixture. Do this in each spec, or once in your shared fixtures file:

   ```ts
   import { test as base, expect } from '@playwright/test';
   import { withFollowAlong } from '@ochorocho/playwright-popcorn';

   export const test = withFollowAlong(base);
   ```

   If you already extend `test`, wrap the base first: `withFollowAlong(base).extend({ … })`.

The fixture does nothing outside `ddev playwright follow`, so normal test runs are unaffected. Tests that don't use the wrapped `test` still run paced, but have no live view and no result in the sidebar; their output still shows in the viewer.

#### Usage

```bash
ddev playwright follow [options] [test filters and npx playwright test options]
```

`ddev playwright popcorn` is an alias for `follow`, named after the [@ochorocho/playwright-popcorn](https://github.com/ochorocho/playwright-popcorn) package that runs it.

| Example | What it does |
|---------|--------------|
| `ddev playwright follow` | Opens the viewer; pick the tests to run in its sidebar |
| `ddev playwright follow -g @demo` | Only tests tagged `@demo` |
| `ddev playwright follow tests/checkout.spec.ts:12` | A single test (`file:line`) |
| `ddev playwright follow --project=chromium -g login` | Filter by project and title |
| `ddev playwright follow -c playwright.demo.config.ts` | Use another config file |
| `ddev playwright --slow-mo=500 follow` | 0.5s per action instead of 1s |
| `ddev playwright --test-delay=3000 follow` | 3s pause after each test |
| `ddev playwright --dir=test/E2E follow` | Run from another Playwright directory |

#### Options

| Option | Default | Description |
|--------|---------|-------------|
| `--slow-mo=<ms>` | `1000` | Delay before each browser action. Needs the config snippet from setup step 2. `--slow-mo=0` turns it off. |
| `--test-delay=<ms>` | `0` | Pause after each test, so viewers can look at the end state. Needs the fixture. |
| `--dir=<path>` | `PLAYWRIGHT_TEST_DIR` or project root | Playwright working directory, relative to the project root. |
| anything else | – | Passed through to `npx playwright test` (files, `file:line`, `-g`, `--grep-invert`, `--project`, `-c`, `--last-failed`, …). |

The add-on's own options (`--slow-mo`, `--test-delay`, `--dir`) can go before or after `follow`. Follow mode always adds `--workers=1` (one test at a time) and `--timeout=0`, because slowed-down tests would otherwise hit the test timeout. `expect` timeouts are not changed.

#### What happens when you run it

1. `playwright-popcorn` starts in the Playwright container. Any viewer left over from an earlier run is stopped first.
2. The viewer opens in your browser at `https://<DDEV_SITENAME>.ddev.site:9326` (HTTP: port `9325`).
3. If you passed test filters or files, those tests start right away. Without any, nothing runs until you pick tests in the viewer.
4. The browser streams to the viewer live. The terminal shows the Playwright output of every run.
5. **Ctrl+C** stops the viewer.

Without a terminal (CI, scripts) no browser is opened: the tests run once, the viewer stops as soon as they finish and the command exits with Playwright's exit code.

#### The test sidebar

The viewer lists all tests on the left, grouped by file, one row per test and project. Filters and files given on the command line narrow this list (for example `ddev playwright follow -c playwright.demo.config.ts -g @demo`).

| Action | How |
|--------|-----|
| Run a single test | Hover over it and click **▶** |
| Run the selected tests | Tick the tests (or a whole file) and click **Run selected** |
| Run the filtered tests | Type in the filter box (title, file, project or `@tag`; all words must match) and click **Run filtered** or press Enter |
| Run everything | **Run all** (with a project chosen in the dropdown: all tests of that project) |
| Stop a run | **Stop** |
| Pick up new or renamed tests | **↻** |

Each row shows the result of its last run: running (pulsing), passed (green), failed (red), skipped (grey). Results need the fixture; tests without it run, but stay unmarked. Project dependencies (such as a `setup` project) run as usual.

#### Notes

- The live view needs Playwright **1.59 or newer** (`page.screencast`). With older versions the tests still run paced, and the fixture prints a one-line warning.
- The action highlights are drawn into the page itself. Screenshots or visual comparisons taken during a follow run can include them, so don't record reference images in follow mode.
- Only one follow viewer per project can run at a time. A second `ddev playwright follow` stops the first one's viewer. The viewer runs one selection at a time.
- If you see `the follow viewer did not start`, the error is printed above it. Also make sure the add-on is up to date (`ddev add-on get ochorocho/ddev-playwright && ddev restart`).

## Accessing Your Web Application from Tests

Inside the Playwright container, your DDEV web application is reachable at `http://web`. Configure this in your `playwright.config.ts`:

```typescript
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  use: {
    baseURL: 'http://web',
  },
  projects: [
    {
      name: 'chromium',
      use: { browserName: 'chromium' },
    },
    {
      name: 'firefox',
      use: { browserName: 'firefox' },
    },
    {
      name: 'webkit',
      use: { browserName: 'webkit' },
    },
  ],
});
```

## Configuration

### Test Directory

If your Playwright installation is not in the project root (e.g., in `test/Playwright/`), configure the test directory:

```bash
ddev dotenv set .ddev/.env.playwright --playwright-test-dir="test/Playwright"
ddev restart
```

This sets the working directory for all `ddev playwright` commands. The path is relative to your project root. Default: `.` (project root).

### Slow Motion

`--slow-mo=<ms>` sets `PLAYWRIGHT_SLOWMO` in the container. Playwright doesn't read it by itself, so add this to your `playwright.config.ts`:

```ts
use: {
  launchOptions: { slowMo: Number(process.env.PLAYWRIGHT_SLOWMO ?? 0) },
},
```

```bash
ddev playwright --slow-mo=500 test
ddev playwright --slow-mo=500 browser
```

The container is headless, so watch the slowed run in UI mode or via video/trace.

### Multiple Playwright Installations

If you have multiple Playwright installations in different directories, use the `--dir` flag to target a specific one per command without changing the persistent configuration:

```bash
ddev playwright --dir=test/Playwright test
ddev playwright --dir=test/E2E test --project=chromium
ddev playwright --dir=test/Playwright browser
```

The `--dir` flag takes priority over the `PLAYWRIGHT_TEST_DIR` setting in `.env.playwright`.

### Docker Image Version

The default image is `mcr.microsoft.com/playwright:v1.65.1-noble`. To use a different version:

```bash
ddev dotenv set .ddev/.env.playwright --playwright-docker-image="mcr.microsoft.com/playwright:v<VERSION>-noble"
ddev restart
```

The image version **must match** your installed `@playwright/test` version. Check the available tags at the [Microsoft Artifact Registry](https://mcr.microsoft.com/en-us/artifact/mar/playwright/tags).

### Container User

The Playwright container runs as your user (`DDEV_UID:DDEV_GID`), so `test-results/`, reports and other files Playwright writes belong to you on Linux, not to root.

With **rootless Docker** this has to change. There only root inside the container maps to the owner of your project files; every other container user is a stranger to them, and the first test fails with `EACCES: permission denied, mkdir '/var/www/html/test-results'`. `ddev playwright` checks this before running and points you here. Run the container as root:

```bash
ddev dotenv set .ddev/.env.playwright --playwright-container-user=0:0
ddev restart
```

Files written as root still belong to you, because rootless Docker maps root to your user. Don't use `0:0` with normal (rootful) Docker on Linux, or the files end up owned by root.

Set the value in `.ddev/.env.playwright` (or `.ddev/.env`). Variables exported in your shell or a CI job don't reach DDEV's compose configuration. For a CI-only setting, write the file in the job before `ddev start`.

If you prefer a compose override instead, mind the file name: DDEV loads `.ddev/docker-compose.*.yaml` sorted by name and the last file wins. `docker-compose.playwright-ci.yaml` sorts *before* `docker-compose.playwright.yaml` (`-` comes before `.`), so the add-on's setting silently wins; `docker-compose.playwright_ci.yaml` sorts after it.

### Service Ports

| Port | Protocol | Purpose |
|------|----------|---------|
| 8077 | HTTP | Playwright UI mode |
| 8078 | HTTPS | Playwright UI mode |
| 9323 | HTTP | HTML test reports |
| 9324 | HTTPS | HTML test reports |
| 9325 | HTTP | Follow-along viewer |
| 9326 | HTTPS | Follow-along viewer |

These ports appear automatically in `ddev describe`.

### Shell Access

Access the Playwright container shell for debugging:

```bash
ddev ssh -s playwright
```

View container logs:

```bash
ddev logs -s playwright
```

## Troubleshooting

### Version Mismatch Error

If you see an error like `browserType.launch: Executable doesn't exist`, the Docker image version doesn't match your `@playwright/test` version.

1. Check your installed version: `ddev playwright --version`
2. Update the Docker image to match:
   ```bash
   ddev dotenv set .ddev/.env.playwright --playwright-docker-image="mcr.microsoft.com/playwright:v<YOUR_VERSION>-noble"
   ddev restart
   ```

### Firefox Hangs in Docker

Firefox can occasionally hang inside Docker containers. This is a [known Playwright issue](https://github.com/microsoft/playwright/issues). Workarounds:

- Use Chromium or WebKit as your primary browser for Docker-based testing
- Add a timeout to your Firefox project configuration

### File Permissions

`EACCES: permission denied` when Playwright writes `test-results/` usually means rootless Docker: see [Container User](#container-user).

Files left owned by root by an older add-on version (which ran the container as root) can be handed back to you with:

```bash
docker exec -u root ddev-<DDEV_SITENAME>-playwright chown -R "$(id -u):$(id -g)" /var/www/html/test-results /var/www/html/playwright-report
```
