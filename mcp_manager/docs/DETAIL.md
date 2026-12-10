# MCP 服务面板（dsh-mcp-manager-ui）

dsh 里 MCP 的接入（`dsh-mcp-client`）是没有界面的：服务连没连上、模型到底拿到了哪些工具，
平时只能靠「模型调工具失败」来感知。这个插件补上这块可见性，并让用户**不用改配置文件就能接入新服务** ——
不自己实现 MCP 协议，所有连接、工具注册、重连退避都复用运行时已有的 `ctx.mcpManager`。

## 做什么

- **侧栏底部入口**：图标 + `已连接/总数` + 状态点（绿=全部连通，黄=有在连/重连的，红=未接入或有失败）；
- **覆盖层面板**：
  - 每个服务一行：名字、状态徽标（已连接 / 连接中 / 重连中 / 等待凭据 / 已放弃重连 / 已停用 / 已断开 / 加载失败 / 清理失败）、地址（从 profile 配置里读）、失败原因；
  - 展开看**真实注册的工具清单**（`mcp__<server>__<tool>` 前缀，取自 `ctx.tools` 的实时注册表），不是配置文件里的「应该有哪些」；
  - `探测` 对该服务做一次真实握手（`mcpManager.probe`），`重连` 重建连接（`mcpManager.restart`）；
- **在界面里增删改服务**（0.2.0 新增）：
  - `添加服务`：填服务名、选传输方式（HTTP 或本地命令 stdio），HTTP 填地址与请求头，stdio 填命令与参数；
    保存后立刻登记进 `mcpManager` 并落盘，**不需要重启**；
  - `修改` / `删除`：只对「面板添加」的条目开放；来源标为「配置文件」的条目（`cordis.patch.yml` 里的）
    会在面板里提示改为编辑配置文件，避免同一服务出现两份配置；
  - `改令牌`：行内展示该服务用到的 `${credential:XXX}`，点开可以直接替换令牌值；
    配置文件来源的条目也能换令牌 —— 只写凭据库并重连，不动配置文件；
- **令牌不进配置**：界面里填的令牌通过 `ctx.credentials.set()` 写进 `~/.dsh/.credentials.yaml` 的 `refs`，
  服务配置里只剩 `${credential:REF}`。界面上只显示 `已配置（sk-…abcd）` 这类掩码预览，回显不打明文；
- **Agent 工具 `mcp_servers`**：`list` / `probe` / `restart` / `add` / `remove` / `set_credential` / `credential_status`，
  让模型自己也能确认「某个 MCP 工具为什么不可用」，或者按用户指示把服务接进来。

## 不做什么

- **不写 profile 配置文件**。界面添加的服务存在插件自己的 `~/.dsh/mcp-manager/servers.json`
  （原子写、权限 600），不碰 `cordis.patch.yml`，也就不可能和 `dsh-mac` 外壳每次启动写入的托管段打架；
- **不把明文令牌写进任何配置文件**，也不在界面回显明文；
- 不改任何 MCP 服务端行为。

## 数据从哪来

| 界面元素 | 来源 |
| --- | --- |
| 服务列表、连接状态 | `ctx.mcpManager.list()`；**不在监管下的服务**用 `ctx.tools` 的 `mcp__<server>__` 前缀反推补齐（状态显示「已接入」） |
| 工具清单 | `ctx.tools.definitions()` 里 `mcp__` 前缀的工具，按服务名分组（真实注册表，不是配置里的「应该有哪些」） |
| 服务地址 | 读 profile 的 `cordis.patch.yml` / `cordis.yml`，以及 `package.json` 里 `link:` 依赖包自己的 `cordis.patch.yml`，按 `serverName:` / `servers.<name>:` 就近匹配 `url:` |
| 探测 / 重连 | `ctx.mcpManager.probe(name)` / `restart(name)`，**仅对 mcpManager 监管的服务可用** |
| 面板自建服务 | `~/.dsh/mcp-manager/servers.json`（`{ version, servers: { <name>: { transport, url, headers } } }`） |
| 令牌 | `ctx.credentials.describe(ref)` 只取 `configured` / `source` / `masked`；写入走 `ctx.credentials.set(ref, value)` |

## 两种「接入」形态（很重要）

1. **mcpManager 监管**：条目写在 `dsh-mcp-manager` 的 `servers:` 配置里，状态由管理器实时上报，
   可探测、可重连、有重连退避状态；
2. **dsh-mcp-client 直接提供**：像 `uniknow-mcp` 这种自带配置补丁的 bundle，工具照常注册、
   模型照常能调，但不走 `mcpManager.register()`，所以 `list()` 里没有它。
   本插件会用工具前缀把它补进面板，标成「已接入 / 不在监管下」，探测与重连对它不可用
   （要动它只能改配置后重启服务）。

## HTTP 接口（面板用的内部路由）

| 路径 | 方法 | 说明 |
| --- | --- | --- |
| `/plugin/mcp-manager/list` | GET | 服务清单（含 `source` / `editable` / `headers` 模板）、`storeFile` |
| `/plugin/mcp-manager/save` | POST | 新增或修改面板自建服务；`tokenOnly: true` 时只换令牌并重连 |
| `/plugin/mcp-manager/delete` | POST | 删除面板自建服务 |
| `/plugin/mcp-manager/token-info?ref=NAME` | GET | 凭据状态（`configured` / `source` / `masked`） |
| `/plugin/mcp-manager/token` | POST | 写 / 删（`value: ''`）一个凭据 |
| `/plugin/mcp-manager/probe` / `restart` | POST | 探测 / 重连 |

## 装了 MCP 却看不到服务？

1. 面板里没有条目：说明 `dsh-mcp-client` 的配置条目没进层栈 —— 检查 profile 的
   `package.json`（`dsh.profile.bundles` / `dependencies`）与配置补丁是否真的被应用；
2. 有条目但状态是「等待凭据」：`${credential:XXX}` 引用的凭据没配，或凭据文件没被读到；
3. 状态「已连接」但工具清单是空的：服务端 `tools/list` 返回空，或工具名不含
   `mcp__<server>__` 前缀（前缀由 mcp-client 按 `serverName` 生成）。

## 安装

作为普通 bundle 装：

```bash
dsh plugin add /absolute/path/to/mcp_manager
# 或在设置 → 插件里选这个目录安装
```

浏览器半边由 `package.json` 的 `dsh.client` 自动发现，装完刷新页面即可看到侧栏入口。
宿主半边改动需要「重启服务」。
