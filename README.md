<img src="assets/witchup-assistant.svg" alt="Witchup Assistant" height="76">

# Witchup Assistant

Windows 本地助手，支持只读设备观察、项目分析、任务审核和独立的 Codex 开发会话。采用 [MIT 许可证](LICENSE)。

## 从源码开始

在 Windows x64 安装 Node.js 24.12 或更高版本后，运行 `npm test`。默认测试无需家庭设备或 Hub 账号，部分集成测试需要单独启用。

这是源码发布。开发会话需要另行提供匹配的 Orca 运行时及 Codex 登录。任务派发需要 Witchup Hub。桌面观察需要 Witchup Vault，家庭功能还需要本机历史数据适配器。仓库不包含这些服务、个人配置或凭据。

[本机配置与可选家庭观察](docs/configuration.md) · [安全与隐私](SECURITY.md)

Witchup Assistant 的开发会话功能基于 [Orca](https://github.com/stablyai/orca) 的独立运行时（orcad）构建。Assistant 负责任务编排、工作区隔离和权限管理，通过 orcad 启动和管理 Codex 会话。当前集成的 [Orca 版本](https://github.com/stablyai/orca/tree/7523a3ae6ff26000df92fc29059144ed09398de0) 采用 [MIT 许可证](https://github.com/stablyai/orca/blob/7523a3ae6ff26000df92fc29059144ed09398de0/LICENSE)，Copyright (c) 2026 Lovecast Inc.

## M4 开发任务

配置开发模式后，在 Hub 中选择已配对的设备和 Codex，派发开发任务。任务等待领取时可取消。

在运行 Assistant 的终端按 `Ctrl+C`，或运行 `node assistant.ts disconnect` 停止本机 Assistant。停止后，请核对相关进程是否已退出，并在 Hub 中核对任务状态。

详见 [M4 开发任务指引](docs/m4.md)。

## Windows 本地验证

在 Windows x64 上使用 Node 24.12+ 直接运行 TypeScript。安装源为与清单匹配的 standalone 目录（包含 orcad、runtimes）。仓库仅保存该构建的 SHA-256 清单，不附带上游程序。其他构建需单独验证来源和清单。

```powershell
$env:WITCHUP_ASSISTANT_HOME = "$env:LOCALAPPDATA\Witchup Assistant"
node assistant.ts install 'C:\Tools\Orca\standalone'
node assistant.ts doctor
npm test
```

默认使用用户目录下的 .witchup-assistant。使用自己的专属目录。安装前检查文件、链接与哈希，在同一目录暂存并复核后激活。重复安装保留数据。doctor 返回 JSON，available 表示包和 Node 可用，服务在线状态另查。发生校验错误时返回非零退出码。

## 运行服务

仅在本人私有数据目录使用。启动时可显式设置 WITCHUP_CODEX 为可信 codex.exe 绝对路径。服务使用独立 profile 和 CODEX_HOME，不复制日用登录或工具配置。agent installed 报告候选项，不能证明模型已登录。服务只监听回环，禁用自动配对。

```powershell
$env:WITCHUP_CODEX = (Get-Command codex.exe).Source
node assistant.ts start
node assistant.ts status
node assistant.ts stop
```

stop 会终止本实例服务进程，不代表其外部 Agent 一定退出。身份无法确认时拒绝停止。测试独立安装时设置 ASSISTANT_TEST_PACKAGE=1 和 ASSISTANT_TEST_HOME 为专用已安装目录，再运行 npm test。测试会中断该测试实例。

## 真实 Chat

本阶段每个私有安装仅管理一个专属 workspace，暂不接受其他路径。只在可信测试环境运行，不要在命令参数中输入凭据。先按上节设置 WITCHUP_ASSISTANT_HOME 和 WITCHUP_CODEX。用专用 PowerShell 窗口完成独立登录。

```powershell
node assistant.ts start
$env:CODEX_HOME = Join-Path $env:WITCHUP_ASSISTANT_HOME 'profile\.codex'
codex login
$work = Join-Path $env:WITCHUP_ASSISTANT_HOME workspace
$r = node assistant.ts chat request-01 $work codex 'No tools. Reply OK' | ConvertFrom-Json
node assistant.ts inspect $r.id
node assistant.ts read $r.id
node assistant.ts send $r.id 'Reply ACK'
node assistant.ts read $r.id
node assistant.ts end $r.id
```

同一请求重试必须保留请求键和全部参数。inspect 读取本地记录，read 查询上游。accepted 只说明已接收，done 仅表示一轮结束。end 会关闭专属服务并检查已观察到的 Codex 子进程。stop 不释放执行记录。重启后按原 ID 查询。回执不明时保留目录占用，需人工核对，不自动重新派发。专属工作目录的限制仅控制启动位置，不提供操作系统级文件沙箱。

## Terminal

使用 terminal 替代 chat，参数相同。read 读取屏幕，send 拒绝终端，不将消息注入 PTY。end 只关闭本次终端，确认终端消失和 Codex 退出后释放目录。中断后重试同一 end。实例变化或身份无法核对会保留占用。运行真实终端测试时单独设置 ASSISTANT_TEST_TERMINAL=1 和 ASSISTANT_TERMINAL_HOME，指向独立且已登录的测试安装，运行 node --test terminal.test.ts。

## Hub 只读审核

在已安装的 Windows 目录放置 Assistant.ps1 和 installation.json，设置 app（app-加版本短哈希）、node、codex、codexHome、origin（Hub HTTPS 来源）、projectId（项目 UUID）。使用 Assistant.ps1 -Pair，在 Hub 核对两边的短码后确认。一个安装绑定一个项目，设备密钥用当前 Windows 用户的 DPAPI 加密保存。运行 Assistant.ps1 启动，使用 -Stop 下线。租约断开 30 秒失效。

Vault 顶部 Assistant 可选择模型，保存后停止再启动。默认 Codex 使用独立登录，每次审核开启临时只读会话并向 OpenAI 发送选定 Ticket 标题、描述、范围与验收条件。不会附带项目指令或 Spec。也可以选 OpenAI 兼容接口（例如 http://localhost:8080/v1，需支持 GET /models、POST /chat/completions）或 Ollama 原生接口。服务由用户启动，程序不会下载模型或自动切换提供方。就绪表示登录或模型列表检查通过，不保证推理成功。

命令行使用 WITCHUP_ASSISTANT_HOME 指向安装目录。node assistant.ts settings 查看脱敏设置。models 和 configure 通过标准输入接收 JSON，例如 {"provider":"openai","base":"http://localhost:8080/v1","model":"实际模型 ID"}。可选 secret 以 DPAPI 密文保存在 providers.json，绑定到协议及地址。改地址或切换提供方需重新填写，clear 为 true 时清除旧密钥。不要把密钥放在命令行或地址中。输入上限 24000 字节，失败保留待核对记录，不自动重跑。
