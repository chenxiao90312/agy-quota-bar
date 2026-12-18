<p align="right">
  <strong>English</strong> |
  <a href="https://github.com/chenxiao90312/agy-quota-bar/blob/main/README.zh-CN.md">简体中文</a>
</p>

# agy-quota-bar

A statusline for the Antigravity CLI (`agy`): quota progress bars, context usage and cumulative session tokens. Zero config, always exactly 3 lines at any terminal width, works with agent-deck.

A sister package to [cc-quota-bar](https://github.com/chenxiao90312/cc-quota-bar) (the statusline for Claude Code), by the same author: they look the same, but the code is independent.

```
demo@mac.local /Users/demo/Jemin/desk (main)
Model: Gemini 4 Neon (High) | Usage: 5h ░░░░░░░░   1% 2.3h  7d ████░░░░  57% 2.7d
Ctx: 346k(67%)              | Session: 11.4M in:9.4M/11.4M(82%) out:70k
```

Zero dependencies, Node ≥ 18 only (verified on v24.16.0). Tested on agy 1.5.26–1.5.32 and 1.6.0.

## What it shows

| Slot | Content | Source |
|---|---|---|
| Line 1 | `user@host directory (branch)` | System; directory from `workspace.current_dir` in the payload |
| Model | Current model | `model.display_name` in the payload |
| Usage | 5h / weekly quota progress bars with reset countdowns, for the quota group the current model belongs to | `quota` in the payload |
| Ctx | Context usage: token count and percentage | `context_window.total_input_tokens` / `used_percentage` in the payload |
| Session | Cumulative tokens for the session, cache hit rate, cumulative output | Summed over the model steps of the session transcript |

- **Usage**: Gemini models use `gemini-5h` / `gemini-weekly`; Claude / GPT models use `3p-5h` / `3p-weekly` (detected by model name). The bar shows the used fraction (`1 - remaining_fraction`) and turns yellow at 60% and red at 80%.
- **Session**: `in:<cache hits>/<all input>(<hit rate>%)`. There is no `cacheW` (cache writes) like in cc-quota-bar, because the transcript has no such data.
- **Narrow terminals**: always 3 lines: no wrapping, never wider than the terminal. When line 1 doesn't fit, path segments are trimmed from the left and the branch name is kept. When line 2 or 3 doesn't fit, the right column switches to a compact form (Usage keeps only the 5h bucket, Session only `out:N`); if it still doesn't fit, only the left column is kept, and as a last resort the line is truncated with `…`.

## Install

```
npx agy-quota-bar
```

One command does everything, and it is safe to re-run:

1. Copies the code to `~/.local/share/agy-quota-bar/`. Pass `--dir <directory>` to put it elsewhere; if the target directory already contains something else (not a previous install of this package), the install is refused. A new version is first copied to a staging directory and swapped in only after the smoke test passes, so an interrupted run or a broken release never damages a working install. Running it again completes the job.
2. Runs a smoke test.
3. Writes `statusLine` into `~/.gemini/antigravity-cli/settings.json`. Only that key is added or changed; everything else is left as it is. The original file is backed up before writing, and nothing is written when the content is already current. If agy's config directory is not found (agy isn't installed or has never been started), this step is skipped; run the command again once agy is set up.
4. Prints what to do next.

Start a new agy session and the statusline is there. What gets written is:

```json
"statusLine": {
  "type": "command",
  "command": "node \"/Users/you/.local/share/agy-quota-bar/bin/statusline.mjs\""
}
```

- `node` in the command is looked up on the PATH of the agy process.
- Sessions that are already running don't pick up the new config; restart them.
- Upgrade: run `npx agy-quota-bar` again. Uninstall: run `/statusline delete` in agy, then delete `~/.local/share/agy-quota-bar`.
- Without npm, straight from a checkout: run `/statusline node "/path/to/agy-quota-bar/bin/statusline.mjs"` in agy.

### Using with agent-deck

When agy sessions are managed by agent-deck, `stack_with_default` is required: run `npx agy-quota-bar --stack-with-default` (if it is already installed, re-running it this way switches the config), or write the following into `~/.gemini/antigravity-cli/settings.json` by hand. agent-deck reads the row right under the input box to tell whether agy is idle or working (`? for shortcuts` / `esc to cancel`), and relies on it to confirm the input box is there before sending a message. Once a custom statusline is configured, agy stops drawing that row by default and agent-deck can no longer tell the state: working sessions look idle, `session send` doesn't go through, and idle sessions get killed 2 minutes after start. Adding the `stack_with_default` line keeps that row, and agent-deck needs no changes.

