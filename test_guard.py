import unittest
from unittest.mock import Mock
from observer_guard import Grant, Observer


class Guard(unittest.TestCase):
    def setUp(self):
        self.args = ("vault.summary", "device", "project", "private")
        self.get = Mock(return_value=dict(source="Vault", project="project"))
        self.guard = Observer(Grant(*self.args, float("inf")), lambda _: True, self.get)

    def test_denials(self):
        with self.assertLogs() as log:
            for tool in ("delete", "shell", "home.control", "unknown"):
                self.assertRaises(PermissionError, self.guard.read, tool, *self.args[1:])
            self.assertRaises(PermissionError, self.guard.read, *self.args[:2], "other", "private")
            self.guard.grant = Grant(*self.args, 0)
            self.assertRaises(PermissionError, self.guard.read, *self.args)
        self.assertNotIn("private", str(log.output))
        self.get.assert_not_called()

    def test_revoked_during_collection(self):
        self.guard.live = Mock(side_effect=[True, False])
        with self.assertLogs():
            for _ in range(2):
                self.assertRaises(PermissionError, self.guard.read, *self.args)
        self.get.assert_called_once()

    def test_isolation(self):
        with self.assertLogs():
            for data in ({"home": "private"}, {"project": "other"}, {"tools": {"sensor": "unknown"}}):
                self.get.return_value = dict(dict(source="Vault", project="project"), **data)
                self.assertRaises(PermissionError, self.guard.read, *self.args)
            for target in ("api", "auto", "codex"):
                self.assertRaises(PermissionError, self.guard.read, *self.args, destination=target)

    def test_disconnect(self):
        from observer_guard import Subscription
        row = dict(source="Vault", project="project", repository="org/repo", files=1,
                   bytes=2, partial=False, worktrees=1, captured=100,
                   tools=dict(git="available", python="unknown", node="missing"))
        self.get.side_effect = [row, ConnectionError(), dict(row, captured=101)]
        sub = Subscription(self.guard)
        self.assertEqual(sub.poll(), row)
        self.assertRaises(ConnectionError, sub.poll)
        self.assertIsNone(sub.poll())
        sub.cancel()
        with self.assertLogs():
            self.assertRaises(PermissionError, sub.poll)
        self.assertEqual(self.get.call_count, 3)
