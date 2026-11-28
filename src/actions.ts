/**
 * What `create`, `save` and `info` do, as functions that return results
 * instead of printing. The CLI turns a result into text or JSON; the
 * interactive menu (src/index.ts) prints the text form.
 */
import fs from "fs";
import path from "path";
import { toneLevel } from "tonelog";
import type { IgnoreOptions } from "./utils/ignore";
import { listPaths, parseTemplate, type ParsedTemplate, type Variables } from "./template/render";
import { askForVariables, canPrompt } from "./template/prompt";
import { loadTemplate } from "./core/catalog";
import { conflictsError, planTree, prepareTree, writePlan } from "./core/scaffold";
import { saveTemplate, type SaveResult } from "./core/save";
import { readManifest, updateProject, type UpdateResult } from "./core/update";
import { limitsFrom, loadConfig } from "./core/templates";
import { SkelproError } from "./core/errors";
import installDeps, { planInstall } from "./hooks/installDeps";
import { createGitWorktree } from "./hooks/createWorktree";
import { printNextSteps } from "./cli/output";

/** Parses repeated name=value flags into an object (later wins). */
export function parseVarFlags(pairs: string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of pairs) {
    const eq = pair.indexOf("=");
    if (eq <= 0) {
      throw new Error(`Invalid --var "${pair}": use --var name=value.`);
    }
    out[pair.slice(0, eq)] = pair.slice(eq + 1);
  }
  return out;
}

/** Merges --vars file.json and --var name=value flags (flags win). */
function collectProvidedVariables(vars: string[] = [], varsFile?: string): Record<string, unknown> {
  const provided: Record<string, unknown> = {};

  if (varsFile) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(varsFile, "utf8"));
    } catch (error) {
      throw new Error(`Could not read --vars ${varsFile}: ${(error as Error).message}`);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`--vars ${varsFile} must contain a JSON object of name: value pairs.`);
    }
    Object.assign(provided, parsed);
  }
  return { ...provided, ...parseVarFlags(vars) };
}

const rel = (p: string) => path.relative(process.cwd(), p) || ".";

// ---------------------------------------------------------------- create

export interface CreateOptions {
  /** A template name from `skelpro list`, a template file, or a URL. */
  template: string;
  /** The project folder to create (its name is the default projectName). */
  name: string;
  vars?: string[];
  varsFile?: string;
  /** Never prompt; missing variables are an error. */
  yes?: boolean;
  /** Prompts are allowed (a person at a terminal, not --json). */
  interactive?: boolean;
  dryRun?: boolean;
  /** Replace files that already exist. */
  force?: boolean;
  install?: boolean;
  worktree?: boolean;
  branch?: string;
  /** Add the SkelPro Agent Skill to v2 projects (default true). */
  skill?: boolean;
  /**
   * Add the template's files to this existing folder (a feature module)
   * instead of creating a new project folder. `name` becomes projectName.
   */
  into?: string;
}

export interface CreateResult {
  /** The folder the files went into: the new project, or the --into folder. */
  projectDir: string;
  /** "project": a new project folder; "into": files added to an existing folder. */
  mode: "project" | "into";
  template: { name?: string; source: string };
  dryRun: boolean;
  /** Files created (or, in a dry run, that would be created). */
  filesCreated: number;
  /** The file list, in a dry run or with --into (keeps normal output small). */
  files?: string[];
  /** Files that already exist (a dry run lists them; a real run refuses without --force). */
  conflicts: string[];
  variables: Variables;
  worktree?: { branch: string; path: string };
  installed: boolean;
  /** True when the project has an AGENTS.md with its conventions. */
  agentsMd: boolean;
}

export interface CreateOutcome {
  result: CreateResult;
  nextSteps: string[];
  warnings: string[];
}

