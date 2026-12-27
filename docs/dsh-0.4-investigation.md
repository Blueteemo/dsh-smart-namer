# DSH 0.4.0-rc.1 变化与 dsh-smart-namer 发版评估

日期：2026-12-27。运行环境：macOS Desktop，profile `desktop`。本机 `Runtime.getVersion` 与 `@deepseek-ai/dsh/package.json` 均为 **0.4.0-rc.1**；上一版插件开发时的实测版本是 0.2.1-rc.5。

## 结论

1. **需要更新。** 1.1.0 能加载，但 DSH 0.4 移除了 `Workspace.path`；1.1.0 仍在读它，导致工作区命名的路径/文件夹名/代号、会话命名的所属项目/代号全部为空。1.2.0 已修复。
2. **辅助模型是实质性新能力，值得适配。** 1.1.0 自建的模型选择（`dsh-smart-namer.models.json`）完全不读 DSH 的新辅助模型设置。1.2.0 已接入官方 `auxiliaryModel` 服务：0.4 上默认跟随共享辅助模型，同时保留插件里按入口覆盖的选择器。
3. **官方内置没有取代这个插件。** 0.4 的自动标题（首次提示，另有一个默认关闭的“随每条提示刷新”官方 bundle）是无人值守的单标题生成；没有官方的“多候选 + 人工点选”、工作区智能命名、`/rename` 或 `rename_target`。插件独有的项目/代号、多轮采样上下文仍是差异点。
4. **建议版本 1.2.0，保留 0.2.1 / 0.3 回退。** 2026-12-27 查询 npm 时，`@deepseek-ai/dsh` 的 `latest` 仍是 0.3.0-rc.5，`next` 才是已装桌面使用的 0.4.0-rc.1。若直接要求 `^0.4.0-rc.1`，按 `latest` 安装 DSH 的用户会被拒绝；因此 1.2.0 在 0.4 走新 API，在旧版走旧路径，并声明三段 `engines.dsh`。

## 官方内置到底多了什么

以 npm 上的 0.2.1-rc.5 两个 bundle 源码与本机 0.4.0-rc.1 对照：

| 组合 | 0.2.1-rc.5 行数 | 0.4.0-rc.1 行数 | 新增行 | 移除行 |
|---|---:|---:|---:|---:|
| `@deepseek-ai/dsh-base` | 96 | 109 | 17 | 4 |
| `@deepseek-ai/dsh-web-app` | 91 | 123 | 40 | 8 |

合计组件行从 187 到 232，净增 45；这 57 条新增包括重新挂载的基础组件，不等同于 57 个新插件。安装内共有 383 个 `@deepseek-ai/dsh-*` 包，其中 27 个以 package bundle 出现。

0.4 的 `@deepseek-ai/dsh-official-bundles` 明确维护：

- **18 个随安装附带、默认关闭的可选 bundle**：timeline、session-search、终端、徽章、随每条提示刷新标题、语音输入、朗读、CoT 翻译、自动授权审查、inspector、liveshare、自定义插件索引、worktree、forge、session-auto-resume、连接器 UI、exec-host 等。
- **2 个按需安装的官方子代理**：`dsh-subagent-codex`、`dsh-subagent-claude-code`。
- **7 个按需安装的官方连接器**：飞书、企微、钉钉、腾讯会议、Notion、腾讯文档、Linear。
- 已退役：旧 schedule、agent-team-profile、ralph、personalized-recommendations、deepseek-chat-import 五个 bundle 名（对应能力有的已改由基础组合直接挂载）。

新增的 base 行包括辅助模型 5 行（服务 + 4 个任务槽）、`session-data-persisted`、`session-search-sqlite`、`working-directory-context`、`agent-preset-registry`、`cli-account`、`session-environment`、`upstream-skills`、`agent-team` / `tool-agent-team`、原生/PTC 工具注册表等。web 新增大量 UI 组件：context menu、dockkit、session-status、model/connector account、message quotes、action cards、插件推荐、input-trigger、client-commands、ui-session-panel 等。

