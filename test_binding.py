import unittest
from unittest.mock import patch, Mock
import targets
import local_binding


class Binding(unittest.TestCase):
    def test_device_isolation(self):
        with patch.object(targets, "devices", return_value={
                "1":dict(group="a",entity="sensor.first",metric="A"),
                "2":dict(group="b",entity="sensor.other",metric="B"),
                "3":dict(group="a",entity="sensor.second",metric="C")}), patch.object(
                targets, "history") as history, patch.object(targets, "home_access"):
            history.return_value.remote.return_value = [None, None]
            rows = targets.device_read("d","a")["readings"]
            self.assertEqual([r["metric"] for r in rows], ["A","C"])
            self.assertNotIn("sensor.other",history.return_value.remote.call_args.args[0])

    def test_reject_changed_mapping(self):
        p = Mock(root="root", key="project")
        with patch.object(local_binding,"STORE"), patch.object(local_binding.win32crypt,"CryptUnprotectData",
                return_value=(None,b'{"directory":"root","project":"project"}')), patch.object(
                local_binding,"identity",return_value=dict(remote="other")):
            self.assertRaises(PermissionError,local_binding.confirmed,"d","o",p)