export async function createProject(options: CreateOptions): Promise<CreateOutcome> {
  const warnings: string[] = [];
  const loaded = await loadTemplate(options.template, { cwd: process.cwd() });
  const template = parseTemplate(loaded.json);
  const provided = collectProvidedVariables(options.vars, options.varsFile);

  if (template.version === 1 && Object.keys(provided).length) {
    throw new Error("This is a v1 template and has no variables; --var and --vars only work with v2 templates.");
  }

  const into = options.into !== undefined;
  if (into) {
    if (options.worktree) throw new Error("--into adds files to an existing folder; it can't be combined with --worktree.");
    if (options.install) throw new Error("--into adds files to an existing project; run its install command yourself instead of --install.");
    const dir = path.resolve(options.into!);
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      throw new SkelproError("not_found", `--into folder ${dir} doesn't exist.`, "Pass an existing folder in the project, such as ./src/modules.");
    }
  }

  const worktree = !into && Boolean(options.worktree || template.worktree);
  if (worktree && !options.branch) {
    throw new Error("--branch is required when using --worktree");
  }
  if (worktree) {
    warnings.push(
      "create --worktree is deprecated and will be removed in a future major version. " +
        "For agent worktrees in an existing repository, use: skelpro agents spawn <name>",
    );
  }

  const targetDir = path.resolve(into ? options.into! : options.name);
  const prepared = await prepareTree({
    json: loaded.json,
    source: loaded.source,
    targetDir,
    projectName: into ? options.name : undefined,
    variables: provided,
    ask: options.interactive && canPrompt(options.yes) ? askForVariables : undefined,
    skill: options.skill,
    // An existing project already has its own AGENTS.md, manifest and skill.
    agentFiles: !into,
  });
  const planned = planTree(targetDir, prepared.tree, limitsFrom(loadConfig()));
  const agentsMd = planned.files.includes("AGENTS.md");

  const base: CreateResult = {
    projectDir: targetDir,
    mode: into ? "into" : "project",
    template: { ...(loaded.name ? { name: loaded.name } : {}), source: loaded.source },
    dryRun: Boolean(options.dryRun),
    filesCreated: planned.files.length,
    conflicts: planned.conflicts,
    variables: prepared.declared,
    installed: false,
    agentsMd,
  };

  if (options.dryRun) {
    return {
      result: { ...base, files: planned.files },
      nextSteps: planned.conflicts.length
        ? [into ? "Some files already exist: choose another name or folder, or rerun with --force to replace them." : "Some files already exist: choose another name, or rerun with --force to replace them."]
        : ["Run the same command without --dry-run to create these files."],
      warnings,
    };
  }

  if (planned.conflicts.length && !options.force) {
    throw conflictsError(
      targetDir,
      planned.conflicts,
      into
        ? "Choose another name or folder, or pass --force to replace these files."
        : "Choose another project name, or pass --force to replace these files.",
    );
  }

  if (into) {
    writePlan(targetDir, planned.plan);
    return {
      result: { ...base, files: planned.files },
      nextSteps: [
        `Review the ${planned.files.length} file(s) added to ${rel(targetDir)}`,
        "If the project has a .skelpro.json, run npx -y skelpro check",
      ],
      warnings,
    };
  }

  let worktreeInfo: CreateResult["worktree"];
  if (worktree) {
    const created = await createGitWorktree(options.name, prepared.tree, options.branch!);
    worktreeInfo = { branch: options.branch!, path: created.worktreeDir };
  } else {
    writePlan(targetDir, planned.plan);
  }

  if (options.install) await installDeps(targetDir);

  const nextSteps = [`cd ${rel(targetDir)}`];
  if (!options.install) {
    for (const step of planInstall(targetDir)) {
      nextSteps.push(`${path.basename(step.command)} ${step.args.join(" ")}`);
    }
  }
  if (agentsMd) nextSteps.push("Read AGENTS.md for this project's conventions");

  return {
    result: { ...base, ...(worktreeInfo ? { worktree: worktreeInfo } : {}), installed: Boolean(options.install) },
    nextSteps,
    warnings,
  };
}

