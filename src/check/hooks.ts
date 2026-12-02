/**
 * Running `skelpro check` automatically, so nobody has to remember to:
 *
 *   claude   a Claude Code Stop hook (.claude/settings.json): when Claude
 *            finishes, problems in the files it changed send it back to fix them
 *   git      a pre-commit hook (Husky if the project uses it, else .git/hooks)
 *   github   a GitHub Actions workflow that annotates pull requests
 *
 * `skelpro install-hooks` plans first (so --dry-run shows exactly what
 * would change) and never overwrites: existing files are added to or left
 * alone, with the reason.
 */
import fs from "fs";
import path from "path";
import { git } from "../utils/git";
import { MANIFEST_FILE } from "../template/agents";
import { buildReport, listProjectPaths } from "./check";
import { loadCheckConfig } from "./config";
import { changedPaths } from "./scope";
import { formatText } from "./format";

export const HOOK_KINDS = ["claude", "git", "github"] as const;
export type HookKind = (typeof HOOK_KINDS)[number];

/** The command the Claude Code Stop hook runs. */
export const CLAUDE_HOOK_COMMAND = "npx -y skelpro check --hook claude";
const MARK = "skelpro check";

export type HookChange =
  | { kind: HookKind; path: string; action: "create" | "update"; content: string; mode?: number }
  | { kind: HookKind; path: string; action: "skip"; reason: string; snippet?: string };

export interface HooksPlan {
  /** The Git repository root (or the project folder outside Git): where the files go. */
  root: string;
  /** The project folder, relative to root ("" when they're the same). */
  project: string;
  changes: HookChange[];
}

function gitRoot(dir: string): string | undefined {
  try {
    return path.resolve(git(["rev-parse", "--show-toplevel"], dir));
  } catch {
    return undefined;
  }
}

/** POSIX-quotes a path for a shell command, only when it needs it. */
const shellArg = (p: string) => (/^[\w./-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`);

// ---------------------------------------------------------------- claude

function planClaude(root: string): HookChange {
  const rel = ".claude/settings.json";
  const file = path.join(root, rel);
  const entry = { hooks: [{ type: "command", command: CLAUDE_HOOK_COMMAND, timeout: 120 }] };

  if (!fs.existsSync(file)) {
    return { kind: "claude", path: rel, action: "create", content: `${JSON.stringify({ hooks: { Stop: [entry] } }, null, 2)}\n` };
  }
  const text = fs.readFileSync(file, "utf8");
  if (text.includes(MARK)) return { kind: "claude", path: rel, action: "skip", reason: "already runs skelpro check" };

  let settings: unknown;
  try {
    settings = JSON.parse(text);
  } catch {
    return { kind: "claude", path: rel, action: "skip", reason: "isn't valid JSON, so it was left alone; add the hook by hand", snippet: JSON.stringify({ hooks: { Stop: [entry] } }, null, 2) };
  }
  const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  if (!obj(settings) || (settings.hooks !== undefined && !obj(settings.hooks)) || (obj(settings.hooks) && settings.hooks.Stop !== undefined && !Array.isArray(settings.hooks.Stop))) {
    return { kind: "claude", path: rel, action: "skip", reason: "has an unexpected shape, so it was left alone; add the hook by hand", snippet: JSON.stringify({ hooks: { Stop: [entry] } }, null, 2) };
  }
  const hooks = (settings.hooks ?? {}) as Record<string, unknown>;
  const updated = { ...settings, hooks: { ...hooks, Stop: [...((hooks.Stop as unknown[]) ?? []), entry] } };
  return { kind: "claude", path: rel, action: "update", content: `${JSON.stringify(updated, null, 2)}\n` };
}

// ---------------------------------------------------------------- git

function planGit(root: string, project: string, inGit: boolean): HookChange {
  const command = `npx -y skelpro check${project ? ` ${shellArg(project)}` : ""} --staged`;
  const preCommitSnippet = [
    "repos:",
    "  - repo: local",
    "    hooks:",
    "      - id: skelpro-check",
    "        name: skelpro check",
    `        entry: ${command}`,
    "        language: system",
    "        pass_filenames: false",
  ].join("\n");

  if (!inGit) return { kind: "git", path: ".git/hooks/pre-commit", action: "skip", reason: "the project isn't in a Git repository" };

  // The pre-commit framework owns .git/hooks; its config is YAML we won't rewrite.
  const framework = path.join(root, ".pre-commit-config.yaml");
  if (fs.existsSync(framework)) {
    if (fs.readFileSync(framework, "utf8").includes(MARK)) {
      return { kind: "git", path: ".pre-commit-config.yaml", action: "skip", reason: "already runs skelpro check" };
    }
    return { kind: "git", path: ".pre-commit-config.yaml", action: "skip", reason: "the project uses the pre-commit framework: add this hook to it", snippet: preCommitSnippet };
  }

  // Husky: its hooks are committed, so the whole team gets this one.
  if (fs.existsSync(path.join(root, ".husky"))) {
    const rel = ".husky/pre-commit";
    const file = path.join(root, rel);
    if (!fs.existsSync(file)) return { kind: "git", path: rel, action: "create", content: `${command}\n`, mode: 0o755 };
    const text = fs.readFileSync(file, "utf8");
    if (text.includes(MARK)) return { kind: "git", path: rel, action: "skip", reason: "already runs skelpro check" };
    return { kind: "git", path: rel, action: "update", content: `${text.replace(/\s*$/, "")}\n${command}\n`, mode: 0o755 };
  }

  // A plain Git hook, wherever Git looks for hooks (honours core.hooksPath and worktrees).
  const hooksDir = path.resolve(root, git(["rev-parse", "--git-path", "hooks"], root));
  const file = path.join(hooksDir, "pre-commit");
  const rel = path.relative(root, file).split(path.sep).join("/");
  if (!fs.existsSync(file)) return { kind: "git", path: rel, action: "create", content: `#!/bin/sh\n${command}\n`, mode: 0o755 };
  const text = fs.readFileSync(file, "utf8");
  if (text.includes(MARK)) return { kind: "git", path: rel, action: "skip", reason: "already runs skelpro check" };
  return { kind: "git", path: rel, action: "skip", reason: "a pre-commit hook already exists; add this line to it", snippet: command };
}

// ---------------------------------------------------------------- github

function planGithub(root: string, project: string): HookChange {
  const rel = ".github/workflows/skelpro-check.yml";
  if (fs.existsSync(path.join(root, rel))) return { kind: "github", path: rel, action: "skip", reason: "already exists" };
  const content = [
    "name: SkelPro check",
    "",
    "# Checks the project's structure against its .skelpro.json: errors fail the",
    "# job, and every problem shows up as an annotation on the pull request.",
    "on:",
    "  pull_request:",
    "  push:",
    "    branches: [main, master]",
    "",
    "permissions:",
    "  contents: read",
    "",
    "jobs:",
    "  structure:",
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - uses: actions/checkout@v5",
    "      - uses: actions/setup-node@v5",
    "        with:",
    "          node-version: 22",
    `      - run: npx -y skelpro check${project ? ` ${shellArg(project)}` : ""} --format github`,
    "",
  ].join("\n");
  return { kind: "github", path: rel, action: "create", content };
}

// ---------------------------------------------------------------- plan / apply

export function planHooks(projectDir: string, kinds: readonly HookKind[] = HOOK_KINDS): HooksPlan {
  const dir = path.resolve(projectDir);
  if (!fs.existsSync(path.join(dir, MANIFEST_FILE))) {
    throw new Error(
      `No ${MANIFEST_FILE} in ${dir}, so there's nothing for the hooks to check. ` +
        `Run this in a project made from a v2 template, or run "skelpro init-agents" first.`,
    );
  }
  const repo = gitRoot(dir);
  const root = repo ?? dir;
  const project = path.relative(root, dir).split(path.sep).join("/");

  const changes: HookChange[] = [];
  for (const kind of HOOK_KINDS) {
    if (!kinds.includes(kind)) continue;
    if (kind === "claude") changes.push(planClaude(root));
    if (kind === "git") changes.push(planGit(root, project, Boolean(repo)));
    if (kind === "github") changes.push(planGithub(root, project));
  }
  return { root, project, changes };
}

export function applyHooks(plan: HooksPlan): void {
  for (const change of plan.changes) {
    if (change.action === "skip") continue;
    const file = path.resolve(plan.root, change.path);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, change.content, change.action === "create" ? { flag: "wx" } : undefined);
    if (change.mode) fs.chmodSync(file, change.mode);
  }
}