本机 desktop profile 实际启用了一大批可选官方 bundle（如 timeline、终端、语音、自动审查、forge/worktree、session-auto-resume、office preview 等）。它们与智能命名没有直接冲突，主要是 UI 变得拥挤，以及事件/审批路径可能来自官方自动能力。

## 与智能命名可能重叠的官方能力

- **会话标题**：`dsh-session-title` 一直在 base；0.4 的内置首提示 provider 与可选的全提示 provider 都通过 `ctx.sessionTitle` 注册。新提示会自动产生一个标题；用户手动改名会写 `source: user` 并钉住标题，之后自动更新不会再覆盖。
- **未发现官方冲突入口**：工具表里没有官方的 `rename_target` 或 rename 工具；官方斜杠命令中没有 `/rename`。官方 `rename` 存在于 Session / Workspace / Terminal 的控制器的 RPC 方法里，本插件正是调用它们。
- **智能命名仍补的空白**：每次给候选并让用户选；同时理解项目/代号与多轮主题；支持工作区命名；带偏好的 `/rename`；Agent 侧的裸改名工具。

## 新辅助模型系统

源码依据：安装内 `@deepseek-ai/dsh-auxiliary-model` 的 `README.zh.md`、`src/index.ts`、`src/slot.ts`、`src/types.ts`；`@deepseek-ai/dsh-base/cordis.patch.yml`；`docs/user/guide/providers.zh.md`、`docs/upgrade-guide/v0.4.0-alpha.1/auxiliary-models/guide.zh.md`。

- **服务**：`ctx.auxiliaryModel`，由 base 的 `auxiliary-model` 行提供。公开实例方法：`list()`、`previewAutomatic(catalog)`、`registerPreference(task, read)`；公开静态工厂 `AuxiliaryModel.bindSlot(ctx, { id, label, defaultModel, defaultEffort }, page?)` 返回带 `resolve(primary, signal)` 的 slot。
- **共享设置**：base 的 `auxiliary-model` 配置 `model` 默认 `automatic`，`reasoningEffort?`，有序 `candidates` 默认 `deepseek-account/deepseek-flash` → `deepseek-official/deepseek-flash`。自动模式查候选目录，取第一个可用；耗尽后回退调用方的 primary；目录查询失败或请求/推理错误会停止本次辅助调用。
- **四项内置任务**：`session-title`、`timeline-report`、`translation`、`auto-review`。每项由 `auxiliary-model-<task>` 行（`name: '@deepseek-ai/dsh-auxiliary-model/slot'`）保存偏好：`model` 可为 `auxiliary`、`primary` 或 `{ provider, model }`；另有该任务的 `reasoningEffort`。未指定模型时用任务声明默认；未指定等级时 `lowest` 用模型最低等级，`inherit`（仅自动审查/时间线的辅助模型来源）继承共享等级。本机 desktop profile 对 translation / timeline-report / auto-review 有显式 `minimax-cn` 覆盖；共享辅助模型未覆盖，走 `automatic`。
- **调用契约**：`slot.resolve(primary, signal)` 返回 `{ route, requestedEffort?, configure }`；把 `route` 和 `configure` 交给 `ctx.llm.prepareCall({ ...route, maxTokens, ... }, signal, configure)`，再用 `call.stream({ ...call.config, messages, ... })`。官方会话标题实现即此模式。`configure` 会用该模型真实支持等级校验/选择推理等级，包含目录解析时限。
- **第三方接入**：官方 README 推荐第三方 bundle 增加自己的 `auxiliary-model-<id>` 偏好行，第三参数用 `'bundle'`；隐藏/独立加载插件可用 `'builtin'`，或自己用 `registerPreference(task, read)` 提供偏好并用自有 UI 编辑。两种方式都通过 `bindSlot` 声明任务。

### 1.2.0 的选择

