#!/usr/bin/env python3
"""Shared ledger alignment: split-aware sentence↔ASR attribution.

Why this exists
---------------
The correction ledger compares each body sentence with the ASR segments whose
midpoint falls inside that sentence's span. That is correct until one ASR unit is
**split into several sentences** (a question and its answer, a repeated clause cut
apart). Each fragment is then compared with the whole segment, so every fragment
looks like a lexical edit: in the 2026-11-29 course an abandoned 2-sentence split
inflated the ledger from 87 to 92 "corrections", five of them pure boundary
artefacts.

Split representation
--------------------
A split replaces one body sentence with several: the fragments carry
``splitOf: "<parent sentence id>"`` and the parent **no longer exists in the
body**. Keeping the parent alongside its fragments would either duplicate the
text for readers (parent keeps its text) or leave an empty sentence behind
(parent cleared), and an empty sentence breaks the reading-quality audit.

Because the parent is gone, its original text and span travel in the ledger's
boundary record instead::

    {"id": "seg-0100", "text": "…original…", "start": 10.0, "end": 16.0,
     "children": ["seg-0100a", "seg-0100b"]}

``group_units`` groups the fragments into one alignment unit, ``analyse_unit``
compares that unit's concatenated text with the ASR window once, and
``boundary_records`` emits the ``split-boundary`` provenance entries that are
listed but **not counted** as corrections.

Usage
-----
    from ledger_alignment import group_units, analyse_unit, boundary_records
    units = group_units(sentences, boundaries=boundaries)   # boundaries optional
    rec = analyse_unit(unit, asr_text, norm=norm, bare=bare, to_trad=to_trad)

Self-test (also wired into CI):  python3 scripts/ledger_alignment.py --self-test
"""
from __future__ import annotations

import difflib
import math
import sys

SPLIT_KIND = "split-boundary"
# Split children must sit inside the parent span exactly: a tolerance here would
# let a child claim audio the parent never covered, and rebuild_ledgers.py then
# re-selects ASR from the parent span and loses that audio.


class LedgerAlignmentError(ValueError):
    """Malformed split declaration: fail loudly rather than mis-count."""


def _ident(x: dict) -> str:
    return str(x.get("id") or "").strip()


def _squash(text: str) -> str:
    """Ignore whitespace only: the split check is about content, not layout."""
    return "".join(str(text).split())


def _num(sentence: dict, field: str) -> float:
    value = sentence.get(field)
    if value is None:
        raise LedgerAlignmentError(f"{_ident(sentence)} 缺 {field} 時間碼，無法對齊 ASR")
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise LedgerAlignmentError(f"{_ident(sentence)} 的 {field} 不是數字：{value!r}") from None
    if not math.isfinite(number):
        raise LedgerAlignmentError(f"{_ident(sentence)} 的 {field} 不是有限數值：{value!r}")
    return number


def _span(sentence: dict) -> tuple[float, float]:
    start = _num(sentence, "start")
    end = _num(sentence, "end") if sentence.get("end") is not None else start
    if end < start:
        raise LedgerAlignmentError(f"{_ident(sentence)} 的時間碼反向（start={start} > end={end}）")
    return start, end


