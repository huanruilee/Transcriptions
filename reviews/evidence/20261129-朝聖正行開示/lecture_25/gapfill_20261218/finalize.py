import pathlib,json,hashlib,subprocess,re
E=pathlib.Path('/home/henry/repair25-asr-evidence-20261218');W=pathlib.Path('/home/henry/.gx10/projects/chaosheng-25-gapfill-20261218/wt');D=pathlib.Path('/home/henry/repair25-draft-sentences-20261218.json')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def dump(name,x):(E/name).write_text(json.dumps(x,ensure_ascii=False,indent=2)+'\n')
source=W/'courses/20261129-朝聖正行開示/sessions/session_25.json';ssot=json.loads(source.read_text());anchors=[s for p in ssot['paragraphs'] for s in p['sentences'] if s['id'] in ['seg-0658','seg-0840']]
dump('base-and-anchors.json',dict(base=subprocess.check_output(['git','-C',str(W),'rev-parse','HEAD'],text=True).strip(),ssotSha256=sha(source),audioSource=ssot['_meta']['audioSource'],anchors=anchors))
checks=[]
for f in sorted(E.glob('chunk*.verbose_json')):
 segs=json.loads(f.read_text())['segments'];run=0;last=None;issues=[]
 for s in segs:
  t=re.sub(r'[^\w]','',s['text']);run=run+1 if t==last else 1;last=t
  if run>=5 or re.search(r'(.)\1{4,}',t) or re.search(r'(.{1,8})\1{4,}',t):issues.append(s)
 checks.append(dict(chunk=f.stem,segments=len(segs),sameTextRun5OrSingleCharLoop=issues))
assert not any(x['sameTextRun5OrSingleCharLoop'] for x in checks)
d=json.loads(D.read_text());m=json.loads((E/'sentence-source-map.json').read_text());assert len(d)==len(m)==81
for x,y in zip(d,m):
 assert set(x)=={'start','end','rawText','srcChunks'}
 original=json.loads((E/(y['chunk']+'.verbose_json')).read_text())['segments']
 assert x['rawText']==''.join(original[j]['text'] for j in y['segmentIds'])
 assert 2168.690<=x['start']<x['end']<=3000.007
