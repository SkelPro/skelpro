# Using SkelPro with AI agents

Coding agents such as Claude Code, Codex, Cursor and GitHub Copilot can use SkelPro instead of improvising boilerplate: one call produces the team's exact project layout. Agents use SkelPro when three things are true:

1. **Something tells them when to use it:** the [Agent Skill](#the-agent-skill) and the "Creating new code" lines in each project's `AGENTS.md`.
2. **They can reach it:** the CLI with `--json` (agents already run shell commands) or the [MCP server](#mcp-server-setup) for typed tool calls.
3. **It beats writing the files by hand:** templates with variables, `nextSteps` in every result, and `skelpro check` to verify the work.

## The Agent Skill

The skill is a `SKILL.md` file in the open [Agent Skills](https://agentskills.io) format, which Claude Code, Codex, Gemini CLI, Cursor, GitHub Copilot and many other agents read. Agents load each skill's name and description at the start of a session, and the full instructions only when a task matches, so the description names the situations in the words people type: start, scaffold, bootstrap, set up or create a new project, service, package or module.

```bash
npx skelpro install-skill                 # this project (commit the result)
npx skelpro install-skill --global        # your personal folders, for every project
npx skelpro install-skill --agent copilot # also GitHub Copilot (.github/skills)
npx skelpro install-skill --agent all     # every folder below
```

| Agent | `--agent` | Project | Personal |
|---|---|---|---|
| Claude Code | `claude` (default) | `.claude/skills/skelpro/` | `~/.claude/skills/skelpro/` |
| Codex | `codex` (default) | `.agents/skills/skelpro/` | `~/.agents/skills/skelpro/` |
| Gemini CLI | `gemini` | `.agents/skills/skelpro/` (an alias of `.gemini/skills`) | `~/.agents/skills/skelpro/` |
| Cursor | `cursor` | `.cursor/skills/skelpro/` (it also reads `.claude/skills`) | `~/.cursor/skills/skelpro/` |
| GitHub Copilot | `copilot` | `.github/skills/skelpro/` | `~/.copilot/skills/skelpro/` |

The default (`claude` and `codex`) already reaches Claude Code, Codex, Gemini CLI and Cursor, because Gemini CLI reads `.agents/skills` and Cursor reads `.claude/skills`. Add `--agent copilot` for GitHub Copilot; it's not in the default because it writes into `.github/`. `--agent` takes several names, comma-separated or repeated. These folders come from each tool's documentation as of late 2026; if a tool doesn't pick the skill up, check its docs for the current location.

Project installs go to the repository root. Projects created from v2 templates and `skelpro init-agents` include the skill automatically (pass `--no-skill` to opt out).

The skill ships inside the npm package, so its instructions always match the CLI version you run. Each installed copy carries a marker comment with a hash of its contents: `install-skill` updates a copy that's unchanged since SkelPro wrote it, and leaves alone a copy you've edited (or another skill named `skelpro`) unless you pass `--force`.

**Why it's safe to install.** Agent skills are a new place for malicious code to hide, so treat any skill like a dependency. This one is built to be easy to trust:

- **Instructions only.** It's two Markdown files, with no scripts or binaries to run. Every command it tells the agent to run is a `skelpro` command you can read in the file.
- **Open source, and tied to a release.** It ships inside the npm package (published from this repository with provenance), and the marker comment records the exact SkelPro version and a hash of the contents.
- **Never overwrites your changes.** An edited copy is left alone unless you pass `--force`.
- **Conservative by design.** It tells agents to preview with `--dry-run`, never overwrite files, use only templates from `skelpro list`, and never pass `--force` or a template URL the user didn't give.

The skill tells agents to: list templates (`skelpro list --json`), read one (`skelpro info <template> --json`), preview (`create ... --dry-run --json`), create with `--yes`, follow `nextSteps`, and run `skelpro check --json` before finishing. It also tells them never to overwrite files, to use only templates from `skelpro list`, and to read `error.fix` when a command fails.

## MCP server setup

`skelpro mcp` runs SkelPro as an [MCP](https://modelcontextprotocol.io) server, so agents get typed tools: validated inputs, dry runs and structured errors, with no output parsing.

Print the setup for your client:

```bash
npx skelpro mcp --print-config          # JSON for Cursor, Claude Desktop and most others
npx skelpro mcp --print-config claude   # the Claude Code command
npx skelpro mcp --print-config codex    # the Codex command and config.toml entry
```

Most MCP clients accept the same JSON:

```bash
npx skelpro mcp --print-config
```

```json
{
  "mcpServers": {
    "skelpro": { "command": "npx", "args": ["-y", "skelpro", "mcp"] }
  }
}
```

The server runs in the folder the client starts it in (usually the open project), finds templates from there, and only creates projects inside it.

### Claude Code

```bash
claude mcp add skelpro -- npx -y skelpro mcp
```

Or share it with the team by putting the JSON above in `.mcp.json` at the repository root.

### Codex

```bash
codex mcp add skelpro -- npx -y skelpro mcp
```

Or add it to `~/.codex/config.toml` (or `.codex/config.toml` in a trusted project):

```toml
[mcp_servers.skelpro]
command = "npx"
args = ["-y", "skelpro", "mcp"]
```

Codex skills can declare MCP dependencies in an `agents/openai.yaml` file, but Codex documents that only for remote (HTTP) servers. SkelPro's server runs locally, so add it with the command above; the skill works without it, through the CLI.

### Claude Desktop

Add the JSON above to `claude_desktop_config.json` (Settings → Developer → Edit Config), then restart Claude Desktop. Claude Desktop doesn't start in a project folder, so add `--root` with the folder to work in:

```json
{
  "mcpServers": {
    "skelpro": { "command": "npx", "args": ["-y", "skelpro", "mcp", "--root", "/Users/you/code"] }
  }
}
```

### Cursor

Put the JSON above in `.cursor/mcp.json` in the project, or `~/.cursor/mcp.json` for every project.

### VS Code (GitHub Copilot)

VS Code uses a `servers` key. In `.vscode/mcp.json`:

```json
{
  "servers": {
    "skelpro": { "type": "stdio", "command": "npx", "args": ["-y", "skelpro", "mcp"] }
  }
}
```

### Windows

Some clients can't start `npx` directly on Windows. If the server doesn't start, use `"command": "cmd"` with `"args": ["/c", "npx", "-y", "skelpro", "mcp"]`.

### MCP Registry

SkelPro is listed in the official [MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.SkelPro/skelpro`, which clients and MCP directories use to find and install servers. The entry is [server.json](../server.json). After each npm release, the release workflow runs [mcp-registry.yml](../.github/workflows/mcp-registry.yml), which waits until npm serves the new version and then publishes `server.json` with that version. To register a version that is already on npm, run that workflow by hand: Actions → "Publish to the MCP Registry" → Run workflow, with the version.

## Tools

| Tool | Inputs | Returns |
|---|---|---|
| `list_templates` | `query?` | Name, description, origin and variables of each available template |
| `describe_template` | `template` | Its variables (type, default, pattern, options), files, layout, rules and `AGENTS.md`, if any |
| `scaffold_project` | `template`, `targetDir`, `variables?`, `dryRun?` (default `true`), `overwrite?` (default `false`) | The file plan; with `dryRun: false`, the files written |
| `check_structure` | `projectDir?` (default `.`), `template?`, `variables?` | The `skelpro check` report, plus `passed` |
| `update_project` | `projectDir?` (default `.`), `template?` (default: the name in `.skelpro.json`), `variables?`, `dryRun?` (default `true`), `force?` (default `false`) | Each file's change (`create`, `update`, `merge`, `conflict`, `delete`, `skip`) and the conflicts; with `dryRun: false`, the changes are written. Only named templates are used, never a URL or path from the project's files |
| `save_template` | `sourceDir`, `name`, `variables?`, `description?`, `include?`, `exclude?`, `overwrite?`, `inferLayout?` | Template path, file count, and every skipped path with the reason; with `inferLayout`, the layout's folders and which still need a purpose |

A typical exchange: the agent calls `list_templates`, picks one, calls `scaffold_project` (a dry run), shows you the plan, calls it again with `dryRun: false`, reads the new project's `AGENTS.md`, and later runs `check_structure` on its own work before saying it's done.

## Where templates come from

The server looks in three places, nearest first. When two have a template with the same name, the nearest one wins.

1. **`.skelpro/templates/` in the repository**: team templates, versioned with the code. SkelPro uses the nearest such folder at or above the server's folder. `save_template` saves here.
2. **`~/.skelpro/templates/`**: your personal templates.
3. **Remote templates listed in `~/.skelpro/config.json`**, for example a team's templates on GitHub:

```json
{
  "templates": {
    "node-api": "https://raw.githubusercontent.com/your-team/templates/main/node-api.json"
  },
  "limits": { "maxFiles": 2000, "maxBytes": 20971520 }
}
```

A template's name is its file name without `.json` (or its key in `templates`). Agents refer to templates by name only.

## Safety

| Rule | Why |
|---|---|
| **Templates by name only.** The server never fetches a URL an agent supplies; remote templates come only from `config.json`. | A prompt injection could otherwise point the agent at a malicious template. |
| **Allowed folders.** Projects are created, saved and checked only inside the folder the server started in, plus any `--root <folder>` (repeatable). Symlinks are resolved first, so a link can't lead outside. | An agent can't write to, or read into a template, anything else on your machine. |
| **Dry run by default.** `scaffold_project` returns the plan unless `dryRun: false`. | You see what will be created before it is. |
| **No overwrites.** Existing files are listed as `conflicts` and kept unless `overwrite: true`. Templates are never replaced by `save_template` unless `overwrite: true`. | Nothing you have is lost by accident. |
| **Limits.** At most 2,000 files and 20 MB per template, changeable with `limits` in `config.json`. | A huge or hostile template can't fill the disk. |
| **Paths stay inside the project**, even when they come from variable values. | Same checks as `skelpro create`. |
| **No scripts.** Templates can't run commands, and the server never installs dependencies. | A template that can run commands can install malware. |
| **Clean stdout.** Nothing but protocol messages is written to stdout: no banners, colours or update checks. | Stray output breaks the protocol. |

## Errors

Every tool error is structured, with a code, a message and usually a fix, so the agent can correct itself:

```json
{
  "error": {
    "code": "missing_variable",
    "message": "Missing required variable:\n  owner (string): owning team\nPass them with --var name=value or --vars file.json.",
    "fix": "Pass the listed variables in `variables`; describe_template shows each one's type and pattern.",
    "details": [{ "variable": "owner", "type": "string", "description": "owning team" }]
  }
}
```

| Code | Meaning |
|---|---|
| `template_not_found` | No template with that name; `fix` lists the available ones |
| `missing_variable`, `invalid_variable`, `unknown_variable` | Variable problems; `details` names each variable with its type, pattern and options |
| `invalid_template` | The template file itself is broken |
| `outside_allowed_roots` | The folder is outside what the server may touch; restart it with `--root` to allow more |
| `conflicts` | Files already exist; `details.conflicts` lists them |
| `limit_exceeded` | Too many files or bytes |
| `unsafe_path` | A template path would leave the project folder |
| `remote_fetch_failed` | A configured remote template couldn't be fetched |
| `not_found`, `invalid_input` | A missing folder, or a bad argument |

## Trying it without an agent

The [MCP Inspector](https://github.com/modelcontextprotocol/inspector) lets you call the tools by hand:

```bash
npx @modelcontextprotocol/inspector npx -y skelpro mcp
```
