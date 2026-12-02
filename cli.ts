#!/usr/bin/env node

// Must be first: stops with a clear message on Node.js versions SkelPro doesn't support.
import "./src/utils/require-node";
import { Command, Option } from "commander";
import path from "path";
import { VERSION } from "./src/utils/constant";
import main from "./src/index";
import {
  createProject,
  describeTemplate,
  printCreate,
  printSave,
  printUpdate,
  saveProject,
  updateFromTemplate,
  type TemplateInfo,
} from "./src/actions";
import { runCommand } from "./src/cli/output";
import { cleanupWorktree } from "./src/hooks/cleanupWorktree";
import { applyInitPlan, planInitAgents } from "./src/template/init-agents";
import { buildReport, exitCodeFor, listProjectPaths } from "./src/check/check";
import { loadCheckConfig } from "./src/check/config";
import { formatGithub, formatText } from "./src/check/format";
import { fixMissingFolders } from "./src/check/fix";
import { changedPaths, type CheckScope } from "./src/check/scope";
import {
  HOOK_KINDS,
  applyHooks,
  claudeStopHook,
  planHooks,
  type HookKind,
  type StopHookInput,
} from "./src/check/hooks";
import {
  agentStatuses,
  cleanupAgents,
  loadAgentsConfig,
  numberedNames,
  openRepo,
  spawnAgents,
} from "./src/agents/agents";
import { limitsFrom, loadConfig, skelproHome } from "./src/core/templates";
import { listTemplates, loadTemplate } from "./src/core/catalog";
import { scaffoldProject } from "./src/core/scaffold";
import { SkelproError } from "./src/core/errors";
import installDeps from "./src/hooks/installDeps";
import { SKILL_AGENTS, installSkill, parseSkillAgents } from "./src/skill/install";

// News and Updates...
import logUpdates, { updatesDisabled } from "./src/hooks/logUpdates";

const program = new Command();

/** Lets an option be given more than once: --include a --include b */
function collect(value: string, previous: string[]): string[] {
  return [...previous, value];
}

/** "Examples:" help text, shown by `skelpro <command> --help`. */
function examples(...lines: string[]): string {
  return `\nExamples:\n${lines.map((l) => `  $ ${l}`).join("\n")}\n`;
}

const JSON_HELP = "Print one JSON object on stdout (for agents and scripts)";
const rel = (p: string) => path.relative(process.cwd(), p) || ".";

program
  .name("skelpro")
  .usage("[options] [command]")
  .description("A fast and simple tool to set up your project structure in seconds.")
  .version(`Version ${VERSION}`, "-v, --version", "Output the version number")
  .option("-q, --quiet", "Don't print news or update notices")
  .addHelpText(
    "after",
    "\nRun `skelpro <command> --help` for examples. Add --json to any command for machine-readable output.\n",
  );

// ---------------------------------------------------------------- launch

program
  .command("launch")
  .description("Start the interactive menu (for people at a terminal)")
  .action(async () => {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      // Agents and scripts would hang on the menu forever.
      throw new SkelproError(
        "interactive_only",
        "skelpro launch is an interactive menu and needs a terminal.",
        "Use the commands directly: skelpro list, skelpro create, skelpro save. See skelpro --help.",
      );
    }
    await main();
  });

// ---------------------------------------------------------------- list

program
  .command("list")
  .description("List the templates available here (repository, personal and configured remote)")
  .option("--query <text>", "Only templates whose name or description contains this text")
  .option("--json", JSON_HELP)
  .addHelpText("after", examples("skelpro list", "skelpro list --query api --json"))
  .action((opt) =>
    runCommand("list", Boolean(opt.json), async () => {
      const templates = await listTemplates({ cwd: process.cwd(), query: opt.query });
      return {
        result: { templates },
        nextSteps: templates.length
          ? ["skelpro info <template> to see a template's variables", "skelpro create <name> <template> to use one"]
          : ["Add templates to .skelpro/templates/ in this repository or ~/.skelpro/templates/ (skelpro save creates them)"],
        text: () => {
          if (!templates.length) {
            console.log("No templates found.");
            console.log("Add .json templates to .skelpro/templates/ in this repository or to ~/.skelpro/templates/,");
            console.log("or list remote ones in ~/.skelpro/config.json. `skelpro save` turns a project into a template.");
            return;
          }
          const width = Math.max(4, ...templates.map((t) => t.name.length));
          console.log(`${"NAME".padEnd(width)}  ORIGIN  DESCRIPTION`);
          for (const t of templates) {
            const about = t.error ? `(unreadable: ${t.error.message})` : (t.description ?? "");
            console.log(`${t.name.padEnd(width)}  ${t.origin.padEnd(6)}  ${about}`.trimEnd());
          }
        },
      };
    }),
  );