assert all(a['end']<=b['start'] for a,b in zip(d,d[1:]))
status=subprocess.check_output(['git','-C',str(W),'status','--porcelain'],text=True);assert status==''
dump('validation.json',dict(sentenceCount=len(d),draftSha256=sha(D),rawTextExactConcatenation=True,timeMonotonic=True,noOverlaps=True,withinWindow=True,worktreeStatus=status,loopChecks=checks,ssotMatchesBase=subprocess.check_output(['git','-C',str(W),'show','HEAD:courses/20261129-朝聖正行開示/sessions/session_25.json'])==source.read_bytes()))
# SHA inventory intentionally excludes itself; its own SHA is pinned in report.
files=[p for p in sorted(E.iterdir()) if p.is_file() and p.name!='SHA256SUMS']
(E/'SHA256SUMS').write_text(''.join(f'{sha(p)}  {p.name}\n' for p in files))
manifest=json.loads((E/'manifest.json').read_text());coverage=json.loads((E/'coverage.json').read_text());excluded=json.loads((E/'excluded-segments.json').read_text());quality=json.loads((E/'quality-review.json').read_text())
lines=['# session_25 缺文補轉批0（ASR＋草稿句）','',
'本批完成原始轉錄、交界去重與 81 句草稿；尚未校字、繁化或人工聽核。未修改 SSOT/courses，未 commit/push/開 PR。','',
'## 基準與來源','',
'- base 全 SHA：`3b717a39f8932ae1f31bee62e9c4549774cc2587`（最新 origin/main；含第15講 PR #663 merge）。',
'- `git fetch origin` 成功後新建分支 `fix/chaosheng-session25-gapfill-20261218`。',
'- worktree：`/home/henry/.gx10/projects/chaosheng-25-gapfill-20261218/wt`；建立時及交付時均乾淨；HEAD 保持 base。',
f'- SSOT 來源 SHA256：`{sha(source)}`；內容與 base 位元組相同。',
'- 原音：`/var/www/remote-audio/20261129-chaosheng-zhengxing/session_25.mp3`，SHA256 `c96e09eb9ea3a134a50252fac0c1979d146cc413b9f02368b13231eb39f08e62`，與 `_meta.audioSource` 相符。',
'- clip：`/home/henry/session25-clip2100-3060.mp3`；ffprobe 960.026122s；SHA256 `357e9bacc6b733c4a7b0b8c54a51e1d84744b7c53507daa6542e8b0874375ed2`。',
'- chunk 回傳時間為 chunk-relative；換算只加一次：`原音時間 = segment時間 + chunk.clipStart + 2100`。','',
'## 參數探測與實際執行','',
'- `/health` 實測 status=ok；CUDA / int8 / faster-whisper large-v3-turbo。結果存 `health.json`。',
'- `/openapi.json` 一次探測回 404（未重試）；改唯讀查閱運行容器 `/app/server.py`，副本存 evidence。確認所有指定欄位會轉交 model.transcribe，避免將靜默忽略當作支援。',
'- chunk01 同時作唯一一次活體參數探測：HTTP 200 且有 segment 時碼；其後沿用成功參數，無錯誤重試。',
'- 每次 multipart POST `/v1/audio/transcriptions`：`language=zh`、`response_format=verbose_json`、`condition_on_previous_text=false`、`repetition_penalty=1.15`、`temperature=0`。',
'- `initial_prompt=朝聖、領隊、結行、前行、法師、如性法師、歡喜遇見、憶念不忘、生戀慕心、正覺大塔、靈鷲山`。',
'- 服務預設實況：beam_size=1、vad_filter=true、no_speech_threshold=0.6、VAD 最短靜音500ms／pad200ms（本批未覆寫）。',
'- ffmpeg 依 clip 時間切成單聲道 16kHz PCM WAV；逐 chunk 串行 POST，無服務狀態 polling。參數記錄見 `parameters.json` 及各 `chunkNN.request.json`。','',
'## chunk 清單與迴圈檢查','',
'| chunk | clip 窗（秒） | 原音窗（秒） | segments | HTTP | 迴圈 |','|---|---|---|---:|---:|---|']
for item,check in zip(manifest,checks):
 start=item['clipStart'];end=start+item['duration'];lines.append(f"| {item['name']} | {start:.3f}–{end:.3f} | {2100+start:.3f}–{2100+end:.3f} | {check['segments']} | {item['httpStatus']} | 未檢出 |")
