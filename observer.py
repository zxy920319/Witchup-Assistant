"""Local-only Assistant observer. No provider calls."""
from datetime import datetime, timezone
import sys
import time

from vault_observer import snapshot, authorize
from observer_guard import Grant, Observer


def vault_session(device, project, root):
    grant = Grant("vault.summary", device, project, root, time.monotonic()+120)
    binding = authorize(device, project, root)
    return Observer(grant, lambda g: authorize(g.device, g.project, g.resource) == binding, snapshot)


def report(s):
    stamp = s["captured"]
    if s["source"] != "Vault" or not 0 <= time.time()-stamp <= 60:
        return "快照过期或来源无效，请重新授权读取。"
    at = datetime.fromtimestamp(stamp, timezone.utc).isoformat()
    warning = "统计不完整" if s["partial"] else "统计完成"
    tools = ", ".join(f"{name}={s['tools'][name]}" for name in ("git", "node", "python"))
    return (f"Vault · {at} · {s['repository']}\n"
            f"Git 工作树 {s['worktrees']} · {tools}\n"
            f"{warning}（排除点文件和链接） · {s['files']} 个文件 · {s['bytes']} 字节")


def main():
    if len(sys.argv) == 4 and sys.argv[1] == "home":
        import home_observer as home
        from home_config import cpu_flag
        if not cpu_flag(sys.argv[2]):
            sys.exit("observer.py home --allow-home-cpu DEVICE")
        try:
            device = sys.argv[3]
            print(home.report(home.session(device).read("home.cpu", device, home.HOME, home.ENTITY)))
        except Exception:
            sys.exit("Home 未授权、不可达或无有效观测，无法分析。")
        return
    if len(sys.argv) != 5 or sys.argv[1] != "vault":
        sys.exit("observer.py vault DEVICE PROJECT CHECKOUT")
    try:
        session = vault_session(*sys.argv[2:])
        print(report(session.read("vault.summary", *sys.argv[2:])))
    except Exception:
        sys.exit("无法核验授权或读取项目，未生成报告。")


if __name__ == "__main__":
    main()