// ---------------------------------------------------------------- info

function printInfo(info: TemplateInfo, label: string): void {
  console.log(`${info.name ?? label} (template v${info.version})`);
  if (info.description) console.log(info.description);

  const vars = Object.entries(info.variables);
  console.log(`\nVariables${vars.length ? "" : ": none"}`);
  for (const [name, def] of vars) {
    const details = [
      def.type,
      def.default !== undefined ? `default ${JSON.stringify(def.default)}` : name === "projectName" ? "default: project name" : "required",
      def.options ? `one of ${def.options.join("|")}` : "",
      def.pattern ? `pattern ${def.pattern}` : "",
    ].filter(Boolean);
    console.log(`  ${name}  ${details.join(", ")}${def.description ? `  - ${def.description}` : ""}`);
  }

  console.log(`\nFiles (${info.files.length})`);
  for (const file of info.files.slice(0, 50)) console.log(`  ${file}`);
  if (info.files.length > 50) console.log(`  ...and ${info.files.length - 50} more`);

  const layout = Object.entries(info.layout);
  if (layout.length) {
    console.log(`\nLayout (${layout.length})`);
    for (const [p, entry] of layout) {
      const notes = [entry.naming, entry.required ? "required" : "", entry.$when ? `when ${entry.$when}` : ""]
        .filter(Boolean)
        .join(", ");
      console.log(`  ${p}/  ${entry.purpose}${notes ? `  [${notes}]` : ""}`);
    }
  }

  if (info.rules.length) {
    console.log(`\nRules (${info.rules.length})`);
    for (const rule of info.rules) {
      const what =
        "forbid" in rule
          ? `forbid ${rule.forbid}`
          : "mustNotImport" in rule
            ? `${rule.from} must not import ${rule.mustNotImport}`
            : `${rule.match} expects ${rule.expect}`;
      console.log(`  ${rule.id}  ${what}  [${rule.severity}]`);
    }
  }

  if (info.version === 2) {
    const agentFiles = [
      ...(info.hasAgentsFile ? ["AGENTS.md", ...(info.agents?.pointerFiles ?? [])] : []),
      ".skelpro.json",
    ];
    console.log(`\nGenerated for agents: ${agentFiles.join(", ")}`);
  }
}

program
  .command("info <template>")
  .description("Show a template's name, description, variables and files")
  .option("--json", JSON_HELP)
  .addHelpText(
    "after",
    examples("skelpro info node-api", "skelpro info ./templates/node-api.json --json") +
      "\n<template> is a name from `skelpro list`, a path to a template file, or a URL.\n",
  )
  .action((template, opt) =>
    runCommand("info", Boolean(opt.json), async () => {
      const info = await describeTemplate(template);
      return {
        result: info,
        nextSteps: [`skelpro create <name> ${template} --var name=value --dry-run to preview a project`],
        text: () => printInfo(info, template),
      };
    }),
  );

// ---------------------------------------------------------------- create

program
  .command("create <projectName> <template>")
  .description("Create a project from a template (a name from `skelpro list`, a file, or a URL)")
  .option("--var <name=value>", "Set a template variable (repeatable)", collect, [])
  .option("--vars <file>", "Read template variables from a JSON file")
  .option("-y, --yes", "Use defaults and never prompt; missing variables are an error")
  .option("--dry-run", "Show the files that would be created, without writing anything")
  .option("-f, --force", "Replace files that already exist (otherwise SkelPro refuses)")
  .option("-i, --install", "Install dependencies after creating the project")
  .option("-w, --worktree", "Create as a new repository with a worktree (deprecated; use skelpro agents spawn)")
  .option("-b, --branch <branchName>", "Git branch name for --worktree")
  .option("--into <dir>", "Add the template's files to this existing folder (a feature module); <projectName> becomes projectName")
  .option("--no-skill", "Don't add the SkelPro Agent Skill (.claude/skills, .agents/skills) to the project")
  .option("--json", JSON_HELP)
  .addHelpText(
    "after",
    examples(
      "skelpro create invoices-api node-api --var port=8080",
      "skelpro create invoices-api node-api --var port=8080 --dry-run --json",
      "skelpro create my-app ./templates/react-app.json --yes --install",
      "skelpro create payments feature-module --into ./src/modules --var featureName=payments --yes",
    ) + "\nMissing variables are prompted for at a terminal; with --yes or --json they are an error that lists what's needed.\n",
  )
  .action((projectName, template, opt) =>
    runCommand("create", Boolean(opt.json), async () => {
      const outcome = await createProject({
        template,
        name: projectName,
        vars: opt.var,
        varsFile: opt.vars,
        yes: Boolean(opt.yes),
        interactive: !opt.json,
        dryRun: Boolean(opt.dryRun),
        force: Boolean(opt.force),
        install: Boolean(opt.install),
        worktree: Boolean(opt.worktree),
        branch: opt.branch,
        skill: opt.skill,
        into: opt.into,
      });
      return { ...outcome, text: () => printCreate(outcome) };
    }),
  );