def group_units(sentences: list[dict], boundaries: dict[str, dict] | None = None) -> list[dict]:
    """Group sentences into alignment units, resolving `splitOf`.

    Returns a list of units in document order::

        {"id": parent_id, "start": float, "end": float,
         "text": concatenated text of the unit, "children": [sentence, ...]}

    A sentence without `splitOf` is its own unit. Fragments declaring the same
    `splitOf` must be consecutive, in chronological, non-overlapping order, with
    finite spans; the parent id must not appear in the body (its text lives in the
    fragments). `boundaries` may carry the ledger's record of the removed parent
    (``{"text", "start", "end"}``); when present the fragments must stay inside
    that span and reproduce its text.
    """
    seen: dict[str, int] = {}
    for idx, s in enumerate(sentences):
        sid = _ident(s)
        if not sid:
            raise LedgerAlignmentError(f"第 {idx} 句缺 id")
        if sid in seen:
            raise LedgerAlignmentError(f"重複的句子 id：{sid}")
        seen[sid] = idx

    for s in sentences:
        parent = s.get("splitOf")
        if not parent:
            continue
        if str(parent) in seen:
            raise LedgerAlignmentError(
                f"{_ident(s)} 宣告 splitOf={parent}，但父句仍在正文：切分後父句必須移除，"
                "否則讀者會看到重複內容或空句"
            )

    units: list[dict] = []
    consumed: set[str] = set()
    idx = 0
    while idx < len(sentences):
        s = sentences[idx]
        sid = _ident(s)
        if sid in consumed:
            idx += 1
            continue
        # A fragment starts a split unit; its siblings must follow it directly.
        split_parent = s.get("splitOf")
        if split_parent:
            sid = str(split_parent)
        children: list[dict] = [s] if split_parent else []
        j = idx + 1
        if split_parent:
            consumed.add(_ident(s))
            while j < len(sentences) and str(sentences[j].get("splitOf") or "") == sid:
                children.append(sentences[j])
                consumed.add(_ident(sentences[j]))
                j += 1
            for later in sentences[j:]:
                if str(later.get("splitOf") or "") == sid:
                    raise LedgerAlignmentError(
                        f"{_ident(later)} 與 {sid} 的其他子句之間夾了別的句子，切分後的子句必須連續"
                    )
        else:
            while j < len(sentences) and str(sentences[j].get("splitOf") or "") == sid:
                raise LedgerAlignmentError(
                    f"{_ident(sentences[j])} 宣告 splitOf={sid}，但父句仍在正文：切分後父句必須移除"
                )

        if not children:
            start, end = _span(s)
            units.append({"id": sid, "start": start, "end": end, "text": str(s.get("text") or ""), "children": []})
            idx += 1
            continue

        prev_end = None
        spans = []
        for c in children:
            text = str(c.get("text") or "")
            if not text.strip():
                raise LedgerAlignmentError(f"子句 {_ident(c)} 沒有正文：切分後每個子句都要有內容")
            cs, ce = _span(c)
            if ce <= cs:
                raise LedgerAlignmentError(
                    f"子句 {_ident(c)} 的時長為零（{cs}–{ce}s）：切分後每個子句都要涵蓋實際語音"
                )
            # No tolerance here: a 0.04s overlap is still two fragments claiming the
            # same audio, and the contract is chronological + non-overlapping.
            if prev_end is not None and cs < prev_end:
                raise LedgerAlignmentError(
                    f"子句 {_ident(c)} 的起點 {cs}s 早於前一句結束 {prev_end}s：子句必須依時間順序且不重疊"
                )
            prev_end = ce
            spans.append((cs, ce))

        start = spans[0][0]
        end = spans[-1][1]
        body = "".join(str(c.get("text") or "") for c in children)

        boundary = (boundaries or {}).get(sid)
        if boundary:
            b_start = _num(boundary, "start")
            b_end = _num(boundary, "end") if boundary.get("end") is not None else b_start
            if b_end < b_start:
                raise LedgerAlignmentError(f"父句 {sid} 的時間碼反向（start={b_start} > end={b_end}）")
            if start < b_start or end > b_end:
                raise LedgerAlignmentError(
                    f"子句範圍 {start}–{end}s 超出父句 {sid} 記錄的 {b_start}–{b_end}s"
                )
            parent_text = str(boundary.get("text") or "")
            # 切分後仍可能再校字：boundary 的原文是出處，不是必須永遠等於子句串接。
            # 不一致時記下來，讓 analyse_unit 依子句現文比對 ASR，把差異算成一次改字。
            diverged = bool(parent_text.strip()) and _squash(parent_text) != _squash(body)
            start, end = b_start, b_end

        unit = {"id": sid, "start": start, "end": end, "text": body, "children": children}
        if boundary and diverged:
            unit["boundaryText"] = parent_text
            unit["boundaryDiverged"] = True
        units.append(unit)
        idx = j
    return units


