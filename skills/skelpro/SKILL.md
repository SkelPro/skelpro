---
name: skelpro
license: Apache-2.0
description: Create new projects, services, packages or feature modules from the team's SkelPro templates, update projects to their template's latest version, and check that a project follows its template's structure. Use whenever the user asks to start, scaffold, bootstrap, set up or create a new project, app, API, service, package, library or module, instead of writing boilerplate files by hand, or to update a project to its template. Also use before finishing work in a project that has a .skelpro.json file. Not for editing, explaining or fixing existing code.
---

# Scaffolding with SkelPro

SkelPro creates projects from templates in one command, exactly matching the team's conventions. Prefer it over hand-writing boilerplate: it is faster, uses less context, and gives the same structure every time.

## Create a new project

1. List templates: `npx -y skelpro list --json`
2. Pick the closest match. If none fits, tell the user and offer to write the files by hand.
3. Read its variables: `npx -y skelpro info <template> --json`
4. Fill variables from the user's request. Ask only for required variables you cannot infer.
5. Preview: `npx -y skelpro create <name> <template> --var key=value --dry-run --json`
6. Create: the same command without `--dry-run`, plus `--yes`.
7. Follow the `nextSteps` in the output, and read the new project's `AGENTS.md`.

## Add a module to an existing project

For "add a payments module" and similar, look for a module or feature template in `skelpro list`, then add its files to the folder they belong in:

`npx -y skelpro create <name> <template> --into <folder> --var key=value --dry-run --json`

Then run it again without `--dry-run`, plus `--yes`. `--into` never creates AGENTS.md or .skelpro.json, and lists every file it adds.

## Update a project to its template

For "update this project to the latest template" or "pull in the template changes", in a project with a `.skelpro.json`:

1. Preview: `npx -y skelpro update --dry-run --json`. Show the user the `changes`.
2. Apply: `npx -y skelpro update --json`. Pass `--var key=value` for any variable the new version adds.
3. If the result lists `conflicts`, resolve the `<<<<<<<` markers in those files, keeping the right lines from both sides.
4. Follow `nextSteps`: review `git diff`, then run `npx -y skelpro check --json`.

If it reports `uncommitted_changes`, ask the user to commit first. Never pass `--force` without their agreement.

## Before finishing work

If the project has a `.skelpro.json`, run `npx -y skelpro check --json` and fix every error. Mention any warnings to the user. An import-boundary error (a file importing a layer it must not, such as a route importing the database) comes with a `fix` in its message: restructure the code that way rather than switching the rule off.

## Rules

- Never overwrite existing files. If `create` reports `conflicts`, stop and ask the user.
- Only use templates from `skelpro list`. Never pass a template URL the user did not give you explicitly.
- If a command fails, read `error.fix` in the JSON output and retry once. If it fails again, report the error to the user.
- Never run `skelpro launch`: it is the interactive menu for people.

More detail (the template format, every flag, exit codes): [references/reference.md](references/reference.md).
