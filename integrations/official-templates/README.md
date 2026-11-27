# SkelPro official templates

Agent-ready starters for [SkelPro](https://github.com/SkelPro/skelpro). Each one declares its variables, describes its folder layout, includes structure rules for `skelpro check`, and gives coding agents instructions through a generated `AGENTS.md`.

| Template | Creates |
|---|---|
| `node-api` | An HTTP API in TypeScript on Node.js, with routes, services, tests, Docker and CI |
| `fastapi-service` | An HTTP API in Python with FastAPI, with routes, services, pytest, Docker and CI |
| `go-service` | An HTTP service in Go (standard library only), with handlers, services, tests, Docker and CI |
| `cli-tool` | A command-line tool in TypeScript, ready to publish to npm |
| `python-package` | A Python package with `pyproject.toml`, a `src` layout and pytest |
| `feature-module` | A module (route, service, test) to add to an existing project with `--into` |

## Production-ready by default

The three service templates (`node-api`, `fastapi-service`, `go-service`) start with what usually gets added later, often inconsistently:

| Variable | Default | Adds |
|---|---|---|
| `docker` | `true` | A multi-stage `Dockerfile` that runs as a non-root user, and a `.dockerignore` |
| `ci` | `true` | `.github/workflows/ci.yml`: install, build, test, then `skelpro check` with pull request annotations |
| `specs` | `false` | A `specs/` folder for spec-driven development (below) |

Each also has a `.env.example` and a single place that reads settings from the environment, a `.gitignore` that keeps `.env` out of Git, and layout rules that keep HTTP code out of the business logic. Turn the extras off with `--var docker=false --var ci=false`.

## Spec-driven development: `--var specs=true`

Adds a `specs/` folder for writing down what a feature should do before anyone, person or agent, builds it:

```
specs/
├── README.md          # how the team uses specs
├── constitution.md    # the rules every change follows
└── _template/         # copy to 001-feature-name/ for each feature
    ├── spec.md        # the problem and acceptance criteria: what, not how
    ├── plan.md        # how it will be built in this codebase
    └── tasks.md       # small, testable steps
```

The generated `AGENTS.md` tells coding agents to read a feature's spec and plan before writing code. One folder per feature with `spec.md`, `plan.md` and `tasks.md` is the same shape GitHub Spec Kit uses.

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
    "fastapi-service": "https://raw.githubusercontent.com/SkelPro/templates/main/fastapi-service.json",
    "go-service": "https://raw.githubusercontent.com/SkelPro/templates/main/go-service.json",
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
