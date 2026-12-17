#!/usr/bin/env bash
set -euo pipefail
mkdir -p "$RUNNER_TEMP/ci-classification"
if [[ "${GITHUB_EVENT_NAME:-}" == pull_request ]] && [[ "${BASE_SHA:-}" =~ ^[0-9a-f]{40}$ ]] && git cat-file -e "$BASE_SHA^{commit}" 2>/dev/null; then
  git diff --name-status -z "$BASE_SHA" "$TARGET_SHA" > "$RUNNER_TEMP/ci-classification/changes.z"
else
  : > "$RUNNER_TEMP/ci-classification/changes.z"
fi
node scripts/ci_change_classifier.mjs --name-status "$RUNNER_TEMP/ci-classification/changes.z" > "$RUNNER_TEMP/ci-classification/classification.json"
cat "$RUNNER_TEMP/ci-classification/classification.json"
node --input-type=module -e 'import fs from "node:fs"; console.log("tier="+JSON.parse(fs.readFileSync(process.argv[1])).tier)' "$RUNNER_TEMP/ci-classification/classification.json" >> "$GITHUB_OUTPUT"
