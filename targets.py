"""Resolve opaque choices again at read time. No path, command or SQL from UI."""
import hashlib
from home_config import history, settings
import json
from pathlib import Path
import subprocess
import time

from witchup_vault import consent, inventory, ops
from witchup_vault.device import canonical
from vault_observer import authorize, git
from home_observer import HOME


def token(*parts):
    return hashlib.sha256(json.dumps(parts).encode()).hexdigest()


def roots():
    index = inventory.Inventory(Path.home())
    index.workspaces()
    index.codex(Path.home()/".codex")
    for p in ops.pref("agent_projects", []):
        index.project(p, "手动", "手动添加")
    for p in index.projects:
        try:
            root = canonical(p)
            if canonical(root/".git").is_dir():
                yield root
        except (ValueError, OSError):
            continue


def projects():
    out = {}
    for root in roots():
        s = root.stat()
        key = token(str(root), s.st_dev, s.st_ino)
        out[key] = root
    return out


def project_read(device, choice):
    root = projects()[choice]
    remote = git(root, "remote", "get-url", "origin").decode().strip().removesuffix(".git")
    rows = json.loads(consent.broker("projects", "--access"))
    from local_binding import confirmed, Project
    for row in rows:
        if row["device_id"] != device or not row["use_device_flag"]:
            continue
        key = row["project_id"]
        repo = confirmed(device, consent.origin(row["origin"]), Project.select(key, root))
        if repo:
            break
        args = [Path.home()/".local/bin/witchup.exe", "--device", device, "--project", key, "overview"]
        view = subprocess.run(args, input=b"{}", capture_output=True, timeout=15)
        if view.returncode:
            continue
        repo = (json.loads(view.stdout)["context"].get("Repository") or {}).get("name")
        if repo and remote in ("https://github.com/"+repo, "git@github.com:"+repo):
            break
    else:
        raise PermissionError("unregistered")
    binding = authorize(device, key, root, local=True)
    if binding[1] != repo:
        raise PermissionError
    def read(*args):
        return git(root, *args).decode().strip()
    head = read("rev-parse","HEAD")
    branch = read("branch","--show-current")
    ahead = behind = None
    if branch and read("for-each-ref","--format=%(upstream)","refs/heads/"+branch):
        try:
            ahead, behind = map(int, read("rev-list","--left-right","--count","HEAD...@{upstream}").split())
        except subprocess.CalledProcessError:
            pass
    staged = len(git(root,"diff-index","--cached","--no-ext-diff","--no-textconv","--name-only","-z","HEAD").split(b"\0"))-1
    conflicts = len(set(x.split(b"\t")[-1] for x in git(root,"ls-files","-u","-z").split(b"\0") if x))
    if authorize(device,key,root,local=True) != binding or read("rev-parse","HEAD") != head:
        raise PermissionError
    return dict(source="Vault", project=key, target=choice, repository=repo,
                captured=int(time.time()), detached=not branch, ahead=ahead, behind=behind,
                conflicts=conflicts, staged=staged, committed=int(read("log","-1","--format=%ct")))


CATALOG = """
import json, re
def registry(name):
    with open('/config/.storage/core.'+name+'_registry') as f:
        return json.load(f)['data']['entities' if name=='entity' else 'devices']
devices={d['id']:d.get('name_by_user') or d.get('name') for d in registry('device')}
labels={'battery':'电量','temperature':'温度','humidity':'湿度','power':'功率','voltage':'电压','current':'电流','aqi':'空气质量','illuminance':'照度'}
items=[]
for r in registry('entity'):
    eid=r['entity_id']
    kind=r.get('device_class') or r.get('original_device_class')
    did=r.get('device_id')
    if not devices.get(did) or kind not in labels or r.get('disabled_by') or r.get('hidden_by') or not re.fullmatch(r'sensor[.][a-z0-9_]+',eid):
        continue
    items.append([did,devices[did],eid,labels[kind]])
import sqlite3,time
db=sqlite3.connect('file:/config/home-assistant_v2.db?mode=ro',uri=True)
host_metrics={'cpu_percent':'CPU 使用率','memory_percent':'内存使用率','disk_percent':'系统盘使用率','disk_free':'系统盘剩余','uptime':'运行时间','cpu_temperature':'CPU 温度','gpu_percent':'GPU 使用率','gpu_temperature':'GPU 温度'}
for name,prefix in hosts:
    for key,label in host_metrics.items():
        eid=prefix+key
        if db.execute('select 1 from states_meta where entity_id=?',(eid,)).fetchone():
            items=[r for r in items if r[2]!=eid]
            items.append([name,name,eid,label])
for item in items:
    row=db.execute("select last_updated_ts from states where metadata_id=(select metadata_id from states_meta where entity_id=?) and last_updated_ts>? and state not in ('unknown','unavailable') order by last_updated_ts desc limit 1",(item[2],time.time()-86400)).fetchone()
    item.append('近期' if row and time.time()-row[0]<=900 else '历史' if row else '无记录')
db.close()
print(json.dumps(items))
"""
READ = """
import json,sqlite3,time,math
db=sqlite3.connect('file:/config/home-assistant_v2.db?mode=ro',uri=True,timeout=5)
db.execute('pragma query_only=ON')
rows=db.execute('SELECT last_updated_ts,state, json_extract(shared_attrs, "$.unit_of_measurement") FROM states LEFT JOIN state_attributes USING(attributes_id) WHERE metadata_id=(SELECT metadata_id FROM states_meta WHERE entity_id=?) AND last_updated_ts>=? ORDER BY last_updated_ts DESC LIMIT 3000',(entity,time.time()-86400))
values=[]
unit=None
for ts,v,u in rows:
    try: n=float(v)
    except (ValueError,TypeError): continue
    if not math.isfinite(n): continue
    if not values: unit=u
    if unit==u: values.append((int(ts),n))
db.close()
print(json.dumps([unit,values]))
"""


