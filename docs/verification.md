# 验证记录

## DSH 0.4.0-rc.1 — 2026-12-27

环境：macOS 桌面版 0.4.0-rc.1（`desktop` profile 已重装 `1.2.1` 源码包）；另起隔离的 DSH Web 0.4.0-rc.1 host（临时 `DSH_HOME`，真实账户模型，端口 61797）做全链路自动化验收。

| 项目 | 观测 |
|---|---|
| 桌面插件加载 | `desktop` profile 安装 `dsh-smart-namer@1.2.1`（link 源码），bundle enabled、`rename_target` 工具已注册 |
| 官方辅助模型 | 插件通过真实 `auxiliaryModel` 服务注册会话 / 工作区两个任务；`/models` 返回 `auxiliary: true`，默认 `session=auxiliary, workspace=auxiliary` |
| 真实模型调用 | 隔离 host 在 `auxiliary` 默认模式下：会话 `/suggest` 约 0.75–0.78 秒、工作区 `/suggest` 返回 3 个名字；切到 `follow` 跟随会话与显式指定 `deepseek-account/deepseek-flash` 均正常返回 3 个名字 |
| 会话菜单与改名 | Playwright 打开侧栏会话「... → 智能重命名」，783ms 生成 3 个去重候选，点击即改名并弹出 toast，整页重载后标题仍保留 |
| 工作区 v3 与下拉 | Playwright 打开「更多 → 智能重命名工作区」，切换工作区约 764ms 刷新候选，点击改名弹出 toast 且重载后仍保留；v3 `defaultEnvironmentId` 解析正常 |
| `/rename` 命令 | 1.2.0 实机验收曾暴露 `readTitle` 结构差异导致第一候选偶现原标题；1.2.1 修复 `sessionTitleText` 后实测无参 `/rename`（1287ms）与带偏好提示 `/rename 更突出插件发版` 均生成新标题并持久化 |
| Configure 页 | Playwright 打开插件配置：模型下拉默认 `auxiliary`、切换 `follow/default` 及自定义提示词保存并重载后均保持 |
| 错误路径 | 空会话返回 `no-material`、不存在的会话/工作区返回清晰错误，不臆造标题 |
| 单元测试 | `node --test test/*.test.mjs`：16 passed（含 `sessionTitleText` 兼容测试） |
| 宿主路由契约 | mock ctx + 真实 `completeOnce` 路径：`prepareCall` 收到 `auxiliary` 路由、`configure` 回调生效，走 `temperature: 0.3`、`maxTokens: 2000`；不会走旧 `llm.stream` |

**未做**：没有对正在使用的桌面 App 执行 Cmd+Q 全量重启（`desktop` profile 已重装 `1.2.1`，客户端最终加载需 Cmd+Q 重启后生效）。

**发布状态**：`v1.2.0` tag 与 Release 已留在历史记录（不含 `1.2.1` 标题修复）；`1.2.1` 待提交推送并发布 npm（本机 npm 凭据 `whoami` 为 401 需重新登录）与更新 GitHub Release 说明。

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