/** Text output for `create`. */
export function printCreate(outcome: CreateOutcome): void {
  const r = outcome.result;
  if (r.dryRun) {
    console.log(`Dry run: ${r.filesCreated} file(s) would be created in ${rel(r.projectDir)}, nothing written.`);
    for (const file of r.files ?? []) console.log(`  ${r.conflicts.includes(file) ? "replace" : "create "} ${file}`);
  } else if (r.mode === "into") {
    console.log(toneLevel.success(`Added ${r.filesCreated} file(s) to ${rel(r.projectDir)}:`, "done"));
    for (const file of r.files ?? []) console.log(`  ${file}`);
  } else {
    console.log(toneLevel.success(`Created ${rel(r.projectDir)}: ${r.filesCreated} file(s).`, "done"));
    if (r.worktree) console.log(`Worktree on branch ${r.worktree.branch} at ${rel(r.worktree.path)}`);
    if (r.installed) console.log("Dependencies installed.");
  }
  printNextSteps(outcome.nextSteps);
}

// ---------------------------------------------------------------- update

export interface UpdateOptions {
  /** The project folder (default "."). */
  projectPath?: string;
  /** The template to update to; default: where .skelpro.json says it came from. */
  template?: string;
  vars?: string[];
  dryRun?: boolean;
  /** Exit 1 if an update is available, without writing (for CI). */
  check?: boolean;
  /** Update even with uncommitted changes. */
  force?: boolean;
}

export interface UpdateOutcome {
  result: UpdateResult;
  nextSteps: string[];
  warnings: string[];
  exitCode?: number;
  error?: { code: string; message: string; fix?: string };
}

