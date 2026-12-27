# autosched

[简体中文](README.zh-CN.md)

Keep long agent sessions going across 5-hour limits using the host's own scheduler.

When a long coding task runs out of quota mid-turn, the agent stops before it can schedule anything. Most workarounds rely on external tmux or log-watching scripts that break when the terminal closes and only type `continue` blindly.

`autosched` is a portable `SKILL.md` that uses the host agent's native scheduler instead:

- **Before work starts (`Plus`)**: sets a discrete timer for the next 5-hour reset first. If the session gets cut off mid-turn, it still wakes up after the reset.
- **When a round finishes**: if there is more work left, it moves the timer to `+1 min` and rewrites the prompt from the latest checkpoint. If everything is done, it pauses the timer.
- **No infinite loops**: never creates `* * * * *` or `0 */5 * * *` cron jobs. Every run is a verified discrete timestamp.
- **Explicit-only**: only runs in the conversation where you call `/autosched` (or `$autosched`). Other chats are untouched.

## Modes

| Mode | Command | Behavior |
| --- | --- | --- |
| **Plus** | `/autosched Plus` | Schedules a 5h reset timer before starting work (skipped if the task already sets one or an unelapsed reset timer exists). When the round finishes: moves the timer to `+1 min` if work remains, or pauses when done. |
| **Pro** | `/autosched Pro` | Skips the pre-work 5h timer. When the round finishes: schedules `+1 min` if work remains, or pauses when done. |
| **auto** | `/autosched` | Checks if you gave a time/mode or if the host exposes a quota tool. Never guesses a plan tier; asks you to pick `Plus` or `Pro` when unclear. |

### How `Plus` picks the reset time

1. **You gave a time** (typed a reset time or pasted a usage screenshot) — uses your time directly.
2. **Host has a documented quota command/tool** (e.g., Codex account usage tool, or official Antigravity CLI `agy usage --json`) — schedules `reset + 1 min`.
3. **Neither is available** — defaults to `now + 5 hours` and labels it as a 5-hour fallback (never calls private/undocumented endpoints).

## Install

One `SKILL.md` works across hosts—the agent detects which scheduler and quota tools are available at runtime, using [`references/platforms.md`](skills/autosched/references/platforms.md) on demand.

### Antigravity

Clone into `~/.gemini/config/plugins/autosched`:

```bash
git clone https://github.com/xuyu0245-coder/autosched.git ~/.gemini/config/plugins/autosched
```

On Windows PowerShell:

```powershell
git clone https://github.com/xuyu0245-coder/autosched.git "$HOME\.gemini\config\plugins\autosched"
```

Then invoke `/autosched Plus` or `/autosched Pro` in a conversation.

> **Antigravity note**: Newly created sidecars start disabled by platform security policy. The first time a conversation creates its `autosched-<id>` sidecar, click **Enable** once on the automation card; later rounds update the same sidecar in place automatically. Optional: install the official [`agy` CLI](https://antigravity.google/docs/cli/reference) (`agy usage --json`) if you want automatic reset-time lookup instead of the `+5h` default.

### Codex

Install as a local or git plugin, or copy `skills/autosched/` into `~/.codex/skills/autosched/`:

```bash
git clone https://github.com/xuyu0245-coder/autosched.git
```

Invoke with `$autosched`, `$autosched Plus`, or `$autosched Pro`.

### Claude Code / Generic Agents

Copy `skills/autosched/` into your agent's skills directory (for example `~/.claude/skills/autosched/` or `.agents/skills/autosched/`).

## Included Helper Script

[`skills/autosched/scripts/schedule-helper.mjs`](skills/autosched/scripts/schedule-helper.mjs) is a zero-dependency Node.js script used by 5-field cron hosts (like Antigravity) to:

- Maintain a per-conversation `schedule-state.json` ledger of discrete future timestamps
- Prune elapsed points, keep unelapsed future points, deduplicate same-minute entries
- Pin the active `CRON_TZ` expression to the earliest upcoming point
- Reject unbounded recurring expressions (`* * * * *`, `0 */5 * * *`)
- Independently expand and verify the next run time in both UTC and local time

## License

[MIT](LICENSE)
