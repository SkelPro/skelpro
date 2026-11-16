/**
 * The SkelPro Agent Skill: a SKILL.md (open Agent Skills standard) that
 * teaches coding agents when and how to use SkelPro. It ships inside the npm
 * package (skills/skelpro/), so its instructions always match the CLI.
 *
 * Where agents look for skills:
 *   Claude Code  .claude/skills/<name>/SKILL.md   (project)  ~/.claude/skills/<name>/  (personal)
 *   Codex        .agents/skills/<name>/SKILL.md   (project)  ~/.agents/skills/<name>/  (personal)
 *
 * Installed copies carry a marker with a hash of their contents. SkelPro only
 * replaces a copy that is unchanged since it wrote it; an edited copy, or
 * someone else's skill with the same name, is left alone unless forced.
 */
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { git } from "../utils/git";
import { VERSION, packageRoot } from "../utils/constant";

export const SKILL_NAME = "skelpro";
export type SkillAgent = "claude" | "codex";
export const SKILL_AGENTS: SkillAgent[] = ["claude", "codex"];

const MARKER = /^<!-- skelpro-skill (\S+) sha256:([0-9a-f]{64}) -->\r?\n/m;

/** The skill's files, relative to its folder (SKILL.md, references/...), as shipped in the package. */
function packagedFiles(): Record<string, string> {
  const dir = path.join(packageRoot(), "skills", SKILL_NAME);
  const out: Record<string, string> = {};
  const walk = (rel: string) => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const p = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(p);
      else out[p] = fs.readFileSync(path.join(dir, p), "utf8").replace(/\r\n/g, "\n");
    }
  };
  walk("");
  if (!out["SKILL.md"]) throw new Error(`The SkelPro skill is missing from the package (${dir}).`);
  return out;
}

const hashOf = (files: Record<string, string>) =>
  crypto
    .createHash("sha256")
    .update(
      Object.keys(files)
        .sort()
        .map((p) => `${p}\n${files[p]}`)
        .join("\0"),
    )
    .digest("hex");

/** Puts the marker on the line after the SKILL.md frontmatter (frontmatter must stay first). */
function withMarker(skillMd: string, hash: string): string {
  const end = skillMd.indexOf("\n---", 3);
  const cut = skillMd.indexOf("\n", end + 1) + 1;
  return `${skillMd.slice(0, cut)}<!-- skelpro-skill ${VERSION} sha256:${hash} -->\n${skillMd.slice(cut)}`;
}

/**
 * The skill's files ready to write: SKILL.md with its marker, plus the
 * reference files. Keys are relative to the skill folder.
 */
export function skillFiles(): Record<string, string> {
  const files = packagedFiles();
  return { ...files, "SKILL.md": withMarker(files["SKILL.md"], hashOf(files)) };
}

/** The skill files under each agent's project folder, for adding to a scaffolded tree. */
export function projectSkillTree(agents: SkillAgent[] = SKILL_AGENTS): Record<string, string> {
  const files = skillFiles();
  const out: Record<string, string> = {};
  for (const agent of agents) {
    const base = agent === "claude" ? `.claude/skills/${SKILL_NAME}` : `.agents/skills/${SKILL_NAME}`;
    for (const [rel, content] of Object.entries(files)) out[`${base}/${rel}`] = content;
  }
  return out;
}

export type InstallAction = "created" | "updated" | "unchanged" | "skipped";

export interface InstallResultEntry {
  agent: SkillAgent;
  path: string;
  action: InstallAction;
  reason?: string;
}

export interface InstallOptions {
  /** Install in the user's home folders (all projects) instead of this project. */
  global?: boolean;
  agents?: SkillAgent[];
  /** Replace a copy that was edited or isn't SkelPro's. */
  force?: boolean;
  cwd?: string;
  home?: string;
  /** Work out what would happen without writing. */
  dryRun?: boolean;
}

/** The project root: the Git repository's top folder, or cwd outside a repository. */
function projectRoot(cwd: string): string {
  try {
    return path.resolve(git(["rev-parse", "--show-toplevel"], cwd));
  } catch {
    return path.resolve(cwd);
  }
}

export function skillDir(agent: SkillAgent, base: string): string {
  return agent === "claude"
    ? path.join(base, ".claude", "skills", SKILL_NAME)
    : path.join(base, ".agents", "skills", SKILL_NAME);
}

/** What an existing SKILL.md is: ours and untouched, ours but edited, or not ours. */
function existingState(dir: string): { state: "missing" | "ours" | "edited" | "foreign"; version?: string } {
  const file = path.join(dir, "SKILL.md");
  if (!fs.existsSync(file)) return { state: "missing" };
  const text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const m = MARKER.exec(text);
  if (!m) return { state: "foreign" };

  // Rebuild the files as they were when SkelPro wrote them: SKILL.md without the marker, plus references.
  const files: Record<string, string> = { "SKILL.md": text.replace(MARKER, "") };
  const refs = path.join(dir, "references");
  if (fs.existsSync(refs)) {
    for (const name of fs.readdirSync(refs)) {
      const p = path.join(refs, name);
      if (fs.statSync(p).isFile()) files[`references/${name}`] = fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
    }
  }
  return { state: hashOf(files) === m[2] ? "ours" : "edited", version: m[1] };
}

export function installSkill(options: InstallOptions = {}): InstallResultEntry[] {
  const cwd = options.cwd ?? process.cwd();
  const base = options.global ? (options.home ?? os.homedir()) : projectRoot(cwd);
  const files = skillFiles();
  const results: InstallResultEntry[] = [];

  for (const agent of options.agents ?? SKILL_AGENTS) {
    const dir = skillDir(agent, base);
    const { state } = existingState(dir);

    let action: InstallAction;
    let reason: string | undefined;
    if (state === "missing") {
      action = "created";
    } else if (state === "ours") {
      const current = fs.readFileSync(path.join(dir, "SKILL.md"), "utf8").replace(/\r\n/g, "\n");
      action = current === files["SKILL.md"] ? "unchanged" : "updated";
    } else if (options.force) {
      action = "updated";
      reason = state === "edited" ? "replaced an edited copy (--force)" : "replaced a skill SkelPro didn't install (--force)";
    } else {
      action = "skipped";
      reason =
        state === "edited"
          ? "edited since SkelPro installed it; --force replaces it"
          : "a skill named skelpro that SkelPro didn't install is already there; --force replaces it";
    }

    if ((action === "created" || action === "updated") && !options.dryRun) {
      for (const [rel, content] of Object.entries(files)) {
        const target = path.join(dir, rel);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, content);
      }
    }
    results.push({ agent, path: dir, action, ...(reason ? { reason } : {}) });
  }
  return results;
}