// ---------------------------------------------------------------- the Claude Code Stop hook

export interface StopHookInput {
  cwd?: string;
  stop_hook_active?: boolean;
}

/** The nearest folder at or above `dir` with a .skelpro.json. */
export function findProjectDir(dir: string): string | undefined {
  let current = path.resolve(dir);
  for (;;) {
    if (fs.existsSync(path.join(current, MANIFEST_FILE))) return current;
    const parent = path.dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

/**
 * What `skelpro check --hook claude` prints for a Stop hook: a "block"
 * decision with the problems when files Claude changed break the
 * project's rules, otherwise nothing (Claude stops as usual).
 *
 * - Only changed files count (staged, unstaged and untracked), so Claude
 *   isn't sent after problems that were there before it started.
 * - When Claude is already continuing because of this hook
 *   (stop_hook_active), it lets Claude stop rather than loop.
 * - It never blocks because the check itself couldn't run.
 */
export async function claudeStopHook(input: StopHookInput, fallbackCwd: string): Promise<{ decision: "block"; reason: string } | undefined> {
  if (input.stop_hook_active) return undefined;
  const dir = findProjectDir(input.cwd || fallbackCwd);
  if (!dir) return undefined;
  try {
    const loaded = await loadCheckConfig(dir);
    let scope: { kind: "changed"; files: string[] } | undefined;
    try {
      scope = { kind: "changed", files: changedPaths(dir, "changed") };
    } catch {
      scope = undefined; // not a Git repository: check everything
    }
    if (scope && !scope.files.length) return undefined;
    const report = buildReport(loaded.config, listProjectPaths(dir), loaded.template, scope ? { scope } : {});
    if (!report.counts.error) return undefined;
    return {
      decision: "block",
      reason:
        `skelpro check found ${report.counts.error} error(s) in files you changed in ${dir}. ` +
        "Fix them (each message says how), then finish:\n\n" +
        formatText(report, path.basename(dir)),
    };
  } catch {
    return undefined;
  }
}
