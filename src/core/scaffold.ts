/**
 * Creating a project from a template, as a library: returns results and
 * throws typed errors, never prints. Used by the CLI (`create`) and the MCP
 * server (`scaffold_project`), in three steps:
 *
 *   prepareTree  render the template into a file tree (variables, $when, AGENTS.md...)
 *   planTree     check every path, find conflicts, enforce limits; writes nothing
 *   writePlan    create the files (from hooks/scaffoldJSON)
 */
import fs from "fs";
import path from "path";
import { planScaffold, writePlan, type PlannedEntry } from "../hooks/scaffoldJSON";
import { BASE_TEMPLATE_FILE, addAgentFiles, baseSnapshot } from "../template/agents";
import { projectSkillTree } from "../skill/install";
import {
  listPaths,
  parseTemplate,
  renderTemplate,
  resolveVariables,
  type ParsedTemplate,
  type ResolveOptions,
  type Variables,
} from "../template/render";
import type { JsonStructure } from "../types/structures";
import { VERSION } from "../utils/constant";
import { SkelproError } from "./errors";
import type { Limits } from "./templates";

export interface PrepareRequest {
  /** Parsed template JSON. */
  json: unknown;
  /** Where the template came from, recorded in .skelpro.json. */
  source: string;
  /** Absolute folder the files go into. */
  targetDir: string;
  /** Default projectName; the target folder's name if not given. */
  projectName?: string;
  variables?: Record<string, unknown>;
  /** Prompts for missing variables; without it, they're an error the caller can fix. */
  ask?: ResolveOptions["ask"];
  /** Add AGENTS.md, pointer files and .skelpro.json (v2 templates). Default true. */
  agentFiles?: boolean;
  /**
   * Add the SkelPro Agent Skill for Claude Code (.claude/skills/skelpro/) and
   * Codex (.agents/skills/skelpro/) to v2 projects. Default true; needs agentFiles.
   */
  skill?: boolean;
  /**
   * Add .skelpro/base-template.json, the template as created, which
   * `skelpro update` merges against later. Default true; needs agentFiles.
   */
  snapshot?: boolean;
  /** The date for {{date}} and {{year}}; today if not given. */
  now?: Date;
}

export interface PreparedTree {
  template: ParsedTemplate;
  vars: Variables;
  /** Values of the template's declared variables. */
  declared: Variables;
  tree: JsonStructure;
}

export async function prepareTree(request: PrepareRequest): Promise<PreparedTree> {
  const template = parseTemplate(request.json);
  const vars = await resolveVariables(template, {
    projectName: request.projectName ?? path.basename(request.targetDir),
    provided: request.variables ?? {},
    ask: request.ask,
    now: request.now,
  });
  const rendered = renderTemplate(template, vars);
  let tree =
    request.agentFiles === false
      ? rendered
      : addAgentFiles(template, vars, rendered, {
          source: request.source,
          projectDir: request.targetDir,
          skelproVersion: VERSION,
        });

  // Every v2 project recruits the next agent that works in it. A template's own copy wins.
  if (template.version === 2 && request.agentFiles !== false && request.skill !== false) {
    const skill = projectSkillTree();
    const existing = new Set(listPaths(tree as never));
    tree = { ...tree };
    for (const [p, content] of Object.entries(skill)) if (!existing.has(p)) tree[p] = content;
  }

  // What the project was made from, so `skelpro update` can tell your changes from the template's.
  if (template.version === 2 && request.agentFiles !== false && request.snapshot !== false) {
    tree = { ...tree, [BASE_TEMPLATE_FILE]: baseSnapshot(request.json, String(vars.projectName)) };
  }

  const declared: Variables = {};
  for (const name of Object.keys(template.variables)) declared[name] = vars[name];
  return { template, vars, declared, tree };
}

export interface TreePlan {
  plan: PlannedEntry[];
  /** Every file the template creates, relative to targetDir. */
  files: string[];
  /** Files that already exist and would be replaced. */
  conflicts: string[];
  totalBytes: number;
}