// ---------------------------------------------------------------- update

program
  .command("update [projectPath]")
  .description("Bring a project up to date with the latest version of its template, keeping your changes")
  .option("--template <template>", "Template to update to (name, file or URL); default: the one in .skelpro.json")
  .option("--var <name=value>", "Value for a variable the new template version adds (repeatable)", collect, [])
  .option("--dry-run", "Show what would change, without writing anything")
  .option("--check", "Exit 1 if an update is available, without writing (for CI)")
  .option("-f, --force", "Update even if the project has uncommitted changes")
  .option("--json", JSON_HELP)
  .addHelpText(
    "after",
    examples("skelpro update --dry-run", "skelpro update", "skelpro update ./invoices-api --var region=eu --json", "skelpro update --check") +
      "\nFiles only the template changed are replaced; files only you changed are kept; files both changed are merged,\n" +
      "with conflict markers where the changes clash. Exit codes: 0 done, 1 conflicts to resolve (or --check: update available).\n",
  )
  .action((projectPath, opt) =>
    runCommand("update", Boolean(opt.json), async () => {
      const outcome = await updateFromTemplate({
        projectPath,
        template: opt.template,
        vars: opt.var,
        dryRun: Boolean(opt.dryRun),
        check: Boolean(opt.check),
        force: Boolean(opt.force),
      });
      return { ...outcome, text: () => printUpdate(outcome) };
    }),
  );

// ---------------------------------------------------------------- save

program
  .command("save <templateName> <projectPath>")
  .description("Save a project folder as a reusable template (<templateName>.json)")
  .option("--include <glob>", "Always keep paths matching this glob (repeatable)", collect, [])
  .option("--exclude <glob>", "Also skip paths matching this glob (repeatable)", collect, [])
  .option("--var <name=value>", "Replace this value with {{name}} to make a v2 template (repeatable)", collect, [])
  .option("--description <text>", "Description for a v2 template")
  .option("--infer-layout", "Make an agent-ready v2 template: layout and rules from .skelpro.json, or inferred from the folders")
  .option("--dry-run", "Show what would be saved, without writing the template")
  .option("-f, --force", "Replace an existing template file")
  .option("--json", JSON_HELP)
  .addHelpText(
    "after",
    examples(
      "skelpro save node-api ./my-api",
      "skelpro save node-api ./my-api --var projectName=my-api --var port=3000",
      "skelpro save node-api ./my-api --infer-layout --var projectName=my-api",
      "skelpro save .skelpro/templates/node-api ./my-api --dry-run --json",
    ),
  )
  .action((templateName, projectPath, opt) =>
    runCommand("save", Boolean(opt.json), () => {
      const outcome = saveProject({
        templateName,
        projectPath,
        include: opt.include,
        exclude: opt.exclude,
        vars: opt.var,
        description: opt.description,
        dryRun: Boolean(opt.dryRun),
        force: Boolean(opt.force),
        inferLayout: Boolean(opt.inferLayout),
      });
      const { result } = outcome;
      return {
        result,
        warnings: outcome.warnings,
        nextSteps: result.dryRun
          ? ["Run the same command without --dry-run to save the template."]
          : [
              ...(result.layout?.todo.length ? [`Replace the TODO purposes in the "layout" of ${rel(result.templatePath)}`] : []),
              `skelpro info ${rel(result.templatePath)} to check it`,
              "Commit the template so the team can use it",
            ],
        text: () => printSave({ result, warnings: [] }),
      };
    }),
  );

// ---------------------------------------------------------------- init-agents

