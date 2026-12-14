---
name: pi-loop
description: 在 pi 里按节奏重复跑同一条提示词或 skill（/loop）。用户要在 pi 中定时轮询、按间隔或 cron 重复任务、让 issue-sweep 这类 skill 自定节奏持续跑，或安装、排查、卸载 pi-loop 扩展时使用。
---

# pi-loop

`pi` has no built-in `/loop`. This skill ships a `pi` extension providing the `/loop` command plus two tools: `loop_next` and `loop_status`. Loop state lives in the current session log and writes no repository files.

## Installation

Installing creates a symlink at `~/.pi/agent/extensions/pi-loop` pointing to this skill's `lib/`, which `pi` executes on startup. Obtain explicit user authorization before running:

```bash
node skills/pi-loop/scripts/install.js            # install
node skills/pi-loop/scripts/install.js --check    # read-only check: installed / missing / drift
node skills/pi-loop/scripts/install.js --uninstall
```

Override the extensions directory via `PI_EXTENSIONS_DIR`. After installing or uninstalling, run `/reload` inside `pi`. Uninstall before deleting this skill.

## Usage

Only the user can invoke `/loop` in an interactive `pi` session (TUI); the model cannot create loops. When the user wants a repeating task, provide the exact command for them to enter:

| Scenario | Command |
| --- | --- |
| Model-paced continuous ticket sweep | `/loop auto /skill:issue-sweep wip=2` |
| Check CI every 5 minutes, up to 12 runs | `/loop 5m --max=12 Check CI status and report failures` |
| Weekday 9 AM daily report | `/loop cron 0 9 * * 1-5 @docs/daily-prompt.md` |
| List, pause, resume, run now, stop | `/loop list` · `/loop pause <name>` · `/loop resume <name>` · `/loop run <name>` · `/loop stop <name>` |

Run `/loop help` for full syntax.

## Inside a Loop Turn

On every loop-triggered turn, the extension injects an instruction prefixed with `[pi-loop]`. Follow it:

- `auto` loops: call `loop_next` once before ending the turn. To continue, pass `delay` (bare number in seconds from 60 to 86400, or shorthand like `15m`, `2h`). When work is finished and no further checks are needed, pass `reason` with a one-line rationale.
- Fixed-interval and cron loops: do not call `loop_next`.
- If a turn cannot finish all work, report progress and end the turn. The next turn will deliver the same prompt—never sleep or poll inside a single turn.

## Troubleshooting

Call `loop_status`, or have the user run `/loop list`. Both show each loop's state and last 5 events.

A loop pauses automatically and does not self-resume in these cases. After fixing the cause, the user runs `/loop resume <name>`:

| Pause Reason | Action |
| --- | --- |
| Turn interrupted with Esc | Confirm continuation before resuming |
| Turn did not start within 30s of dispatch | Check model, auth, or whether another command swallowed the slash prompt |
| 2 consecutive turns without calling `loop_next` | Verify the skill instructs calling it; switch to fixed interval if needed |
| Prompt file unreadable | File must exist, be non-empty, and be ≤ 64KB |

Other boundaries:

- Schedules only in TUI sessions. Print, json, rpc modes and sub-agent sessions neither restore nor fire loops. Running `/loop` in non-TUI mode prints one stderr line and exits 0.
- At most one turn runs at a time per session. If the session is busy or has queued messages, the loop yields until idle.
- Missed turns during downtime are not backfilled. Upon reopening the session, an interrupted turn resets one full interval from reopen time; future-scheduled loops keep their original timestamps.
- Loops follow the session and branch. Switching branches with `/tree` uses the loops recorded on that branch.
- Loops without `--until` stop automatically after 7 days.
