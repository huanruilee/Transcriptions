#!/usr/bin/env bash
# Run three reader-browser specs against a freshly built artifact of the given tree.
# usage: run_three.sh <label>
set -uo pipefail
label="$1"
root="/home/henry/Documents/huanruilee-github-repos/Transcriptions/.worktrees/t_b25f91c8"
cd "$root"
site_root=$(mktemp -d)
pid=""
cleanup() { [ -n "$pid" ] && kill "$pid" 2>/dev/null; rm -rf "$site_root"; }
trap cleanup EXIT
echo "=== [$label] vite build ==="
npx vite build --base=/Transcriptions/ > "/tmp/build-$label.log" 2>&1 || { echo "BUILD FAILED"; tail -20 "/tmp/build-$label.log"; exit 1; }
rm -rf _site && mkdir -p _site && cp -r dist/* _site/ && rm -rf _site/courses && cp -r courses _site/courses
ln -s "$root/_site" "$site_root/Transcriptions"
python3 -m http.server 4173 --bind 127.0.0.1 --directory "$site_root" > "$site_root/server.log" 2>&1 &
pid=$!
export READER_BASE_URL=http://127.0.0.1:4173/Transcriptions/
export READER_SMOKE_PHASE=artifact
node --input-type=module -e 'const u=process.env.READER_BASE_URL; for(let i=0;i<30;i++){try{if((await fetch(u)).ok)process.exit(0)}catch{} await new Promise(r=>setTimeout(r,1000))}process.exit(1)'
echo "=== [$label] playwright (3 specs) ==="
npm run test:reader-smoke -- --workers=1 readerSuggestions.spec.ts uxStage4a.spec.ts uxStage6.spec.ts 2>&1 | tail -80
echo "=== [$label] exit=$? ==="
