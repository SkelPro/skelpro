# Skeleton Project (SkelPro) 💀 

SkelPro helps developers create consistent project structures quickly using reusable templates.

**Your AI coding agent builds new projects and modules from your team's templates instead of improvising, and checks its own work.** Install the skill once (`npx skelpro install-skill --global`, plus `--agent copilot` for GitHub Copilot), then ask Claude Code, Codex, Gemini CLI, Cursor or Copilot for "a new API service" as usual.

## Sentencified Overview

> **Note:** This document uses the Sentencification technique, a proposed technical writing pattern for creating sentence-level overviews that improve document comprehension.
>
> Learn more: [Introducing Sentencification: A New Technical Writing Pattern](https://open.substack.com/pub/sydney2o5/p/introducing-sentencification-a-new)

1. SkelPro is a command-line tool that generates complete project structures from JSON templates.
2. Developers define project structures using simple JSON template files.
3. SkelPro reads these templates and automatically creates folders and files.
4. Existing projects can be converted into reusable templates.
5. Projects can be generated from local templates or remote templates hosted online.
6. SkelPro supports Git worktrees for isolated AI agent environments and parallel development.
7. Each worktree can have its own custom Git branch.
8. SkelPro initializes independent Git repositories for generated projects.
9. Interactive prompts and command-line options support different project creation workflows.
10. Dependencies can be installed automatically after project generation.
11. Temporary files, dependencies, and build outputs are ignored when creating templates.
12. SkelPro provides update notifications for new releases.
13. Developers can contribute improvements through the contribution guidelines.
14. SkelPro is licensed under the Apache License 2.0.
15. AI coding agents such as Claude Code and Codex can use SkelPro without being told to, through its Agent Skill and the AGENTS.md and CLAUDE.md files in every project.
16. `skelpro check` lets people and agents confirm that a project still follows its template's layout.

---

## Overview

SkelPro is a fast command-line tool that creates project structures from reusable JSON templates.

It helps developers avoid repetitive setup tasks by generating consistent development environments in seconds.

It's built for AI coding agents as much as for people. An agent that knows about SkelPro creates a new service with one command, from the template your team approved, instead of writing dozens of files from memory. It then reads the project's conventions and runs `skelpro check` before it finishes.

With built-in Git worktree support, SkelPro also enables developers and AI agents to work on isolated branches without interfering with the main project.

---

## Features

- **JSON Templates** — Define complete project structures using simple JSON files.
- **Template Variables** — One template, many projects: `{{placeholders}}`, case helpers and optional files.
- **Agent Skill** — Claude Code and Codex reach for SkelPro on their own when a task needs a new project or module.
- **Agent-Ready Projects** — Every project starts with `AGENTS.md`, a `CLAUDE.md` that imports it, and a `.skelpro.json` manifest.
- **Structure Checks** — `skelpro check` reports drift from the layout, in CI, pre-commit hooks or by agents.
- **Template Updates** — `skelpro update` pulls a template's improvements into projects made from it, merging with your own changes.
- **MCP Server** — Coding agents (Claude, Cursor, Copilot) list templates, create projects and check structure as tool calls.
- **Quick Scaffolding** — Generate folders and files instantly from templates.
- **Interactive Mode** — Guided prompts for common project setup workflows.
- **Remote Templates** — Fetch templates from online sources such as GitHub raw URLs.
- **Independent Git Projects** — Generated projects are initialized with their own Git repositories.
- **Git Worktree Support** — Create isolated environments for AI agents or parallel development.
- **Custom Agent Branches** — Assign unique Git branches to worktrees.
- **Dependency Installation** — Automatically install project dependencies after generation.
- **Smart Ignoring** — Skip temporary files, dependencies, and build directories when creating templates.
- **Worktree Cleanup** — Safely remove completed agent environments and clean Git references.
- **Update Notifications** — Receive information about new SkelPro releases.

---

## Installation

Install SkelPro globally using npm:

```bash
npm install -g skelpro
```

> **Prerequisite:** Node.js 20.19+, 22.12+ or 23+ is required.

---

## Basic Usage

Start the interactive interface:

```bash
skelpro launch
```

SkelPro displays available actions and guides users through common workflows.

---

## Available Commands

| Command | Description |
|---------|-------------|
| `skelpro launch` | Start the interactive menu (needs a terminal) |
| `skelpro list` | List the templates available here |
| `skelpro save <name> <path>` | Save an existing project as a reusable JSON template |
| `skelpro create <project> <template>` | Generate a project from a template (a name from `skelpro list`, a file or a URL) |
| `skelpro info <template>` | Show a template's name, description, variables and files |
| `skelpro init-agents [path]` | Add `AGENTS.md`, pointer files and `.skelpro.json` to an existing project |
| `skelpro check [path]` | Check a project's structure against its layout and rules |
| `skelpro update [path]` | Update a project to its template's latest version, keeping your changes |
| `skelpro install-hooks [path]` | Run `check` automatically: a Claude Code Stop hook, a pre-commit hook and a GitHub Actions workflow |
| `skelpro mcp` | Start the MCP server for coding agents |
| `skelpro install-skill` | Install the Agent Skill so coding agents (Claude Code, Codex, Gemini CLI, Cursor, Copilot) know when to use SkelPro |
| `skelpro agents spawn\|list\|cleanup` | Isolated Git worktrees for coding agents, one per task |
| `skelpro cleanup <repoPath> <worktreePath>` | Remove a worktree made by `create --worktree` (deprecated) |
| `skelpro --help` | Display available commands |

---

## Common Options

### `create`

| Option | Description |
|--------|-------------|
| `--var <name=value>` | Set a template variable (repeatable) |
| `--vars <file>` | Read template variables from a JSON file |
| `-y, --yes` | Use defaults and never prompt; missing variables are an error |
| `--dry-run` | Show the files that would be created, without writing anything |
| `-f, --force` | Replace files that already exist (otherwise `create` refuses and lists them) |
| `--into <dir>` | Add the template's files to an existing folder (a feature module); see [Adding a module](docs/templates.md#adding-a-module-to-an-existing-project) |
| `-i, --install` | Install dependencies after scaffolding |
| `-w, --worktree` | Create as a new repository with a worktree (deprecated; use `skelpro agents spawn`) |
| `-b, --branch <name>` | Specify the Git branch name for a worktree |

### `save`

| Option | Description |
|--------|-------------|
| `--var <name=value>` | Replace this value with `{{name}}`, making a v2 template (repeatable) |
| `--description <text>` | Description for a v2 template |
| `--infer-layout` | Make an agent-ready v2 template: layout and rules from `.skelpro.json`, or inferred from the folders |
| `--include <glob>` | Always keep matching paths, even if ignored (repeatable) |
| `--exclude <glob>` | Also skip matching paths (repeatable) |
| `--dry-run` | Show what would be saved, without writing the template |
| `-f, --force` | Replace an existing template file |

### `list`

| Option | Description |
|--------|-------------|
| `--query <text>` | Only templates whose name or description contains this text |

### `init-agents`

| Option | Description |
|--------|-------------|
| `--pointer <file>` | Another pointer file linking to `AGENTS.md`, besides `CLAUDE.md` (repeatable) |
| `--no-pointers` | Don't add any pointer files, not even `CLAUDE.md` |
| `--dry-run` | Show what would change without writing anything |
| `-f, --force` | Regenerate an existing `.skelpro.json` |

### `check`

| Option | Description |
|--------|-------------|
| `--template <template>` | Check against a template (name, file or URL) instead of `.skelpro.json` |
| `--var <name=value>` | Template variable, with `--template` (repeatable) |
| `--json` | Print the report as JSON |
| `--format <format>` | `text` (default), `json` or `github` (pull request annotations) |
| `--strict` | Fail on warnings too, not just errors |
| `--fix` | Create missing required folders (never moves, renames or deletes) |
| `--staged` | Only report problems in staged files (for pre-commit hooks) |
| `--changed` | Only report problems in staged, unstaged and untracked files |

### `update`

| Option | Description |
|--------|-------------|
| `--template <template>` | Template to update to (name, file or URL); default: the one in `.skelpro.json` |
| `--var <name=value>` | Value for a variable the new template version adds (repeatable) |
| `--dry-run` | Show what would change, without writing anything |
| `--check` | Exit 1 if an update is available, without writing (for CI) |
| `-f, --force` | Update even if the project has uncommitted changes |
| `--json` | Print the result as JSON |

### `install-hooks`

| Option | Description |
|--------|-------------|
| `--only <kinds>` | Only these hooks, comma-separated: `claude`, `git`, `github` (default: all three) |
| `--dry-run` | Show what would change without writing anything |
| `--json` | Print the result as JSON |

### `cleanup`

| Option | Description |
|--------|-------------|
| `-b, --branch <name>` | Also delete this branch |
| `-f, --force` | Discard uncommitted changes and delete the branch even if unmerged |

### `agents spawn`

| Option | Description |
|--------|-------------|
| `--from <ref>` | Branch, tag or commit to start from (default: the current branch) |
| `--count <n>` | Create n numbered worktrees for parallel attempts |
| `--prefix <prefix>` | Name prefix for `--count` (default `try`) |
| `--scaffold <template>` | Add a feature skeleton from a named template |
| `--var <name=value>` | Template variable for `--scaffold` (repeatable) |
| `-i, --install` | Install dependencies in each worktree |

### `agents cleanup`

| Option | Description |
|--------|-------------|
| `--merged` | Remove every agent worktree whose branch has nothing unmerged |
| `-f, --force` | Discard uncommitted changes and delete unmerged branches |

### `mcp`

| Option | Description |
|--------|-------------|
| `--root <folder>` | Another folder the server may create projects in (repeatable) |
| `--print-config [client]` | Print setup for `json` (default; Cursor, Claude Desktop...), `claude` or `codex`, then exit |

### `install-skill`

| Option | Description |
|--------|-------------|
| `-g, --global` | Install in your personal folders (`~/.claude/skills`, `~/.agents/skills`...), for all your projects |
| `--agent <agents>` | `claude`, `codex`, `gemini`, `cursor`, `copilot` or `all`; repeatable or comma-separated. Default: `claude,codex`, which Gemini CLI and Cursor read too |
| `-f, --force` | Replace a copy you edited, or a `skelpro` skill SkelPro didn't install |
| `--dry-run` | Show what would change without writing anything |

### Global

| Option | Description |
|--------|-------------|
| `--json` | On every command: print one JSON object on stdout (see below) |
| `-q, --quiet` | Don't print news or update notices |
| `-v, --version` | Show the installed SkelPro version |

Run `skelpro <command> --help` for examples.

### Output for scripts and agents

With `--json`, every command prints exactly one JSON object on stdout, in the same shape; progress and logs go to stderr:

```json
{ "ok": true, "command": "create", "result": { "projectDir": "...", "filesCreated": 5 }, "nextSteps": ["cd invoices-api", "npm install"], "warnings": [] }
{ "ok": false, "command": "create", "error": { "code": "missing_variable", "message": "...", "fix": "..." } }
```

Exit codes: `0` success, `1` a problem with the input (the error says how to fix it), `2` SkelPro itself failed. (`skelpro check` uses `1` for structure problems and `2` when it can't run.)

SkelPro never prompts without a terminal: a missing variable is an error that lists what's needed. News and update checks are skipped when output isn't a terminal, and when `CI`, `NO_COLOR`, `SKELPRO_QUIET` or `NO_UPDATE_NOTIFIER` is set.

---

## Working With Templates

### Create a Template

Convert an existing project into a reusable template:

```bash
skelpro save my-template ./my-project
```

This creates a JSON template containing the project's structure. Files listed in the project's `.gitignore`, plus things that are never source (`node_modules`, `.git`, `.env` files, keys and top-level build folders), are skipped, and SkelPro prints what it skipped.

### Create a Project

#### From a Local Template

```bash
skelpro create my-new-app ./my-template.json
```

#### From a Remote Template

```bash
skelpro create my-new-app https://raw.githubusercontent.com/user/repository/main/template.json
```

With `--worktree`, SkelPro also initializes the generated project as an independent Git repository (see [Git Worktrees for AI Agents](#git-worktrees-for-ai-agents)).

### Template Variables

Templates in format v2 declare variables and use `{{placeholders}}` in file contents and file names, so one template can produce differently named projects:

```bash
skelpro info ./node-api.json                                   # see which variables it takes
skelpro create my-api ./node-api.json --var port=8080          # missing values are prompted for
skelpro create my-api ./node-api.json --vars answers.json --yes # no prompts (agents, CI)
```

Turn an existing project into a v2 template by naming the values to replace:

```bash
skelpro save node-api ./my-api --var projectName=my-api --var port=3000
```

`my-api` (and variants such as `MyApi`) becomes `{{projectName}}` everywhere, and SkelPro prints every replacement so you can check it.

Add `--infer-layout` to make it agent-ready in the same step: the template gets the project's folder layout and rules (from its `.skelpro.json`, or inferred from its folders, with TODO purposes to fill in), and leaves out the files SkelPro generates. See [An agent-ready template in one step](docs/templates.md#an-agent-ready-template-in-one-step---infer-layout).

Templates without variables keep working exactly as before. See the [template reference](docs/templates.md) for the full format: variable types, case helpers, optional files with `$when`, escaping, and the JSON Schema for editor autocomplete.

### Agent-Ready Templates

A v2 template can describe what each folder is for (`layout`), structure rules (`rules`) and instructions for coding agents (`agents`). Every project created from it then starts with:

- **`AGENTS.md`**: the template's instructions plus a generated "Project layout" section that coding agents read.
- **`CLAUDE.md`**: imports `AGENTS.md` (`@AGENTS.md`), so Claude Code, which doesn't read `AGENTS.md` itself, gets the same conventions. Templates can add more pointer files, such as `GEMINI.md`.
- **`.skelpro.json`**: a manifest of the template, the variable values used, and the layout and rules.

See [Agent-ready templates](docs/templates.md#agent-ready-templates) for the format.

For a project that wasn't made with SkelPro, run `skelpro init-agents` in its folder. It adds the same three files, with a starting layout guessed from the folders that exist and a TODO for each one to fill in. It never overwrites an existing `AGENTS.md` or pointer file (an existing `CLAUDE.md` only gets an `@AGENTS.md` line added); use `--dry-run` to preview. See [Existing projects](docs/templates.md#existing-projects-skelpro-init-agents).

### Checking Structure

`skelpro check` compares a project with the layout and rules in its `.skelpro.json` and reports drift: missing required folders, forbidden files, naming problems, missing companion files such as tests, imports that cross a boundary (such as a route importing the database layer), and folders that aren't in the layout.

```bash
skelpro check                  # exit code 0 = clean, 1 = errors, 2 = SkelPro couldn't run
skelpro check --format github  # annotations on pull requests
skelpro check --json           # for agents and tools
skelpro check --fix            # create missing required folders
skelpro check --staged         # in a pre-commit hook
```

Generated `AGENTS.md` files tell coding agents to run it before they finish. To make it automatic, `skelpro install-hooks` adds a Claude Code Stop hook (when Claude finishes, problems in the files it changed send it back to fix them), a pre-commit hook and a GitHub Actions workflow, without overwriting anything. See [Checking a project](docs/templates.md#checking-a-project-skelpro-check), including copy-paste setup for [CI](docs/templates.md#in-ci) and [pre-commit hooks](docs/templates.md#as-a-pre-commit-hook).

### Updating Projects

When a template improves, `skelpro update` brings the projects made from it up to date. Files only the template changed get the new version, files only you changed are kept, and files you both changed are merged, with Git-style conflict markers where the changes clash.

```bash
skelpro update --dry-run   # what would change
skelpro update             # apply it, then review with git diff
skelpro update --check     # in CI: exit 1 if an update is available
```

Every new project keeps a copy of its template in `.skelpro/base-template.json` so updates can tell your changes from the template's. See [Updating a project](docs/templates.md#updating-a-project-skelpro-update).

---

## Use With AI Agents

Coding agents such as Claude Code, Codex, Gemini CLI, Cursor and GitHub Copilot can use SkelPro instead of improvising boilerplate: one command produces the team's exact project layout. Three pieces make that happen.

**1. The Agent Skill tells agents when to use SkelPro.** Agents read a skill's description at the start of every session and load the rest when a task matches ("start a new API", "add a service"). Install it once per project, and commit it:

```bash
npx skelpro install-skill                  # .claude/skills and .agents/skills: Claude Code, Codex, Gemini CLI, Cursor
npx skelpro install-skill --agent copilot  # also .github/skills, for GitHub Copilot
npx skelpro install-skill --global         # your personal folders, for every project
```

Projects created from v2 templates, and `skelpro init-agents`, include the skill automatically (`--no-skill` to opt out). The skill is instructions only (two Markdown files, no scripts), ships inside the npm package so it always matches the CLI version, and is never overwritten once you've edited it. See [which folder each agent reads, and why the skill is safe to install](docs/mcp.md#the-agent-skill).

**2. AGENTS.md and CLAUDE.md tell agents in every project.** Generated `AGENTS.md` files end with a short "Creating new code" section: use SkelPro for new projects and modules, and run `npx -y skelpro check` before finishing. Codex reads `AGENTS.md`; the generated `CLAUDE.md` imports it (`@AGENTS.md`) for Claude Code. Because these files and the skill are committed with the project, everyone who clones it gets the same behaviour from their agent, without installing anything.

**3. The CLI and MCP server do the work.** Agents run the CLI with `--json` (one JSON object out, with a `fix` on every error and `nextSteps` on success), or call SkelPro's [MCP](https://modelcontextprotocol.io) server for typed tools:

```bash
claude mcp add skelpro -- npx -y skelpro mcp   # Claude Code
codex mcp add skelpro -- npx -y skelpro mcp    # Codex
npx skelpro mcp --print-config                 # the JSON for Cursor, Claude Desktop and others
```

The server is also listed in the official [MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.SkelPro/skelpro`.

Templates come from `.skelpro/templates/` in the repository, `~/.skelpro/templates/`, and URLs you list in `~/.skelpro/config.json`. Neither the CLI's `list` nor the MCP server fetches a URL an agent supplies; the server only writes inside the folder it was started in (plus any `--root`), nothing is overwritten unless asked, and template size is capped.

See [Using SkelPro with AI agents](docs/mcp.md) for setup in each client, the tools, and the safety rules.

**Claude Code plugin.** The skill and the MCP server also come as one Claude Code plugin, generated from this repository into [integrations/claude-plugin](integrations/claude-plugin) (`npm run build:plugin`), to publish as `SkelPro/skelpro-plugin`:

```bash
claude plugin marketplace add SkelPro/skelpro-plugin
claude plugin install skelpro@skelpro
```

**Official templates.** Tested, agent-ready starters (`node-api`, `fastapi-service`, `go-service`, `cli-tool`, `python-package`, `feature-module`) live in [integrations/official-templates](integrations/official-templates), to publish as `SkelPro/templates`. The service templates come with a Dockerfile, CI that runs `skelpro check`, and, with `--var specs=true`, a `specs/` folder for spec-driven development.

**Measuring it.** [evals/agent-adoption](evals/agent-adoption) gives Claude Code and Codex real prompts that don't mention SkelPro and records whether they use it (`npm run eval:agents -- --agent claude`).

---

## Git Worktrees for AI Agents

`skelpro agents` gives each coding agent (or each task) its own isolated Git worktree in an existing repository, on its own branch, optionally with a feature skeleton from a template, set up the same way every time.

```bash
# One worktree per task, each on its own branch from main
skelpro agents spawn invoices-api auth-refactor --from main

# Three numbered worktrees for parallel attempts at the same task
skelpro agents spawn --count 3 --prefix try --from main

# A worktree plus a feature skeleton from a template
skelpro agents spawn invoices-api --scaffold feature-module --var featureName=invoices

skelpro agents list                      # name, branch, base, commits ahead, uncommitted changes
skelpro agents cleanup invoices-api      # remove the worktree and its branch
skelpro agents cleanup --merged          # remove every agent worktree with nothing unmerged
```

Example `list` output:

```
NAME           BRANCH               BASE  AHEAD  CHANGES  PATH
auth-refactor  agent/auth-refactor  main  1      3 files  ../myrepo.agents/auth-refactor
invoices-api   agent/invoices-api   main  4      clean    ../myrepo.agents/invoices-api
```

How it works:

- **Location:** worktrees go in a sibling folder, `../<repo>.agents/<name>`, so they never show up inside the repository or its search results.
- **Branches:** `agent/<name>`, validated with `git check-ref-format`.
- **Per-worktree setup:** `--install` installs dependencies. `--scaffold <template>` adds files from a named template (from `.skelpro/templates/`, `~/.skelpro/templates/` or your configured remote templates).
- **Untracked files:** worktrees start without untracked files such as `.env.local`. List the ones agents need in `.skelpro/config.json` (shared with the team) or `~/.skelpro/config.json`, and they're copied into each new worktree. `dir` changes where worktrees go:

```json
{ "agents": { "copy": [".env.local"], "dir": "../my-agents" } }
```

- **Tracking:** spawned worktrees are recorded in `.git/skelpro-agents.json` (inside `.git`, so never committed). `list` and `cleanup` only touch worktrees SkelPro created.

Safety:

- `cleanup` refuses a worktree with uncommitted changes, and refuses to delete a branch with commits that aren't in its base. Both need `--force`, and the message says exactly what would be lost. It exits with code 1 when it keeps anything.
- It never deletes a folder that Git doesn't list as one of its worktrees.
- Every Git command runs with argument arrays, never through a shell.

### Worktrees for new projects (deprecated)

`skelpro create <project> <template> --worktree --branch <name>` creates a new project as its own repository with a worktree beside it, and `skelpro cleanup <repoPath> <worktreePath> --branch <name>` removes it. It still works in v1.9, with a deprecation notice, and will be removed in v2.0: use `skelpro agents spawn` instead.

---

## Remote Template Requirements

Remote templates must:

- Return valid JSON.
- Follow the SkelPro template structure format.
- Be accessible through a direct URL.

Recommended format:

```
https://raw.githubusercontent.com/user/repository/main/template.json
```

---

## Update Notifications

SkelPro can notify users about new releases and important updates.

Update checks are cached to reduce unnecessary network requests and improve CLI performance.

---

## Contributing

Contributions, improvements, and bug reports are welcome.

1. Read [CONTRIBUTING.md](CONTRIBUTING.md).
2. Open an issue or submit a pull request.
3. Suggest new features and improvements.

Future versions may introduce additional AI-powered development workflows.

---

## License

SkelPro is licensed under the Apache License 2.0.

See the [LICENSE](LICENSE) file for details.
