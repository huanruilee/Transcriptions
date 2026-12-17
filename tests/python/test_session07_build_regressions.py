#!/usr/bin/env python3
"""session_07（龍洞）重建回歸測試 — PR #654 review findings 與 heading 持久化。

三項 regression（皆以合成 fixture 或已入庫產物驗證，不連網、不呼叫模型）：

R1（切點優先序）文字比對的音窗子段界必須優先於「比例最接近的靜音停頓」。
   seg-0179 的切點後文字「不會有改變的」在 windows.json passA 為 2823.97s；
   舊邏輯會取 pause 2826.51s（下一子句已開始），點擊新句會跳過開頭幾字。
   fixture 使用繁簡一致的文字，故在有／無 OpenCC 的環境都成立（CI 無 OpenCC）。

R2（缺 OpenCC 必須 fail-closed）沒有 opencc（繁簡對齊）時，重建必須停止，
   不得寫出錯位時間錨點（舊行為會靜默續跑並把 seg-0269 寫成 3600.79s）。

R3（段落小標持久化）重建後的段落 heading 必須等於 main（5c57d35）的 8 個值，
   不得回退基線快照的舊 heading，也不得憑空新增或漏掉段落小標。

Run: python3 -m unittest discover -s tests/python -p 'test_session07*.py'
"""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BUILD = ROOT / "reviews/evidence/20261129-朝聖正行開示/session_07_build"
BUILD_SCRIPT = BUILD / "build_session_07.py"
SESSION = ROOT / "courses/20261129-朝聖正行開示/sessions/session_07.json"


def load_build_module():
    spec = importlib.util.spec_from_file_location("build_session_07_under_test", BUILD_SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class R1AnchorPriority(unittest.TestCase):
    """文字比對錨點優先於 pause 比例停頓。"""

    # 繁簡一致的切點後文字（「所以那是必然的」在 t2s 前後同形），
    # 使 fixture 在有／無 OpenCC 的環境都測得到同一行為。
    TEXT = "他說我不會有改變的所以那是必然的結果"
    CUT_AT = "所以那是必然的"
    SEG_TEXT = "所以那是必然的結果"

    def _fixture(self):
        text = self.TEXT
        cut = text.index(self.CUT_AT)
        parent = {"start": 100.0, "end": 200.0}
        windows = {"seg-0179": {"start": 2800.0, "passA": {"segments": [
            {"start": 23.97, "text": self.SEG_TEXT}]}}}
        splits = {"seg-0179": {"pauses": [
            {"time": 2826.51, "len": 1.35, "ratio": 0.6503}]}}
        return text, cut, parent, splits, windows

    def _assert_subsegment_anchor(self, mod):
        text, cut, parent, splits, windows = self._fixture()
        t, method, evidence = mod.anchor_for_split(
            "seg-0179", text, cut, parent, splits, windows, [])
        self.assertTrue(method.startswith("subsegment"), method)
        self.assertAlmostEqual(t, 2823.97, places=2)
        self.assertIn("2823.97", evidence)

    def test_text_matched_subsegment_beats_pause(self):
        self._assert_subsegment_anchor(load_build_module())

    def test_text_matched_subsegment_beats_pause_without_opencc(self):
        """CI 未安裝 opencc 時（_T2S=None）行為仍須一致。"""
        mod = load_build_module()
        original = mod._T2S
        try:
            mod._T2S = None
            self._assert_subsegment_anchor(mod)
        finally:
            mod._T2S = original

    def test_committed_split_ledger_uses_text_anchor(self):
        led = json.loads((BUILD / "split_ledger.json").read_text(encoding="utf-8"))
        seg = next(x for x in led if x["id"] == "seg-0179")
        self.assertEqual(seg["method"], "subsegment-passA")
        self.assertAlmostEqual(seg["t"], 2823.97, places=2)


class R2OpenccFailClosed(unittest.TestCase):
    def test_build_stops_without_opencc(self):
        blocker = """
import importlib.abc, importlib.machinery, importlib.util, sys
class Block(importlib.abc.MetaPathFinder):
    def find_spec(self, fullname, path=None, target=None):
        if fullname == 'opencc':
            raise ModuleNotFoundError("blocked for regression test")
        return None
sys.meta_path.insert(0, Block())
spec = importlib.util.spec_from_file_location('build_session_07_under_test', %r)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
try:
    m.main()
except SystemExit as exc:
    print('SYSTEMEXIT', exc)
    sys.exit(0)
print('NO_EXIT')
sys.exit(3)
""" % (str(BUILD_SCRIPT),)
        proc = subprocess.run([sys.executable, "-c", blocker], capture_output=True,
                              text=True, cwd=str(ROOT))
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn("OpenCC", proc.stdout)

    def test_opencc_guard_helper_raises(self):
        mod = load_build_module()
        original = mod._T2S
        try:
            mod._T2S = None
            with self.assertRaises(SystemExit):
                mod._opencc_or_exit()
        finally:
            mod._T2S = original


class R3HeadingsPersisted(unittest.TestCase):
    def test_overlay_matches_main_headings(self):
        overlay = json.loads((BUILD / "headings_main_5c57d35.json").read_text(encoding="utf-8"))
        session = json.loads(SESSION.read_text(encoding="utf-8"))
        actual = {p["id"]: p.get("heading") for p in session["paragraphs"] if p.get("heading")}
        self.assertEqual(actual, overlay["headings"])
        self.assertEqual(len(actual), 8)

    def test_overlay_application_removes_stale_heading(self):
        mod = load_build_module()
        paras = [{"id": "p-001"}, {"id": "p-019", "heading": "stale"}]
        mod.apply_headings_overlay(paras)
        self.assertEqual(paras[0]["heading"], "由四聖諦切入思維苦諦")
        self.assertNotIn("heading", paras[1])


if __name__ == "__main__":
    unittest.main()
