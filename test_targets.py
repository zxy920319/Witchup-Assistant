import unittest
from unittest.mock import patch
import targets


class Selection(unittest.TestCase):
    def test_denied(self):
        for action in ("delete", "home.control", "shell"):
            with self.assertRaises(PermissionError):
                targets.route(action,"d","x")

    def test_unknown(self):
        with patch.object(targets,"projects",return_value={}), patch.object(targets,"git") as git:
            with self.assertRaises(KeyError):
                targets.project_read("d","../")
            git.assert_not_called()
        with patch.object(targets,"devices",return_value={}), patch.object(targets,"history") as history:
            with self.assertRaises(KeyError):
                targets.home_read("d","sensor.other")
            history.assert_not_called()

    def test_metric_scope(self):
        self.assertNotEqual(targets.token("a","temperature"),targets.token("b","temperature"))
        self.assertNotEqual(targets.token("a","temperature"),targets.token("a","humidity"))
