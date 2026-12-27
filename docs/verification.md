# 验证记录

## DSH 0.4.0-rc.1 — 2026-12-27

环境：macOS 桌面版 0.4.0-rc.1；另起隔离的 DSH Web 0.4.0-rc.1 host（临时 `DSH_HOME`，真实账户模型，端口 61797）做自动化验证。

| 项目 | 观测 |
|---|---|
| 桌面插件重载 | bundle `dsh-smart-namer@1.2.0`，插件行 active；没有回归报错 |
| 官方辅助模型 | 插件通过真实 `auxiliaryModel` 服务注册会话 / 工作区两个任务；`/models` 返回 `auxiliary: true`，默认 `session=auxiliary, workspace=auxiliary` |
| 真实模型调用 | 隔离 host 的 `/suggest`：工作区 0.808 秒、会话 0.747 秒，均返回 3 个名字；启动日志显示 DeepSeek account 模型目录被用于自动选择 |
| 工作区 v3 | 真实 v3 `workspace.json`（含 `defaultEnvironmentId` / `environments`）下，工作区建议正常 |
| 工作区下拉 | Playwright 打开「更多 → 智能重命名工作区」，切换到另一个工作区后候选刷新约 0.9 秒；Esc 关闭不改名 |
| Configure 页 | Playwright 打开已安装的 1.2.0 插件配置：两个下拉都显示「使用 DSH 辅助模型（推荐）」并默认选中；旧选项仍在 |
| 单元测试 | `node --test test/*.test.mjs`：15 passed |
| 宿主路由契约 | mock ctx + 真实 `completeOnce` 路径：`prepareCall` 收到 `auxiliary` 路由、`configure` 回调生效，走 `temperature: 0.3`、`maxTokens: 2000`；不会走旧 `llm.stream` |

**未做**：没有对正在使用的桌面 App 执行 Cmd+Q 全量重启；本轮修改了客户端文案/选项，最终重启后的桌面实机观感待验收。

**已发布**：git 提交 `09a1808`、tag `v1.2.0` 已推送 GitHub；GitHub Release [v1.2.0](https://github.com/Blueteemo/dsh-smart-namer/releases/tag/v1.2.0) 与资产 `dsh-smart-namer.tgz` 已创建。npm publish 尝试失败：本机 npm 凭据 `whoami` 为 401、发布为 404（无权限）；registry 上最新仍是 1.1.0，需要有效 npm 登录后执行 `npm publish --access public`。

## 历史记录：DSH 0.2.1-rc.5 · 2026-10 至 11 月

环境：DSH 0.2.1-rc.5 · macOS · profile `desktop`。

## 功能

| 入口 | 观测 |
|---|---|
| 会话行「...」→ 智能重命名 | 弹窗立即出现，约 1.0 秒出候选；选中后弹窗关闭、侧栏标题同步 |
| 侧栏「更多」→ 智能重命名工作区 | 下拉切换工作区时候选各自刷新；改名后标题同步 |
| `/rename` | 回车后约 1.0 秒返回「已改为「X」。备选：A、B」，侧栏同步 |
| `/rename 突出工具链` | 参数作为偏好提示传给模型，仍由模型生成候选 |
| `rename_target` | 按 id 直接改名，不调用模型；会出现在 Agent 工具表里 |

## 边界

- **空会话**：提示「这个会话还没有内容，先聊几句再改名。」，不发模型请求，不显示红色错误
- **超时 / 报错**：4 秒超时、模型报错或 0 个候选都只提示「没想出更好的」，标题不变
- **Esc / 点遮罩**：只关闭弹窗，不改名
- **`$&` 注入**：`test/fill.test.mjs` 覆盖 `a $& b`、`$1`、`$'`、`$$`
- **来源校验**：无 `Origin`（curl）放行；错误端口、外域 Origin、错误 Host、`Origin: null` 均返回 403

## 单元测试

```sh
node --test test/*.test.mjs
# 8 passed
```

覆盖：占位符替换的 `$` 转义、名称空格规整、列表符号剥离、句子/超长/重复过滤、状态语过滤。

## 持久化

- 会话标题走 `session/title` 事件，存在会话文件里
- 工作区标题落在 `~/.dsh/storages/workspace.json`
- 自定义提示词存在 `~/.dsh/profiles/<profile>/dsh-smart-namer.prompts.json`

插件重载、页面刷新、重启 App 后均保持。

## 已知限制

- 候选以中文短名为主（≤12 个汉字，总计 ≤24 字）
- 一次只给 3 个候选，没有「再想想」
- 不做自动触发、批量改名、缓存
