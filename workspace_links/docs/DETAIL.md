# 联动文件夹（dsh-workspace-links）

把「当前工作区」和本机其它目录（代码仓、设计稿、文档）连起来，**但不往左侧工作区列表里加条目**。

## 做什么

- 输入框工具栏（发送按钮左侧）有一个「关联」图标；登记过目录后，输入框上方会直接显示这些目录的标签（联动文件夹），点标签或图标打开管理面板；
- 宿主注册 `linked_workspaces` 工具（list/add/remove），并在系统提示词里列出这些目录的绝对路径——Agent 在本工作区里就知道代码、设计稿、需求文档各在哪个绝对路径；
- 目录列表存放在 `$DSH_PROFILE_DIR/workspace-links.json`，不是工作区里的文件。

## 和「真正的工作区」的区别

| | 联动文件夹 | 侧栏工作区 |
|---|---|---|
| 出现在左侧列表 | 否 | 是 |
| 有自己的会话树 | 否 | 是 |
| 会话可读到路径 | 是（提示词 + 工具） | 是 |
| 适合 | 让当前会话知道代码/设计稿在哪 | 长期独立开发该目录 |

## 典型用法

1. 打开工作区「工作管理」，点输入框工具栏的「关联」；
2. 添加 `/Users/you/Code/MyApp`（类型：代码）；
3. 输入框上方出现 `MyApp` 标签 → 继续在当前会话里说「帮我看 MyApp 的登录逻辑」，Agent 会用绝对路径去读；
4. 点标签 → 管理面板里可以移除或再添加。

## 数据

`$DSH_PROFILE_DIR/workspace-links.json`：

```json
{ "links": [ { "id": "…", "name": "V12.0.0 版本", "path": "/abs/path", "kind": "code", "note": "", "createdAt": "…" } ] }
```

## 实现

- `index.js`（host）：读写 JSON（原子写）、目录校验（绝对路径/存在/是目录，中文报错）、`linked_workspaces` 工具、系统提示段、`/plugin/workspace-links/{list,add,remove}` 路由；
- `lib/client.js`（browser）：输入框工具栏入口 + 输入框上方标签 + 管理面板（`shell.overlay`），请求走 `__DSH_TRANSPORT__.fetch` 或 `fetch`。

![输入框上方的联动标签](screenshots/composer-entry.png)