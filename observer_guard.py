"""One local grant per explicitly selected tool and resource."""
from dataclasses import dataclass
import logging
import re
import time

TOOLS = {"vault.summary": "Vault", "home.cpu": "Home"}


@dataclass(frozen=True)
class Grant:
    tool: str
    device: str
    project: str
    resource: str
    expires: float


class Observer:
    def __init__(self, grant, live, collect):
        self.grant = grant
        self.live = live
        self.collect = collect
        self.closed = False

    def stop(self):
        self.closed = True

    def check(self, tool, device, project, resource):
        g = self.grant
        if self.closed or not time.monotonic() < g.expires:
            self.deny("inactive")
        if tool not in TOOLS or (tool, device, project, resource) != (
                g.tool, g.device, g.project, g.resource):
            self.deny("scope")
        try:
            ok = self.live(g)
        except Exception:
            ok = False
        if not ok or self.closed or time.monotonic() >= g.expires:
            self.stop()
            self.deny("revoked")

    def deny(self, reason):
        logging.warning("observer %s denied %s", TOOLS.get(self.grant.tool, "unknown"), reason)
        raise PermissionError(reason)

    def read(self, tool, device, project, resource, *, destination="local"):
        if destination != "local":
            self.deny("destination")
        self.check(tool, device, project, resource)
        result = self.collect(device, project, resource)
        self.check(tool, device, project, resource)
        if result.get("source") != TOOLS[tool] or result.get("project") != project:
            self.deny("source")
        if tool == "vault.summary" and not valid_vault(result):
            self.deny("schema")
        if tool == "home.cpu" and not valid_home(result):
            self.deny("schema")
        logging.info("observer %s allowed", TOOLS[tool])
        return result


def valid_vault(data):
    fields = {"source", "project", "repository", "tools", "worktrees", "captured", "files", "bytes", "partial"}
    return (set(data) == fields
            and re.fullmatch(r"[\w.-]+/[\w.-]+", data["repository"])
            and type(data["partial"]) is bool
            and all(type(data[k]) is int and data[k] >= 0 for k in ("worktrees", "captured", "files", "bytes"))
            and set(data["tools"]) == {"git", "node", "python"}
            and all(v in ("available", "unknown", "missing") for v in data["tools"].values()))


class Subscription:
    """Sequential polling. Keep the same subscription across transport retries."""
    def __init__(self, observer):
        self.observer = observer
        self.last = None

    def poll(self):
        g = self.observer.grant
        result = self.observer.read(g.tool, g.device, g.project, g.resource)
        signature = {k: v for k,v in result.items() if k != "captured"}
        if signature != self.last:
            self.last = signature
            return result
        return None

    def cancel(self):
        self.observer.stop()
        self.last = None


def valid_home(data):
    return (set(data) == {"source","project","captured","count","updated","latest","peak","when","median"}
            and all(type(data[k]) is int and data[k] > 0 for k in ("captured","count","updated","when"))
            and all(type(data[k]) in (int,float) and 0 <= data[k] <= 100 for k in ("latest","peak","median")))
