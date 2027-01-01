#!/usr/bin/env bash
# Run only the P2 acceptance matrix spec against the built _site artifact.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$(mktemp -d)
pid=""
cleanup() { [ -n "$pid" ] && kill "$pid" 2>/dev/null || true; rm -rf "$root"; }
trap cleanup EXIT
ln -s "$PWD/_site" "$root/Transcriptions"
python3 -m http.server 4173 --bind 127.0.0.1 --directory "$root" > "$root/server.log" 2>&1 &
pid=$!
export READER_BASE_URL=http://127.0.0.1:4173/Transcriptions/
export READER_SMOKE_PHASE=artifact
export P2_MATRIX_EVIDENCE="${P2_MATRIX_EVIDENCE:-$HOME/.gx10/evidence/reader-ui-p2-closeout/matrix}"
rm -rf "${P2_MATRIX_EVIDENCE:?}/cells"
node --input-type=module -e 'const u=process.env.READER_BASE_URL; for(let i=0;i<30;i++){try{if((await fetch(u)).ok)process.exit(0)}catch{} await new Promise(r=>setTimeout(r,1000))}process.exit(1)'
npm run test:reader-smoke -- --workers=1 "${@:-p2AcceptanceMatrix}"