/** Finds the template a project was made from: its recorded source, else its name. */
async function templateForProject(projectDir: string, given?: string) {
  if (given) return loadTemplate(given, { cwd: process.cwd() });
  const { template = {} } = readManifest(projectDir);
  const source = template.source;
  if (source && /^https?:\/\//i.test(source)) return loadTemplate(source, { cwd: projectDir });
  if (source && fs.existsSync(path.resolve(projectDir, source))) return loadTemplate(path.resolve(projectDir, source), { cwd: projectDir });
  if (template.name) {
    try {
      return await loadTemplate(template.name, { cwd: projectDir });
    } catch {
      // fall through to the error below
    }
  }
  throw new SkelproError(
    "template_not_found",
    `Can't find the template this project was made from${source ? ` (${source})` : ""}.`,
    "Pass it with --template <name|path|url>.",
  );
}

export async function updateFromTemplate(options: UpdateOptions): Promise<UpdateOutcome> {
  const projectDir = path.resolve(options.projectPath ?? ".");
  const loaded = await templateForProject(projectDir, options.template);
  const dryRun = Boolean(options.dryRun || options.check);
  const result = await updateProject({
    projectDir,
    json: loaded.json,
    source: loaded.source,
    variables: parseVarFlags(options.vars),
    dryRun,
    force: options.force,
    limits: limitsFrom(loadConfig()),
  });

  const warnings: string[] = [];
  if (!result.hadBase) {
    warnings.push(
      "This project has no record of the template it was made from (.skelpro/base-template.json), so only new files are added; " +
        "files that differ are listed, not changed. After this update it has one, and later updates merge.",
    );
  }

  const pending = result.changes.some((c) => c.action !== "skip") || !result.upToDate;
  if (options.check) {
    return pending
      ? {
          result,
          nextSteps: ["Run skelpro update --dry-run to see the changes, then skelpro update to apply them."],
          warnings,
          exitCode: 1,
          error: { code: "update_available", message: `A template update is available for ${rel(projectDir)}.`, fix: "Run skelpro update." },
        }
      : { result, nextSteps: [], warnings };
  }

  if (result.upToDate) return { result, nextSteps: [], warnings };

  if (dryRun) {
    return {
      result,
      nextSteps: [
        result.conflicts.length
          ? `Run skelpro update to apply; ${result.conflicts.length} file(s) will need their conflicts resolved.`
          : "Run the same command without --dry-run to apply these changes.",
      ],
      warnings,
    };
  }

  const nextSteps = [
    ...result.conflicts.map((f) => `Resolve the conflict markers (<<<<<<< yours ... >>>>>>>) in ${f}`),
    "Review the changes with git diff",
    "Run npx -y skelpro check",
  ];
  if (result.conflicts.length) {
    return {
      result,
      nextSteps,
      warnings,
      exitCode: 1,
      error: {
        code: "merge_conflicts",
        message: `${result.conflicts.length} file(s) changed in both the project and the template: ${result.conflicts.join(", ")}`,
        fix: "Edit each file to keep the right lines and remove the conflict markers, then run skelpro check.",
      },
    };
  }
  return { result, nextSteps, warnings };
}

const UPDATE_VERB: Record<string, string> = {
  create: "create  ",
  update: "update  ",
  merge: "merge   ",
  conflict: "CONFLICT",
  delete: "delete  ",
  skip: "skip    ",
};

/** Text output for `update`. */
export function printUpdate(outcome: UpdateOutcome): void {
  const r = outcome.result;
  const versions = r.template.from || r.template.to ? ` (${r.template.from ?? "?"} → ${r.template.to ?? "?"})` : "";
  if (r.upToDate) {
    console.log(toneLevel.success(`${rel(r.projectDir)} is up to date with its template${r.template.to ? ` ${r.template.to}` : ""}.`, "done"));
    return;
  }
  const header = r.dryRun
    ? `Dry run: what updating ${rel(r.projectDir)} from its template${versions} would change, nothing written.`
    : `Updated ${rel(r.projectDir)} from its template${versions}.`;
  console.log(r.dryRun || r.conflicts.length ? header : toneLevel.success(header, "done"));
  if (!r.changes.length) console.log(`  No file changes; .skelpro.json (layout, rules, version) ${r.dryRun ? "would be" : "is"} updated.`);
  for (const c of r.changes) console.log(`  ${UPDATE_VERB[c.action]} ${c.path}${c.reason ? `  (${c.reason})` : ""}`);
  printNextSteps(outcome.nextSteps);
}

// ---------------------------------------------------------------- save

export interface SaveOptions extends IgnoreOptions {
  /** The project folder to save. */
  projectPath: string;
  /** Template file to write: "<templateName>.json". */
  templateName: string;
  /** --var name=value: values to turn into {{placeholders}} (makes a v2 template). */
  vars?: string[];
  description?: string;
  dryRun?: boolean;
  /** Replace an existing template file. */
  force?: boolean;
  /** An agent-ready v2 template with the project's layout and rules (inferred if it has no .skelpro.json). */
  inferLayout?: boolean;
}

export function saveProject(options: SaveOptions): { result: SaveResult; vars: Record<string, string>; warnings: string[] } {
  const vars = parseVarFlags(options.vars);
  if (options.description && !Object.keys(vars).length && !options.inferLayout) {
    throw new Error("--description only applies to v2 templates; add --var or --infer-layout to create one.");
  }

  const target = path.resolve(options.templateName.replace(/\.json$/i, ""));
  const result = saveTemplate({
    sourceDir: path.resolve(options.projectPath),
    name: path.basename(target),
    outDir: path.dirname(target),
    variables: Object.keys(vars).length ? vars : undefined,
    description: options.description,
    include: options.include,
    exclude: options.exclude,
    overwrite: Boolean(options.force),
    dryRun: options.dryRun,
    limits: limitsFrom(loadConfig()),
    inferLayout: options.inferLayout,
  });

  const warnings = (result.unusedVariables ?? []).map(
    (name) => `--var ${name}: value "${vars[name]}" was not found in any file.`,
  );
  if (result.layout?.todo.length) {
    warnings.push(
      `${result.layout.todo.length} folder(s) in the layout still say "TODO: describe what belongs here" (${result.layout.todo.join(", ")}): ` +
        `edit their "purpose" in the template, since agents read it in AGENTS.md.`,
    );
  }
  return { result, vars, warnings };
}

/** Text output for `save`. */
export function printSave(outcome: { result: SaveResult; warnings: string[] }): void {
  const { result } = outcome;
  if (result.skipped.length) {
    const shown = result.skipped.slice(0, 10).map((s) => s.path);
    console.log(
      toneLevel.info(
        `Skipped ${result.skipped.length} ignored path(s): ${shown.join(", ")}` +
          (result.skipped.length > 10 ? `, and ${result.skipped.length - 10} more` : ""),
      ),
    );
    console.log("Use --include <glob> to keep any of them.");
  }

  if (result.replacements) {
    console.log("\nReplacements (check nothing unexpected was touched):");
    for (const s of result.replacements) {
      const variants = Object.entries(s.byVariant)
        .map(([text, count]) => `${text} x${count}`)
        .join(", ");
      console.log(`  ${s.variable}: ${s.total} in ${s.files.length} file(s)` + (variants ? ` (${variants})` : ""));
      for (const file of s.files.slice(0, 8)) console.log(`      ${file}`);
      if (s.files.length > 8) console.log(`      ...and ${s.files.length - 8} more`);
    }
  }
  if (result.layout) {
    const from = result.layout.source === "manifest" ? "from .skelpro.json" : "inferred from the folders";
    console.log(`\nLayout (${from}): ${result.layout.folders.length} folder(s)${result.layout.rules ? `, ${result.layout.rules} rule(s)` : ""}`);
    for (const f of result.layout.folders) console.log(`  ${f}/${result.layout.todo.includes(f) ? "  (TODO purpose)" : ""}`);
  }
  if (result.removed?.length) {
    console.log(`Left out (SkelPro writes these on create): ${result.removed.join(", ")}`);
  }
  for (const warning of outcome.warnings) console.log(toneLevel.warning(warning));

  console.log(
    result.dryRun
      ? `Dry run: ${result.fileCount} file(s) would be saved to ${rel(result.templatePath)}, nothing written.`
      : toneLevel.success(`Template created and saved to ${rel(result.templatePath)}`, "done"),
  );
}

// ---------------------------------------------------------------- info

export interface TemplateInfo {
  version: 1 | 2;
  name?: string;
  description?: string;
  templateVersion?: string;
  variables: ParsedTemplate["variables"];
  files: string[];
  layout: ParsedTemplate["layout"];
  rules: ParsedTemplate["rules"];
  agents?: ParsedTemplate["agents"];
  /** True if the generated project will have an AGENTS.md. */
  hasAgentsFile: boolean;
}

/** What a template contains, without writing anything (skelpro info). */
export async function describeTemplate(source: string): Promise<TemplateInfo> {
  const loaded = await loadTemplate(source, { cwd: process.cwd() });
  const template = parseTemplate(loaded.json);
  const files = listPaths(template.files);
  return {
    version: template.version,
    name: template.name ?? loaded.name,
    description: template.description,
    templateVersion: template.templateVersion,
    variables: template.variables,
    files,
    layout: template.layout,
    rules: template.rules,
    agents: template.agents,
    hasAgentsFile:
      files.includes("AGENTS.md") ||
      Object.keys(template.layout).length > 0 ||
      Boolean(template.agents?.instructions),
  };
}

// ---------------------------------------------------------------- interactive menu

/** Used by `skelpro launch`: a person answers every question, so prompts and overwrites are allowed. */
export async function scaffoldTemplate(
  source: string,
  baseName: string,
  install: boolean,
  useWorktree: boolean = false,
  branchName: string,
) {
  const outcome = await createProject({
    template: source,
    name: baseName,
    install,
    worktree: useWorktree,
    branch: branchName,
    interactive: true,
    force: true,
  });
  for (const warning of outcome.warnings) console.error(`Warning: ${warning}`);
  printCreate(outcome);
}

export async function fetchTemplate(
  url: string,
  baseName: string,
  install: boolean,
  useWorktree: boolean = false,
  branchName: string,
) {
  if (!/^https?:\/\//i.test(url)) {
    throw new Error(`Not an http(s) URL: ${url}`);
  }
  await scaffoldTemplate(url, baseName, install, useWorktree, branchName);
}

export async function createTemplate(srcPath: string, fileName: string) {
  printSave(saveProject({ projectPath: srcPath, templateName: fileName, force: true }));
}
