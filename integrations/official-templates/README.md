# SkelPro official templates

Agent-ready starters for [SkelPro](https://github.com/SkelPro/skelpro). Each one declares its variables, describes its folder layout, includes structure rules for `skelpro check`, and gives coding agents instructions through a generated `AGENTS.md`.

| Template | Creates |
|---|---|
| `node-api` | An HTTP API in TypeScript on Node.js, with routes, services and tests |
| `cli-tool` | A command-line tool in TypeScript, ready to publish to npm |
| `python-package` | A Python package with `pyproject.toml`, a `src` layout and pytest |
| `feature-module` | A module (route, service, test) to add to an existing project with `--into` |

## Use them

Copy the ones you want into your repository's `.skelpro/templates/` (shared with the team) or `~/.skelpro/templates/` (just you), then:

```bash
skelpro list
skelpro create invoices-api node-api --var description="Invoices API"
skelpro create payments feature-module --into ./src/modules
```

Or use one straight from GitHub:

```bash
skelpro create invoices-api https://raw.githubusercontent.com/SkelPro/templates/main/node-api.json
```

To let agents (and `skelpro list`) find these by name without copying them, list them in `~/.skelpro/config.json`:

```json
{
  "templates": {
    "node-api": "https://raw.githubusercontent.com/SkelPro/templates/main/node-api.json",
    "cli-tool": "https://raw.githubusercontent.com/SkelPro/templates/main/cli-tool.json",
    "python-package": "https://raw.githubusercontent.com/SkelPro/templates/main/python-package.json",
    "feature-module": "https://raw.githubusercontent.com/SkelPro/templates/main/feature-module.json"
  }
}
```

## Quality bar

Every template here is tested in the SkelPro repository (`test/official-templates.test.ts`) on every change: it must match the template schema, create a project with its default variables, and that project must pass `skelpro check` with no errors.

## Publishing

These files live in `integrations/official-templates/` in the SkelPro repository and are meant to be published as their own repository, `SkelPro/templates`, so the raw URLs above work. Copy this folder's contents to that repository's root.
