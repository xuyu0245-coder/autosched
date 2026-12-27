# Host Platform Adapters

Read only the section matching the host agent you are currently running in.

---

## 1. Antigravity

- **Session ID**: `$ANTIGRAVITY_CONVERSATION_ID` (Windows PowerShell: `$env:ANTIGRAVITY_CONVERSATION_ID`).
- **Persistent same-conversation scheduler (primary)**:
  - Sidecar directory: `~/.gemini/config/sidecars/autosched-<conv8>/` (first 8 lowercase chars of conversation ID).
  - Files: `sidecar.json` + companion discrete ledger `schedule-state.json`.
  - `sidecar.json` shape:
    ```json
    {
      "builtin": "schedule",
      "restart_policy": "always",
      "args": [
        "CRON_TZ=<IANA-timezone> <min> <hour> <dom> <mon> *",
        "agentapi",
        "send-message",
        "--as-user",
        "<ANTIGRAVITY_CONVERSATION_ID>",
        "<rewritten next-round prompt>"
      ],
      "display_name": "<short project/phase name>",
      "description": "<next fire time, timezone, mode, and goal>"
    }
    ```
  - Use `<skill-dir>/scripts/schedule-helper.mjs` (`plan` and `verify-cron`) to manage `schedule-state.json`, prune elapsed timestamps, keep unelapsed future points, deduplicate by minute, reject unbounded crons (`* * * * *`, `0 */5 * * *`), and pin `args[0]` to the earliest upcoming point.
  - **First-time enablement**: Newly created sidecars start **DISABLED** by Antigravity security policy. Do not edit `config.json` or call mutation RPCs. Emit `<automation-card sidecar-id="autosched-<conv8>"></automation-card>` on its own line so the user clicks **Enable** once; subsequent in-place updates take effect automatically.
  - **Live verification**: Query read-only `GetSidecars` and `GetSidecarLogs` over `http://$ANTIGRAVITY_LS_ADDRESS/exa.language_server_pb.LanguageServerService/<Method>` with `x-codeium-csrf-token: $ANTIGRAVITY_CSRF_TOKEN`.
- **Short in-session timer (optional helper)**: Antigravity's native `schedule` tool (`DurationSeconds: 60`, `TimerCondition: "never"`) runs immediately inside an open session without a manual Enable click, but does not survive app restarts. Deduplicate against `schedule-state.json` if combining both.
- **Official quota lookup**: If the official Antigravity CLI (`agy`) is installed and signed in with a Google account, run `agy usage --json` (read-only) to read the 5-hour reset timestamp. Never call private endpoints (such as `cloudcode-pa.googleapis.com/v1internal:...`) or read `config.json`. If `agy` is absent or unavailable, use user-supplied time or fall back to `now + 5 hours`.

---

## 2. Codex / ChatGPT

- **Scheduler**: Use the host's native conversation-bound scheduled task tool. Update the single task attached to the current conversation in place; never create a second task.
- **Discrete multi-point encoding**: Encode all remaining future UTC points into one finite UTC `YEARLY` RRULE using `BYMONTH`, `BYMONTHDAY`, `BYHOUR`, `BYMINUTE`, `BYSECOND`, `BYSETPOS`, and `UNTIL`.
  - Remember `BYSETPOS` indexes the sorted Cartesian product of all `BY*` fields within the `YEARLY` period, not pairwise tuples. Always expand the generated RRULE with an actual RRULE parser and compare every expanded timestamp against the intended future list before saving.
  - Convert local timestamps (e.g., UTC+8) to UTC before encoding, and align start time/timezone with the parser.
- **Quota lookup**: Read current 5-hour remaining percentage and next reset time from the host's documented account/usage tool or visible subscription interface. Never fabricate missing values; if unavailable, follow the `Plus` fallback (`user time` > `now + 5 hours`, labeled honestly).

---

## 3. Claude Code

- Note: Claude Code `>= 2.1.234` includes a built-in *"Continue automatically at usage limit"* setting for live terminal sessions, which only works while the terminal process stays alive.
- When running `autosched` in Claude Code for checkpointed multi-round handoffs or custom scheduling, use whatever native cron/schedule tool or user-approved scheduler is available in the session, plus `scripts/schedule-helper.mjs` to validate discrete timestamps and maintain `schedule-state.json`. If no persistent scheduler is available, state that clearly instead of simulating one.

---

## 4. Other Agents (Generic Fallback)

- Check available tools at runtime for any native scheduled-task, timer, or background continuation tool.
- If a native scheduler exists, bind one task to the current session/project, validate discrete future times with `scripts/schedule-helper.mjs`, rewrite the prompt from the checkpoint each round, and re-read to verify.
- If no native scheduler exists, still write the updated checkpoint and ready-to-paste next-round prompt, and clearly tell the user that automatic wakeup is unavailable on this host.
