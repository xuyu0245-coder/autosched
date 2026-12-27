# autosched（自动定时任务）

[English](README.md)

给有 5 小时限额的 AI 用的自动定时任务 Skill：开始干活前先定一个 5 小时后的定时任务，做完一轮还有活就改成下一分钟继续，全做完就停。

跑长任务时最烦的是干到一半撞了 5 小时限额直接断掉，连安排下次继续的机会都没有；而外挂 tmux / 监控日志脚本不仅要求终端一直开着，也只会机械发一句 `continue`。

`autosched` 直接利用 AI 宿主自带的定时任务能力来推进**同一个会话**：

- **开工前先保底（`Plus`）**：干活前先定好下一个 5 小时重置时间的定时任务，中途真耗尽额度断了，到点也会自动唤醒继续。
- **做完动态改期**：本轮结束后，还有活就把定时改成下一分钟并重写下一轮提示词（带上最新检查点）；全做完就暂停定时任务。
- **绝不建无限循环**：不建 `* * * * *` 或 `0 */5 * * *` 这类无限周期任务，每次都是经过校验的离散时间点。
- **只在当前对话生效**：必须手动输入 `/autosched`（或 `$autosched`）才会开启，不影响其他对话，也不会被普通任务误触。

## 运行模式

| 模式 | 调用方式 | 逻辑 |
| --- | --- | --- |
| **Plus** | `/autosched Plus` | 开工前先定下一个 5 小时重置点的定时任务（任务本身已强调或已有未过期重置点则不重复定）；做完本轮还有活就改成 `+1 分钟`，不需要继续就暂停。 |
| **Pro** | `/autosched Pro` | 开工前不定 5 小时点；当前轮做完后如果还有活就定 `+1 分钟`（或你指定的时间），不需要就暂停。 |
| **auto** | `/autosched` | 先看你有没有说明模式/时间，或者宿主有没有官方额度工具；判不准时不瞎猜，问你选 `Plus` 还是 `Pro`。 |

### `Plus` 模式怎么定重置时间？

按优先级依次取：

1. **你明确说了时间**（比如直接打字说重置时间，或者截一张 `View Usage` 图贴过来）→ 按你给的时间定。
2. **当前平台有官方额度查询工具**（比如 Codex 的账户额度工具，或者 Antigravity 官方 CLI 的 `agy usage --json`）→ 读出真实重置时间后定在 `重置时间 + 1 分钟`。
3. **都拿不到** → 默认定在 **当前时间 + 5 小时**，并在报告里写明是默认兜底时间（绝不调未公开内部接口，也不编造官方时间）。

## 安装方法

整个项目只有一份核心 `SKILL.md`，Agent 会自己检测当前平台的定时方式与额度工具，按需查阅 [`references/platforms.md`](skills/autosched/references/platforms.md)，不需要为每个 AI 单独维护一套正文。

### Antigravity

克隆到全局插件目录即可（Windows PowerShell）：

```powershell
git clone https://github.com/xuyu0245-coder/autosched.git "$HOME\.gemini\config\plugins\autosched"
```

macOS / Linux：

```bash
git clone https://github.com/xuyu0245-coder/autosched.git ~/.gemini/config/plugins/autosched
```

在需要自动定时任务的会话里直接调用 `/autosched Plus` 或 `/autosched Pro`。

> **Antigravity 使用提示**：Antigravity 安全策略要求新建 Sidecar 默认处于停用状态，所以某个会话**第一次**建 `autosched-<id>` 时，需要在弹出的卡片上手动点一次 **Enable**；之后每轮原位改时间和提示词会自动生效。如果想自动读取精确重置时间，可以额外安装官方 `agy` CLI（`irm https://antigravity.google/cli/install.ps1 | iex`）并登录账号。

### Codex

作为插件安装，或将 `skills/autosched/` 复制到 `~/.codex/skills/autosched/` 后，在对话中调用 `$autosched`、`$autosched Plus` 或 `$autosched Pro`。

### Claude Code / 其他支持 `SKILL.md` 的 Agent

将 `skills/autosched/` 复制到对应 Agent 的 `skills/` 目录（如 `~/.claude/skills/autosched/` 或 `.agents/skills/autosched/`）。

## 内置校验脚本

[`skills/autosched/scripts/schedule-helper.mjs`](skills/autosched/scripts/schedule-helper.mjs) 是零依赖的 Node.js 脚本（供 Antigravity 等 5 字段 Cron 宿主使用），负责维护 `schedule-state.json` 离散时间点账本、清理过期点、保留未过期未来点、同分钟去重、拒绝无限循环 Cron，并独立展开核对 UTC 与本地时间。

## 许可证

[MIT](LICENSE)
