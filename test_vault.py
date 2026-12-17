import unittest
from unittest.mock import patch
from pathlib import Path
from types import SimpleNamespace
import vault_observer as v


class Bounds(unittest.TestCase):
    def test_denied(self):
        with patch.object(v, "authorize", side_effect=PermissionError), patch.object(v, "git") as git:
            self.assertRaises(PermissionError, v.snapshot, "d", "p", ".")
            git.assert_not_called()

    def test_mismatch(self):
        binding = (SimpleNamespace(root=Path.cwd()), "other", "o")
        with (
            patch.object(v, "authorize", return_value=binding),
            patch.object(v, "git", return_value=b"https://github.com/example/project.git"),
            patch.object(v, "count") as count,
        ):
            self.assertRaises(PermissionError, v.snapshot, "d", "p", ".")
            count.assert_not_called()

    def test_bound(self):
        self.assertTrue(v.count(Path.cwd(), 1)[2])

    def test_link(self):
        with patch.object(v, "canonical", side_effect=ValueError):
            self.assertEqual(v.count(Path.cwd()), (0, 0, True))
