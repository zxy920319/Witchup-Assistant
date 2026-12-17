# 本机配置与迁移

Windows 桌面安装见 [README](../README.md)，开发任务见 [开发配置](m4.md)。项目绑定、Assistant 配对和家庭观察各自独立。仅运行 Node 测试时使用 Node 24.12+ 执行 `node --test *.test.ts`，无需配置家庭设备。Vault 观察仍依赖 Vault Python 环境和授权。

## Witchup 项目绑定

在已授权的主仓中将 `.witchup/project.example.yaml` 复制为 `.witchup/project.yaml`，填写登记的项目 UUID，核对 slug、Hub 来源和设备授权。已有本地文件请保留。旧版本的这个文件曾纳入版本控制，其他工作副本更新前请先在仓库外备份，更新后恢复。切回旧分支前也要备份，Git 可能覆盖被忽略的文件。

## 可选家庭观察

未启用时无须创建文件。启用前确认自己有家庭项目读取权，并已安装可信的本机 Python 适配器。将 [home.example.json](../home.example.json) 复制到用户主目录下的 `AppData/Local/Witchup Assistant/home.json`。不要覆盖已有配置。只在本机编辑。

| 字段 | 填写方法 |
| --- | --- |
| enabled | 其余字段确认后设为 true。设为 false 可停用 Home |
| projectId | 已授权的家庭项目 UUID，小写带连字符，与开发项目分别管理 |
| historyProviderPath | 本机可信 .py 文件的绝对路径。不可使用网络共享、下载目录或受外部贡献者控制的文件 |
| cpuSensor | 固定 CPU 百分比实体，例如 sensor.example_cpu_percent |
| cpuLabel | 可选，本机报告标题，默认 CPU |
| hosts | 可选，额外主机名称和实体前缀列表。空数组保留 Home Assistant 注册表发现 |
| legacyFlag | 可选，迁移旧 CPU 命令时保留原确认参数。新部署直接使用 --allow-home-cpu |

例如前缀 `sensor.example_` 加上 `cpu_percent` 对应示例 CPU 实体。还支持 memory_percent、disk_percent、disk_free、uptime、cpu_temperature、gpu_percent、gpu_temperature。仅列出数据库中存在的扩展指标。保持名称和实体不变可保留原有选择标识。

适配器是受信任的可执行代码，需实现 `remote(code, container=True, timeout=秒数)`，在既有 Home Assistant 环境运行内置只读脚本并返回解码后的 JSON。脚本依赖 /config 下的设备、实体注册表和 SQLite 历史库。仓库不附带私人连接实现或 SSH 凭据。禁止把适配器直接开放给远程调用者。

配置按观察进程加载。缺失、禁用或校验失败时，Home 请求拒绝，Vault 可单独使用。更改后重新发起观察，长运行的源码进程需重启。旧版打包程序沿用旧设置，部署新版时按 [观察工具说明](../OBSERVER.md) 重新构建，保留旧程序以便回退。
