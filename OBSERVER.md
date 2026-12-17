# M3 只读观察工具

Windows 源码入口，独立于已安装的 M2。使用可信任的 Vault Python 环境和现有统一设备。仅在本机手动选择已授权的主仓。不要把参数入口开放给网页、模型或远程调用方。工具不会注册后台任务。

在 Assistant 仓库运行以下 PowerShell 命令。先核对 Witchup 设备和项目，变量 $device、$project 分别为统一设备与目标项目 UUID。

```powershell
$py = (Resolve-Path ../Witchup-Vault/.venv/Scripts/python.exe).Path
$env:PYTHONPATH = (Resolve-Path ../Witchup-Vault).Path
& $py -B observer.py vault $device $project $PWD.Path
# 仅在明确允许读取 Home 的 已配置 CPU 后运行
& $py -B observer.py home --allow-home-cpu $device
& $py -B verify_observer.py --allow-home-cpu $device $project $PWD.Path
& $py -B -m unittest discover
```

Vault 由调用者选定本机目录，检查 Vault 设备、实时项目权限、独立 .git 和登记的 origin。调用方需信任本机仓库及 Git 配置，远端名不能证明本地目录所有权。统计跳过点文件及链接，最多检查 50000 个条目，部分统计不代表完整磁盘占用。工作树只计数量。工具发现仅表明能定位程序。

Home 限定 Witchup Home 项目和一个 CPU 实体。依赖[本机 Home 配置](docs/configuration.md)、现有 SSH 信任及只读历史查询。过去一天最多取最近 3000 条状态，忽略无效值。峰值与中位数相差 30 个百分点仅为提示。无数据或最新采样超过 15 分钟不判断现状。

两个命令都只在本机格式化摘要，不调用模型。权限边界属于应用层，底层 SSH 和 Git 并非操作系统沙箱。每个订阅只绑定一个来源，120 秒过期。取消或撤权阻止后续轮询，已在执行的读取可能完成，结果丢弃。同一进程内保留上次投递摘要，重连后跳过相同结果。联合验证使用真实首采和模拟网络故障，不保证跨进程去重。未安装 GUI、未部署、未控制设备。

## Windows 桌面集成

在可信的构建目录中使用 Vault 的 Python 环境，执行 .\build-observer.ps1 -Vault <Vault源码目录> -Output <构建目录>。把 dist/observer.exe 放在已安装的 assistant.ts 旁。在本机 installation.json 设置 observerDevice（统一设备 UUID，与配对 ID 不同）、checkout（明确选择的项目主仓），沿用 projectId。Vault 分析窗口调用 node assistant.ts observe vault.summary 或 home.cpu。只接受固定动作，不读取模型设置。分析进程按需启动，不依赖 Hub 审核常驻进程。依赖本机 Witchup CLI、Git、Home 历史适配器与 SSH 信任。旧版可通过恢复 installation.json 切回。

## 选择分析对象

Vault 的 AI 分析页通过 home.list / vault.list 获取可选对象。家庭按设备和指标选择，只查被选指标最近一天的数字样本，列表使用最近采样时间标识可用性。项目通过 Vault 工作区索引、Codex 会话目录与手动添加的项目发现独立主仓。选定后核对 Hub 登记和授权，读取本地 Git 暂存、冲突、最近提交和上游引用差异，不遍历工作目录。未登记项目不提供分析。本机 ID 仅用于选择，不替代授权。切换对象会关闭原分析会话。
