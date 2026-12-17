"""One fixed read-only Home sensor. No command, SQL or entity input from callers."""
from home_config import history, settings
import statistics
import time
from datetime import datetime, timezone

from witchup_vault import consent
from observer_guard import Grant, Observer

HOME = settings.project if settings else None
ENTITY = settings.sensor if settings else None
QUERY = '''
import sqlite3, json, time, math
db=sqlite3.connect("file:/config/home-assistant_v2.db?mode=ro", uri=True, timeout=5)
db.execute("pragma query_only=ON")
rows=db.execute("""SELECT last_updated_ts,state FROM states
WHERE metadata_id=(SELECT metadata_id FROM states_meta WHERE entity_id=?)
AND last_updated_ts>=? ORDER BY last_updated_ts DESC LIMIT 3000""",(entity, time.time()-86400))
values=[]
for ts,v in rows:
    try:
        n=float(v)
    except (ValueError,TypeError):
        continue
    if 0<=n<=100:
        values.append((int(ts),n))
db.close()
print(json.dumps(values))'''


def allowed(grant):
    if not settings or (grant.project, grant.tool, grant.resource) != (HOME, "home.cpu", ENTITY):
        return False
    return consent.scope(grant.device, True, HOME)["project_scopes"].get("read") is True


def collect(device, project, entity):
    if not settings or (project, entity) != (HOME, ENTITY):
        raise PermissionError
    rows = history().remote("entity=" + repr(entity) + "\n" + QUERY, container=True, timeout=30)
    return summarize(rows)


def summarize(rows):
    if not rows:
        raise ValueError("no data")
    latest = rows[0]
    peak = max(rows, key=lambda x:x[1])
    return dict(source="Home", project=HOME, captured=int(time.time()), count=len(rows),
                latest=latest[1], updated=latest[0], peak=peak[1], when=peak[0],
                median=statistics.median(v for _, v in rows))


def session(device):
    g = Grant("home.cpu", device, HOME, ENTITY, time.monotonic()+120)
    return Observer(g, allowed, collect)


def report(data):
    def utc(t):
        return datetime.fromtimestamp(t, timezone.utc).isoformat()
    title = f"Home · {settings.label if settings else 'CPU'} · {ENTITY} · 采集 {utc(data['captured'])}"
    if data["count"] < 3 or not 0 <= time.time()-data["updated"] <= 900:
        return title+" · 数据不足或已过期，无法判断当前状态。"
    peak, median = data["peak"], data["median"]
    evidence = (f"过去24小时最近 {data['count']} 次有效记录，最新 {utc(data['updated'])} "
                f"{data['latest']}%，中位数 {median}%，峰值 {utc(data['when'])} {peak}%。")
    note = ("峰值高于中位数至少 30 个百分点，可能有集中计算负载。仅凭 CPU 无法定位进程或判定故障。"
            if peak-median >= 30 else "未达到相对峰值提示条件，不能据此排除故障。")
    return "\n".join((title, evidence, note))
