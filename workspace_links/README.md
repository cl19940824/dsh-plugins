# dsh-workspace-links（联动文件夹）

把当前工作区和本机其它目录（代码仓、设计稿、文档）连起来，让「版本管理」和「写代码」在同一个 DSH 里联动。

它**不会**往左侧工作区列表里加任何条目：登记过的目录只以标签形式出现在输入框上方，
Agent 侧则能读到绝对路径，需要时直接去对应目录里读写。

## 功能

- **输入框上方标签**：工具栏点「关联」→ 登记目录 → 输入框上方出现「V12.0.0 版本」这样的标签，点标签打开管理面板；
- **Agent 侧工具** `linked_workspaces`：`list` / `add` / `remove`，Agent 可以直接增删；
- **系统提示词**：每轮对话自动附上「联动文件夹」清单（名称 / 类型 / 绝对路径），Agent 知道去哪找代码和设计稿；
- **数据不落在工作区里**：存在 `$DSH_PROFILE_DIR/workspace-links.json`，不算工作区文件，也不会被提交。

## 安装（在另一台电脑上）

> 前提：目标电脑已装 DSH，并且版本能与本插件兼容（本仓库按 DSH 0.2.x 的 bundle 机制写成）。

### 方式 A：下载 zip（推荐给非开发者）

1. 把 `dsh-workspace-links-0.1.0.zip` 解压，得到一个 `dsh-workspace-links/` 目录（放哪都行，建议 `~/Plugins/`）；
2. 在 DSH 里新开一个会话，对 Agent 说：

   > 帮我安装本机插件：`/把你解压的路径/dsh-workspace-links`

   Agent 会用 `plugin_manager install_bundle` 指向该目录（等价于 `dsh plugin add link:/路径/dsh-workspace-links`）；
3. **重启 DSH**（bundle 插件第一次加入后必须重启一次，否则宿主进程解析不到新包）；
4. 打开「设置 → 插件」，确认 `dsh-workspace-links` 为 active；输入框工具栏出现「关联」按钮即成功。

### 方式 B：从本仓库安装

```bash
git clone https://github.com/cl19940824/dsh-plugins.git
cd dsh-plugins
python3 tools/sync-plugins.py          # 同步本仓库全部插件
# 或只装这一个：
dsh plugin add link:"$PWD/workspace_links"
```

同样需要**重启一次** DSH。

### 方式 C：交给 Agent 装（最省事）

把本目录压在某个工作区里，直接对新会话说「安装 workspace_links 这个插件」，
Agent 会读 `package.json`、跑 `plugin_manager install_bundle`、按返回的 nextStep 提示你重启。

## 使用

1. 输入框工具栏点「关联」；
2. 填显示名（如 `V12.0.0 版本`）、绝对路径（如 `/Users/you/项目/V12.0.0`）、类型（代码 / 设计稿 / 文档 / 数据 / 其它）；
3. 保存后，输入框上方出现标签；Agent 会自动获得这份清单；
4. 点标签可改名、换路径、移除。

## 文件位置

| 内容 | 路径 |
| --- | --- |
| 联动清单 | `$DSH_PROFILE_DIR/workspace-links.json`（默认 `~/.dsh/profiles/desktop/workspace-links.json`） |
| 宿主插件 | `index.js` |
| 浏览器插件 | `lib/client.js` |
| 界面文案 | `locale/zh.json`、`locale/en.json` |

## 卸载

设置 → 插件 → 找到 `dsh-workspace-links` 关闭或卸载；或 `dsh plugin remove dsh-workspace-links`。清单文件可手动删除。

## 细节

实现说明见 [docs/DETAIL.md](docs/DETAIL.md)，截图见 [docs/screenshots](docs/screenshots)。