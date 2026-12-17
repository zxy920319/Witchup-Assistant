"""Trusted per-user Home settings. Never search the checkout or request payload."""
from dataclasses import dataclass
import importlib.util
import json
from pathlib import Path
import re
from uuid import UUID

STORE = Path.home() / "AppData/Local/Witchup Assistant/home.json"


@dataclass(frozen=True)
class Settings:
    project: str
    sensor: str
    provider: Path
    hosts: tuple
    label: str
    legacy_flag: str


def load(path=STORE):
    try:
        raw = json.loads(path.read_text(encoding="utf-8-sig"))
        if raw.get("enabled") is not True:
            return None
        project = raw["projectId"]
        sensor = raw["cpuSensor"]
        provider = Path(raw["historyProviderPath"])
        if (str(UUID(project)) != project or not re.fullmatch(r"sensor\.[a-z0-9_]+", sensor)
                or not provider.is_absolute() or provider.drive.startswith("\\")
                or provider.suffix.lower() != ".py" or ".." in provider.parts):
            return None
        hosts = []
        for host in raw.get("hosts", []):
            name, prefix = host["name"], host["prefix"]
            if not name or not name.isprintable() or not re.fullmatch(r"sensor\.[a-z0-9_]+_", prefix):
                return None
            hosts.append((name, prefix))
        label = raw.get("cpuLabel", "CPU")
        flag = raw.get("legacyFlag", "")
        if not label.isprintable() or (flag != "" and not re.fullmatch(r"--allow-[a-z0-9-]+-cpu", flag)):
            return None
        return Settings(project, sensor, provider, tuple(hosts), label, flag)
    except (OSError, ValueError, TypeError, KeyError, AttributeError, RecursionError):
        return None


# Each desktop request runs in a new process. Keep a single binding throughout it.
settings = load()


def cpu_flag(arg):
    return arg == "--allow-home-cpu" or bool(settings and settings.legacy_flag and arg == settings.legacy_flag)


def history():
    if not settings:
        raise PermissionError
    spec = importlib.util.spec_from_file_location("home_history", settings.provider)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
