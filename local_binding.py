"""Only explicit, machine-bound Observer mappings for locally verified checkouts."""
import json
from pathlib import Path
import win32crypt
from witchup_vault.device import Project
from vault_observer import git

STORE = Path.home() / "AppData/Local/Witchup Assistant/observer-binding.dpapi"


def identity(device, origin, project):
    return dict(device=device, origin=origin, project=project.key,
                directory=str(project.root), identity=[list(row) for row in project.identity],
                remote=git(project.root,"remote","get-url","origin").decode().strip())


def confirmed(device, origin, project):
    if not STORE.exists():
        return None
    data = json.loads(win32crypt.CryptUnprotectData(STORE.read_bytes(),None,None,None,1)[1])
    if data["directory"] != str(project.root) or data["project"] != project.key:
        return None
    if data != identity(device, origin, project):
        raise PermissionError("binding_changed")
    return data["remote"].removeprefix("git@github.com:").removesuffix(".git")