def boundary_records(unit: dict) -> list[dict]:
    """Provenance records for the fragments of a split unit.

    Emitted even when the unit needs no correction: the split itself is a body
    change that must stay traceable, otherwise an unchanged split leaves no trace
    that the sentence was divided.
    """
    return [
        {"id": _ident(c), "kind": SPLIT_KIND, "countsAsCorrection": False, "parentId": unit["id"]}
        for c in unit["children"]
    ]


def analyse_unit(unit: dict, asr_text: str, *, norm=None, bare=None, to_trad=None) -> dict | None:
    """Compare one unit's ASR text with its body text.

    Returns ``None`` when they are identical, otherwise::

        {"id", "kind": "lexical" | "script-and-punctuation", "deltas": [...],
         "countsAsCorrection": True,
         "children": [{"id", "kind": "split-boundary", "countsAsCorrection": False, "parentId"}]}

    The children records exist so the ledger still lists every sentence, while the
    counts only move once per unit.
    """
    norm = norm or (lambda t: t)
    bare = bare or (lambda t: t)
    to_trad = to_trad or (lambda t: t)

    def compare(base_text, body_text):
        a, b = norm(base_text), norm(body_text)
        deltas = [
            f"{x[:18]}→{y[:18]}"
            for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b).get_opcodes()
            if tag != "equal"
            for x, y in [(a[i1:i2], b[j1:j2])]
        ]
        # Normalise both sides to traditional script before deciding "lexical", so
        # OpenCC variants (吃/喫) are not counted as real character changes.
        a2, b2 = norm(to_trad(a)), norm(to_trad(b))
        lexical = any(
            bare(x) != bare(y)
            for x, y in [(a2[i1:i2], b2[j1:j2])
                         for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a2, b2).get_opcodes() if tag != "equal"]
        )
        return deltas, ("lexical" if lexical else "script-and-punctuation"), a == b

    asr = norm(asr_text)
    body = norm(unit["text"])
    deltas, kind, same = compare(asr_text, unit["text"])
    record = None
    if not same:
        record = {
            "id": unit["id"],
            "kind": kind,
            "basis": "asr",
            "deltas": deltas,
            "countsAsCorrection": True,
            "children": boundary_records(unit),
        }

    # 切分後又校字：boundary 原文是已記錄的出處，另外記一筆，不改變 ASR 基準。
    if unit.get("boundaryDiverged") and unit.get("boundaryText"):
        b_deltas, b_kind, b_same = compare(unit["boundaryText"], unit["text"])
        if not b_same:
            edit = {"basis": "split-boundary-edit", "kind": b_kind, "deltas": b_deltas,
                    "sourceText": unit["boundaryText"]}
            if record is None:
                record = {
                    "id": unit["id"],
                    "kind": b_kind,
                    "basis": "split-boundary-edit",
                    "deltas": b_deltas,
                    # 出處不能省：這筆改字的「before」是 boundary 原文，不是 ASR。
                    "sourceText": unit["boundaryText"],
                    "countsAsCorrection": True,
                    "children": boundary_records(unit),
                }
            else:
                record["boundaryEdit"] = edit
    return record


