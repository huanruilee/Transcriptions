import io
import sys
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import onepass_proofread as op


class _FakeResp:
    def __init__(self, body: str, status: int = 200):
        self._body = body.encode("utf-8")
        self.status = status

    def read(self):
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class TestOnepassRetry(unittest.TestCase):
    def test_retries_on_503_then_succeeds(self):
        calls = []
        sleeps = []

        def fake_urlopen(req, timeout=600):
            calls.append(1)
            if len(calls) <= 2:
                raise urllib.error.HTTPError(req.full_url, 503, "Service Unavailable", {}, io.BytesIO(b"busy"))
            return _FakeResp("{\"ok\": true}", 200)

        req = urllib.request.Request("http://127.0.0.1:18770/v1/chat/completions", data=b"{}", method="POST")
        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            body, status, retries = op._urlopen_with_retry(req, max_attempts=4, base_backoff_s=1.0, sleep_fn=sleeps.append)
        self.assertEqual(status, 200)
        self.assertEqual(retries, 2)
        self.assertEqual(sleeps, [1.0, 2.0])
        self.assertIn("ok", body)

    def test_429_respects_retry_after(self):
        sleeps = []
        calls = [0]

        def fake_urlopen(req, timeout=600):
            calls[0] += 1
            if calls[0] == 1:
                raise urllib.error.HTTPError(req.full_url, 429, "Too Many", {"Retry-After": "7"}, io.BytesIO(b"rl"))
            return _FakeResp("ok", 200)

        req = urllib.request.Request("http://127.0.0.1:18770/v1/chat/completions", data=b"{}", method="POST")
        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            _, status, retries = op._urlopen_with_retry(req, max_attempts=3, base_backoff_s=5.0, sleep_fn=sleeps.append)
        self.assertEqual(status, 200)
        self.assertEqual(retries, 1)
        self.assertEqual(sleeps, [7.0])

    def test_non_retryable_400_fails_immediately(self):
        sleeps = []

        def fake_urlopen(req, timeout=600):
            raise urllib.error.HTTPError(req.full_url, 400, "Bad Request", {}, io.BytesIO(b"bad"))

        req = urllib.request.Request("http://127.0.0.1:18770/v1/chat/completions", data=b"{}", method="POST")
        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            with self.assertRaises(RuntimeError) as ctx:
                op._urlopen_with_retry(req, max_attempts=4, base_backoff_s=1.0, sleep_fn=sleeps.append)
        self.assertIn("HTTP 400", str(ctx.exception))
        self.assertEqual(sleeps, [])

    def test_exhausted_503_raises_runtime_error(self):
        sleeps = []

        def fake_urlopen(req, timeout=600):
            raise urllib.error.HTTPError(req.full_url, 503, "Unavailable", {}, io.BytesIO(b"down"))

        req = urllib.request.Request("http://127.0.0.1:18770/v1/chat/completions", data=b"{}", method="POST")
        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            with self.assertRaises(RuntimeError) as ctx:
                op._urlopen_with_retry(req, max_attempts=3, base_backoff_s=1.0, sleep_fn=sleeps.append)
        self.assertIn("HTTP 503", str(ctx.exception))
        self.assertEqual(sleeps, [1.0, 2.0])


    def test_429_honors_retry_after_longer_than_60s(self):
        sleeps = []
        calls = [0]

        def fake_urlopen(req, timeout=600):
            calls[0] += 1
            if calls[0] == 1:
                raise urllib.error.HTTPError(req.full_url, 429, "Too Many", {"Retry-After": "180"}, io.BytesIO(b"cooldown"))
            return _FakeResp("ok", 200)

        req = urllib.request.Request("http://127.0.0.1:18770/v1/chat/completions", data=b"{}", method="POST")
        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            _, status, retries = op._urlopen_with_retry(req, max_attempts=3, base_backoff_s=5.0, sleep_fn=sleeps.append)
        self.assertEqual(status, 200)
        self.assertEqual(retries, 1)
        self.assertEqual(sleeps, [180.0])

if __name__ == "__main__":
    unittest.main(verbosity=2)
