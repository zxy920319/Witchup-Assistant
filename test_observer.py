import unittest
import time
from observer import report


class Report(unittest.TestCase):
    def test_expired(self):
        self.assertIn("过期", report(dict(source="Vault", captured=0)))

    def test_partial(self):
        data = dict(source="Vault", captured=time.time(), repository="fixture", worktrees=1,
                    files=1, bytes=2, partial=True, path="PRIVATE",
                    tools=dict(git="available", python="missing", node="unknown"))
        text = report(data)
        self.assertNotIn("PRIVATE", text)
        self.assertIn("不完整", text)
        self.assertIn("unknown", text)
