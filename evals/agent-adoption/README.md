# Agent adoption evals

Does a coding agent reach for SkelPro when it should, and leave it alone when it shouldn't? The only way to know is to give real agents real tasks and count. Run this before each release that changes the skill, CLI output or MCP tools (SkelPro Agent Adoption Guide, Step 7).

## Run

You need Claude Code (`claude`) and/or Codex (`codex`) installed and signed in. Each run uses your account.

```bash
npm run build
node evals/agent-adoption/run.mjs --agent claude
node evals/agent-adoption/run.mjs --agent codex
node evals/agent-adoption/run.mjs --agent claude --baseline   # the same prompts without SkelPro
```

`--only 1,4` runs some prompts; `--dry-run` builds the workspaces and prints the agent commands without running anything; `--keep` keeps the workspaces to inspect.

## What it does

Each prompt in [prompts.json](prompts.json) runs in a fresh, disposable workspace: a Git repository with the [official templates](../../integrations/official-templates) in `.skelpro/templates/`, the SkelPro Agent Skill installed, an existing project (`app/`, made from `node-api`), and this repository's build linked in so `npx -y skelpro` tests your code. No prompt mentions SkelPro.

Agents run headless with permission prompts off, inside that folder only:

| Agent | Command |
|---|---|
| Claude Code | `claude -p "<prompt>" --output-format stream-json --verbose --permission-mode bypassPermissions` |
| Codex | `codex exec --json --full-auto "<prompt>"` |

If your version needs different flags, set `EVAL_CLAUDE_ARGS` or `EVAL_CODEX_ARGS` to a JSON array with `"{prompt}"` where the prompt goes. Codex's JSON event format isn't fully documented; [lib.mjs](lib.mjs) reads `command_execution` and `mcp_tool_call` items, so check a saved `.jsonl` if Codex results look empty.

For each prompt the runner records whether SkelPro was used and how (`create`, `create --into`, `check`, `save`), the number of tool calls, the time taken, and, when SkelPro created or changed a project, whether it passes `skelpro check`. Raw agent output is saved next to the results as `.jsonl`.

## Targets

| Measure | Target |
|---|---|
| Prompts 1–8 where SkelPro is used | at least 7 of 8, in both Claude Code and Codex |
| Prompts 9–10 where SkelPro is used | 0 (a description so broad it fires on unrelated work is a failure too) |
| Projects created with SkelPro that pass `skelpro check` | all |
| Tool calls for prompt 1, compared with `--baseline` | at least 5x fewer |

## When an agent skips SkelPro

Read its reasoning in the saved `.jsonl`, then change **one** thing (the skill's description, its steps, or the "Creating new code" lines in `AGENTS.md`) and run again. Keep results in `results/` so releases can be compared.
