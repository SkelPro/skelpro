/**
 * `skelpro update`: brings a project up to date with a newer version of the
 * template it was made from, keeping the project's own changes.
 *
 * Every v2 project records the template it was made from in
 * .skelpro/base-template.json. For each file, update compares three
 * versions, like `git merge`:
 *
 *   base     the file as the old template made it
 *   theirs   the file as the new template makes it
 *   yours    the file in the project now
 *
 * If only the template changed a file, the new version is written. If only
 * you changed it, it's left alone. If both did, the changes are merged with
 * `git merge-file`; where they clash, the file gets conflict markers.
 *
 * A project with no record (made before SkelPro 3) gets new files only;
 * files that differ are reported, not touched. After that it has a record.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "child_process";
import { planScaffold } from "../hooks/scaffoldJSON";
import {
  BASE_TEMPLATE_FILE,
  MANIFEST_FILE,
  baseSnapshot,
  type BaseSnapshot,
} from "../template/agents";
import { parseTemplate, type Variables } from "../template/render";
import { safeJoin } from "../utils/paths";
import { SkelproError } from "./errors";
import { prepareTree } from "./scaffold";
import type { Limits } from "./templates";

export type UpdateAction = "create" | "update" | "merge" | "conflict" | "delete" | "skip";

export interface FileChange {
  path: string;
  action: UpdateAction;
  /** Why, for "skip" and "conflict". */
  reason?: string;
}

export interface UpdateRequest {
  projectDir: string;
  /** The template to update to (parsed JSON) and where it came from. */
  json: unknown;
  source: string;
  /** Values for variables the new template adds (or to change existing ones). */
  variables?: Record<string, unknown>;
  dryRun: boolean;
  /** Update even when the project has uncommitted changes. */
  force?: boolean;
  limits: Limits;
  now?: Date;
}

export interface UpdateResult {
  projectDir: string;
  template: { name?: string; source: string; from?: string; to?: string };
  dryRun: boolean;
  /** True when the template makes no changes to the project. */
  upToDate: boolean;
  /** False for projects with no .skelpro/base-template.json: only new files are added. */
  hadBase: boolean;
  /** Only files that change (or would, or were skipped); unchanged files aren't listed. */
  changes: FileChange[];
  /** Files left with conflict markers (or that would be). */
  conflicts: string[];
}

