# SkelPro template reference

A SkelPro template is a JSON file that describes a project's files and folders. There are two formats:

- **v1**: a plain file tree, copied exactly. This is what `skelpro save` produces without `--var`, and every template made before v1.7 is v1.
- **v2**: the same tree inside an envelope that adds a name, a description and **variables**. File contents and file names can use `{{placeholders}}`, and files can be optional.

A template is v2 when it has `"skelpro": 2`. Anything without a `skelpro` key is read as v1, so existing templates keep working and are never rendered.

## A complete v2 example

```json
{
  "$schema": "https://raw.githubusercontent.com/SkelPro/skelpro/main/schema/template-v2.json",
  "skelpro": 2,
  "name": "node-api",
  "description": "Express API with TypeScript, Vitest and Docker",
  "variables": {
    "projectName": { "type": "string", "description": "npm package name", "pattern": "^[a-z0-9-]+$" },
    "description": { "type": "string", "default": "" },
    "port": { "type": "number", "default": 3000 },
    "includeDocker": { "type": "boolean", "default": true },
    "database": { "type": "enum", "options": ["none", "postgres", "sqlite"], "default": "none" }
  },
  "files": {
    "package.json": "{\n  \"name\": \"{{projectName}}\",\n  \"description\": \"{{description}}\"\n}",
    "src": {
      "server.ts": "app.listen({{port}});",
      "{{pascal projectName}}Service.ts": "export class {{pascal projectName}}Service {}"
    },
    "Dockerfile": { "$when": "includeDocker", "$content": "FROM node:22-alpine\n" },
    "src/db": { "$when": "database != 'none'", "client.ts": "// {{database}} client" }
  }
}
```

`skelpro create my-api ./node-api.json --var database=postgres` creates `my-api/src/MyApiService.ts`, a `Dockerfile` and `src/db/client.ts`, with `my-api` in `package.json` and port `3000` in `server.ts`.

## Envelope fields

