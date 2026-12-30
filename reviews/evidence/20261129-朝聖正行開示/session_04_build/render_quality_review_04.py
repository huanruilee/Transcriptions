#!/usr/bin/env python3
"""Render publications/lecture_04_quality_review.html from session_04.json.

Deterministic: every pending sentence id, its full reviewNote, every
untranscribed gap and every source divergence range/note comes from the
session JSON; nothing is hand-copied. Uses the audited presentation
stylesheet string from scripts/audit_review_disclosure.mjs so the static
disclosure gate can prove the text is not hidden by CSS.

Usage:
  python3 reviews/evidence/20261129-朝聖正行開示/session_04_build/render_quality_review_04.py
"""
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[4]
COURSE = ROOT / "courses/20261129-朝聖正行開示"
SESSION = COURSE / "sessions/session_04.json"
OUT = COURSE / "publications/lecture_04_quality_review.html"

AUDITED_STYLE = (
    "body{font:18px/1.8 system-ui;max-width:900px;margin:2rem auto;padding:0 1rem;"
    "color:#25312c;background:#faf9f5}article{border-top:1px solid #bbb;padding:1rem 0}"
    "h1{font-size:1.4rem}h2{font-size:1.05rem}a{color:#285f4a}"
)


def jsnum(v):
    """Format a number the way JavaScript String(number) does (30.0 -> 30)."""
    if isinstance(v, int):
        return str(v)
    f = float(v)
    if f == int(f):
        return str(int(f))
    return repr(f)


def esc(s):
    return (
        str(s)
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def mmss(sec):
    sec = int(float(sec))
    return f"{sec // 60}:{sec % 60:02d}"


def main():
    data = json.loads(SESSION.read_text(encoding="utf-8"))
    qr = data.get("qualityReview", {})
    audio = data["_meta"]["audioSource"]["url"]
    flagged = []
    for p in data["paragraphs"]:
        for s in p["sentences"]:
            if s.get("reviewNeeded") or s.get("reviewRequired") or s.get("uncertainty"):
                flagged.append(s)
    gaps = data["_meta"].get("speakerMarking", {}).get("untranscribedGaps", [])
    divergences = qr.get("consolidatedReview", {}).get("sourceDivergences", [])

    parts = []
    parts.append(
        '<!doctype html><html lang="zh-Hant"><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
    )
    parts.append("<title>第04講 朝聖正行開示（2026.12.01）｜待聽核清單</title>")
    parts.append(f"<style>{AUDITED_STYLE}</style>")
    parts.append("<h1>第04講｜朝聖正行開示（2026.12.01 正覺大塔）待聽核清單</h1>")
    parts.append(
        '<p><a href="../../../?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770#session-04">返回第04講閱讀頁</a></p>'
    )
    parts.append(
        f"<p>本頁列出本講正文標記為「待聽核」的 {len(flagged)} 句：所列文字是<strong>候選轉寫文字（待閱校版）</strong>，"
        "由 ASR 初稿經音窗核音與校字而成，<strong>不是課堂講述的定稿文字</strong>；句中的法相用字、"
        "來源分歧與無音窗直證的推定處仍待人工聽核，"
        "附原音連結可回聽核對。這是供讀者驗收的清單，<strong>不是已完成人工聽核的證書</strong>；"
        "本講尚未逐句人工聽核（humanListened=false、humanProofread=false），未做聲紋分離，"
        "正文不逐句標示發言者，現場應答與法師開示的輪次需回原音辨認。</p>"
    )
    parts.append(
        "<p>說明欄記錄每句的校訂依據、來源音窗與仍待人工確認之處；時間碼為 ASR 時間錨點，"
        "供回聽定位使用，非人工對時。</p>"
    )
    for s in flagged:
        sid = esc(s["id"])
        note = s.get("reviewNote") or s.get("uncertainty") or ""
        start = s.get("start")
        end = s.get("end")
        parts.append(
            f'<article id="{sid}" data-review-id="{sid}">'
            f"<h2>{sid} · {mmss(start)}–{mmss(end)} 待聽核</h2>"
            f'<p><a href="{esc(audio)}#t={int(float(start))}" target="_blank" rel="noopener">'
            f"播放原音（自 {mmss(start)} 起）</a></p>"
            f"<p><strong>正文：</strong>{esc(s.get('text', ''))}</p>"
            f"<p><strong>待覆核說明：</strong>{esc(note)}</p>"
            "</article>"
        )
    parts.append(f"<p>{esc(qr['readerNotice'])}</p>")
    parts.append("<h2>未轉寫區間（缺文，非靜音證明）</h2>")
    parts.append(
        "<p>下列區間在 raw ASR 沒有輸出；本頁照實公開，不補文、不宣稱為靜音。"
        "第一處誦佛號區段經 faster-whisper 音窗機器輸出佛號（未人耳核實），重複次數未定；其餘四處未逐窗驗證。</p>"
    )
    for g in gaps:
        rng = f"{jsnum(g['start'])}–{jsnum(g['end'])}s"
        parts.append(
            f"<article><h2>{rng} 未轉寫</h2>"
            f'<p><a href="{esc(audio)}#t={int(float(g["start"]))}" target="_blank" rel="noopener">'
            f"播放原音（自 {mmss(g['start'])} 起）</a></p>"
            f"<p><strong>待覆核說明：</strong>{esc(g.get('note', ''))}</p>"
            "</article>"
        )
    if divergences:
        parts.append("<h2>來源分歧（raw ASR 與正文）</h2>")
        for d in divergences:
            rng = f"{jsnum(d['start'])}–{jsnum(d['end'])}s"
            parts.append(
                f"<article><h2>{rng} 來源分歧</h2>"
                f'<p><a href="{esc(audio)}#t={int(float(d["start"]))}" target="_blank" rel="noopener">'
                f"播放原音（自 {mmss(d['start'])} 起）</a></p>"
                f"<p><strong>raw ASR：</strong>{esc(d.get('asr', ''))}</p>"
                f"<p><strong>音窗原始機器輸出：</strong>{esc(d.get('windowOutput', ''))}</p>"
                f"<p><strong>正文（相交 parent 全文，非精準窗內投影）：</strong>{esc(d.get('body', ''))}</p>"
                f"<p><strong>待覆核說明：</strong>{esc(d.get('note', ''))}</p>"
                "</article>"
            )
    parts.append(
        "<p>本頁由 session_04.json 直接衍生（"
        "reviews/<wbr>evidence/<wbr>20261129-朝聖正行開示/<wbr>session_04_build/<wbr>render_<wbr>quality_<wbr>review_04.py）；"
        "正文任何變動都應重新產生本頁，不可手改。</p>"
    )
    parts.append("</html>")
    html = "\n".join(parts) + "\n"
    OUT.write_text(html, encoding="utf-8")
    print(f"wrote {OUT} ({len(html)} bytes, {len(flagged)} pending sentences, {len(gaps)} gaps, {len(divergences)} divergences)")


if __name__ == "__main__":
    main()