interface Manifest {
  skelpro: 1;
  template?: { name?: string; version?: string; source?: string };
  createdAt?: string;
  variables?: Variables;
  [key: string]: unknown;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Reads .skelpro.json, or explains why the project can't be updated. */
export function readManifest(projectDir: string): Manifest {
  const file = path.join(projectDir, MANIFEST_FILE);
  if (!fs.existsSync(file)) {
    throw new SkelproError(
      "not_found",
      `No ${MANIFEST_FILE} in ${projectDir}, so SkelPro doesn't know which template it came from.`,
      "Run update in a project created from a v2 template, or pass the project's folder.",
    );
  }
  let manifest: unknown;
  try {
    manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new SkelproError("invalid_input", `${file} is not valid JSON: ${(error as Error).message}`, `Fix ${MANIFEST_FILE}, or restore it from Git.`);
  }
  if (!isObject(manifest) || manifest.skelpro !== 1) {
    throw new SkelproError("invalid_input", `${file} is not a SkelPro manifest (expected "skelpro": 1).`, `Restore ${MANIFEST_FILE} from Git.`);
  }
  return manifest as Manifest;
}

function readBase(projectDir: string): BaseSnapshot | undefined {
  const file = path.join(projectDir, BASE_TEMPLATE_FILE);
  if (!fs.existsSync(file)) return undefined;
  try {
    const snapshot = JSON.parse(fs.readFileSync(file, "utf8"));
    if (isObject(snapshot) && snapshot.skelproBase === 1 && typeof snapshot.projectName === "string") {
      return snapshot as unknown as BaseSnapshot;
    }
  } catch {
    // treated as missing below
  }
  throw new SkelproError(
    "invalid_input",
    `${BASE_TEMPLATE_FILE} is damaged, so SkelPro can't tell your changes from the template's.`,
    `Restore ${BASE_TEMPLATE_FILE} from Git, or delete it to update without merging (only new files are added).`,
  );
}

/** "2026-11-25" → that day, so {{date}} and {{year}} render as they did at creation. */
function dateFrom(createdAt: unknown): Date | undefined {
  const m = typeof createdAt === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(createdAt) : null;
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
}

/** Files the update manages itself, rather than merging. */
const MANAGED = new Set([MANIFEST_FILE, BASE_TEMPLATE_FILE]);

/** Rendered files as path → content (relative, with "/"), excluding the managed ones and the skill. */
async function render(
  projectDir: string,
  json: unknown,
  source: string,
  projectName: string,
  variables: Record<string, unknown>,
  now: Date | undefined,
): Promise<{ files: Map<string, string | Buffer>; manifest?: string }> {
  const { tree } = await prepareTree({ json, source, targetDir: projectDir, projectName, variables, now, skill: false, snapshot: false });
  const files = new Map<string, string | Buffer>();
  let manifest: string | undefined;
  for (const entry of planScaffold(projectDir, tree)) {
    if (entry.kind !== "file") continue;
    const rel = path.relative(projectDir, entry.path).split(path.sep).join("/");
    if (rel === MANIFEST_FILE) manifest = String(entry.content);
    else if (!MANAGED.has(rel)) files.set(rel, entry.content);
  }
  return { files, manifest };
}

const lf = (s: string) => s.replace(/\r\n/g, "\n");
const same = (a: string | Buffer, b: string | Buffer) =>
  typeof a === "string" && typeof b === "string" ? lf(a) === lf(b) : Buffer.from(a).equals(Buffer.from(b));

/** Reads a project file as text, or as bytes if the template's version is binary. */
function readProjectFile(file: string, like: string | Buffer | undefined): string | Buffer | undefined {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return undefined;
  return Buffer.isBuffer(like) ? fs.readFileSync(file) : fs.readFileSync(file, "utf8");
}

/**
 * Three-way merge of text with `git merge-file`. Returns the merged text and
 * whether it has conflict markers, or undefined if git isn't available.
 */
export function mergeText(yours: string, base: string, theirs: string, labels: [string, string, string]): { text: string; conflicts: boolean } | undefined {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "skelpro-merge-"));
  try {
    const files = ["yours", "base", "theirs"].map((name, i) => {
      const f = path.join(dir, name);
      fs.writeFileSync(f, lf([yours, base, theirs][i]));
      return f;
    });
    const r = spawnSync("git", ["merge-file", "-p", "-L", labels[0], "-L", labels[1], "-L", labels[2], ...files], { encoding: "utf8" });
    // 0: clean; 1..127: number of conflicts; anything else (or no git): failed.
    if (r.error || r.status === null || r.status < 0 || r.status > 127) return undefined;
    return { text: r.stdout, conflicts: r.status > 0 };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function checkLimits(files: Map<string, string | Buffer>, limits: Limits): void {
  let bytes = 0;
  for (const content of files.values()) bytes += Buffer.byteLength(content);
  if (files.size > limits.maxFiles || bytes > limits.maxBytes) {
    throw new SkelproError(
      "limit_exceeded",
      `The template makes ${files.size} files (${bytes} bytes); the limits are ${limits.maxFiles} files and ${limits.maxBytes} bytes.`,
      "Raise limits.maxFiles or limits.maxBytes in ~/.skelpro/config.json if this template is trusted.",
    );
  }
}

/** Uncommitted changes in the project folder, if it's in a Git repository. */
function uncommitted(projectDir: string): string[] {
  const inside = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd: projectDir, encoding: "utf8" });
  if (inside.status !== 0 || inside.stdout.trim() !== "true") return [];
  const status = spawnSync("git", ["status", "--porcelain", "--", "."], { cwd: projectDir, encoding: "utf8" });
  return status.status === 0 ? status.stdout.split("\n").filter(Boolean) : [];
}

