# dsh-workspace-links（工作区拓展）

把当前工作区和本机其它目录（代码仓、设计稿、文档）连起来，让「版本管理」和「写代码」在同一个 DSH 里联动——但不会往左侧工作区列表加条目。

- 输入框工具栏「关联」→ 登记目录 → 输入框上方出现联动标签；
- Agent 侧有 `linked_workspaces` 工具，系统提示词里会列出这些目录的绝对路径；
- 关联列表存在 `$DSH_PROFILE_DIR/workspace-links.json`，不是工作区文件。

安装：在 DSH 里让 Agent 用 `plugin_manager install_bundle` 指向本目录（或 `dsh plugin add <path>`）。

细节见 [docs/DETAIL.md](docs/DETAIL.md)。