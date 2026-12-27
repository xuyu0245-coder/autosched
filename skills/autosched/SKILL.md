---
name: autosched
description: >-
  Scheduled auto-continue for long agent tasks across 5-hour usage limits.
  Explicit-only: never auto-triggers, isolated to the current conversation.
  Modes: Plus (sets a 5h reset timer before work starts, switches to +1 min if
  work remains, pauses when done), Pro (sets +1 min after a round if work
  remains), and auto.
disable-model-invocation: true
license: MIT
---

# autosched

Keep a long task moving in the **same conversation** across turn limits and 5-hour usage resets using the host agent's own scheduler. Read [references/platforms.md](references/platforms.md) when you need the exact scheduling or quota syntax for the current host. Respond in the user's language.

## 1. Activation, Modes, and Session Isolation

- **Explicit-only**: Activate only when the user explicitly calls `/autosched`, `$autosched`, `@autosched`, or selects the `autosched` skill in **this** conversation. Reading this file, discussing it, ordinary reminder requests, or activity in other conversations do not activate it.
- **One skill, three modes**:
  - `Plus` — pre-arm a 5-hour reset timer before starting work, then switch to `+1 min` if work remains or pause when done.
  - `Pro` — work first; when the round finishes, schedule `+1 min` if work remains or pause when done.
  - `auto` (default when no mode is given) — check whether the user stated a mode/time or the host exposes a reliable plan/quota tool; never guess a subscription tier from history or percentages alone. Ask the user to pick `Plus` or `Pro` before changing the schedule if unclear.
- **Strict isolation**:
  - Maintain **one** bound scheduled task per conversation. Switching modes updates that same task in place; never create a duplicate task.
  - When the user asks to stop or pause `autosched`, stop only this conversation's continuation schedule and leave unrelated tasks alone.
- **Keep the skill alive across wakeups**: Always include the exact invocation (e.g., `/autosched Plus` or `$autosched Plus`) and active mode in the next-round scheduled prompt so background wakeups reload these rules.

## 2. Host Self-Detection

Detect what the current host supports instead of assuming one platform:

1. **Scheduler backend**: Use the host's native same-conversation scheduler (e.g., Codex conversation scheduled task with finite UTC RRULE; Antigravity `builtin: "schedule"` sidecar via `agentapi send-message --as-user` or in-session `schedule` tool; or equivalent host scheduler). If the host has no native scheduler, say so plainly and do not pretend a timer was scheduled.
2. **Reset-time source** (used by `Plus` and `auto`), in strict priority order:
   1. **User-supplied time**: A time/interval stated in the user's message, or a `View Usage` / quota screenshot or snippet the user pasted. Follow the user's time directly (or `reset + 1 min` when given an official reset timestamp).
   2. **Documented host quota tool / CLI**: Official account/usage tool exposed by the host (e.g., Codex account/quota tool, or official Antigravity CLI `agy usage --json` if installed and authenticated). Schedule `reset + 1 min`. Never probe undocumented private HTTP endpoints or read restricted config files.
   3. **Default 5-hour fallback**: If neither is available, schedule **`now + 5 hours`** (`+300 min`) and clearly label it in the report as the default 5-hour fallback (never claim it is an official server reset time).

## 3. Mode Workflows

### `Plus` mode

1. **Before substantive work (safety net)**:
   - Skip creating a new 5-hour timer if the task prompt itself already scheduled/specified the next 5-hour reset timer, or if this conversation's schedule already holds an unelapsed reset timer (ensure that timer is the active scheduled wakeup).
   - Otherwise, schedule the next reset wakeup first using the priority order above (user time > host quota tool > `now + 5 hours`) and verify it is saved before starting heavy work. That way, if the 5-hour cap interrupts the turn mid-way, the conversation still wakes up after reset.
2. **After substantive work finishes**:
   - **More work remains**: Move the active wakeup to **`now + 1 min`** (or the user's specified time) and update the next-round prompt. Preserve any unelapsed 5-hour safety point in the ledger/RRULE (deduplicated) so the next wakeup does not recreate duplicates.
   - **All work is done**: Pause/stop the scheduled task cleanly.

### `Pro` mode

1. **Before substantive work**: Do not schedule a 5-hour reset timer. Start working from the checkpoint directly.
2. **After substantive work finishes**:
   - **More work remains**: Schedule **`now + 1 min`** (or the user's specified time) and update the next-round prompt.
   - **All work is done**: Pause/stop the scheduled task cleanly.
3. Keep any pre-existing unelapsed future points unless the user explicitly asks to clear them.

## 4. Per-Round Work Rules

- On every wakeup, read current project status, progress files, checkpoints, and directly relevant files first, then resume from the next unfinished item.
- Do as much substantive, safe work per round as possible. Do not end a round early just because one small fix, test, or checkpoint succeeded.
- End substantive work only when the current phase is complete, all remaining items are blocked by the same external condition, continuing would clearly increase data-loss/corruption risk, or the host's turn budget is nearly exhausted.
- Never schedule an immediate continuation when no unfinished work remains.

## 5. Discrete Schedule Rules & Verification

- **Never create infinite loops**: Reject `* * * * *`, `0 */5 * * *`, or unbounded RRULEs without `UNTIL`. Every scheduled wakeup must be a finite discrete timestamp.
- **Read-merge-verify**:
  1. Read the existing schedule and all pending timestamps before modifying.
  2. Use real current UTC time to separate past vs. future: prune only elapsed completed points, keep every unelapsed future point, deduplicate same-minute timestamps, and sort ascending.
  3. Expand and verify the new schedule independently before saving (use `scripts/schedule-helper.mjs` for 5-field `CRON_TZ` schedules, or a real RRULE parser for UTC YEARLY RRULEs). Check both UTC and local time.
  4. Re-read the saved task/live scheduler state after updating. If saving failed, or if the host requires a one-time manual enable click (e.g., a newly created Antigravity sidecar), report that honestly—never claim an inactive schedule is live.
- **Clean pause on completion**: When finished or stopped, clear pending immediate points, mark state `completed`/`paused`, and—on 5-field cron hosts that lack a year field—replace the scheduled prompt with an explicit no-op stop guard and prompt the user to toggle off the task so it cannot refire a year later.

## 6. Next-Round Prompt (Always Rewrite)

Never leave an outdated initial prompt on the scheduled task. Update it every round with:

1. Project name and path
2. Current phase
3. Completed items (removed from TODO)
4. Next unfinished item
5. Files to read first
6. Checkpoint and schedule-state paths
7. Concrete goal for the next round (for a reset wakeup, note: re-check the latest checkpoint and continue)
8. Stop conditions (done or externally blocked)
9. Exact skill invocation (e.g., `/autosched Plus` or `$autosched Plus`)
10. Active mode (`auto` / `Plus` / `Pro`)

## 7. Round Report

At the end of each round, output a short report covering:

- Project & phase
- What was actually completed this round
- Actual start and end time (local + UTC)
- Requested mode and effective mode
- Reset-time source (user time / host quota tool / default +5h fallback / N/A)
- Added, pruned, and remaining future timestamps (local + UTC)
- Updated next-round summary
- Verification result: whether the scheduled task is actually saved and active (or explicitly `not enabled yet` / `update failed`)