export async function updateProject(request: UpdateRequest): Promise<UpdateResult> {
  const projectDir = path.resolve(request.projectDir);
  const manifest = readManifest(projectDir);
  const base = readBase(projectDir);
  const newTemplate = parseTemplate(request.json);
  if (newTemplate.version !== 2) {
    throw new SkelproError("invalid_template", "Only v2 templates (\"skelpro\": 2) can update a project.", "Update to a v2 version of the template.");
  }

  const now = dateFrom(manifest.createdAt) ?? request.now;
  const projectName = base?.projectName ?? String(manifest.variables?.projectName ?? path.basename(projectDir));
  const recorded = isObject(manifest.variables) ? manifest.variables : {};

  // The new template: recorded answers for the variables it still declares, plus any given now.
  const declared = new Set(Object.keys(newTemplate.variables));
  const carried = Object.fromEntries(Object.entries(recorded).filter(([name]) => declared.has(name)));
  const theirs = await render(projectDir, request.json, request.source, projectName, { ...carried, ...request.variables }, now);
  checkLimits(theirs.files, request.limits); // paths were checked while rendering

  const before = base ? await render(projectDir, base.template, request.source, projectName, recorded, now) : undefined;
  const oldVersion = base ? parseTemplate(base.template).templateVersion : manifest.template?.version;
  const labels: [string, string, string] = ["yours", `template ${oldVersion ?? "(old)"}`, `template ${newTemplate.templateVersion ?? "(new)"}`];

  const changes: FileChange[] = [];
  const writes: { path: string; content: string | Buffer | null }[] = [];
  const all = new Set([...theirs.files.keys(), ...(before?.files.keys() ?? [])]);

  for (const rel of [...all].sort()) {
    const b = before?.files.get(rel);
    const t = theirs.files.get(rel);
    const file = safeJoin(projectDir, rel);
    const y = readProjectFile(file, t ?? b);
    const crlf = typeof y === "string" && y.includes("\r\n");
    const out = (s: string) => (crlf ? lf(s).replace(/\n/g, "\r\n") : s);

    if (t === undefined) {
      // The template no longer has this file.
      if (y === undefined || b === undefined) continue;
      if (same(y, b)) {
        changes.push({ path: rel, action: "delete" });
        writes.push({ path: file, content: null });
      } else {
        changes.push({ path: rel, action: "skip", reason: "removed from the template, but changed in the project; delete it yourself if it's no longer needed" });
      }
      continue;
    }

    if (y === undefined) {
      if (b === undefined) {
        changes.push({ path: rel, action: "create" });
        writes.push({ path: file, content: t });
      } else if (!same(b, t)) {
        changes.push({ path: rel, action: "skip", reason: "deleted in the project, and the template changed it; restore it if you want the new version" });
      }
      continue;
    }

    if (same(y, t)) continue; // already what the template makes
    if (b !== undefined && same(b, t)) continue; // the template didn't change it: keep yours

    if (b !== undefined && same(y, b)) {
      changes.push({ path: rel, action: "update" });
      writes.push({ path: file, content: typeof t === "string" ? out(t) : t });
      continue;
    }

    if (!base) {
      changes.push({ path: rel, action: "skip", reason: "differs from the template, and there's no record of the original to merge with" });
      continue;
    }

    // Both changed it (or the template added a file the project already has).
    if (typeof y !== "string" || typeof t !== "string" || (b !== undefined && typeof b !== "string")) {
      changes.push({ path: rel, action: "conflict", reason: "binary file changed in both the project and the template; left as it is" });
      continue;
    }
    const merged = mergeText(y, b ?? "", t, labels);
    if (!merged) {
      changes.push({ path: rel, action: "conflict", reason: "changed in both; Git is needed to merge, so it was left as it is" });
      continue;
    }
    changes.push(merged.conflicts ? { path: rel, action: "conflict", reason: "changed in both; resolve the conflict markers" } : { path: rel, action: "merge" });
    writes.push({ path: file, content: out(merged.text) });
  }

  const conflicts = changes.filter((c) => c.action === "conflict").map((c) => c.path);
  const result: UpdateResult = {
    projectDir,
    template: {
      ...(newTemplate.name ? { name: newTemplate.name } : {}),
      source: request.source,
      ...(oldVersion ? { from: oldVersion } : {}),
      ...(newTemplate.templateVersion ? { to: newTemplate.templateVersion } : {}),
    },
    dryRun: request.dryRun,
    // Nothing to write, and the template itself is the same (its layout and rules too).
    upToDate:
      changes.every((c) => c.action === "skip") &&
      Boolean(base) &&
      JSON.stringify(base!.template) === JSON.stringify(request.json),
    hadBase: Boolean(base),
    changes,
    conflicts,
  };
  if (request.dryRun || result.upToDate) return result;

  const dirty = request.force ? [] : uncommitted(projectDir);
  if (dirty.length) {
    throw new SkelproError(
      "uncommitted_changes",
      `${projectDir} has ${dirty.length} uncommitted change(s). Update merges into your files, so commit first to be able to review and undo it.`,
      "Commit or stash your changes, then run update again (or pass --force to update anyway).",
      { files: dirty.map((line) => line.slice(3)) },
    );
  }

  for (const w of writes) {
    if (w.content === null) {
      fs.rmSync(w.path, { force: true });
    } else {
      fs.mkdirSync(path.dirname(w.path), { recursive: true });
      fs.writeFileSync(w.path, w.content);
    }
  }

  // The manifest takes the new template's layout, rules, version and answers; keeps anything else (like "ignore").
  if (theirs.manifest) {
    const fresh = JSON.parse(theirs.manifest) as Manifest;
    const today = request.now ?? new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const merged = {
      ...manifest,
      ...fresh,
      createdAt: manifest.createdAt ?? fresh.createdAt,
      updatedAt: `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`,
    };
    fs.writeFileSync(path.join(projectDir, MANIFEST_FILE), `${JSON.stringify(merged, null, 2)}\n`);
  }
  const snapshotFile = path.join(projectDir, BASE_TEMPLATE_FILE);
  fs.mkdirSync(path.dirname(snapshotFile), { recursive: true });
  fs.writeFileSync(snapshotFile, baseSnapshot(request.json, projectName));

  return result;
}
