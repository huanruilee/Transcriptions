#!/usr/bin/env python3
"""Tests for scripts/transcript_review_ledger.py (stdlib unittest, no deps).

Run: python3 tests/test_transcript_review_ledger.py
"""

from __future__ import annotations

import importlib.util
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(ROOT, "scripts", "transcript_review_ledger.py")


def load_module():
    spec = importlib.util.spec_from_file_location("transcript_review_ledger", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


class LedgerTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mod = load_module()

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.ledger = os.path.join(self.tmp.name, "ledgers", "session_04.json")
        self.repo = self._init_repo()

    def _init_repo(self):
        repo = os.path.join(self.tmp.name, "repo")
        os.makedirs(repo)
        env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@e",
                   GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@e")
        self.env = env

        def run(*args):
            subprocess.run(["git", "-C", repo, *args], check=True, env=env,
                           capture_output=True, text=True)

        run("init", "-q")
        with open(os.path.join(repo, "a.txt"), "w", encoding="utf-8") as fh:
            fh.write("one\n")
        run("add", "a.txt")
        run("commit", "-qm", "base")
        return repo

    def _commit(self, text):
        path = os.path.join(self.repo, "a.txt")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(text + "\n")
        env = self.env
        subprocess.run(["git", "-C", self.repo, "commit", "-qam", text], check=True, env=env,
                       capture_output=True, text=True)
        return subprocess.run(["git", "-C", self.repo, "rev-parse", "HEAD"], check=True,
                              capture_output=True, text=True).stdout.strip()

    def run_cli(self, *args):
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            code = self.mod.main(list(args))
        return code, out.getvalue(), err.getvalue()

    def init_ledger(self):
        code, out, err = self.run_cli(
            "init", "--ledger", self.ledger, "--session", "session_04",
            "--course", "courses/demo", "--repo", self.repo,
        )
        self.assertEqual(code, 0, err)
        return json.loads(out)

    def load(self):
        with open(self.ledger, "r", encoding="utf-8") as fh:
            return json.load(fh)

    # ------------------------------------------------------------------ #

    def test_init_records_baseline(self):
        payload = self.init_ledger()
        self.assertEqual(len(payload["baseline_sha"]), 40)
        data = self.load()
        self.assertEqual(data["schema"], "transcript-review-ledger/v1")
        self.assertEqual(data["findings"], [])

    def test_init_refuses_overwrite_without_force(self):
        self.init_ledger()
        code, _, err = self.run_cli(
            "init", "--ledger", self.ledger, "--session", "s", "--course", "c",
        )
        self.assertEqual(code, 1)
        self.assertIn("already exists", err)

    def test_gate_blocks_without_frozen_round(self):
        self.init_ledger()
        code, out, _ = self.run_cli("gate", "--ledger", self.ledger)
        self.assertEqual(code, 2)
        report = json.loads(out)
        self.assertEqual(report["verdict"], "BLOCKED")
        self.assertEqual(report["blockers"][0]["code"], "no_frozen_round")

    def test_freeze_gate_verify_lifecycle(self):
        self.init_ledger()
        self.run_cli("add", "--ledger", self.ledger, "--id", "L04-F001",
                     "--summary", "negation comma", "--severity", "mustfix")
        self.run_cli("add", "--ledger", self.ledger, "--id", "L04-F002",
                     "--summary", "cosmetic", "--severity", "nit")
        code, out, err = self.run_cli("freeze", "--ledger", self.ledger, "--repo", self.repo)
        self.assertEqual(code, 0, err)
        frozen = json.loads(out)
        self.assertEqual(frozen["frozen_ids"], ["L04-F001"], "only mustfix enters the acceptance set")

        # delta records the reviewed head
        head = self._commit("two")
        code, out, err = self.run_cli("delta", "--ledger", self.ledger, "--repo", self.repo)
        self.assertEqual(code, 0, err)
        delta = json.loads(out)
        self.assertEqual(delta["to"], head)
        self.assertIn("a.txt", delta["stat"])

        code, out, _ = self.run_cli("gate", "--ledger", self.ledger)
        self.assertEqual(code, 2)
        report = json.loads(out)
        self.assertEqual(report["blockers"][0]["code"], "frozen_unresolved")
        self.assertEqual(report["blockers"][0]["id"], "L04-F001")
        # the nit is recorded as a warning, not a blocker
        self.assertTrue(any(w["id"] == "L04-F002" for w in report["warnings"]))

        code, _, err = self.run_cli("verify", "--ledger", self.ledger, "--id", "L04-F001",
                                    "--evidence", "reviews/evidence/x.json")
        self.assertEqual(code, 0, err)
        code, out, _ = self.run_cli("gate", "--ledger", self.ledger)
        self.assertEqual(code, 0, out)
        self.assertEqual(json.loads(out)["verdict"], "PASS")
        self.assertEqual(self.load()["rounds"][-1]["verdict"], "PASS")

    def test_rejected_blocks_unless_allowed(self):
        self.init_ledger()
        self.run_cli("add", "--ledger", self.ledger, "--id", "L04-F001", "--summary", "x")
        self.run_cli("freeze", "--ledger", self.ledger, "--repo", self.repo)
        self._commit("two")
        self.run_cli("delta", "--ledger", self.ledger, "--repo", self.repo)
        self.run_cli("reject", "--ledger", self.ledger, "--id", "L04-F001",
                     "--reason", "quote exists in source para 3")

        code, out, _ = self.run_cli("gate", "--ledger", self.ledger)
        self.assertEqual(code, 2, "rejected mustfix still blocks by default")
        self.assertEqual(json.loads(out)["blockers"][0]["status"], "rejected")

        code, out, _ = self.run_cli("gate", "--ledger", self.ledger, "--allow-rejected")
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(out)["verdict"], "PASS")

    def test_second_freeze_requires_closed_pending_round(self):
        self.init_ledger()
        self.run_cli("add", "--ledger", self.ledger, "--id", "L04-F001", "--summary", "x")
        self.run_cli("freeze", "--ledger", self.ledger, "--repo", self.repo)
        code, _, err = self.run_cli("freeze", "--ledger", self.ledger, "--repo", self.repo)
        self.assertEqual(code, 1)
        self.assertIn("still pending", err)

    def test_next_round_uses_previous_reviewed_sha_as_delta_base(self):
        self.init_ledger()
        self.run_cli("add", "--ledger", self.ledger, "--id", "L04-F001", "--summary", "x")
        self.run_cli("freeze", "--ledger", self.ledger, "--repo", self.repo)
        first_head = self._commit("two")
        self.run_cli("delta", "--ledger", self.ledger, "--repo", self.repo)
        self.run_cli("verify", "--ledger", self.ledger, "--id", "L04-F001")
        self.run_cli("gate", "--ledger", self.ledger)

        self.run_cli("add", "--ledger", self.ledger, "--id", "L04-F002", "--summary", "y")
        self.run_cli("freeze", "--ledger", self.ledger, "--repo", self.repo)
        second_head = self._commit("three")
        code, out, err = self.run_cli("delta", "--ledger", self.ledger, "--repo", self.repo)
        self.assertEqual(code, 0, err)
        delta = json.loads(out)
        self.assertEqual(delta["from"], first_head)
        self.assertEqual(delta["to"], second_head)

    def test_freeze_empty_requires_flag(self):
        self.init_ledger()
        code, _, err = self.run_cli("freeze", "--ledger", self.ledger, "--repo", self.repo)
        self.assertEqual(code, 1)
        self.assertIn("no open mustfix", err)
        code, out, err = self.run_cli("freeze", "--ledger", self.ledger, "--repo", self.repo,
                                      "--allow-empty")
        self.assertEqual(code, 0, err)
        self.assertEqual(json.loads(out)["frozen_ids"], [])

    def test_duplicate_id_rejected(self):
        self.init_ledger()
        self.run_cli("add", "--ledger", self.ledger, "--id", "L04-F001", "--summary", "x")
        code, _, err = self.run_cli("add", "--ledger", self.ledger, "--id", "L04-F001",
                                    "--summary", "y")
        self.assertEqual(code, 1)
        self.assertIn("already exists", err)

    def test_bad_schema_is_rejected(self):
        os.makedirs(os.path.dirname(self.ledger), exist_ok=True)
        with open(self.ledger, "w", encoding="utf-8") as fh:
            json.dump({"schema": "other/v9", "findings": [], "rounds": []}, fh)
        code, _, err = self.run_cli("status", "--ledger", self.ledger)
        self.assertEqual(code, 1)
        self.assertIn("unexpected schema", err)

    def test_receipt_written(self):
        self.init_ledger()
        self.run_cli("add", "--ledger", self.ledger, "--id", "L04-F001", "--summary", "x")
        self.run_cli("freeze", "--ledger", self.ledger, "--repo", self.repo)
        self._commit("two")
        self.run_cli("delta", "--ledger", self.ledger, "--repo", self.repo)
        receipt = os.path.join(self.tmp.name, "out", "gate.json")
        code, _, _ = self.run_cli("gate", "--ledger", self.ledger, "--receipt", receipt)
        self.assertEqual(code, 2)
        with open(receipt, "r", encoding="utf-8") as fh:
            report = json.load(fh)
        self.assertEqual(report["session"], "session_04")
        self.assertEqual(report["verdict"], "BLOCKED")

    # ---- human severity + sync-pending ---------------------------------- #

    def _session_file(self, segs):
        path = os.path.join(self.tmp.name, "session_04.json")
        paragraphs = [{"id": "p-1", "sentences": segs}]
        with open(path, "w", encoding="utf-8") as fh:
            json.dump({"sessionId": "session_04", "paragraphs": paragraphs}, fh, ensure_ascii=False)
        return path

    def _passing_round(self):
        self.init_ledger()
        self.run_cli("add", "--ledger", self.ledger, "--id", "L04-F001", "--summary", "x")
        self.run_cli("freeze", "--ledger", self.ledger, "--repo", self.repo)
        self._commit("two")
        self.run_cli("delta", "--ledger", self.ledger, "--repo", self.repo)
        self.run_cli("verify", "--ledger", self.ledger, "--id", "L04-F001")

    def test_sync_pending_is_idempotent_and_keyed_by_sentence(self):
        self.init_ledger()
        session = self._session_file(
            [
                {"id": "seg-0002", "text": "南無本師釋迦牟尼佛。", "start": 1.0, "end": 4.0,
                 "reviewNeeded": True},
                {"id": "seg-0003", "text": "沒有標記。", "start": 4.0, "end": 6.0},
            ]
        )
        code, out, err = self.run_cli("sync-pending", "--ledger", self.ledger,
                                      "--session-file", session)
        self.assertEqual(code, 0, err)
        first = json.loads(out)
        self.assertEqual(first["flagged"], 1)
        self.assertEqual(first["added"], ["S04-seg-0002"])

        code, out, _ = self.run_cli("sync-pending", "--ledger", self.ledger,
                                    "--session-file", session)
        second = json.loads(out)
        self.assertEqual(second["added"], [])
        self.assertEqual(second["kept"], 1)
        self.assertEqual(len(self.load()["findings"]), 1)
        self.assertEqual(self.load()["findings"][0]["severity"], "human")

    def test_human_findings_do_not_block_review_gate(self):
        self._passing_round()
        session = self._session_file(
            [{"id": "seg-0009", "text": "待核句。", "start": 9.0, "end": 11.0, "reviewNeeded": True}]
        )
        self.run_cli("sync-pending", "--ledger", self.ledger, "--session-file", session)

        code, out, _ = self.run_cli("gate", "--ledger", self.ledger)
        self.assertEqual(code, 0)
        report = json.loads(out)
        self.assertEqual(report["verdict"], "PASS")
        self.assertEqual(len(report["pending_human"]), 1)

    def test_require_human_blocks_publication(self):
        self._passing_round()
        session = self._session_file(
            [{"id": "seg-0009", "text": "待核句。", "start": 9.0, "end": 11.0, "reviewNeeded": True}]
        )
        self.run_cli("sync-pending", "--ledger", self.ledger, "--session-file", session)

        code, out, _ = self.run_cli("gate", "--ledger", self.ledger, "--require-human")
        self.assertEqual(code, 2)
        report = json.loads(out)
        self.assertEqual(report["blockers"][0]["code"], "human_pending")
        self.assertEqual(report["human_policy"], "block")

        self.run_cli("verify", "--ledger", self.ledger, "--id", "S04-seg-0009",
                     "--evidence", "listened 9.0-11.0s")
        code, out, _ = self.run_cli("gate", "--ledger", self.ledger, "--require-human")
        self.assertEqual(code, 0, out)

    # -- publication policy: disclose, don't demand a signature ---------- #

    def _session_with_notice(self, notice, review_needed=True):
        path = os.path.join(self.tmp.name, "session_04.json")
        segs = [{"id": "seg-0009", "text": "待核句。", "start": 9.0, "end": 11.0}]
        if review_needed:
            segs[0]["reviewNeeded"] = True
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(
                {
                    "sessionId": "session_04",
                    "qualityReview": {"readerNotice": notice},
                    "paragraphs": [{"id": "p-1", "sentences": segs}],
                },
                fh,
                ensure_ascii=False,
            )
        return path

    def test_disclosure_allows_publication_with_open_human_items(self):
        self._passing_round()
        session = self._session_with_notice("本講屬待閱校版，未經人工逐句聽核。")
        self.run_cli("sync-pending", "--ledger", self.ledger, "--session-file", session)

        code, out, _ = self.run_cli(
            "gate", "--ledger", self.ledger, "--session-file", session
        )
        self.assertEqual(code, 0, out)
        report = json.loads(out)
        self.assertEqual(report["verdict"], "PASS")
        self.assertEqual(report["human_policy"], "disclose")
        self.assertTrue(report["disclosure"]["disclosure_present"])
        self.assertEqual(report["disclosure"]["review_needed_sentences"], 1)
        self.assertEqual(len(report["pending_human"]), 1)

    def test_missing_disclosure_blocks_publication(self):
        self._passing_round()
        session = self._session_with_notice("本講已完全校對，可安心閱讀。")
        self.run_cli("sync-pending", "--ledger", self.ledger, "--session-file", session)

        code, out, _ = self.run_cli(
            "gate", "--ledger", self.ledger, "--session-file", session
        )
        self.assertEqual(code, 2)
        report = json.loads(out)
        self.assertFalse(report["disclosure"]["disclosure_present"])
        self.assertEqual(report["blockers"][0]["code"], "disclosure_missing")

    def test_disclose_policy_warns_when_disclosure_unchecked(self):
        self._passing_round()
        session = self._session_with_notice("待閱校版：未經人工聽核。")
        self.run_cli("sync-pending", "--ledger", self.ledger, "--session-file", session)

        code, out, _ = self.run_cli("gate", "--ledger", self.ledger)
        self.assertEqual(code, 0)
        report = json.loads(out)
        self.assertEqual(report["warnings"][0]["code"], "disclosure_unchecked")

    def test_block_policy_ignores_disclosure(self):
        self._passing_round()
        session = self._session_with_notice("待閱校版：未經人工聽核。")
        self.run_cli("sync-pending", "--ledger", self.ledger, "--session-file", session)

        code, out, _ = self.run_cli(
            "gate", "--ledger", self.ledger, "--session-file", session,
            "--human-policy", "block",
        )
        self.assertEqual(code, 2)
        report = json.loads(out)
        self.assertEqual(report["blockers"][0]["code"], "human_pending")


if __name__ == "__main__":
    unittest.main(verbosity=2)