program
  .command("init-agents [projectPath]")
  .description("Add AGENTS.md, pointer files and .skelpro.json to an existing project")
  .option("--pointer <file>", "Another pointer file linking to AGENTS.md, besides CLAUDE.md (repeatable)", collect, [])
  .option("--no-pointers", "Don't add any pointer files, not even CLAUDE.md")
  .option("--dry-run", "Show what would change without writing anything")
  .option("-f, --force", "Regenerate an existing .skelpro.json")
  .option("--no-skill", "Don't install the SkelPro Agent Skill for Claude Code and Codex")
  .option("--json", JSON_HELP)
  .addHelpText("after", examples("skelpro init-agents", "skelpro init-agents ./shop-api --dry-run", "skelpro init-agents --pointer GEMINI.md"))
  .action((projectPath, opt) =>
    runCommand("init-agents", Boolean(opt.json), () => {
      // CLAUDE.md always (it imports AGENTS.md for Claude Code), plus any --pointer files.
      const pointerFiles = opt.pointers ? [...new Set(["CLAUDE.md", ...opt.pointer])] : [];
      const plan = planInitAgents(projectPath ?? ".", {
        pointerFiles,
        force: Boolean(opt.force),
        skelproVersion: VERSION,
      });
      if (!opt.dryRun) applyInitPlan(plan);
      const skill = opt.skill ? installSkill({ cwd: plan.root, dryRun: Boolean(opt.dryRun) }) : [];

      const touched = plan.changes.filter((c) => c.action !== "skip").map((c) => c.path);
      const withTodos = touched.filter((p) => p === "AGENTS.md" || p === ".skelpro.json");
      const nextSteps = opt.dryRun
        ? ["Run the same command without --dry-run to make these changes."]
        : withTodos.length
          ? [`Replace the TODOs in ${withTodos.join(" and ")} with what each folder is for, then commit.`]
          : [];

      return {
        result: {
          projectDir: plan.root,
          dryRun: Boolean(opt.dryRun),
          changes: plan.changes.map((c) => ({ path: c.path, action: c.action, ...(c.action === "skip" ? { reason: c.reason } : {}) })),
          layoutFolders: Object.keys(plan.layout).length,
          skill,
        },
        nextSteps,
        text: () => {
          const verb = { create: "create", append: "update", replace: "replace", skip: "skip" } as const;
          console.log(opt.dryRun ? "Dry run, nothing written:" : `Setting up ${plan.root} for coding agents:`);
          for (const change of plan.changes) {
            const why = change.action === "skip" ? ` (${change.reason})` : "";
            console.log(`  ${verb[change.action].padEnd(7)} ${change.path}${why}`);
          }
          for (const s of skill) console.log(`  ${s.action.padEnd(7)} ${rel(s.path)} (Agent Skill for ${s.agent})${s.reason ? `: ${s.reason}` : ""}`);
          if (opt.dryRun) return;
          console.log(
            withTodos.length
              ? `\nNext: replace the TODOs in ${withTodos.join(" and ")} with what each folder is for, then commit.`
              : "\nNothing to add.",
          );
        },
      };
    }),
  );

// ---------------------------------------------------------------- check

