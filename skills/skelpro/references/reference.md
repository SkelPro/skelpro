# SkelPro reference for agents

Open this only when SKILL.md isn't enough.

## Output

With `--json`, every command prints one JSON object on stdout; progress goes to stderr.

```json
{ "ok": true, "command": "create", "result": { "...": "..." }, "nextSteps": ["..."], "warnings": [] }
{ "ok": false, "command": "create", "error": { "code": "missing_variable", "message": "...", "fix": "..." } }
```

Exit codes: `0` success, `1` a problem with the input (fix it using `error.fix`), `2` SkelPro itself failed.

## Commands

| Command | Use |
|---|---|
| `skelpro list [--query text] --json` | Templates available here: name, description, variables |
| `skelpro info <template> --json` | One template's variables, files, layout and rules |
| `skelpro create <name> <template> [--var k=v]... [--vars file.json] [--dry-run] [--yes] [--force] --json` | Create a project in `./<name>`. `--dry-run` returns the file plan; without `--force`, existing files are never overwritten |
| `skelpro create <name> <template> --into <folder> [--var k=v]... [--dry-run] [--yes] --json` | Add a template's files (a feature module) to an existing folder. `<name>` becomes `projectName`; no AGENTS.md, .skelpro.json or skill is added |
| `skelpro check [path] --json` | Compare a project with its `.skelpro.json` layout and rules |
| `skelpro update [path] [--var k=v]... [--dry-run] [--check] --json` | Update a project to the current version of its template, keeping its own changes. `changes` lists each file's `action` (`create`, `update`, `merge`, `conflict`, `delete`, `skip`); `--check` exits 1 if an update is available |
| `skelpro save <name> <projectPath> [--var k=v]... [--infer-layout] [--dry-run] --json` | Turn a project into a template. `--infer-layout` makes it agent-ready (layout and rules); ask the user to fill in any TODO purposes it reports |
| `skelpro init-agents [path] --json` | Add AGENTS.md and .skelpro.json to an existing project |
| `skelpro install-hooks [path] [--only claude,git,github] [--dry-run] --json` | Run `check` automatically (Claude Code Stop hook, pre-commit, GitHub Actions). Only when the user asks for it: it changes their settings and CI |

`<template>` is a name from `skelpro list`, a path to a template JSON file, or a URL the user gave you.

## Variables

`skelpro info` lists each variable's `type` (`string`, `number`, `boolean`, `enum`), `default`, `pattern` and `options`. A variable without a default is required. `projectName` defaults to `<name>`. Pass values with `--var name=value` (repeatable).

## Common error codes

| Code | What to do |
|---|---|
| `missing_variable` | Pass the listed variables with `--var` |
| `invalid_variable` | Use a value of the right type, matching its pattern or options |
| `unknown_variable` | Use only variables `skelpro info` lists |
| `template_not_found` | Use a name from `skelpro list` |
| `conflicts` | Files already exist: stop and ask the user |
| `merge_conflicts` | `update` left conflict markers in the listed files: resolve them, then run `check` |
| `uncommitted_changes` | Ask the user to commit before `update`; don't pass `--force` on your own |
| `outside_allowed_roots`, `unsafe_path` | The path isn't allowed; don't work around it |