```json
"statusLine": {
  "type": "command",
  "command": "node \"/Users/you/.local/share/agy-quota-bar/bin/statusline.mjs\"",
  "stack_with_default": true
}
```

agent-deck allows only 3 more lines between that row and the bottom of the screen, which is why the statusline outputs exactly 3 lines at any width; `test/agent-deck-compat.test.mjs` pins this constraint down. Verified with agy 1.5.32 and agent-deck v1.16.44.

## How it works

agy calls the command on every state change, writes a JSON payload (`StatusLineData`) to stdin, and uses whatever the command prints to stdout as the statusline. Measured on one startup plus a turn of about 31 seconds: 21 calls in total, not a per-frame refresh.

Fields the script reads:

- `model.id` / `model.display_name`, `terminal_width`
- `quota.<group>-5h` / `.weekly`: `remaining_fraction`, `reset_in_seconds`, `reset_time`, `disabled`
- `context_window.total_input_tokens`, `context_window_size`, `used_percentage`, `total_output_tokens`
- `workspace.current_dir`, `cwd`, `vcs.type`, `transcript_path`

A few pitfalls found by testing, all handled in the code:

- **`total_input_tokens` is not the session's cumulative input**; it is an estimate of what the current context occupies. The real per-turn usage lives in the session transcript: `~/.gemini/antigravity-cli/brain/<session id>/.system_generated/logs/transcript.jsonl`, one line per model step, with `input_tokens` (input that missed the cache), `cache_read_tokens` and `output_tokens`.
- **`transcript_path` in the payload points into the desktop app's directory** (`~/.gemini/antigravity/…`), while CLI sessions actually live under `~/.gemini/antigravity-cli/…`. When the original path doesn't exist, the other app directories under the same root are searched.
- **`vcs` has `type` but no `branch`**, so the branch name is asked from git.
- **`remaining_fraction` is `omitempty`**: missing means 0, i.e. the quota is used up.
- At the very start `context_window_size` is 0, `current_usage` is null and `quota` hasn't arrived yet; all of it has to render.

When the transcript can't be read (a new session has no model steps yet, or the path rules changed), Session falls back to the payload's cumulative output (`out:61k`), and finally to `--`.

## Project layout

```
bin/statusline.mjs          statusline entry point: reads stdin, prints 3 lines
bin/setup.mjs               npx entry point: deploy, smoke test, write agy config, print next steps
lib/statusline.mjs          statusline main flow; all I/O lives here (git, transcript file)
lib/setup.mjs               install logic and writing the agy config
lib/model.mjs               payload → view model (pure function)
lib/render.mjs              view model → text (pure function)
lib/transcript.mjs          transcript.jsonl → cumulative tokens (pure function)
lib/resolve-transcript.mjs  candidate transcript paths (pure function)
lib/format.mjs              colors, token abbreviations, progress bars, display width
test/                       node --test; statusline-*.json are sanitized real payloads, transcript-sample.jsonl is a hand-written sample following the real structure
```

Everything in `lib/` except the two modules that do I/O is a stateless pure function.

## Known limitations

- Usage of subagents isn't in the main transcript, so Session doesn't include it.
- Only the subscription quota (`quota`) is used; the payload's `cost` is not.
- The Ctx percentage is taken straight from agy's `used_percentage` to match what agy itself shows. On agy 1.6.0 it doesn't line up with `context_window_size`; this package follows what agy gives rather than computing its own.
- Column widths are computed as "East Asian wide / fullwidth characters take 2 columns, everything else 1". In terminals that render characters of ambiguous width like `█ ░ …` as 2 columns, the progress bars come out wider than computed.
- The payload and transcript formats come from testing agy 1.5.26–1.6.0; agy has no public documentation for them. If the formats change, Session falls back to the payload without failing.
- When the script fails repeatedly (for example `node` not on PATH), agy disables the custom statusline and restores the built-in one; after fixing the cause, run `/statusline enable`. With `stack_with_default` set, agent-deck can still tell the state because that row is drawn by agy itself.
- agent-deck's Antigravity detection rules live in its `internal/tmux/detector.go`. If upstream changes them, the `stack_with_default` and "at most 3 lines" conventions need a second look.
- Unit tests pass on macOS and Linux; rendering inside the real agy has only been verified on macOS, and Windows is untested. The config written by `npx` has the same format `/statusline` writes, but that step hasn't been exercised in the real agy yet.

## Development

```
npm test
```

133 test cases; none of them call the real agy, agent-deck or tmux. Run on macOS (Node v24.16.0) and Linux (Node v26.12.1).