| Field | Required | Meaning |
|---|---|---|
| `skelpro` | yes | Always `2`. |
| `files` | yes | The file tree (see below). |
| `name` | no | Shown by `skelpro info`. |
| `description` | no | Shown by `skelpro info`. |
| `variables` | no | Values the template asks for. |
| `worktree` | no | `true` always creates the project as a Git worktree. |
| `version` | no | The template's own version (such as `"1.2.0"`), recorded in `.skelpro.json`. |
| `layout` | no | What each folder is for. See [Agent-ready templates](#agent-ready-templates). |
| `rules` | no | Structure rules for `skelpro check`. See [Agent-ready templates](#agent-ready-templates). |
| `agents` | no | Instructions for coding agents. See [Agent-ready templates](#agent-ready-templates). |
| `$schema` | no | Link to the JSON Schema, for editor autocomplete and checking. |

## Files

Inside `files`, each key is a file or folder name:

- **A string** is a file; the string is its content.
- **An object** is a folder containing more entries.
- **An object with `$content`** is a file that has a condition (see [Optional files](#optional-files-when)).

Names may contain `/` to create nested folders in one key (`"src/db"`). Names starting with `$` are reserved. Absolute paths and `..` segments are refused, even when they come from a variable value, so a template can never write outside the project folder.

Binary files (images, fonts, PDFs) are stored as base64 data URIs (`data:image/png;base64,...`). `skelpro save` does this for you, and they are never rendered.

## Variables

Each variable has a `type`:

| Type | Example definition | Notes |
|---|---|---|
| `string` | `{ "type": "string", "pattern": "^[a-z0-9-]+$" }` | `pattern` is optional. |
| `number` | `{ "type": "number", "default": 3000 }` | |
| `boolean` | `{ "type": "boolean", "default": true }` | Accepts `true/false`, `yes/no`, `1/0`. |
| `enum` | `{ "type": "enum", "options": ["none", "postgres"] }` | Value must be one of `options`. |

Every type can also have a `description` (shown in prompts and by `skelpro info`) and a `default`. A variable without a default is **required**.

### Built-in variables

These are always available, without declaring them:

| Name | Value |
|---|---|
| `projectName` | The project name given to `skelpro create` (the last part of the path). If you declare `projectName`, you can add a `pattern` or `description`, and `--var projectName=...` overrides it. |
| `year` | The current year, for example `2026`. |
| `date` | Today's date as `YYYY-MM-DD`. |

## Placeholders

`{{name}}` inserts a variable's value. It works in file contents **and** in file and folder names.

### Case helpers

`{{helper name}}` inserts the value converted to another naming style. Words are split on spaces, punctuation and camelCase boundaries.

| Placeholder | `my-api` becomes |
|---|---|
| `{{kebab projectName}}` | `my-api` |
| `{{snake projectName}}` | `my_api` |
| `{{camel projectName}}` | `myApi` |
| `{{pascal projectName}}` | `MyApi` |
| `{{upper projectName}}` | `MY_API` |

### Writing a literal `{{`

Vue, Handlebars and GitHub Actions files use `{{ }}` themselves. Write `\{{` to output a literal `{{`. In JSON the backslash itself must be escaped, so it looks like this:

```json
"deploy.yml": "token: \\{{ secrets.TOKEN }}"
```

which produces `token: {{ secrets.TOKEN }}`. `skelpro save --var` escapes existing `{{` for you.

Placeholders are deliberately simple: a name, or a helper and a name. Anything else, such as `{{ name.length }}`, is an error. Templates can't run code.

## Optional files (`$when`)

Add `$when` to a folder, or use `{ "$when": ..., "$content": ... }` for a single file:

```json
"Dockerfile": { "$when": "includeDocker", "$content": "FROM node:22\n" },
"src/db": { "$when": "database != 'none'", "client.ts": "..." }
```

A condition is one of:

| Condition | True when |
|---|---|
| `name` | the value is truthy (not `false`, `0` or empty) |
| `!name` | the value is falsy |
| `name == 'value'` | the value equals `value` |
| `name != 'value'` | the value doesn't equal `value` |

Numbers and `true`/`false` can be written without quotes (`port == 3000`). There are no `&&`, `||` or other expressions.

## Using templates

### Creating a project

```bash
skelpro create my-api ./node-api.json --var port=8080 --var database=postgres
skelpro create my-api ./node-api.json --vars answers.json      # {"port": 8080, "database": "postgres"}
skelpro create my-api ./node-api.json --yes                    # accept all defaults, never prompt
```

`--var` overrides values from `--vars`. Anything still missing is **prompted for** when you're at a terminal. With `--yes`, or when SkelPro isn't running in a terminal (agents, CI), a missing required variable is an error that lists what's needed:

```
Error: Missing required variable:
  owner (string): team that owns it
Pass them with --var name=value or --vars file.json.
```

Values are checked against their type, `pattern` and `options`, and unknown variable names are an error. All of this happens before any file is written.

### Inspecting a template

```bash
skelpro info ./node-api.json          # name, description, variables and files
skelpro info ./node-api.json --json   # the same, as JSON (for scripts and agents)
```

### Turning a project into a v2 template

```bash
skelpro save node-api ./my-api --var projectName=my-api --var port=3000 --description "Express API"
```

Every occurrence of each value is replaced with a placeholder, in file contents and in file names:

- `my-api` becomes `{{projectName}}`, and its case variants become helpers: `MyApi` → `{{pascal projectName}}`, `my_api` → `{{snake projectName}}`, and so on.
- Numbers are replaced only as whole numbers, so `3000` doesn't touch `30001`.
- Existing `{{` in your files is escaped as `\{{`.
- The `variables` block is written for you. Each value becomes the default, except `projectName`, which defaults to the name given to `create`.

`save` prints how many replacements it made for each variable and in which files. **Read it**: a short or common value (such as `api`) can match more than you intended. Booleans can't be substituted this way, since every `true` in the project would change; add boolean variables and `$when` blocks by hand.

### An agent-ready template in one step: `--infer-layout`

```bash
skelpro save node-api ./my-api --infer-layout --var projectName=my-api
```

`--infer-layout` makes a v2 template with a [layout](#layout), so every project created from it gets an `AGENTS.md` describing its folders and a `.skelpro.json` that `skelpro check` can enforce. It works with or without `--var`.

- **A project with a `.skelpro.json`** (made by SkelPro, or set up with `init-agents`): its layout and rules go into the template as they are, so the purposes your team wrote are kept.
- **Any other project:** the layout is inferred from its folders, like [`init-agents`](#existing-projects-skelpro-init-agents) does: every top-level folder, plus one level inside `src`, `app`, `lib`, `packages`, `apps` and `services`. Each purpose is `TODO: describe what belongs here`, and `save` tells you which ones to fill in, because agents read them. Where every file in a folder clearly follows one naming style (`UserCard.tsx` and `OrderList.tsx` → PascalCase), the folder gets that `naming`; one-word names like `index.ts` alone don't decide anything.
- **Files SkelPro writes on `create` are left out**, so the template doesn't carry stale copies: `.skelpro.json`, the default `CLAUDE.md`, the installed skill, and the generated "Project layout" and "Creating new code" sections of `AGENTS.md`. Your own text in `AGENTS.md` is kept, with a `<!-- skelpro:layout -->` marker where the layout was. A `CLAUDE.md` you wrote yourself is kept too.
- `--var` placeholders apply to the layout and rules as well, so `src/my_api` becomes `src/{{snake projectName}}` everywhere.

## Agent-ready templates

Coding agents work better when a project tells them its conventions. A v2 template can describe its layout and give agents instructions, and SkelPro writes them into every project it creates:

```
my-api/
├── AGENTS.md        # instructions + a generated "Project layout" section
├── CLAUDE.md        # imports AGENTS.md (@AGENTS.md) so Claude Code reads it
├── .skelpro.json    # manifest: template, variables, layout and rules
├── .skelpro/base-template.json   # the template as it was used, for `skelpro update`
├── .claude/skills/skelpro/   # the SkelPro Agent Skill, for Claude Code
├── .agents/skills/skelpro/   # the same skill, for Codex
└── ...project files
```

[AGENTS.md](https://agents.md) is a plain-markdown convention that many coding agents read. Some tools read their own file instead, so SkelPro adds **pointer files** that lead to `AGENTS.md` rather than repeating it:

- **`CLAUDE.md`** is always added, because Claude Code reads `CLAUDE.md` and not `AGENTS.md`. It contains an `@AGENTS.md` line, which Claude Code's import syntax turns into the full contents of `AGENTS.md` in every session.
- A template can list more in `pointerFiles`, such as `GEMINI.md`. Each gets one line linking to `AGENTS.md`.

### Example

```json
{
  "skelpro": 2,
  "name": "node-api",
  "version": "1.0.0",
  "variables": {
    "database": { "type": "enum", "options": ["none", "postgres"], "default": "none" }
  },
  "files": {
    "src": { "routes": {}, "services": {}, "index.ts": "" },
    "tests": {}
  },
  "layout": {
    "src/routes": { "purpose": "HTTP route handlers, one file per resource", "naming": "kebab-case" },
    "src/services": { "purpose": "Business logic; no HTTP or database imports" },
    "src/db": { "purpose": "Database client and queries only", "$when": "database != 'none'" },
    "tests": { "purpose": "Integration tests", "required": true }
  },
  "rules": [
    { "id": "colocated-unit-tests", "match": "src/**/*.ts", "expect": "src/**/*.test.ts", "severity": "warn" },
    { "id": "no-root-scripts", "forbid": "*.js", "except": ["*.config.js"], "severity": "error" }
  ],
  "agents": {
    "instructions": "Use pnpm. Run `pnpm test` before finishing. Never edit generated files in src/gen.",
    "pointerFiles": ["CLAUDE.md"]
  }
}
```

With the default `database` of `none`, `skelpro create my-api` writes this `AGENTS.md`:

```markdown
# my-api

Use pnpm. Run `pnpm test` before finishing. Never edit generated files in src/gen.

## Project layout

- `src/routes/`: HTTP route handlers, one file per resource (kebab-case names)
- `src/services/`: business logic; no HTTP or database imports
- `tests/`: integration tests (required)

## Creating new code

- New projects, services and modules: use the `skelpro` skill, or run `npx -y skelpro list` to see templates. Do not hand-write boilerplate a template already provides.
- Before finishing any task, run `npx -y skelpro check` and fix all errors.
```

`src/db` is left out because its `$when` is false. With `--var database=postgres` it would be listed too.

### `layout`

Keys are folder paths. Each entry has:

| Field | Required | Meaning |
|---|---|---|
| `purpose` | yes | What the folder is for, in one line. |
| `naming` | no | File naming convention: `kebab-case`, `camelCase`, `PascalCase`, `snake_case` or `UPPER_CASE`. |
| `required` | no | `true` if the folder must exist. |
| `$when` | no | Only include this entry when the condition holds (same syntax as for files). |

Paths and purposes can use `{{placeholders}}`. The layout is the single source of truth: SkelPro writes it into `AGENTS.md` and records it in `.skelpro.json`, and [`skelpro check`](#checking-a-project-skelpro-check) checks projects against it, so the docs and the checks can't disagree.

### `rules`

Rules describe structure that [`skelpro check`](#checking-a-project-skelpro-check) enforces. There are three kinds:

| Kind | Fields | Example |
|---|---|---|
| Expected companion | `match`, `expect` | every `src/**/*.ts` should have a `src/**/*.test.ts` |
| Forbidden files | `forbid`, optional `except` | no `*.js` in the root, except `*.config.js` |
| Import boundary | `from`, `mustNotImport`, optional `except`, `fix` | nothing in `src/routes/**` imports `src/db/**` |

Every rule needs a kebab-case `id`. `severity` is `error`, `warn` or `info`; it defaults to `error` for forbid and import rules and `warn` for the others.

For an expected-companion rule, the file names in `match` and `expect` must each contain exactly one `*` (`*.ts` and `*.test.ts`), so SkelPro can work out each file's companion. The folders map by their fixed prefix: with `src/**/*.ts` and `tests/**/*.test.ts`, `src/a/b.ts` should have `tests/a/b.test.ts`. Python's `__init__.py` and `__main__.py` never need a companion.

**Import boundaries** keep a project's layers apart, which is where coding agents most often take shortcuts (a route that queries the database directly, a service that imports HTTP code):

```json
{
  "id": "routes-use-services",
  "from": "src/routes/**",
  "mustNotImport": "src/db/**",
  "fix": "call a function in src/services/ instead of the database layer"
}
```

`skelpro check` then reports each offending import with its line number and the `fix`:

```
error  src/routes/users.ts  imports src/db/client.ts (line 2): call a function in src/services/ instead of the database layer  [routes-use-services]
```

- `from` selects the files to scan; `except` lists importing files that are allowed anyway.
- It reads JavaScript and TypeScript (`import`, `export … from`, `require()`, `import()`) and Python (`import`, `from … import`), ignoring comments. Other files are skipped, as are files over 1 MB.
- Relative imports are resolved like Node and TypeScript do (`../db/client` finds `client.ts` or `client/index.ts`; `./x.js` finds `x.ts`). Python modules are looked up from the project root and from `src/`.
- Imports of packages (`react`, `os`) never match. Path aliases such as `@/db` aren't resolved yet, so use relative imports for code a rule needs to see.
- It's a quick text scan, not a compiler, so unusual syntax can slip through. Treat it as a guard rail, not a proof.

### `agents`

| Field | Meaning |
|---|---|
| `instructions` | Conventions for agents, written near the top of `AGENTS.md`. May use `{{placeholders}}`. |
| `pointerFiles` | More files that point to `AGENTS.md`, such as `["GEMINI.md"]`. Each contains one line with a link that works from its folder. `CLAUDE.md` is always added, so listing it is optional. |

### Writing your own `AGENTS.md`

A template can include an `AGENTS.md` in `files`. SkelPro keeps its content, adds `instructions` after it, and appends the generated layout section at the end. To put the layout somewhere else, add this line where it should go:

```markdown
<!-- skelpro:layout -->
```

If the template also contains a pointer file itself (including `CLAUDE.md`), the template's own file is kept. Add `@AGENTS.md` to your own `CLAUDE.md` so Claude Code still reads the conventions.

### The `.skelpro.json` manifest

Every project created from a v2 template gets a `.skelpro.json`. It records:

- the template's `name`, `version` and `source` (a path relative to the project, or the URL without any query string, so access tokens aren't committed),
- the SkelPro version and the date it was created,
- the values used for the template's variables,
- the resolved `layout` and `rules`, with `$when` and placeholders applied.

This lets `skelpro check` work months later without the original template. Commit it with the project. Templates can't include their own `.skelpro.json`; it's always generated.

Next to it, `.skelpro/base-template.json` keeps a copy of the template exactly as the project was made from it. `skelpro update` compares against it to tell your changes from the template's (see [Updating a project](#updating-a-project-skelpro-update)). Commit it too. `save` and `check` ignore it.

v1 templates don't get any of these files, so they keep producing exactly what they contain.

### Existing projects: `skelpro init-agents`

Most work happens in projects that weren't made with SkelPro. `init-agents` adds the same files to them:

```bash
skelpro init-agents                      # in the project folder; adds AGENTS.md, CLAUDE.md, .skelpro.json
skelpro init-agents ./shop-api --dry-run # show what would change, write nothing
skelpro init-agents --pointer GEMINI.md --pointer .cursor/rules/agents.mdc
skelpro init-agents --no-pointers        # no CLAUDE.md or other pointer files
skelpro init-agents --no-skill           # don't install the Agent Skill
```

It infers a starting layout from the folders that exist: every top-level folder, plus one level inside `src`, `app`, `lib`, `packages`, `apps` and `services`. Folders that `save` would skip (`node_modules`, build output, anything in `.gitignore`) and hidden folders are left out. Each purpose is written as `TODO: describe what belongs here`, and the instructions as a TODO too, for you to replace:

```markdown
# shop-api

TODO: describe how to build, test and run this project, and any conventions agents must follow.

## Project layout

- `src/`: TODO: describe what belongs here
- `src/routes/`: TODO: describe what belongs here
- `tests/`: TODO: describe what belongs here

## Creating new code

- New projects, services and modules: use the `skelpro` skill, or run `npx -y skelpro list` to see templates. Do not hand-write boilerplate a template already provides.
- Before finishing any task, run `npx -y skelpro check` and fix all errors.
```

It never overwrites your work:

| Already there | What happens |
|---|---|
| `AGENTS.md` | Kept. The layout section is appended (or put at a `<!-- skelpro:layout -->` marker), unless it already has a `## Project layout` section, in which case it's left alone. |
| `CLAUDE.md` | Kept. An `@AGENTS.md` line is added at the end if it doesn't import `AGENTS.md` already, so Claude Code reads the conventions. |
| Any other pointer file | Left alone. |
| `.skelpro.json` | The command stops: the project is already set up. `--force` regenerates the manifest only. |

The purposes live in both `AGENTS.md` and `.skelpro.json`; fill in both before committing.

## Adding a module to an existing project

Most work happens inside projects that already exist: "add a payments module", "add an orders service". A **feature-module template** holds just the files one module needs, and `--into` adds them to a folder in the current project:

```bash
skelpro create payments feature-module --into ./src/modules --dry-run   # preview
skelpro create payments feature-module --into ./src/modules             # add the files
```

`<name>` (here `payments`) becomes `projectName`, so the template can use `{{kebab projectName}}`, `{{pascal projectName}}` and so on. With `--into`:

- the folder must already exist;
- existing files are never replaced unless you pass `--force`; a dry run lists any conflicts;
- no `AGENTS.md`, `.skelpro.json` or Agent Skill is added, since the project has its own;
- the output lists every file added;
- `--worktree` and `--install` don't apply.

A feature-module template is an ordinary v2 template. This one adds a route, a service and a test:

```json
{
  "skelpro": 2,
  "name": "feature-module",
  "description": "A feature module: route, service and test",
  "files": {
    "{{kebab projectName}}": {
      "{{kebab projectName}}.routes.ts": "import { {{camel projectName}}Service } from \"./{{kebab projectName}}.service\";\n",
      "{{kebab projectName}}.service.ts": "export const {{camel projectName}}Service = {};\n",
      "{{kebab projectName}}.test.ts": "import { {{camel projectName}}Service } from \"./{{kebab projectName}}.service\";\n"
    }
  }
}
```

`skelpro create payments feature-module --into ./src/modules` then adds `src/modules/payments/payments.routes.ts`, `payments.service.ts` and `payments.test.ts`. In the MCP server, the same thing is `scaffold_project` with `addToExisting: true`.

## Updating a project: `skelpro update`

Templates improve: a new lint rule, a CI fix, an extra folder. `skelpro update` brings a project made from a template up to date with the template's current version, without losing the project's own changes.

```bash
skelpro update --dry-run        # in the project folder: what would change
skelpro update                  # apply it
skelpro update --var region=eu  # values for variables the new version adds
skelpro update --check          # exit 1 if an update is available (for CI)
```

It finds the template where `.skelpro.json` says it came from (its `source`, or else its `name` in `skelpro list`); pass `--template <name|path|url>` to use another.

For every file, it compares three versions: the file as the **old** template made it (from `.skelpro/base-template.json`), as the **new** template makes it, and as it is in **your** project now:

| What changed | What update does |
|---|---|
| Only the template | Writes the new version (`update`) |
| Only your project | Keeps yours |
| Both, on different lines | Merges them (`merge`) |
| Both, on the same lines | Writes both, with conflict markers (`conflict`) |
| The template added a file | Creates it (`create`) |
| The template removed a file you didn't change | Deletes it (`delete`) |
| The template removed a file you changed, or changed a file you deleted | Leaves it alone and says why (`skip`) |

Conflicts look like Git's:

```
<<<<<<< yours
{ "port": 4000 }
=======
{ "port": 5000 }
>>>>>>> template 1.1.0
```

Edit each one to keep the right lines, remove the markers, then run `skelpro check`. Merging uses `git merge-file`, so Git must be installed.

`.skelpro.json` takes the new template's version, layout, rules and variables (keeping fields you added, such as `ignore`), and gets an `updatedAt` date. `{{date}}` and `{{projectName}}` keep the values from when the project was created, so they don't show up as changes.

Safety:

- In a Git repository, update refuses to run while the project has uncommitted changes, so you can always review it with `git diff` and undo it. `--force` skips this.
- Template paths are checked like `create`'s: nothing is written outside the project.
- Projects created before SkelPro had `update` have no `.skelpro/base-template.json`. For them, update only adds new files and lists files that differ, without touching them. Afterwards they have one, and later updates merge normally.

Exit codes: `0` done, or nothing to do; `1` conflicts to resolve (`merge_conflicts`), uncommitted changes, or with `--check`, an update is available (`update_available`). In the MCP server, the same thing is `update_project`, which is a dry run unless `dryRun: false`.

## Checking a project: `skelpro check`

`skelpro check` compares a project's structure with its layout and rules and reports drift. It looks at paths and names only, never file contents, and walks the project with the same ignore rules as `save`, so `node_modules`, build output and anything in `.gitignore` are skipped.

```bash
skelpro check                              # uses ./.skelpro.json
skelpro check ./my-api                     # another folder
skelpro check --template ./node-api.json   # check against a template directly
skelpro check --json                       # machine-readable, for agents and tools
skelpro check --format github              # inline annotations on pull requests
skelpro check --strict                     # warnings fail too
skelpro check --fix                        # create missing required folders
skelpro check --staged                     # only staged files (pre-commit hooks)
```

Example output:

```
skelpro check: node-api v2 -- 2 errors, 1 warning, 1 note

  error  scripts.js                not allowed in project root                  [no-root-scripts]
  error  tests/                    required folder is missing                   [required]
  warn   src/routes/UserRoutes.ts  use kebab-case: user-routes.ts               [naming]
  info   helpers/                  isn't in the layout; did you mean src/lib/?  [unknown-folder]

Suggested fixes (not run):
  git mv "src/routes/UserRoutes.ts" "src/routes/user-routes.ts"
```

### What it checks

| Check | Comes from | Example finding | Severity |
|---|---|---|---|
| Required folders | `layout` entries with `"required": true` | `tests/` is missing | error |
| Forbidden files | `rules` with `forbid` | `scripts.js` in the root | the rule's (default error) |
| Naming | `layout` entries with `naming` (files directly in that folder) | `src/routes/UserRoutes.ts` should be kebab-case | warn |
| Expected companions | `rules` with `match` and `expect` | `src/services/billing.ts` has no `billing.test.ts` | the rule's (default warn) |
| Import boundaries | `rules` with `from` and `mustNotImport` | `src/routes/users.ts` imports `src/db/client.ts` (line 2) | the rule's (default error) |
| Unknown top-level folders | anything not covered by `layout` (hidden folders are skipped) | `helpers/` isn't in the layout; did you mean `src/lib/`? | info |
| TODO purposes | purposes left as `TODO` by `init-agents` | `tests/` purpose is still a TODO | info |

For a naming problem, `check` prints the `git mv` command that would fix it, but never runs it.

### Exit codes

| Code | Meaning |
|---|---|
| `0` | No errors. Warnings and notes don't fail the check unless you pass `--strict`. |
| `1` | Errors found (or warnings, with `--strict`). |
| `2` | SkelPro couldn't run the check: no `.skelpro.json`, an invalid manifest or template, or a bad option. |

### Fixing problems: `--fix`

`--fix` creates each missing required folder, with an empty `.gitkeep` inside so Git can commit it, then checks again and reports what's left. It never moves, renames or deletes anything: for a naming problem it prints the `git mv` that would fix it, for you (or an agent) to run.

### Only what changed: `--staged` and `--changed`

`--staged` reports only problems in the files `git commit` would commit, which is what a pre-commit hook needs. `--changed` also includes unstaged and untracked files. Both need a Git repository and work in a project inside a bigger repository.

They limit what is *reported*, not what is looked at: an expected-companion check still sees the whole project, so an unchanged `billing.test.ts` still counts. Findings about the project as a whole, such as a missing required folder, aren't about any change and only show up in a full check.

### Automatically: `skelpro install-hooks`

One command sets up all three places `check` should run, so nobody (person or agent) has to remember it:

```bash
skelpro install-hooks             # in the project folder
skelpro install-hooks --dry-run   # show what would change
skelpro install-hooks --only claude,github
```

| Hook | File | What it does |
|---|---|---|
| `claude` | `.claude/settings.json` | A Claude Code **Stop hook**. When Claude finishes, it checks the files Claude changed; if they break a rule, Claude is sent back with the problems and how to fix them. |
| `git` | `.husky/pre-commit` if the project uses Husky, else `.git/hooks/pre-commit` | Runs `check --staged` before every commit. |
| `github` | `.github/workflows/skelpro-check.yml` | Runs `check --format github` on pull requests and pushes to `main`, with annotations on the pull request. |

It never overwrites anything. Existing Claude settings and Husky hooks get the new entry added, keeping what's there. A project that uses the pre-commit framework, an existing plain Git hook, or settings that aren't valid JSON are left alone, and the output shows the snippet to add yourself. Running it again changes nothing. The files go at the root of the Git repository; for a project in a subfolder, the commands point at that folder. Commit them so the whole team gets the hooks (`.git/hooks` is local to your clone).

How the Claude Code hook behaves:

- **Only what Claude changed.** It checks staged, unstaged and untracked files, so Claude isn't sent after problems that were there before it started. Outside Git, it checks the whole project.
- **Errors only.** Warnings don't hold Claude back.
- **No loops.** If Claude is already continuing because of this hook, the next stop goes through.
- **Never in the way.** Outside a SkelPro project, or if the check itself can't run, the hook does nothing.

It runs `npx -y skelpro check --hook claude`, which reads the hook input Claude Code sends and answers in its format.

### In CI

Add one step to a GitHub Actions workflow (or let `install-hooks` write the whole workflow). Problems show up as annotations on the pull request, and errors fail the job:

```yaml
- name: Check project structure
  run: npx skelpro check --format github
```

Add `--strict` to fail on warnings too.

### As a pre-commit hook

Pick whichever fits how the project already runs hooks.

A plain Git hook, in `.git/hooks/pre-commit` (make it executable with `chmod +x`):

```sh
#!/bin/sh
npx --no-install skelpro check --staged
```

With [Husky](https://typicode.github.io/husky/), in `.husky/pre-commit`:

```sh
npx --no-install skelpro check --staged
```

With the [pre-commit](https://pre-commit.com/) framework, in `.pre-commit-config.yaml`:

```yaml
repos:
  - repo: local
    hooks:
      - id: skelpro-check
        name: skelpro check
        entry: npx --no-install skelpro check --staged
        language: system
        pass_filenames: false
```

`--no-install` uses the project's own copy of SkelPro (add it with `npm install --save-dev skelpro`) instead of downloading it on every commit.

### Switching a rule off for some paths

Add an `ignore` block to `.skelpro.json`. Keys are rule ids (the name in brackets in the output); values are path globs. `"*"` switches every rule off for those paths:

```json
"ignore": {
  "naming": ["src/routes/LegacyRoutes.ts"],
  "colocated-unit-tests": ["src/gen/**"],
  "*": ["experiments/**"]
}
```

This lets a team adopt a rule gradually without fixing every old file first.

### `--template`

`--template <path or URL>` checks against a template's layout and rules instead of `.skelpro.json`. Its placeholders are filled from the variable values recorded in the project's `.skelpro.json` (if there is one), then from `--var name=value`, then from the template's defaults. The `ignore` block in `.skelpro.json` still applies.

## Editor support

Add the `$schema` line to get autocomplete and inline errors in VS Code and other editors that understand JSON Schema:

```json
"$schema": "https://raw.githubusercontent.com/SkelPro/skelpro/main/schema/template-v2.json"
```

`skelpro save --var` adds it automatically. The schema also ships in the npm package at `node_modules/skelpro/schema/template-v2.json`.

## What templates can't do

Templates can't run commands. There are no post-create scripts: a template that can run commands can install malware. Installing dependencies only happens when you pass `--install` to `create`.
