#!/usr/bin/env bash
#ddev-generated
# Runs "$@" followed by the arguments in PLAYWRIGHT_ARGS_B64 (base64 of the
# NUL-separated arguments). `ddev exec` re-quotes arguments on its own and
# breaks those with spaces, quotes or parentheses; this way they arrive as given.
set -euo pipefail

args=()
if [ -n "${PLAYWRIGHT_ARGS_B64:-}" ]; then
    mapfile -d '' args < <(printf '%s' "${PLAYWRIGHT_ARGS_B64}" | base64 -d)
fi
exec "$@" "${args[@]}"