program
  .command("check [projectPath]")
  .description("Check a project's structure against its layout and rules")
  .option("--template <template>", "Check against a template (name, file or URL) instead of .skelpro.json")
  .option("--var <name=value>", "Template variable, with --template (repeatable)", collect, [])
  .option("--json", JSON_HELP)
  .option("--format <format>", "Output format: text, json or github", "text")
  .option("--strict", "Fail on warnings too, not just errors")
  .option("--fix", "Create missing required folders (never moves, renames or deletes)")
  .option("--staged", "Only report problems in staged files (for pre-commit hooks)")
  .option("--changed", "Only report problems in staged, unstaged and untracked files")
  .addOption(new Option("--hook <agent>", "Run as an agent hook (claude: a Claude Code Stop hook; see install-hooks)").hideHelp())
  .addHelpText(
    "after",
    examples("skelpro check", "skelpro check --json", "skelpro check --format github", "skelpro check --staged") +
      "\nExit codes: 0 clean, 1 problems found (warnings only with --strict), 2 the check couldn't run.\n",
  )
  .action(async (projectPath, opt) => {
    if (opt.hook !== undefined) return runClaudeHook(opt.hook);
    const format: string = opt.json ? "json" : opt.format;
    return runCommand(
      "check",
      format === "json",
      async () => {
        const dir = path.resolve(projectPath ?? ".");
        if (!["text", "json", "github"].includes(format)) {
          throw new Error(`Unknown --format "${format}"; use text, json or github.`);
        }
        if (opt.staged && opt.changed) throw new Error("Use either --staged or --changed, not both.");
        const vars: Record<string, string> = {};
        for (const pair of opt.var as string[]) {
          const eq = pair.indexOf("=");
          if (eq <= 0) throw new Error(`Invalid --var "${pair}": use --var name=value.`);
          vars[pair.slice(0, eq)] = pair.slice(eq + 1);
        }
        if (Object.keys(vars).length && !opt.template) throw new Error("--var only applies with --template.");

        let templateJson: unknown;
        let templateSource: string | undefined;
        if (opt.template) {
          const loaded = await loadTemplate(opt.template, { cwd: process.cwd() });
          templateJson = loaded.json;
          templateSource = loaded.source;
        }
        const loaded = await loadCheckConfig(dir, { template: templateSource, templateJson, vars });

        const kind: CheckScope | undefined = opt.staged ? "staged" : opt.changed ? "changed" : undefined;
        const scope = kind ? { kind, files: changedPaths(dir, kind) } : undefined;

        let project = listProjectPaths(dir);
        let fixed: string[] | undefined;
        if (opt.fix) {
          fixed = fixMissingFolders(dir, loaded.config, project);
          project = listProjectPaths(dir); // check again, after the fix
        }

        const report = buildReport(loaded.config, project, loaded.template, { scope, fixed });
        const exitCode = exitCodeFor(report, Boolean(opt.strict));
        const passed = exitCode === 0;
        const naming = report.findings.filter((f) => f.suggestion).map((f) => f.suggestion!);

        return {
          result: { ...report, passed },
          exitCode,
          ...(passed
            ? {}
            : {
                error: {
                  code: "structure_problems",
                  message: `${report.counts.error} error(s) and ${report.counts.warn} warning(s) found`,
                  fix: "Fix each finding in result.findings, then run skelpro check again.",
                },
              }),
          nextSteps: passed
            ? []
            : [
                ...(report.findings.some((f) => f.rule === "required") ? ["skelpro check --fix creates missing required folders"] : []),
                ...naming,
              ],
          text: () =>
            process.stdout.write(
              format === "github" ? formatGithub(report, path.basename(dir)) : formatText(report, path.basename(dir)),
            ),
        };
      },
      // 2 = SkelPro couldn't run the check, as opposed to 1 = the project has problems.
      { errorExitCode: 2 },
    );
  });

/**
 * `skelpro check --hook claude`, run by Claude Code when Claude finishes.
 * Reads the hook's JSON on stdin; prints a "block" decision when files
 * Claude changed have errors. Always exits 0: a hook problem must never
 * get in the way.
 */
async function runClaudeHook(agent: string): Promise<void> {
  if (agent !== "claude") {
    console.error(`Unknown --hook "${agent}"; the only one is claude.`);
    return;
  }
  let raw = "";
  if (!process.stdin.isTTY) {
    for await (const chunk of process.stdin) raw += chunk;
  }
  let input: StopHookInput = {};
  try {
    input = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    // not JSON: treat as no input
  }
  const decision = await claudeStopHook(input, process.cwd());
  if (decision) process.stdout.write(`${JSON.stringify(decision)}\n`);
}

// ---------------------------------------------------------------- install-hooks

program
  .command("install-hooks [projectPath]")
  .description("Run skelpro check automatically: a Claude Code Stop hook, a Git pre-commit hook and a GitHub Actions workflow")
  .option("--only <kinds>", `Only these, comma-separated: ${HOOK_KINDS.join(", ")}`)
  .option("--dry-run", "Show what would change without writing anything")
  .option("--json", JSON_HELP)
  .addHelpText(
    "after",
    examples("skelpro install-hooks", "skelpro install-hooks --dry-run", "skelpro install-hooks --only claude,github") +
      "\nExisting files are added to (Claude settings, Husky) or left alone with the snippet to add; nothing is overwritten.\n",
  )
  .action((projectPath, opt) =>
    runCommand("install-hooks", Boolean(opt.json), () => {
      const kinds = opt.only ? String(opt.only).split(",").map((k) => k.trim()) : [...HOOK_KINDS];
      const unknown = kinds.filter((k) => !(HOOK_KINDS as readonly string[]).includes(k));
      if (unknown.length) throw new Error(`Unknown --only ${unknown.join(", ")}; use ${HOOK_KINDS.join(", ")}.`);

      const plan = planHooks(projectPath ?? ".", kinds as HookKind[]);
      if (!opt.dryRun) applyHooks(plan);
      const changes = plan.changes.map((c) => (c.action === "skip" ? c : { kind: c.kind, path: c.path, action: c.action }));
      const written = plan.changes.filter((c) => c.action !== "skip");
      const snippets = plan.changes.filter((c) => c.action === "skip" && c.snippet);

      return {
        result: { root: plan.root, dryRun: Boolean(opt.dryRun), changes },
        nextSteps: [
          ...(opt.dryRun && written.length ? ["Run the same command without --dry-run to write these files."] : []),
          ...(!opt.dryRun && written.length ? ["Commit the new and changed files so the whole team gets the hooks (.git/hooks stays local)."] : []),
          ...snippets.map((c) => `Add the snippet shown for ${c.path} yourself`),
        ],
        text: () => {
          console.log(opt.dryRun ? `Dry run in ${rel(plan.root)}, nothing written:` : `Hooks in ${rel(plan.root)}:`);
          for (const c of plan.changes) {
            const what = c.action === "skip" ? `skip    ${c.path}  (${c.reason})` : `${c.action.padEnd(7)} ${c.path}`;
            console.log(`  ${c.kind.padEnd(6)}  ${what}`);
            if (c.action === "skip" && c.snippet) console.log(c.snippet.replace(/^/gm, "            "));
          }
        },
      };
    }),
  );

