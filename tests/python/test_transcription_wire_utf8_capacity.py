"""Regressions for the transport wire UTF-8 fix (kanban t_cd6d0fbd) — portable layer.

Root cause (run 780, root card t_2e6728aa): ``transcription_review_batch_transport._wire``
serialised metadata with ``ensure_ascii=True`` and ``.encode('ascii')``, inflating CJK
evidence ~1.62x (``\\uXXXX`` escapes). At shard cap 34,000 the 第 08 講 geometry (10
batches + 17 reconciles + 1 evidence unit) pushed the minimum cross-batch framed prompt
to 225,889 B against the 192,000 B cap; xiaofa's 12-08 simulation showed the structural
metadata alone is ~198,380 B even without formal evidence, so only the serialisation
fix clears it (simulated 183,448 B -> CAPACITY_PREFLIGHT_OK).

This file pins ``_wire`` itself with synthetic data only, so it runs in the portable
CI gate subset (``transcriptionReleaseTools.test.js`` discovers ``test_transcription_*``).
The pinned 第 08 講 geometry replay (pack -> prepare -> preflight against the private
evidence tree) lives in ``test_wire_utf8_capacity_lecture08.py``, outside that subset.
"""
import importlib.util
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / 'scripts'

PROMPT_CAP = 192000


def _module(name, script):
    spec = importlib.util.spec_from_file_location(name, script)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class WireUtf8Test(unittest.TestCase):
    """Layer 1: the serialisation fix itself; synthetic data only."""

    def setUp(self):
        self.transport = _module('wire_utf8_transport',
                                 SCRIPTS / 'transcription_review_batch_transport.py')
        self.wire = self.transport['_wire'] if isinstance(self.transport, dict) else self.transport._wire

    def test_wire_emits_raw_utf8_and_pins_dump_parameters(self):
        value = {'evidence': '佛', 'n': 1}
        expected = (json.dumps(value, sort_keys=True, indent=2,
                               ensure_ascii=False, allow_nan=False) + '\n').encode('utf-8')
        got = self.wire(value)
        self.assertEqual(got, expected)
        self.assertIn('佛'.encode('utf-8'), got)
        self.assertNotIn(b'\\u4f5b', got)
        self.assertTrue(got.endswith(b'\n'))
        got.decode('utf-8')  # strict: the wire must stay valid UTF-8.

    def test_wire_round_trips_cjk_and_non_bmp(self):
        value = {'text': '般若波羅蜜多', 'astral': '\U00020001', 'nested': [{'k': '空性'}]}
        self.assertEqual(self.transport._json(self.wire(value)), value)

    def test_wire_shrinks_cjk_against_ascii(self):
        value = {'evidence': ['中觀根本慧論'*8] * 8}
        ascii_wire = (json.dumps(value, sort_keys=True, indent=2,
                                 allow_nan=False) + '\n').encode('ascii')
        self.assertLess(len(self.wire(value)), len(ascii_wire))

    def test_cjk_metadata_crosses_cap_only_when_escaped(self):
        # The structural mechanism of the oversize: a CJK-heavy cross-batch
        # metadata block fits the 192,000 B prompt cap in UTF-8 but not when
        # every code point is ASCII-escaped.
        instruction = b'Cross-batch reconciliation.'
        metadata = {'records': [{'quote': '如所有性及盡所有性'*3400} for _ in range(2)]}
        ascii_prompt = instruction + b'\n' + (
            json.dumps(metadata, sort_keys=True, indent=2, allow_nan=False) + '\n').encode('ascii')
        utf8_prompt = instruction + b'\n' + self.wire(metadata)
        self.assertGreater(len(ascii_prompt), PROMPT_CAP)
        self.assertLessEqual(len(utf8_prompt), PROMPT_CAP)


if __name__ == '__main__':
    unittest.main()
