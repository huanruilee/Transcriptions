#!/usr/bin/env python3
"""Regression tests for flag_closeout.py / pending_closeout_check.py (PR #854 P1 fixes).

Covers the exit-code contract (0 pass / 1 mismatch / 2 error), fail-closed input
validation (unknown fields, types, portable refs, --today) and atomic batch writes.
Run: python3 -m unittest tests/python/test_flag_closeout.py
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FLAG = os.path.join(REPO, "scripts", "flag_closeout.py")
CHECK = os.path.join(REPO, "scripts", "pending_closeout_check.py")
COURSE = "courses/test-course"


def make_session(sentences, updated="2027-01-01 00:00"):
    return {"lastUpdated": updated,
            "paragraphs": [{"sentences": sentences}]}


class FlagCloseoutBase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="flag-closeout-test-")
        self.root = os.path.join(self.tmp, "repo")
        sdir = os.path.join(self.root, COURSE, "sessions")
        os.makedirs(sdir)
        self.write_session("01", [
            {"id": "s1", "text": "a", "reviewNeeded": True, "reviewNote": "old note 1"},
            {"id": "s2", "text": "b", "reviewNeeded": True, "reviewNote": "old note 2"},
            {"id": "s3", "text": "c"},
        ])
        self.write_session("02", [
            {"id": "s1", "text": "a", "reviewNeeded": True, "reviewNote": "old note 3"},
        ])
        self.vfile = os.path.join(self.tmp, "verdicts.json")

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def write_session(self, lecture, sentences):
        path = os.path.join(self.root, COURSE, "sessions", "session_%s.json" % lecture)
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(make_session(sentences), fh, ensure_ascii=False, indent=1)

    def read_session(self, lecture):
        path = os.path.join(self.root, COURSE, "sessions", "session_%s.json" % lecture)
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)

    def read_raw(self, lecture):
        with open(os.path.join(self.root, COURSE, "sessions", "session_%s.json" % lecture),
                  encoding="utf-8") as fh:
            return fh.read()

    def write_verdicts(self, payload):
        with open(self.vfile, "w", encoding="utf-8") as fh:
            if isinstance(payload, str):
                fh.write(payload)
            else:
                json.dump(payload, fh, ensure_ascii=False)

    def run_cli(self, script, *extra):
        cmd = [sys.executable, script, "--verdicts", self.vfile,
               "--root", self.root, "--course", COURSE, *extra]
        p = subprocess.run(cmd, capture_output=True, text=True)
        return p.returncode, p.stdout, p.stderr


class TestExitCodes(FlagCloseoutBase):
    def test_bad_json_is_exit_2(self):
        self.write_verdicts("{not json")
        code, out, _ = self.run_cli(FLAG)
        self.assertEqual(code, 2, out)
        self.assertIn("aborted", out)

    def test_empty_file_is_exit_2(self):
        self.write_verdicts("")
        self.assertEqual(self.run_cli(FLAG)[0], 2)

    def test_missing_verdict_key_is_exit_2(self):
        self.write_verdicts([{"lecture": "01", "id": "s1"}])
        self.assertEqual(self.run_cli(FLAG)[0], 2)

    def test_missing_lecture_key_is_exit_2(self):
        self.write_verdicts([{"id": "s1", "verdict": "clear"}])
        self.assertEqual(self.run_cli(FLAG)[0], 2)

    def test_bad_verdict_value_is_exit_2(self):
        self.write_verdicts([{"lecture": "01", "id": "s1", "verdict": "clearx"}])
        self.assertEqual(self.run_cli(FLAG)[0], 2)

    def test_conflicting_duplicates_is_exit_2(self):
        self.write_verdicts([
            {"lecture": "01", "id": "s1", "verdict": "clear"},
            {"lecture": "01", "id": "s1", "verdict": "keep"},
        ])
        self.assertEqual(self.run_cli(FLAG)[0], 2)

    def test_missing_session_file_is_exit_2(self):
        self.write_verdicts([{"lecture": "99", "id": "s1", "verdict": "clear"}])
        code, out, _ = self.run_cli(FLAG)
        self.assertEqual(code, 2, out)

    def test_missing_id_is_exit_2(self):
        self.write_verdicts([{"lecture": "01", "id": "nope", "verdict": "clear"}])
        self.assertEqual(self.run_cli(FLAG)[0], 2)

    def test_check_mismatch_is_exit_1(self):
        self.write_verdicts([{"lecture": "01", "id": "s1", "verdict": "clear"}])
        code, out, _ = self.run_cli(FLAG, "--check")
        self.assertEqual(code, 1, out)
        self.assertIn("mismatches", out)

    def test_check_input_error_is_exit_2(self):
        self.write_verdicts("{bad")
        self.assertEqual(self.run_cli(FLAG, "--check")[0], 2)

    def test_check_pass_is_exit_0(self):
        self.write_verdicts([{"lecture": "01", "id": "s1", "verdict": "clear"}])
        self.assertEqual(self.run_cli(FLAG)[0], 0)
        self.assertEqual(self.run_cli(FLAG, "--check")[0], 0)

    def test_pending_check_mismatch_is_exit_1(self):
        self.write_verdicts([{"lecture": "01", "id": "s1", "verdict": "clear"}])
        self.assertEqual(self.run_cli(CHECK)[0], 1)

    def test_pending_check_error_is_exit_2(self):
        self.write_verdicts([{"lecture": "99", "id": "s1", "verdict": "clear"}])
        self.assertEqual(self.run_cli(CHECK)[0], 2)

    def test_pending_check_input_error_is_exit_2(self):
        self.write_verdicts("{bad")
        self.assertEqual(self.run_cli(CHECK)[0], 2)

    def test_pending_check_pass_is_exit_0(self):
        self.write_verdicts([{"lecture": "01", "id": "s1", "verdict": "clear"}])
        self.assertEqual(self.run_cli(FLAG)[0], 0)
        self.assertEqual(self.run_cli(CHECK)[0], 0)


class TestFailClosedInputs(FlagCloseoutBase):
    def test_unknown_field_is_rejected_even_with_default_clear(self):
        self.write_verdicts([{"lecture": "01", "id": "s1", "decision": "keep"}])
        code, out, _ = self.run_cli(FLAG, "--default-clear")
        self.assertEqual(code, 2, out)
        self.assertIn("unknown field", out)
        # nothing was cleared
        self.assertTrue(self.read_session("01")["paragraphs"][0]["sentences"][0]["reviewNeeded"])

    def test_why_non_string_is_exit_2(self):
        self.write_verdicts([{"lecture": "01", "id": "s1", "verdict": "clear", "why": 5}])
        self.assertEqual(self.run_cli(FLAG)[0], 2)

    def test_id_non_string_is_exit_2(self):
        self.write_verdicts([{"lecture": "01", "id": 1, "verdict": "clear"}])
        self.assertEqual(self.run_cli(FLAG)[0], 2)

    def test_absolute_ref_is_exit_2(self):
        self.write_verdicts([{"lecture": "01", "id": "s1", "verdict": "clear",
                              "ref": "/home/henry/x"}])
        code, out, _ = self.run_cli(FLAG)
        self.assertEqual(code, 2, out)
        self.assertIn("portable", out)

    def test_windows_ref_is_exit_2(self):
        self.write_verdicts([{"lecture": "01", "id": "s1", "verdict": "clear",
                              "ref": "C:\\tmp\\x"}])
        self.assertEqual(self.run_cli(FLAG)[0], 2)

    def test_default_ref_absolute_is_exit_2(self):
        self.write_verdicts([{"lecture": "01", "id": "s1", "verdict": "clear"}])
        self.assertEqual(self.run_cli(FLAG, "--ref", "~/x")[0], 2)

    def test_bad_today_is_exit_2(self):
        self.write_verdicts([{"lecture": "01", "id": "s1", "verdict": "clear"}])
        self.assertEqual(self.run_cli(FLAG, "--today", "2027/01/02")[0], 2)
        self.assertEqual(self.run_cli(FLAG, "--today", "2027-02-30")[0], 2)

    def test_lecture_path_traversal_is_exit_2(self):
        self.write_verdicts([{"lecture": "../01", "id": "s1", "verdict": "clear"}])
        self.assertEqual(self.run_cli(FLAG)[0], 2)

    def test_non_utf8_verdict_file_is_exit_2(self):
        with open(self.vfile, "wb") as fh:
            fh.write(b"\xff")
        self.assertEqual(self.run_cli(FLAG)[0], 2)
        self.assertEqual(self.run_cli(CHECK)[0], 2)
        self.assertEqual(self.run_cli(FLAG, "--check")[0], 2)

    def test_pending_check_accepts_ref(self):
        self.write_verdicts([{"lecture": "01", "id": "s1", "verdict": "clear"}])
        self.assertEqual(self.run_cli(FLAG, "--ref", "sweep:a")[0], 0)
        self.assertEqual(self.run_cli(CHECK, "--ref", "sweep:a")[0], 0)
        self.assertEqual(self.run_cli(CHECK)[0], 1)


class TestApplySemantics(FlagCloseoutBase):
    def test_apply_clear_and_keep_then_idempotent(self):
        self.write_verdicts([
            {"lecture": "01", "id": "s1", "verdict": "clear", "why": "共識清旗"},
            {"lecture": "01", "id": "s2", "verdict": "keep"},
            {"lecture": "02", "id": "s1", "verdict": "fixed"},
        ])
        code, out, _ = self.run_cli(FLAG, "--today", "2027-01-02")
        self.assertEqual(code, 0, out)
        rep = json.loads(out)
        self.assertEqual(rep["changed_sentences"], 3)
        s1 = self.read_session("01")["paragraphs"][0]["sentences"][0]
        self.assertFalse(s1["reviewNeeded"])
        self.assertEqual(s1["reviewDecision"], "cleared")
        self.assertEqual(s1["reviewDecidedAt"], "2027-01-02")
        self.assertIn("old note 1", s1["reviewNoteHistory"])
        s2 = self.read_session("01")["paragraphs"][0]["sentences"][1]
        self.assertTrue(s2["reviewNeeded"])
        self.assertEqual(s2["reviewDecision"], "keep_pending")
        # second run is a no-op
        before = self.read_raw("01")
        code, out, _ = self.run_cli(FLAG, "--today", "2027-01-03")
        self.assertEqual(code, 0, out)
        self.assertEqual(json.loads(out)["changed_sentences"], 0)
        after = self.read_raw("01")
        self.assertEqual(before, after)
        self.assertEqual(self.run_cli(CHECK)[0], 0)

    def test_corrupt_state_keep_pending_false_flag_is_exit_2(self):
        self.write_session("01", [
            {"id": "s1", "text": "a", "reviewNeeded": False,
             "reviewDecision": "keep_pending", "reviewDecidedAt": "2027-01-01",
             "reviewDecisionRef": "x"},
        ])
        self.write_verdicts([{"lecture": "01", "id": "s1", "verdict": "clear"}])
        code, out, _ = self.run_cli(FLAG)
        self.assertEqual(code, 2, out)
        self.assertIn("corrupt state", out)

    def test_corrupt_state_cleared_true_flag_is_exit_2(self):
        self.write_session("01", [
            {"id": "s1", "text": "a", "reviewNeeded": True,
             "reviewDecision": "cleared", "reviewDecidedAt": "2027-01-01",
             "reviewDecisionRef": "x"},
        ])
        self.write_verdicts([{"lecture": "01", "id": "s1", "verdict": "keep"}])
        code, out, _ = self.run_cli(FLAG)
        self.assertEqual(code, 2, out)

    def test_keep_on_false_flag_is_exit_2(self):
        self.write_verdicts([{"lecture": "01", "id": "s3", "verdict": "keep"}])
        self.assertEqual(self.run_cli(FLAG)[0], 2)

    def test_fail_closed_writes_nothing_across_lectures(self):
        # lecture 01 valid, lecture 02 has missing id -> whole run aborts, no writes
        self.write_verdicts([
            {"lecture": "01", "id": "s1", "verdict": "clear"},
            {"lecture": "02", "id": "missing", "verdict": "clear"},
        ])
        before1 = self.read_raw("01")
        code, out, _ = self.run_cli(FLAG)
        self.assertEqual(code, 2, out)
        after1 = self.read_raw("01")
        self.assertEqual(before1, after1)

    def test_check_state_detects_ref_and_date_mismatch(self):
        self.write_verdicts([{"lecture": "01", "id": "s1", "verdict": "clear",
                              "ref": "sweep:a"}])
        self.assertEqual(self.run_cli(FLAG)[0], 0)
        # same verdict, different ref -> mismatch (exit 1)
        self.write_verdicts([{"lecture": "01", "id": "s1", "verdict": "clear",
                              "ref": "sweep:b"}])
        self.assertEqual(self.run_cli(FLAG, "--check")[0], 1)
        self.assertEqual(self.run_cli(CHECK)[0], 1)


class TestBatchWrite(FlagCloseoutBase):
    def setUp(self):
        super().setUp()
        sys.path.insert(0, os.path.join(REPO, "scripts"))
        import flag_closeout as fc
        self.fc = fc

    def test_staging_failure_replaces_nothing(self):
        p1 = os.path.join(self.tmp, "a.json")
        p2 = os.path.join(self.tmp, "no-such-dir", "b.json")
        with self.assertRaises(self.fc.InputError):
            self.fc.write_json_batch([(p1, {"x": 1}), (p2, {"x": 2})])
        self.assertFalse(os.path.exists(p1))
        self.assertFalse(os.path.exists(p1 + ".tmp"))

    def test_replace_failure_names_committed_files(self):
        p1 = os.path.join(self.tmp, "a.json")
        p2 = os.path.join(self.tmp, "b.json")
        p3 = os.path.join(self.tmp, "c.json")
        real_replace = os.replace
        calls = {"n": 0}

        def flaky(src, dst):
            calls["n"] += 1
            if calls["n"] == 2:
                raise OSError("boom")
            return real_replace(src, dst)

        os.replace = flaky
        try:
            with self.assertRaises(self.fc.InputError) as ctx:
                self.fc.write_json_batch([(p1, {"x": 1}), (p2, {"x": 2}), (p3, {"x": 3})])
        finally:
            os.replace = real_replace
        self.assertIn("committed", str(ctx.exception))
        self.assertTrue(os.path.exists(p1))
        self.assertFalse(os.path.exists(p2))
        self.assertFalse(os.path.exists(p3))
        # remaining staged .tmp files are cleaned up
        self.assertFalse(os.path.exists(p2 + ".tmp"))
        self.assertFalse(os.path.exists(p3 + ".tmp"))


class TestInvariantNodeTest(FlagCloseoutBase):
    def run_invariant(self):
        env = dict(os.environ, REVIEW_DECISION_TEST_ROOT=self.root)
        p = subprocess.run(["node", "--test", "tests/unit/reviewDecisionInvariant.test.js"],
                           cwd=REPO, env=env, capture_output=True, text=True)
        return p.returncode, p.stdout + p.stderr

    def write_course_session(self, sentences):
        d = os.path.join(self.root, "courses", "c", "sessions")
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, "session_01.json"), "w", encoding="utf-8") as fh:
            json.dump({"paragraphs": [{"sentences": sentences}]}, fh)

    def test_valid_fixture_passes(self):
        self.write_course_session([
            {"id": "a", "reviewNeeded": False, "reviewDecision": "cleared",
             "reviewDecidedAt": "2027-01-02", "reviewDecisionRef": "sweep:x"},
            {"id": "b", "reviewNeeded": True, "reviewDecision": "keep_pending",
             "reviewDecidedAt": "2027-01-02", "reviewDecisionRef": "sweep:x"},
        ])
        code, out = self.run_invariant()
        self.assertEqual(code, 0, out)

    def test_orphan_fields_fail(self):
        self.write_course_session([
            {"id": "a", "reviewNeeded": False, "reviewDecidedAt": "2027-01-02"},
        ])
        code, out = self.run_invariant()
        self.assertNotEqual(code, 0, out)

    def test_windows_path_ref_fails(self):
        self.write_course_session([
            {"id": "a", "reviewNeeded": False, "reviewDecision": "cleared",
             "reviewDecidedAt": "2027-01-02", "reviewDecisionRef": "C:\\tmp\\x"},
        ])
        code, out = self.run_invariant()
        self.assertNotEqual(code, 0, out)

    def test_cleared_with_flag_true_fails(self):
        self.write_course_session([
            {"id": "a", "reviewNeeded": True, "reviewDecision": "cleared",
             "reviewDecidedAt": "2027-01-02", "reviewDecisionRef": "sweep:x"},
        ])
        code, out = self.run_invariant()
        self.assertNotEqual(code, 0, out)


if __name__ == "__main__":
    unittest.main()