// ---------------------------------------------------------------- agents

const agents = program
  .command("agents")
  .description("Create, list and clean up isolated Git worktrees for coding agents, one per task");

agents
  .command("spawn [names...]")
  .description("Create a worktree on its own agent/<name> branch for each name")
  .option("--from <ref>", "Branch, tag or commit to start from (default: the current branch)")
  .option("--count <n>", "Create n numbered worktrees for parallel attempts at the same task")
  .option("--prefix <prefix>", "Name prefix for --count", "try")
  .option("--scaffold <template>", "Add a feature skeleton from this named template to each worktree")
  .option("--var <name=value>", "Template variable for --scaffold (repeatable)", collect, [])
  .option("-i, --install", "Install dependencies in each worktree")
  .option("--json", JSON_HELP)
  .addHelpText(
    "after",
    examples(
      "skelpro agents spawn invoices-api auth-refactor --from main",
      "skelpro agents spawn --count 3 --prefix try --from main",
      "skelpro agents spawn invoices-api --scaffold feature-module --var featureName=invoices",
    ),
  )
  .action((names: string[], opt) =>
    runCommand("agents spawn", Boolean(opt.json), async () => {
      const home = skelproHome();
      const repo = openRepo(process.cwd());
      const config = loadAgentsConfig(repo, home);

      if (opt.count !== undefined && names.length) throw new Error("Use either names or --count, not both.");
      const toSpawn = opt.count !== undefined ? numberedNames(repo, opt.prefix, Number(opt.count)) : names;
      if (opt.var.length && !opt.scaffold) throw new Error("--var only applies with --scaffold.");

      // Load the template before creating anything, so a typo fails fast.
      const limits = limitsFrom(loadConfig(home));
      const template = opt.scaffold ? await loadTemplate(opt.scaffold, { cwd: repo.root, home }) : undefined;
      const variables: Record<string, string> = {};
      for (const pair of opt.var as string[]) {
        const eq = pair.indexOf("=");
        if (eq <= 0) throw new Error(`Invalid --var "${pair}": use --var name=value.`);
        variables[pair.slice(0, eq)] = pair.slice(eq + 1);
      }

      const created: Array<{ name: string; branch: string; base: string; path: string; scaffoldedFiles?: number }> = [];
      for (const agent of spawnAgents(repo, { names: toSpawn, from: opt.from, config })) {
        const entry: (typeof created)[number] = { name: agent.name, branch: agent.branch, base: agent.base, path: agent.path };
        if (template) {
          const result = await scaffoldProject({
            json: template.json,
            source: template.source,
            targetDir: agent.path,
            variables,
            dryRun: false,
            overwrite: false,
            limits,
          });
          entry.scaffoldedFiles = result.files.length;
        }
        if (opt.install) await installDeps(agent.path);
        created.push(entry);
      }

      return {
        result: { created },
        nextSteps: created.map((a) => `cd ${rel(a.path)}`),
        text: () => {
          for (const a of created) {
            console.log(`Created ${a.name}: branch ${a.branch} from ${a.base}, at ${rel(a.path)}`);
            if (a.scaffoldedFiles !== undefined) console.log(`  added ${a.scaffoldedFiles} file(s) from ${opt.scaffold}`);
          }
        },
      };
    }),
  );

