# 工作区拓展（dsh-workspace-links）

把「当前工作区」和本机其它目录（代码仓、设计稿、文档）连起来。

## 做什么

- 输入框工具栏（发送按钮左侧）新增「关联」按钮，打开面板登记本地目录；
- 「加入侧栏」会把该目录注册成 DSH 的真实工作区（`workspaceRegistry.create`），
  GUI 通过 `workspace/follow` 流自动显示在左侧工作区列表里；
- 宿主注册 `linked_workspaces` 工具（list/add/remove），并在系统提示词里列出已登记目录，
  这样 Agent 在本工作区里就知道代码、设计稿、需求文档分别在哪个绝对路径。

## 界面

![输入框工具栏的「关联」入口](screenshots/composer-entry.png)

![关联工作区面板](screenshots/workspace-links-panel.png)

## 典型用法

1. 打开工作区「工作管理」，点输入框工具栏的「关联」；
2. 添加 `/Users/you/Code/MyApp`（类型：代码），点「加入侧栏」；
3. 侧栏出现该目录 → 点它 → 新建会话，开始改代码；
4. 回到「工作管理」工作区，需求/设计稿仍在原处，用绝对路径引用即可。

## 数据

- 关联列表存在 `$DSH_PROFILE_DIR/workspace-links.json`（不是工作区文件，不会被整理/扫描）。
- 只接受存在的绝对目录路径；重复登记同一路径会返回已有条目。
- 移除关联只影响列表，不删除目录，也不删除已经加入侧栏的工作区。

## 接口

- `GET /plugin/workspace-links/list`
- `POST /plugin/workspace-links/add` `{name?,path,kind?,note?}`
- `POST /plugin/workspace-links/remove` `{id}`
- `POST /plugin/workspace-links/open` `{id}` → 创建/复用工作区

## 限制

- 需要在有 `webServer` 与 `workspaceRegistry` 的 profile 上运行（desktop/web）；
- headless profile 没有 webServer 时该插件不会激活；
- 目前用文本路径输入，目录选择器后续可接入 `directoryPicker`。
