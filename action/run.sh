#!/usr/bin/env bash
# Runs the app and says how it went in the step's outputs. A refusal isn't a failure yet:
# the report has to be uploaded and commented first, so action.yml fails the job at the end.
set -uo pipefail

reports="$(mktemp -d "${RUNNER_TEMP:-/tmp}/prova-XXXXXX")"
echo "reports=$reports" >> "$GITHUB_OUTPUT"

# Left without a version, npx runs the useprova the project installed, and fetches the latest otherwise.
package="useprova${VERSION:+@$VERSION}"
args=(run "$APP" --timeout "$TIMEOUT" --no-save)
args+=(--html "$reports/prova.html" --json "$reports/prova.json")
args+=(--junit "$reports/prova.xml" --markdown "$reports/prova.md")
[ -n "$ONLY" ] && args+=(--only "$ONLY")

npx --yes "$package" "${args[@]}"
code=$?
echo "code=$code" >> "$GITHUB_OUTPUT"

if [ -f "$reports/prova.json" ]; then
  node -e '
    const { struck, refused } = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
    console.log(`struck=${struck}\nrefused=${refused}`);
  ' "$reports/prova.json" >> "$GITHUB_OUTPUT"
  cat "$reports/prova.md" >> "$GITHUB_STEP_SUMMARY"
fi
exit 0
