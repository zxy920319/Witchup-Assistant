"""Private, one-shot bridge from the installed Assistant to the Observer tools."""
import json
import sys
import logging
from observer import vault_session, report
from home_observer import session, report as home_report
from observer_guard import Subscription


def observe(request):
    device = request["device"]
    if request["action"] in ("vault.list", "home.device", "home.list", "home.sensor", "vault.project"):
        from targets import route
        return route(request["action"], device, request.get("target"))
    if request["action"] == "vault.summary":
        worker = vault_session(device, request["project"], request["checkout"])
        render = report
    elif request["action"] == "home.cpu":
        worker = session(device)
        render = home_report
    else:
        raise PermissionError
    sub = Subscription(worker)
    try:
        data = sub.poll()
        return dict(data=data, report=render(data))
    finally:
        sub.cancel()


if __name__ == "__main__":
    logging.disable(logging.CRITICAL)
    try:
        print(json.dumps(observe(json.loads(sys.stdin.buffer.read(8192)))))
    except Exception as exc:
        import subprocess
        reason = "denied"
        if isinstance(exc, KeyError):
            reason = "selection_changed"
        elif isinstance(exc, subprocess.CalledProcessError) and "git.exe" in str(exc.cmd[0]).lower():
            reason = "git_failed"
        elif str(exc) in ("binding_changed", "unregistered", "no_samples"):
            reason = str(exc)
        print(json.dumps({"error":reason}))
