#!/bin/sh
# gates runner — session_07（龍洞）；每次以 round-NNNN 目錄收集 rc＋log
# 用法：sh run_gates.sh round-1200
set -u
REPO=/home/henry/.gx10/projects/chaosheng-07-repair-20261215/wt
BUILD=$REPO/reviews/evidence/20261129-朝聖正行開示/session_07_build
ROUND="${1:-round-1200}"
OUT=$BUILD/gates/$ROUND
mkdir -p "$OUT"
COURSE="courses/20261129-朝聖正行開示"
cd "$REPO" || exit 1
run() { name="$1"; shift; { "$@" >"$OUT/$name.log" 2>&1; } ; echo "$name=$?" | tee -a "$OUT/rc.txt"; }
: >"$OUT/rc.txt"
run check-session-strict node scripts/check_session.mjs "$COURSE" session_07.json --strict
run reading-quality npm run audit:reading-quality -- "$COURSE"
run summaries-audit npm run summaries:audit
run preflight node scripts/transcript-publish-preflight.mjs --base HEAD --head INDEX --strict-sessions
run npm-test npm test
run test-v2 npm run test:v2
run build-v2 npm run build:v2
run human-review npm run test:human-review
run verify-build python3 "$BUILD/verify_build.py"
echo "gates done $ROUND"
