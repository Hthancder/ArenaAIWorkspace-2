#!/usr/bin/env bash
set -uo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 <test-file>" >&2
  exit 64
fi

log_file="$(mktemp)"
set +e
dart tool/flutterw.dart test "$1" --reporter expanded >"$log_file" 2>&1
status=$?
set -e
cat "$log_file"

if [[ $status -ne 0 ]]; then
  echo "::group::Failure details for $1"
  tail -n 24 "$log_file" | while IFS= read -r line; do
    # Surface diagnostics in GitHub check annotations as well as the runner log.
    safe_line="$(printf '%s' "$line" | sed -e 's/%/%25/g' -e 's/\r/%0D/g' -e 's/::/%3A%3A/g')"
    printf '::error title=Flutter test diagnostic::%s\n' "$safe_line"
  done
  echo "::endgroup::"
fi
rm -f "$log_file"
exit "$status"