agents
  .command("list")
  .description("List agent worktrees: branch, base, commits ahead, uncommitted changes")
  .option("--json", JSON_HELP)
  .addHelpText("after", examples("skelpro agents list", "skelpro agents list --json"))
  .action((opt) =>
    runCommand("agents list", Boolean(opt.json), () => {
      const statuses = agentStatuses(openRepo(process.cwd()));
      return {
        result: { agents: statuses },
        nextSteps: statuses.length ? [] : ["skelpro agents spawn <name> creates one"],
        text: () => {
          if (!statuses.length) {
            console.log("No agent worktrees. Create one with: skelpro agents spawn <name>");
            return;
          }
          const rows = statuses.map((s) => [
            s.name,
            s.branch,
            s.base,
            String(s.ahead),
            s.state === "missing"
              ? "missing"
              : s.state === "detached"
                ? "not a worktree"
                : s.changes
                  ? `${s.changes} file${s.changes > 1 ? "s" : ""}`
                  : "clean",
            rel(s.path),
          ]);
          const header = ["NAME", "BRANCH", "BASE", "AHEAD", "CHANGES", "PATH"];
          const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
          for (const row of [header, ...rows]) console.log(row.map((c, i) => c.padEnd(widths[i])).join("  ").trimEnd());
        },
      };
    }),
  );

agents
  .command("cleanup [names...]")
  .description("Remove agent worktrees and their branches (refuses to lose work without --force)")
  .option("--merged", "Remove every agent worktree whose branch has no commits beyond its base")
  .option("-f, --force", "Discard uncommitted changes and delete unmerged branches")
  .option("--json", JSON_HELP)
  .addHelpText("after", examples("skelpro agents cleanup invoices-api", "skelpro agents cleanup --merged"))
  .action((names: string[], opt) =>
    runCommand("agents cleanup", Boolean(opt.json), () => {
      const result = cleanupAgents(openRepo(process.cwd()), {
        names,
        merged: Boolean(opt.merged),
        force: Boolean(opt.force),
      });
      const kept = result.refused.length > 0;
      return {
        result,
        ...(kept
          ? {
              exitCode: 1,
              error: {
                code: "kept_work",
                message: `Kept ${result.refused.length} worktree(s) that would have lost work: ${result.refused.map((r) => r.name).join(", ")}`,
                fix: "Commit or merge the work first, or rerun with --force to discard it.",
              },
            }
          : {}),
        text: () => {
          for (const name of result.removed) console.log(`Removed ${name}`);
          for (const { name, reason } of result.refused) console.error(`Kept ${name}: ${reason}`);
          if (!result.removed.length && !kept) console.log("Nothing to clean up.");
        },
      };
    }),
  );

// ---------------------------------------------------------------- deprecated cleanup

program
  .command("cleanup <repoPath> <worktreePath>")
  .description("Remove a worktree made by create --worktree (deprecated; use skelpro agents cleanup)")
  .option("-b, --branch <branchName>", "Also delete this branch")
  .option("-f, --force", "Discard uncommitted changes and delete the branch even if unmerged")
  .option("--json", JSON_HELP)
  .action((repoPath, worktreePath, opt) =>
    runCommand("cleanup", Boolean(opt.json), () => {
      cleanupWorktree(repoPath, worktreePath, { branch: opt.branch, force: Boolean(opt.force) });
      return {
        result: { removed: path.resolve(worktreePath), ...(opt.branch ? { branch: opt.branch } : {}) },
        text: () => {},
      };
    }),
  );

// ---------------------------------------------------------------- install-skill