- 用实时服务对象的构造器调用 `AuxiliaryModel.bindSlot(ctx, task, 'builtin')`，不静态 import 官方包，因此不增加运行时依赖，也不依赖应用安装路径。
- 声明两个独立任务，保持 1.1.0 的按入口模型选择能力：
  - `smart-namer-session`，标签「智能重命名 · 会话」 / “Smart rename · session”；
  - `smart-namer-workspace`，标签「智能重命名 · 工作区」 / “Smart rename · workspace”。
- 两个任务默认 `model: 'auxiliary'`、`defaultEffort: 'lowest'`。会话的 primary 回退是日志里最近一次实际请求的模型；工作区的 primary 回退是 profile 默认模型。
- 通过 `registerPreference` 把插件原有 `models.json` 映射进官方 slot：`auxiliary` → 共享辅助模型；`follow` / `default` → `primary`（route 由上面的会话/工作区规则产生）；`provider/model` → 固定路线。插件 Configure 的两个下拉新增「使用 DSH 辅助模型（推荐）」；无旧配置文件的 0.4 用户默认选它，已有配置保持原选择。
- 备选方案“在 cordis.patch.yml 添加官方槽行并使用官方设置页控件”在隔离 CLI Web 0.4 里暴露了两个问题：行模块需要 `@deepseek-ai/dsh-auxiliary-model`（以及其 peer `dsh-llm`、`cordis`、`dsh-error`）在 profile 中可解析，否则 `failed to import`；把依赖打进插件又会产生与 base 已解析的官方副本重复的启动 warning。因此最终采用零依赖的 `bindSlot + registerPreference`，把选择留在已有 Configure UI。

## 0.4 对现有代码的破坏点

### 1. 工作区存储 v3 / `Workspace.path` 移除（必修）

`workspace.json` 现为 `version: 3`，工作区记录是 `title`、`defaultEnvironmentId`、`sessionIds`；目录在 `environments` 表。`Workspace.path` 与 `status()` 已移除。1.1.0 的 `readWorkspaceMaterial` 用 `folderName(workspace.path)`、`readablePath(workspace.path)`；会话素材也用 `owner.path` 取所属项目与代号。0.4 上这些都会退化成空字符串（工作区目录、文件夹名、代号为空）。插件不会崩，但最重要的项目识别素材没了。

已改：`workspaceDirectory(ctx, workspace)` 优先 `ctx.workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)`，旧版回退 `workspace.path`；会话所属工作区用 `resolveBySession(sessionId)`（旧版回退遍历 `list()`）。v3 真实存储 + 真实模型调用已验证。

### 2. 工作区重名（行为变化，无回归）

0.4 的 `workspace.rename` 接受与其他工作区同名，旧 `workspace/name-conflict` 消失。插件直接调用该服务，不需要改；README 已更新，不再宣称唯一名称校验。

### 3. 会话菜单槽位的“Legacy”标记（还能用，属未来风险）

0.4 官方会话操作改走新的 `ctx.contextMenus`；`sidebar.workspaces.session.menu.item` 仍存在，当前契约明确写着 “Legacy external Session menu rows … rendered together before the built-in Archive action”。本机实测本插件在这条槽位注册后仍 active；隔离 Web 0.4 上「更多 → 智能重命名工作区」、下拉切换、候选刷新均正常。`sidebar.panellist.actions`、`plugins.row.config`、`shell.overlay` 也仍兼容。建议下个迭代评估迁移到 `ctx.contextMenus`，但本次未动，避免额外行为变化。

### 4. 其它无需改动的接口

- `sessionQuery.readTitle`、`readSurface`、`readSession`、`listSessions`、`readTitleSnapshots` 仍可用；`listSessions()` 仍保证按 `header.createdAt` 最新在前（`compareSessions`）。
- `sessionController.rename`、`workspaceController.rename`、`sessionTitle.rename`、`sessions.using → binding.session.rename` 仍工作。
- `commands.register`、`tools.register` 的形态未变；`/rename` 与 `rename_target` 继续注册。
- `session/event` 里 `user/message` 的 `data.source.kind === 'user'` 与 `data.content` 仍在；本插件素材抽取不需要改。
- 旧版 `agentDefaultModel.currentSelection()`、`llm.stream` 仍可用，作为回退路径。