lines += ['', '相鄰 chunk 重疊 5 秒，末段 160.026 秒。逐段檢查去標點同文連續 ≥5 segments、單字連續 ≥5 字及短片語連續 ≥5 次；六段皆未觸發。未執行60秒重轉；無持續迴圈窗。原始輸出完整保留。此檢查僅檢測重複，不代表辨識正確。','',
'## 裁切與錨點銜接','',
'- 前錨 seg-0658（2131.600–2168.690）：新 ASR 在 2163.890–2165.490 為「真的是第一次」，2165.490–2168.500 為主持交棒「好 那我们有请第二／第三车／你来」，2168.500 起為「我还记得大概三年前左右」。判定時間上接入下一位分享者；既有尾文「第二次〔語意未完〕」與新辨識不一致，留待小法核對，本批不修舊句。',
'- 首個跨界 segment（chunk01 id23）原 2168.500–2183.440，原文完整保留，start 裁至2168.690；差0.190s，在允許±0.5s內。未按字數估時或猜補文字。',
'- 後錨 seg-0840（3000.007–3029.047）起文「車上都會研討很多內容」對應 chunk06 id23（2999.640–3002.320）「就是社长都会研讨很多内容」。視為同句誤辨，整段剔除，避免重複；末句以「就是因为当时是文琪师兄跟几位师兄嘛」收尾，接既有車上研討敘述，時間餘隙0.367s。',
'- 前後銜接為 ASR／既有句文字比對判定，未人工聽核；前錨點字詞矛盾明列待核。',
'- chunk 交界按完整子句選擇一側辨識，不拼接矛盾字詞；四處取後段版本，排除表如下。保留段與句索引逐項見 `sentence-source-map.json`。','',
'## 草稿與時間覆蓋','',
f'- 草稿：`{D}`；81句，每句只有 start/end/rawText/srcChunks。',f'- 草稿 SHA256：`{sha(D)}`。',
'- 首句 start=2168.690，末句 end=2999.640；全部時間單調、不重疊、不超出缺文窗2168.690–3000.007。',
'- rawText 按選定 ASR segment 原字串直接相接，不新增標點／連接字，不繁化、不校字；逐句重建比對全部通過。',
'- 以下為草稿句區間之未覆蓋空隙；不能據此宣稱有語音缺失或必定靜音：','',
'| start | end | 秒數 |','|---:|---:|---:|']
for g in coverage['draftGaps']:lines.append(f"| {g['start']:.3f} | {g['end']:.3f} | {g['duration']:.3f} |")
lines += ['',f"草稿區間空隙共{len(coverage['draftGaps'])}處，合計{sum(g['duration'] for g in coverage['draftGaps']):.3f}s。合句區間會包含段間停頓；為避免掩蓋底層 ASR 空白，以下另列原始保留 segments 的全部{len(coverage['sourceSegmentGaps'])}處空隙（共23.067s；含上表），完整結構見 coverage.json：",'']
for g in coverage['sourceSegmentGaps']:lines.append(f"- {g['start']:.3f}–{g['end']:.3f}（{g['duration']:.3f}s）")
lines += ['', '## 剔除清單','', '下列63段均仍存在原始 verbose_json；只有派生草稿排除。','', '| chunk/id | 原音秒數 | ASR 原文 | 理由 |','|---|---|---|---|']
for x in excluded:lines.append(f"| {x['chunk']}/{x['id']} | {x['start']:.3f}–{x['end']:.3f} | {x['text'].replace('|','／')} | {x['reason']} |")
lines += ['', '## 待小法核對的限制','',
'- 部分專名與句子有明顯誤辨（例如「那一首生团」「俄协欠」「Abbond」「虎地」），依本批契約保留原字。誤辨密集處合句僅為草稿，下一批須依原音確認語意、話者與句界。',
'- 以下短文佔較長 ASR 時段，可能含停頓、掌聲或未辨識語音；本批未猜補，也未視為已確認覆蓋：']
for x in quality['longSparseSegments']:lines.append(f"  - {x['chunk']}/{x['id']}：{x['start']:.3f}–{x['end']:.3f}，原文「{x['text']}」。")
lines += ['', '## evidence 與驗證','',f'- 目錄：`{E}/`（worktree 外）。',
'- 原始 chunk verbose_json、實際請求參數、WAV、服務程式副本、迴圈與時間驗證、逐句來源對照、剔除表及覆蓋資料皆保存。',
'- `validation.json`：81句原字逐字重建相等、時序單調／不重疊／窗內、六chunk無指定迴圈、SSOT與base相同、git status空。',
'- 不涉及程式／SSOT變更，因此本批執行工件驗證，未跑發布或全倉測試。',
f'- 完整 evidence 檔案 SHA256 清單：`{E}/SHA256SUMS`；清單本身 SHA256：`{sha(E/'SHA256SUMS')}`。', '', '| evidence 檔案 | SHA256 |','|---|---|']
for p in files:lines.append(f'| {p.name} | `{sha(p)}` |')
lines += ['', '交接：小法從上述草稿與 sentence-source-map 進行下一批核字／句界處理；本批沒有執行中的轉錄程序。維持本次禁止修改 SSOT／提交之界線。', '', 'phase=READY_FOR_XIAOFA','']
pathlib.Path('/home/henry/codex-repair25-batch0-20261218.md').write_text('\n'.join(lines))
print(json.dumps(dict(count=81,draftSha256=sha(D),evidenceInventorySha256=sha(E/'SHA256SUMS'),clean=True),indent=2))
