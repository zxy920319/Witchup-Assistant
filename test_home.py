import time
import unittest
from unittest.mock import patch
import home_observer as home


class Home(unittest.TestCase):
    def test_analysis(self):
        now = int(time.time())
        data = home.summarize([(now, 10), (now-10, 70), (now-20, 15)])
        self.assertIn("无法定位", home.report(data))
        self.assertIn("不足", home.report(home.summarize([(1, 0)])))
        self.assertRaises(ValueError, home.summarize, [])

    def test_bound(self):
        with patch.object(home, "collect") as get, patch.object(home.consent, "scope", return_value={"project_scopes": {}}):
            with self.assertLogs():
                for project in ("other", home.HOME):
                    self.assertRaises(PermissionError, home.session("d").read, "home.cpu", "d", project, home.ENTITY)
            get.assert_not_called()

    def test_foreign_payload(self):
        with patch.object(home, "allowed", return_value=True), patch.object(home, "collect", return_value=dict(source="Home", project=home.HOME, files=1)):
            with self.assertLogs():
                self.assertRaises(PermissionError, home.session("d").read, "home.cpu", "d", home.HOME, home.ENTITY)
