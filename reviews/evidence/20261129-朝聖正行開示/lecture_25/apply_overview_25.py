"""Restore the reviewed eNeural overview only when the final reader text still matches."""
import json, subprocess
from pathlib import Path
H = Path(__file__).resolve().parent
R = H.parents[3]
P = R / 'courses/20261129-朝聖正行開示/sessions/session_25.json'
s = json.loads(P.read_text())
overview = json.loads((H / 'content_overview.json').read_text())
digest = subprocess.check_output(['node', '--input-type=module', '-e', "import fs from 'node:fs';import {computeSourceDigest} from './scripts/content_overview_pipeline.mjs';console.log(computeSourceDigest(JSON.parse(fs.readFileSync(process.argv[1],'utf8'))));", str(P)], cwd=R, text=True).strip()
if digest != overview['sourceDigest']:
    raise SystemExit('Reader text changed: regenerate and review the overview before applying.')
s['contentOverview'] = overview
P.write_text(json.dumps(s, ensure_ascii=False, indent=1) + '\n')
print(digest)