/** Checks every path and the limits, and finds conflicts. Writes nothing. */
export function planTree(targetDir: string, tree: JsonStructure, limits: Limits): TreePlan {
  const plan = planScaffold(targetDir, tree);
  const rel = (p: string) => path.relative(targetDir, p).split(path.sep).join("/");

  const files: string[] = [];
  const conflicts: string[] = [];
  let totalBytes = 0;

  for (const entry of plan) {
    if (entry.kind === "dir") {
      if (fs.existsSync(entry.path) && !fs.statSync(entry.path).isDirectory()) {
        throw new SkelproError(
          "conflicts",
          `${rel(entry.path)} is a file, but the template needs a folder there.`,
          "Pick another folder; SkelPro never replaces a file with a folder.",
        );
      }
      continue;
    }
    files.push(rel(entry.path));
    totalBytes += Buffer.byteLength(entry.content);
    if (fs.existsSync(entry.path)) {
      if (fs.statSync(entry.path).isDirectory()) {
        throw new SkelproError(
          "conflicts",
          `${rel(entry.path)} is a folder, but the template needs a file there.`,
          "Pick another folder; SkelPro never replaces a folder with a file.",
        );
      }
      conflicts.push(rel(entry.path));
    }
  }

  if (files.length > limits.maxFiles) {
    throw new SkelproError(
      "limit_exceeded",
      `The template would create ${files.length} files; the limit is ${limits.maxFiles}.`,
      "Raise limits.maxFiles in ~/.skelpro/config.json if this template is trusted.",
    );
  }
  if (totalBytes > limits.maxBytes) {
    throw new SkelproError(
      "limit_exceeded",
      `The template would write ${totalBytes} bytes; the limit is ${limits.maxBytes}.`,
      "Raise limits.maxBytes in ~/.skelpro/config.json if this template is trusted.",
    );
  }

  return { plan, files, conflicts, totalBytes };
}

/** The error for existing files, with the list in details. */
export function conflictsError(targetDir: string, conflicts: string[], fix: string): SkelproError {
  return new SkelproError(
    "conflicts",
    `${conflicts.length} file(s) already exist in ${targetDir}: ${conflicts.slice(0, 20).join(", ")}${conflicts.length > 20 ? ", ..." : ""}`,
    fix,
    { conflicts },
  );
}

export { writePlan };

// ---------------------------------------------------------------- MCP: one call

export interface ScaffoldRequest {
  json: unknown;
  source: string;
  targetDir: string;
  /** Default projectName; targetDir's folder name if not given. */
  projectName?: string;
  /** false: no AGENTS.md, .skelpro.json or skill (adding a module to an existing project). */
  agentFiles?: boolean;
  variables?: Record<string, unknown>;
  dryRun: boolean;
  overwrite: boolean;
  limits: Limits;
}

export interface ScaffoldResult {
  targetDir: string;
  dryRun: boolean;
  written: boolean;
  files: string[];
  conflicts: string[];
  totalBytes: number;
  /** The generated AGENTS.md, if any, so the caller can read the conventions. */
  agentsMd?: string;
}

export async function scaffoldProject(request: ScaffoldRequest): Promise<ScaffoldResult> {
  const { targetDir } = request;
  const { tree } = await prepareTree(request);
  const planned = planTree(targetDir, tree, request.limits);

  const agentsMd = typeof tree["AGENTS.md"] === "string" ? (tree["AGENTS.md"] as string) : undefined;
  const result: ScaffoldResult = {
    targetDir,
    dryRun: request.dryRun,
    written: false,
    files: planned.files,
    conflicts: planned.conflicts,
    totalBytes: planned.totalBytes,
    ...(agentsMd ? { agentsMd } : {}),
  };
  if (request.dryRun) return result;

  if (planned.conflicts.length && !request.overwrite) {
    throw conflictsError(targetDir, planned.conflicts, "Pick an empty targetDir, or pass overwrite: true to replace these files.");
  }

  writePlan(targetDir, planned.plan);
  return { ...result, written: true };
}