program
  .command("install-skill")
  .description("Install the SkelPro Agent Skill so coding agents (Claude Code, Codex, Gemini CLI, Cursor, Copilot) know when to use SkelPro")
  .option("-g, --global", "Install in your personal folders (~/.claude/skills, ~/.agents/skills...) for all projects")
  .option(
    "--agent <agents>",
    `Which agents (repeatable or comma-separated): ${SKILL_AGENTS.join(", ")} or all. Default: claude,codex, which Gemini CLI and Cursor read too`,
    collect,
    [],
  )
  .option("-f, --force", "Replace a copy you edited, or a skill named skelpro that SkelPro didn't install")
  .option("--dry-run", "Show what would change without writing anything")
  .option("--json", JSON_HELP)
  .addHelpText(
    "after",
    examples("skelpro install-skill", "skelpro install-skill --global", "skelpro install-skill --agent copilot", "skelpro install-skill --agent all") +
      "\nProject installs go to .claude/skills/skelpro/ and .agents/skills/skelpro/ at the repository root (plus .cursor/skills or\n" +
      ".github/skills for --agent cursor or copilot); commit them to share with the team.\n" +
      "An installed copy is only replaced when it's unchanged since SkelPro wrote it, unless you pass --force.\n",
  )
  .action((opt) =>
    runCommand("install-skill", Boolean(opt.json), () => {
      const agents = parseSkillAgents(opt.agent);
      const results = installSkill({
        global: Boolean(opt.global),
        agents: agents.length ? agents : undefined,
        force: Boolean(opt.force),
        dryRun: Boolean(opt.dryRun),
      });
      const skipped = results.filter((r) => r.action === "skipped");
      return {
        result: { dryRun: Boolean(opt.dryRun), skills: results },
        warnings: skipped.map((r) => `${r.path}: ${r.reason}`),
        nextSteps:
          opt.global || opt.dryRun
            ? []
            : [`Commit ${results.map((r) => rel(r.path)).join(", ")} so everyone's agents get the skill`],
        text: () => {
          if (opt.dryRun) console.log("Dry run, nothing written:");
          for (const r of results) {
            const who = [r.agent, ...(r.sharedWith ?? [])].join("+");
            console.log(`  ${r.action.padEnd(9)} ${who.padEnd(12)} ${r.path}${r.reason ? ` (${r.reason})` : ""}`);
          }
        },
      };
    }),
  );

// ---------------------------------------------------------------- mcp

/** Setup snippets for MCP clients (`skelpro mcp --print-config <client>`). */
function mcpClientConfig(client: string): string {
  switch (client) {
    case "json":
      return `${JSON.stringify({ mcpServers: { skelpro: { command: "npx", args: ["-y", "skelpro", "mcp"] } } }, null, 2)}\n`;
    case "claude":
      return [
        "# Claude Code: run this once (add --scope project to share it via .mcp.json):",
        "claude mcp add skelpro -- npx -y skelpro mcp",
        "",
      ].join("\n");
    case "codex":
      return [
        "# Codex: run this once,",
        "codex mcp add skelpro -- npx -y skelpro mcp",
        "",
        "# or add this to ~/.codex/config.toml (or .codex/config.toml in a trusted project):",
        "[mcp_servers.skelpro]",
        'command = "npx"',
        'args = ["-y", "skelpro", "mcp"]',
        "",
      ].join("\n");
    default:
      throw new Error(`Unknown client "${client}" for --print-config; use json, claude or codex.`);
  }
}

program
  .command("mcp")
  .description("Start the MCP server on stdio, for coding agents (Claude, Cursor, Copilot...)")
  .option(
    "--root <folder>",
    "Another folder the server may create projects in (repeatable; the current folder is always allowed)",
    collect,
    [],
  )
  .option(
    "--print-config [client]",
    "Print setup for an MCP client, then exit: json (default; Cursor, Claude Desktop and most others), claude or codex",
  )
  .addHelpText(
    "after",
    examples("skelpro mcp --print-config", "skelpro mcp --print-config claude", "skelpro mcp --print-config codex"),
  )
  .action(async (opt) => {
    if (opt.printConfig !== undefined) {
      process.stdout.write(mcpClientConfig(opt.printConfig === true ? "json" : String(opt.printConfig)));
      return;
    }
    // Loaded only here, so other commands don't pay for the SDK.
    const { runStdioServer } = await import("./src/mcp/server");
    await runStdioServer({ cwd: process.cwd(), roots: opt.root });
  });

// ---------------------------------------------------------------- news

// Runs after every command completes successfully
program.hook("postAction", async (_program, actionCommand) => {
  // stdout is the MCP protocol channel: never print anything after `mcp` starts.
  if (actionCommand.name() === "mcp") return;
  // Machine-readable output must stay parseable: no banner after --json or --format json/github.
  const opts = actionCommand.opts();
  const machineReadable = opts.json || (opts.format !== undefined && opts.format !== "text");
  if (updatesDisabled(program.opts().quiet) || machineReadable) return;
  try {
    await logUpdates();
  } catch {
    // Never break CLI because update checking failed
  }
});

async function run() {
  if (!process.argv.slice(2).length) {
    program.outputHelp();
    return;
  }

  try {
    await program.parseAsync(process.argv);
  } catch (error) {
    // Errors outside runCommand (e.g. launch). Agents and CI rely on the exit code.
    const fix = error instanceof SkelproError && error.fix ? `\nFix: ${error.fix}` : "";
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}${fix}`);
    process.exitCode = 1;
  }
}

run();
