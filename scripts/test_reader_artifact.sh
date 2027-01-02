#!/usr/bin/env bash
set -euo pipefail
reader_site_root=$(mktemp -d)
reader_server_pid=""
cleanup() {
  if [ -n "$reader_server_pid" ]; then kill "$reader_server_pid" 2>/dev/null || true; fi
  rm -rf "$reader_site_root"
}
trap cleanup EXIT
ln -s "$PWD/_site" "$reader_site_root/Transcriptions"
python3 -m http.server 4173 --bind 127.0.0.1 --directory "$reader_site_root" > "$reader_site_root/server.log" 2>&1 &
reader_server_pid=$!
export READER_BASE_URL=http://127.0.0.1:4173/Transcriptions/
export READER_SMOKE_PHASE=artifact
node --input-type=module -e 'const u=process.env.READER_BASE_URL; for(let i=0;i<30;i++){try{if((await fetch(u)).ok)process.exit(0)}catch{} await new Promise(r=>setTimeout(r,1000))}process.exit(1)'

# 選測 scope（core／單檔 scope）維持單一 pass、單 worker。
if [ -n "${READER_SMOKE_SCOPE:-}" ]; then
  npx playwright test --config playwright.reader.config.ts --workers=1
  exit 0
fi

# 效能門檻（50ms longTask／p95／scroll longTask）與固定時間窗行為（2200/5200ms 平滑
# 捲動抑制窗口、isUserScrolling 狀態輪詢）必須在沒有其他測試 CPU 競爭的瀏覽器裡量測，
# 所以這幾支 spec 單獨以 --workers=1 執行，其餘 manifest 全量 spec 改以平行 worker 執行。
# 收集人口（manifest full 67 檔）、斷言與 timeout 完全不變。
TIMING_SENSITIVE_FILES=(
  uxStage8a.spec.ts
  uxStage8b.spec.ts
  mobilePlayerRows.spec.ts
  floatingReturnOneTap.spec.ts
)
MAIN_FILE_ARGS=$(node -e '
const fs = require("fs");
const manifest = JSON.parse(fs.readFileSync("tests/browser/spec-manifest.json", "utf8"));
const excluded = new Set(process.argv.slice(1));
process.stdout.write(manifest.full.filter((f) => !excluded.has(f)).map((f) => `tests/browser/${f}`).join(" "));
' "${TIMING_SENSITIVE_FILES[@]}")
TIMING_FILE_ARGS=()
for f in "${TIMING_SENSITIVE_FILES[@]}"; do TIMING_FILE_ARGS+=("tests/browser/${f}"); done

rc=0
# 1) 效能門檻 spec：單 worker、獨立 outputDir，report 另存 artifact-timing.json。
npx playwright test --config playwright.reader.config.ts --workers=1 --output test-results/artifact-timing "${TIMING_FILE_ARGS[@]}" || rc=1
if [ -f test-results/artifact.json ]; then mv test-results/artifact.json test-results/artifact-timing.json; fi

# 2) 其餘全量 spec：平行 worker（同一份 manifest，只排除上面三支）。兩段都跑完再回報結果。
# shellcheck disable=SC2086
npx playwright test --config playwright.reader.config.ts --workers="${READER_BROWSER_WORKERS:-2}" $MAIN_FILE_ARGS || rc=1
exit "$rc"