### 5. 辅助模型本身

1.1.0 的模型选择器、`models.json` 和 `llm.stream` 能继续用，但不会出现在官方全局辅助模型设置中，也不会自动使用新的 Flash 共享模型。1.2.0 改为优先走官方 slot；0.3 及以下才走旧直连。

## 1.2.0 自测结果

环境：DSH 0.4.0-rc.1，macOS；隔离临时 `DSH_HOME` 的 DSH Web（真实账户模型，非 mock）做端到端，另跑单元/路由 harness。

- 单元测试：`node --test test/*.test.mjs` → **15 passed**。新增 v3/v2 工作区目录、辅助任务注册、官方 slot+prepareCall 调用测试。
- 隔离真实 host（已安装 1.2.0 到临时 web profile，无启动 warning）：
  - `/models` → `ok: true, auxiliary: true`，默认配置 `session=auxiliary, workspace=auxiliary`；
  - 工作区建议（真实 v3 存储、真实 `auxiliaryModel` + DeepSeek account Flash）→ **0.808s**，返回 3 个名字；
  - 会话建议（真实当前会话日志，走同一辅助服务）→ **0.747s**，返回 3 个名字；
  - 启动日志出现 `[llm-deepseek-account] model listing ... loaded 2 model(s)`，对应共享辅助模型 `automatic` 选择。
- Playwright 真实 Web UI：
  - 侧栏「更多」菜单含「智能重命名工作区」；弹窗下拉列出真实工作区；从 PyMO 工作区切到另一个工作区，候选在 **约 0.9s** 刷新；Esc 关闭。
  - 插件详情显示已安装 `智能命名 v1.2.0`；Configure 页两个下拉默认值均为 `auxiliary`，选项包含「使用 DSH 辅助模型（推荐）」、会话的「跟随会话模型」、profile 默认以及具体模型；无页面错误。
- 桌面 `desktop` profile：已重装 1.2.0（bundle enabled，插件行 active），旧的两个辅助槽行已清掉。未对用户正在使用的桌面 App 做 Cmd+Q 全量重启，因此桌面旧 client bundle 的最终视觉与 0.4 下的菜单点击留给重启后验收。

## 发版建议与剩余动作

- 建议 tag / release **v1.2.0**：已改 `package.json`、`CHANGELOG.md`、中文/英文 README、测试。发布说明重点写两条：0.4 工作区路径回归修复；0.4 默认切换到官方共享辅助模型（可在 Configure 切回旧行为）。
- `engines.dsh` 用 `^0.2.1-rc.5 || ^0.3.0-rc.1 || ^0.4.0-rc.1`：兼容 npm `latest`（0.3 线）和桌面 `next`（0.4 线）；0.4 正式版/后续 0.4.x 也被 `^0.4.0-rc.1` 接受，0.5 需重新评估。
- 当前状态：1.2.0 实机全链路验收中发现 DSH 0.4 `sessionQuery.readTitle` 返回结构变化导致未过滤原标题的回归，已在 **1.2.1** 修复并通过隔离真实环境全链路回归（16 项单测 + Playwright UI/持久化 + `/rename`）；详细过程见 [verification.md](verification.md)。**npm publish 仍阻在认证**：本机 `npm whoami` 返回 401，需有效 npm 登录后执行 `npm publish --access public`，随后在 GitHub 发布对齐 v1.1.0 风格的 Release 说明。
- 后续（非本次范围）：① 让会话菜单迁移到 `ctx.contextMenus`；② 若希望官方插件 Settings 页直接出现两个辅助任务并正式声明依赖官方包，需接受 profile 安装额外官方包与至少一次去重 warning；③ 继续观察官方是否加入多候选命名/自动标题覆盖策略。