def home_access(device):
    if not settings or not consent.scope(device, True, HOME)["project_scopes"].get("read"):
        raise PermissionError


def devices(device):
    home_access(device)
    rows = history().remote("hosts="+repr(settings.hosts)+"\n"+CATALOG, container=True, timeout=30)
    home_access(device)
    return {token(did,eid,kind):dict(label=name, group=token(did), entity=eid, metric=kind, availability=availability)
            for did,name,eid,kind,availability in rows}


def home_read(device, choice):
    import statistics
    item = devices(device)[choice]
    # Share a coarse type only. Keep personal device names out of the model.
    import re
    kind = "设备用途未知"
    for pattern, label in ((r"cpu|processor", "处理器"), (r"gpu", "显卡"),
                           (r"outdoor", "室外"), (r"room_temperature|indoor", "室内")):
        if re.search(r"(?:^|_)(?:" + pattern + r")(?:_|$)", item["entity"].split(".")[-1]):
            kind = label
            break
    unit, values = history().remote("entity="+repr(item["entity"])+"\n"+READ, container=True, timeout=30)
    home_access(device)
    if not values:
        raise ValueError("no_samples")
    latest = values[0]
    peak = max(values,key=lambda x:x[1])
    safe_unit = unit if unit in ("°C","°F","W","kW","%","V","A","mA","lx","µg/m³") else "单位未知"
    return dict(source="Home",project=HOME,target=choice,captured=int(time.time()),metric=item["metric"],kind=kind,
                unit=safe_unit,count=len(values),latest=latest[1],updated=latest[0],peak=peak[1],
                when=peak[0],minimum=min(v for _,v in values),median=statistics.median(v for _,v in values))


def route(action, device, choice):
    if action == "home.list":
        return {"items":[dict(id=k,**v) for k,v in devices(device).items()]}
    if action == "vault.list":
        return {"items":[dict(id=k,label=p.name) for k,p in projects().items()]}
    if action == "home.device":
        return {"data":device_read(device,choice)}
    if action == "home.sensor":
        return {"data":home_read(device,choice)}
    if action == "vault.project":
        return {"data":project_read(device,choice)}
    raise PermissionError
# Reduce each stream on Home. Neither raw history nor entity names enter the model.
DEVICE_READ = """
import sqlite3,json,time,statistics,math
db=sqlite3.connect('file:/config/home-assistant_v2.db?mode=ro',uri=True,timeout=5)
db.execute('pragma query_only=ON')
out=[]
for eid in entities:
    rows=db.execute('SELECT last_updated_ts,state,json_extract(shared_attrs,"$.unit_of_measurement") FROM states LEFT JOIN state_attributes USING(attributes_id) WHERE metadata_id=(SELECT metadata_id FROM states_meta WHERE entity_id=?) AND last_updated_ts>=? ORDER BY last_updated_ts DESC LIMIT 3000',(eid,time.time()-86400))
    values=[]
    for ts,v,u in rows:
        try: n=float(v)
        except (ValueError,TypeError): continue
        if not math.isfinite(n): continue
        if not values: unit=u
        if unit==u: values.append((int(ts),n))
    if not values:
        out.append(None)
        continue
    nums=[v for ts,v in values]
    out.append(dict(latest=nums[0],updated=values[0][0],count=len(nums),minimum=min(nums),maximum=max(nums),median=statistics.median(nums),unit=unit))
db.close()
print(json.dumps(out))
"""


def device_read(device, choice):
    items = sorted((r for r in devices(device).values() if r["group"] == choice),
                   key=lambda r:r["entity"])
    if not items:
        raise KeyError
    ids = [r["entity"] for r in items]
    rows = history().remote("entities="+repr(ids)+"\n"+DEVICE_READ,container=True,timeout=40)
    home_access(device)
    readings = []
    for item,row in zip(items,rows,strict=True):
        if row and row["unit"] not in ("°C","°F","W","kW","%","V","A","mA","lx","µg/m³","GiB","MiB","h"):
            row["unit"] = "单位未知"
        readings.append(dict(metric=item["metric"], sample=row))
    return dict(source="Home", project=HOME, target=choice, captured=int(time.time()), readings=readings)