def _self_test() -> int:
    def norm(t):
        return "".join(ch for ch in t if ch not in "，。！？、；： \n")

    def bare(t):
        return "".join(ch for ch in t if ch.isalnum() or "\u4e00" <= ch <= "\u9fff")

    def to_trad(t):
        return t

    failures = []

    def check(name, cond, detail=""):
        if not cond:
            failures.append(f"{name} {detail}".strip())

    def must_raise(name, sentences, boundaries=None):
        try:
            group_units(sentences, boundaries=boundaries)
        except LedgerAlignmentError:
            return
        failures.append(f"expected LedgerAlignmentError for {name}")

    # 1. No split declarations: one unit per sentence, unchanged behaviour.
    plain = [
        {"id": "a", "start": 0.0, "end": 2.0, "text": "第一句。"},
        {"id": "b", "start": 2.0, "end": 4.0, "text": "第二句。"},
    ]
    units = group_units(plain)
    check("no-split-unit-count", len(units) == 2, f"got {len(units)}")
    check("no-split-body", units[0]["text"] == "第一句。", units[0]["text"])
    check("no-split-identical-is-none", analyse_unit(units[0], "第一句。", norm=norm, bare=bare, to_trad=to_trad) is None)

    # 2. Split: parent removed from the body, fragments carry the text.
    split = [
        {"id": "p-1", "start": 0.0, "end": 3.0, "text": "請問。", "splitOf": "p"},
        {"id": "p-2", "start": 3.0, "end": 6.0, "text": "我回答。", "splitOf": "p"},
        {"id": "next", "start": 6.0, "end": 8.0, "text": "下一句。"},
    ]
    units = group_units(split)
    check("split-unit-count", len(units) == 2, f"got {len(units)}")
    check("split-unit-id", units[0]["id"] == "p", units[0]["id"])
    check("split-body-concat", units[0]["text"] == "請問。我回答。", units[0]["text"])
    check("split-span", (units[0]["start"], units[0]["end"]) == (0.0, 6.0), str((units[0]["start"], units[0]["end"])))
    check("split-children", [c["id"] for c in units[0]["children"]] == ["p-1", "p-2"])
    check("split-boundary-records", [r["kind"] for r in boundary_records(units[0])] == [SPLIT_KIND, SPLIT_KIND])
    check("split-boundary-not-counted", all(r["countsAsCorrection"] is False for r in boundary_records(units[0])))

    # A ledger boundary record pins the parent span and original text.
    with_boundary = group_units(split, boundaries={"p": {"text": "請問。我回答。", "start": 0.0, "end": 6.0}})
    check("split-boundary-span", (with_boundary[0]["start"], with_boundary[0]["end"]) == (0.0, 6.0))
    check(
        "split-boundary-text-ok",
        analyse_unit(with_boundary[0], "請問。我回答。", norm=norm, bare=bare, to_trad=to_trad) is None,
    )
    # 已切分後再校字：boundary 原文保留為出處，但不再視為錯誤。
    diverged = group_units(split, boundaries={"p": {"text": "請問。我回答吧。", "start": 0.0, "end": 6.0}})
    check("split-boundary-text-diverged-flagged", diverged[0].get("boundaryDiverged") is True, str(diverged[0]))
    check(
        "split-boundary-text-diverged-keeps-provenance",
        diverged[0].get("boundaryText") == "請問。我回答吧。",
        str(diverged[0].get("boundaryText")),
    )
    rec = analyse_unit(diverged[0], "請問。我回答吧。", norm=norm, bare=bare, to_trad=to_trad)
    check(
        "split-boundary-text-diverged-counted",
        rec is not None and rec["countsAsCorrection"] is True and rec["kind"] == "lexical",
        str(rec and rec["kind"]),
    )
    must_raise(
        "split-boundary-span-too-small",
        split,
        boundaries={"p": {"text": "請問。我回答。", "start": 1.0, "end": 4.0}},
    )

    rec = analyse_unit(units[0], "請問。我回答。", norm=norm, bare=bare, to_trad=to_trad)
    check("split-identical-none", rec is None)
    # 簡繁差異（norm 已剝標點，實際來源是 OpenCC 異體）不算改字。
    trad = lambda t: t.translate(str.maketrans("请问", "請問"))  # noqa: E731
    rec = analyse_unit(units[0], "请问我回答", norm=norm, bare=bare, to_trad=trad)
    check("split-script-only-is-script", rec is not None and rec["kind"] == "script-and-punctuation", str(rec and rec["kind"]))
    check("split-children-not-counted", rec is not None and all(c["countsAsCorrection"] is False for c in rec["children"]))
    check("split-parent-counted", rec is not None and rec["countsAsCorrection"] is True)

    # 3. A real character change is still lexical.
    rec = analyse_unit(units[0], "請問。我回答吧。", norm=norm, bare=bare, to_trad=to_trad)
    check("split-lexical-detected", rec is not None and rec["kind"] == "lexical", str(rec and rec["kind"]))

    # 4. Malformed declarations raise instead of silently mis-counting.
    must_raise("parent-still-in-body", [
        {"id": "p", "start": 0.0, "end": 6.0, "text": "請問。我回答。"},
        {"id": "p-1", "start": 0.0, "end": 3.0, "text": "請問。", "splitOf": "p"},
    ])
    must_raise("non-contiguous", [
        {"id": "p-1", "start": 0.0, "end": 1.0, "text": "子句", "splitOf": "p"},
        {"id": "q", "start": 1.0, "end": 2.0, "text": "別句"},
        {"id": "p-2", "start": 2.0, "end": 3.0, "text": "子句", "splitOf": "p"},
    ])
    must_raise("reversed-span", [
        {"id": "p-1", "start": 3.0, "end": 1.0, "text": "子句", "splitOf": "p"},
    ])
    must_raise("children-out-of-order", [
        {"id": "p-1", "start": 3.0, "end": 5.0, "text": "後句", "splitOf": "p"},
        {"id": "p-2", "start": 0.0, "end": 2.0, "text": "前句", "splitOf": "p"},
    ])
    must_raise("children-overlap", [
        {"id": "p-1", "start": 0.0, "end": 4.0, "text": "甲", "splitOf": "p"},
        {"id": "p-2", "start": 3.0, "end": 6.0, "text": "乙", "splitOf": "p"},
    ])
    must_raise("children-overlap-below-old-tolerance", [
        {"id": "p-1", "start": 0.0, "end": 1.0, "text": "甲", "splitOf": "p"},
        {"id": "p-2", "start": 0.96, "end": 2.0, "text": "乙", "splitOf": "p"},
    ])
    must_raise("child-starts-before-parent-span", [
        {"id": "p-1", "start": 0.96, "end": 2.0, "text": "甲", "splitOf": "p"},
        {"id": "p-2", "start": 2.0, "end": 3.0, "text": "乙", "splitOf": "p"},
    ], boundaries={"p": {"start": 1.0, "end": 3.0, "text": "甲乙"}})
    must_raise("child-ends-after-parent-span", [
        {"id": "p-1", "start": 1.0, "end": 2.0, "text": "甲", "splitOf": "p"},
        {"id": "p-2", "start": 2.0, "end": 3.04, "text": "乙", "splitOf": "p"},
    ], boundaries={"p": {"start": 1.0, "end": 3.0, "text": "甲乙"}})
    must_raise("children-zero-duration", [
        {"id": "p-1", "start": 1.0, "end": 1.0, "text": "甲", "splitOf": "p"},
    ])
    must_raise("non-finite-time", [
        {"id": "p-1", "start": float("nan"), "end": 1.0, "text": "子句", "splitOf": "p"},
    ])
    must_raise("empty-child-text", [
        {"id": "p-1", "start": 0.0, "end": 1.0, "text": "  ", "splitOf": "p"},
    ])
    must_raise("duplicate-id", [
        {"id": "p", "start": 0.0, "end": 2.0, "text": "甲"},
        {"id": "p", "start": 2.0, "end": 3.0, "text": "乙"},
    ])

    if failures:
        print("SELF_TEST_FAILED:")
        for f in failures:
            print(f"  - {f}")
        return 1
    print("SELF_TEST_PASS：切分單元、boundary 出處與後續校字、lexical 判定與十二種錯誤宣告皆符合預期")
    return 0


if __name__ == "__main__":
    if "--self-test" in sys.argv:
        sys.exit(_self_test())
    print("usage: python3 scripts/ledger_alignment.py --self-test")
    sys.exit(2)
