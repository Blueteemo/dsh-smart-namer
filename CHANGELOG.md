# Changelog

## 1.2.1 — 2026-12-27

### 修复

- **DSH 0.4 会话标题结构兼容**：DSH 0.4 的 `sessionQuery.readTitle` 直接返回 `SessionTitleSnapshot`（`{ title }`），而旧版返回包裹 `{ title: { title } }` 的 observation；此前读不到现有标题，导致 prompt 缺少「现有标题」且 `parseNames` 无法过滤与当前标题重复的候选（如 `/rename` 偶现输出原标题）。新增 `sessionTitleText` 同时兼容字符串、直接快照与 observation 结构，并在 `readSessionMaterial` 与 `readWorkspaceMaterial` 统一使用。

### 验证

- 单元测试 16 项通过（新增 `sessionTitleText` 多结构回归测试）。
- 隔离 DSH 0.4.0-rc.1 真实环境全链路回归通过：侧栏会话「... → 智能重命名」、侧栏「更多 → 智能重命名工作区」、`/rename`（无参及带偏好提示）、Configure 模型与提示词保存重载、改名跨整页刷新持久化、空会话/缺失对象错误提示、桌面 `desktop` profile 重装均已验证。

## 1.2.0 — 2026-12-27

适配 DSH 0.4.0-rc.1，同时保留 0.2.1 / 0.3 的旧路径；无新增运行时依赖。

### 新增

- **接入官方辅助模型（`auxiliaryModel`）**：在 DSH 0.4+ 注册 `smart-namer-session`、`smart-namer-workspace` 两个任务，默认跟随共享辅助模型（「设置 → 模型 → 辅助模型」），推理等级取所选模型支持的最低档。
- 插件 Configure 的模型选择器新增「使用 DSH 辅助模型（推荐）」并成为 0.4 上的默认值；旧版本仍显示原来的跟随会话 / profile 默认 / 指定模型选项。两套入口的选择互相对应，保存后立即生效。
- `package.json` 声明 `engines.dsh`：`^0.2.1-rc.5 || ^0.3.0-rc.1 || ^0.4.0-rc.1`。

### 修复

- **DSH 0.4 工作区环境模型**：工作区目录改为从 `workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)` 读取；旧版 `workspace.path` 作为回退。修复 0.4 上工作区路径、文件夹名、代号变为空的问题。
- 会话所属项目 / 代号改用 `workspaceRegistry.resolveBySession(sessionId)`（旧版退回遍历列表），并用同一环境目录解析，修复 0.4 上会话命名丢失项目与代号的问题。
- 0.4 的 `workspace.rename` 允许不同工作区同名；插件直接沿用服务行为，不再假设名称唯一。

### 验证

- 单元测试 15 项通过（新增工作区 v2/v3 路径、辅助任务注册与调用适配）。
- 隔离的 DSH 0.4.0-rc.1 Web host（真实 `auxiliaryModel` + DeepSeek account 模型）实测会话 / 工作区建议均返回 3 个名字，约 0.75–0.81 秒。
- 0.4 Web UI 实测「更多 → 智能重命名工作区」、工作区下拉切换与候选刷新、Configure 模型选择器显示新选项。
- 桌面端已重装 1.2.0；需要完全重启 App 后才会加载更新后的客户端 bundle。

## 1.1.0 — 2026-11-01

相对 1.0.0 的改进。

### 修复

- **命名跟随会话自己的模型**：优先读会话日志 `request/header` 里记录的模型（老会话退到 `assistant/message`，再退到 profile 默认）。此前一律使用 profile 默认，一旦切换过默认模型，用官方模型的会话也会被发到别的 provider。
- **超时 4 秒 → 20 秒**（客户端 21 秒）：第三方模型常在 4 秒左右才返回，旧上限导致同一操作时成时败。
- **失败原因不再被吞掉**：区分「模型响应太慢」「模型服务异常：<上游原文>」「确实没给出可用名字」三种情况。

### 兼容

- 对不接受 `reasoningEffort: 'off'` 的模型自动降级，并按 provider/model 分别记录，不影响其他模型；降级时把输出预算提到 2000 token，避免推理占满预算后没有文本返回。

### 新增

- **模型可在插件配置页选择**（与提示词同一个页面）：会话命名支持「跟随会话 / 默认 / 具体模型」，工作区命名支持「默认 / 具体模型」，列表来自宿主已配置的 provider。配置存于 `<profile>/dsh-smart-namer.models.json`，保存即生效。

## 1.0.0 — 2026-10-31

首个稳定版本，2026-11-01 发布到 npm。

安装方式（任选其一）：

```sh
dsh plugin --profile desktop add dsh-smart-namer                                    # npm
dsh plugin --profile desktop add github:Blueteemo/dsh-smart-namer                   # 源码
dsh plugin --profile desktop add https://github.com/Blueteemo/dsh-smart-namer/releases/latest/download/dsh-smart-namer.tgz   # 预构建包
```

### 功能

- **会话命名**：侧栏会话行「...」→「智能重命名」，弹窗给出候选名，点一个即改名
- **工作区命名**：侧栏「更多」→「智能重命名工作区」，可先选工作区再生成
- **`/rename` 命令**：无参数走模型；带参数时作为偏好提示（不是直接改标题）
- **`rename_target` 工具**：让 Agent 按 id 直接改名，不经过模型
- **提示词可编辑**：插件页 Configure 里可改两份模板，保存即生效，无需重启

### 命名素材

- 会话：现有标题、所属项目、可用代号、按阶段均匀采样的 5 条用户发言
- 工作区：解码后的文件夹名、代号、最近会话标题、最近一条发言
- 不读工具输出、文件内容和完整日志

### 解析

- 丢弃含句读的、以状态语开头的、超过 12 个汉字或 24 个字符的候选
- 英文/数字与中文之间统一补一个空格

### 兼容

- DSH 0.2.1-rc.5（macOS 桌面端实测）；只用公开接口，不修改宿主安装目录
