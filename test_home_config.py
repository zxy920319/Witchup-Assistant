import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import home_config as config
import home_observer as home
import targets
from desktop_observer import observe


class HomeConfig(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "home.json"
        self.raw = json.loads(Path(__file__).with_name("home.example.json").read_text())
        self.raw.update(enabled=True, projectId="12345678-1234-1234-1234-123456789012",
                        historyProviderPath=str(self.path.with_suffix(".py")))

    def load(self, **changes):
        self.path.write_text(json.dumps(self.raw | changes), encoding="utf-8-sig")
        return config.load(self.path)

    def test_invalid_or_missing(self):
        self.assertIsNone(config.load(self.path))
        self.path.write_text("{")
        self.assertIsNone(config.load(self.path))
        for changes in (dict(enabled=False), dict(enabled="true"), dict(projectId="bad"),
                        dict(cpuSensor="sensor.x'"), dict(historyProviderPath="local.py"),
                        dict(hosts=[{"name":"test", "prefix":"sensor.bad;"}])):
            self.assertIsNone(self.load(**changes))

    def test_disabled_home_does_not_disable_vault(self):
        with patch.object(home, "settings", None), patch.object(targets, "settings", None), \
                patch.object(targets, "history") as adapter, patch.object(home, "history") as cpu, \
                patch.object(targets, "projects", return_value={}), self.assertLogs():
            for action in ("home.cpu", "home.list"):
                self.assertRaises(PermissionError, observe, dict(device="d", action=action))
            self.assertEqual(observe(dict(device="d", action="vault.list")), {"items":[]})
            adapter.assert_not_called()
            cpu.assert_not_called()

    def test_configured_cpu_and_revocation(self):
        cfg = self.load(legacyFlag="--allow-old-cpu")
        self.assertEqual(cfg.hosts, (("Example", "sensor.example_"),))
        with patch.object(config, "settings", cfg), patch.object(home, "settings", cfg), \
                patch.object(home, "HOME", cfg.project), patch.object(home, "ENTITY", cfg.sensor), \
                patch.object(home, "history") as adapter, patch.object(home.consent, "scope") as scope:
            self.assertTrue(config.cpu_flag("--allow-old-cpu"))
            self.assertTrue(config.cpu_flag("--allow-home-cpu"))
            self.assertFalse(config.cpu_flag("--other"))
            scope.side_effect = [{"project_scopes":{"read":True}}, {"project_scopes":{"read":False}}]
            adapter.return_value.remote.return_value = [(1, 50)]
            with self.assertLogs():
                self.assertRaises(PermissionError, home.session("d").read,
                                  "home.cpu", "d", cfg.project, cfg.sensor)
            script = adapter.return_value.remote.call_args.args[0]
            self.assertIn("entity_id=?", script)
            self.assertEqual(script.count(cfg.sensor), 1)
