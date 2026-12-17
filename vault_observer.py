"""Observer adapter. Only invoked locally with the owner's explicit checkout."""
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import time
from types import SimpleNamespace

from witchup_vault import consent, read_scope
from witchup_vault.device import Project, canonical
from witchup_vault.projects import GIT


def authorize(device, key, root, *, local=False):
    device, key = consent.uid(device), consent.uid(key)
    if (device, True) not in consent.candidates():
        raise PermissionError
    access = json.loads(consent.broker("projects", "--access"))
    row, = [r for r in access if r["device_id"] == device and r["project_id"] == key
            and r["use_device_flag"] is True]
    origin = consent.origin(row["origin"])
    consent.restore(origin, device, True)
    grant = consent.scope(device, True, key)
    if not grant["project_scopes"].get("read"):
        raise PermissionError
    result = subprocess.run(
        [Path.home()/".local/bin/witchup.exe", "--device", device, "--project", key, "overview"],
        input=b"{}", capture_output=True, timeout=20, check=True)
    view = json.loads(result.stdout)
    if view["device_id"] != device or view["context"]["ID"] != key:
        raise PermissionError
    project = Project.select(key, Path(root))
    read_scope.describe(SimpleNamespace(id=device, origin=origin), project, root, None)
    repo = (view["context"].get("Repository") or {}).get("name")
    if local:
        from local_binding import confirmed
        repo = confirmed(device, origin, project) or repo
    if not repo:
        raise PermissionError("unregistered")
    return project, repo, origin


def git(root, *args):
    env = {k: v for k,v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_OPTIONAL_LOCKS="0", GIT_TERMINAL_PROMPT="0", GIT_NO_LAZY_FETCH="1")
    return subprocess.run([GIT, "--no-pager", "-c", "core.fsmonitor=false", *args],
                          cwd=root, env=env, stdin=subprocess.DEVNULL, capture_output=True,
                          timeout=10, check=True).stdout


def count(root, limit=50000):
    pending = [root]
    files = size = seen = 0
    partial = False
    while pending and seen < limit:
        folder = pending.pop()
        try:
            with os.scandir(canonical(folder)) as entries:
                for entry in entries:
                    seen += 1
                    if seen >= limit:
                        return files, size, True
                    if entry.name.startswith("."):
                        continue
                    info = entry.stat(follow_symlinks=False)
                    if info.st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
                        partial = True
                    elif stat.S_ISDIR(info.st_mode):
                        pending.append(Path(entry.path))
                    elif stat.S_ISREG(info.st_mode):
                        files += 1
                        size += info.st_size
        except (ValueError, OSError):
            partial = True
    return files, size, partial


def snapshot(device, key, directory):
    binding = authorize(device, key, directory)
    project, repo, origin = binding
    root = project.root
    remote = git(root, "remote", "get-url", "origin").decode().strip().removesuffix(".git")
    if remote not in ("https://github.com/"+repo, "git@github.com:"+repo):
        raise PermissionError
    trees = git(root, "worktree", "list", "--porcelain", "-z")
    files, size, partial = count(root)
    tools = {}
    for tool in ("git", "node", "python"):
        try:
            tools[tool] = "available" if shutil.which(tool) else "missing"
        except OSError:
            tools[tool] = "unknown"
    if authorize(device, key, directory) != binding:
        raise PermissionError
    return dict(source="Vault", project=key, captured=int(time.time()), repository=repo,
                worktrees=sum(line.startswith(b"worktree ") for line in trees.split(b"\0")),
                files=files, bytes=size, partial=partial, tools=tools)


if __name__ == "__main__":
    import sys
    try:
        print(json.dumps(snapshot(*sys.argv[1:])))
    except Exception:
        sys.exit("Vault: unavailable or unauthorized")
