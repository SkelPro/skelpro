import fs from "fs";
import os from "os";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SKILL_AGENTS, installSkill, parseSkillAgents, projectSkillTree, skillFiles } from "../src/skill/install";
import { runCli } from "./helpers/run-cli";

const execFileP = promisify(execFile);

let work: string;
let home: string;

beforeEach(() => {
  work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "skelpro-skill-")));
  home = path.join(work, "home");
  fs.mkdirSync(home);
});

afterEach(() => {
  fs.rmSync(work, { recursive: true, force: true });
});

const read = (p: string) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");

describe("the packaged skill", () => {
  const files = skillFiles();
  const skill = files["SKILL.md"];
  const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(skill)![1];

  it("starts with frontmatter, as Claude Code and Codex require", () => {
    expect(skill.startsWith("---\n")).toBe(true);
    expect(frontmatter).toMatch(/^name: skelpro$/m);
  });

  it("has a description that leads with when to use it, within Claude Code's 1,536-character listing", () => {
    const description = /^description: (.+)$/m.exec(frontmatter)![1];
    expect(description.length).toBeLessThanOrEqual(1536);
    expect(description).toMatch(/^Create new projects/);
    for (const word of ["start", "scaffold", "bootstrap", "set up", "module", ".skelpro.json"]) {
      expect(description).toContain(word);
    }
  });

  it("puts the version marker right after the frontmatter", () => {
    expect(skill).toMatch(/^---\n[\s\S]*?\n---\n<!-- skelpro-skill \S+ sha256:[0-9a-f]{64} -->\n\n# Scaffolding with SkelPro/);
  });

  it("ships its reference file", () => {
    expect(Object.keys(files).sort()).toEqual(["SKILL.md", "references/reference.md"]);
  });

  it("only tells agents to use commands and flags that exist", async () => {
    const help = async (...args: string[]) => (await runCli(work, [...args, "--help"])).stdout;
    const text = Object.values(files).join("\n");
    const commands = [...text.matchAll(/skelpro (list|info|create|check|save|init-agents)\b/g)].map((m) => m[1]);
    for (const command of new Set(commands)) {
      const out = await help(command);
      for (const flag of ["--json"]) expect(out, command).toContain(flag);
    }
    expect(await help("create")).toMatch(/--dry-run[\s\S]*--yes|--yes[\s\S]*--dry-run/);
  }, 120_000);
});

describe("installSkill", () => {
  let repo: string;
  beforeEach(async () => {
    repo = path.join(work, "repo");
    fs.mkdirSync(path.join(repo, "packages", "api"), { recursive: true });
    await execFileP("git", ["init", "-q"], { cwd: repo });
  });

  it("installs for Claude Code and Codex at the repository root, even from a subfolder", () => {
    const results = installSkill({ cwd: path.join(repo, "packages", "api") });
    expect(results.map((r) => [r.agent, r.action])).toEqual([
      ["claude", "created"],
      ["codex", "created"],
    ]);
    expect(fs.existsSync(path.join(repo, ".claude", "skills", "skelpro", "SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(repo, ".agents", "skills", "skelpro", "references", "reference.md"))).toBe(true);
  });

  it("reports an unchanged copy, and never overwrites an edited one without --force", () => {
    installSkill({ cwd: repo });
    expect(installSkill({ cwd: repo }).map((r) => r.action)).toEqual(["unchanged", "unchanged"]);

    const claudeSkill = path.join(repo, ".claude", "skills", "skelpro", "SKILL.md");
    fs.appendFileSync(claudeSkill, "\n- Our team rule: always use pnpm.\n");
    const again = installSkill({ cwd: repo });
    expect(again[0]).toMatchObject({ action: "skipped", reason: expect.stringMatching(/edited/) });
    expect(again[1].action).toBe("unchanged");
    expect(read(claudeSkill)).toContain("Our team rule");

    expect(installSkill({ cwd: repo, force: true })[0].action).toBe("updated");
    expect(read(claudeSkill)).not.toContain("Our team rule");
  });

  it("leaves another skill named skelpro alone", () => {
    const dir = path.join(repo, ".agents", "skills", "skelpro");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "SKILL.md"), "---\nname: skelpro\ndescription: ours\n---\nhi\n");
    const [, codex] = installSkill({ cwd: repo });
    expect(codex).toMatchObject({ action: "skipped", reason: expect.stringMatching(/didn't install/) });
    expect(read(path.join(dir, "SKILL.md"))).toContain("description: ours");
  });

  it("--global installs in the personal folders; --agent picks one; --dry-run writes nothing", () => {
    expect(installSkill({ global: true, home, agents: ["codex"], dryRun: true })[0].action).toBe("created");
    expect(fs.existsSync(path.join(home, ".agents"))).toBe(false);

    const [only] = installSkill({ global: true, home, agents: ["codex"] });
    expect(only.path).toBe(path.join(home, ".agents", "skills", "skelpro"));
    expect(fs.existsSync(path.join(home, ".claude"))).toBe(false);
  });

  it("installs where each agent looks, sharing .agents/skills between Codex and Gemini CLI", () => {
    const results = installSkill({ cwd: work, agents: [...SKILL_AGENTS] });
    expect(results.map((r) => [r.agent, r.sharedWith, path.relative(work, r.path).split(path.sep).join("/"), r.action])).toEqual([
      ["claude", undefined, ".claude/skills/skelpro", "created"],
      ["codex", ["gemini"], ".agents/skills/skelpro", "created"],
      ["cursor", undefined, ".cursor/skills/skelpro", "created"],
      ["copilot", undefined, ".github/skills/skelpro", "created"],
    ]);
    const personal = installSkill({ global: true, home, agents: ["copilot", "cursor"], dryRun: true });
    expect(personal.map((r) => r.path)).toEqual([path.join(home, ".copilot", "skills", "skelpro"), path.join(home, ".cursor", "skills", "skelpro")]);
  });

  it("parseSkillAgents accepts names, comma lists and all", () => {
    expect(parseSkillAgents([])).toEqual([]);
    expect(parseSkillAgents(["claude,codex", "claude"])).toEqual(["claude", "codex"]);
    expect(parseSkillAgents(["all"])).toEqual(SKILL_AGENTS);
    expect(() => parseSkillAgents(["vim"])).toThrow(/Unknown --agent vim/);
  });

  it("projectSkillTree puts the same files under both agents' folders", () => {
    expect(Object.keys(projectSkillTree()).sort()).toEqual([
      ".agents/skills/skelpro/SKILL.md",
      ".agents/skills/skelpro/references/reference.md",
      ".claude/skills/skelpro/SKILL.md",
      ".claude/skills/skelpro/references/reference.md",
    ]);
  });
});

describe("the skill in projects (CLI)", { timeout: 120_000 }, () => {
  beforeEach(() => {
    fs.writeFileSync(path.join(work, "t.json"), JSON.stringify({ skelpro: 2, files: { "a.txt": "a" } }));
  });

  it("create adds the skill to v2 projects; --no-skill leaves it out", async () => {
    expect((await runCli(work, ["create", "one", "./t.json"])).status).toBe(0);
    expect(fs.existsSync(path.join(work, "one", ".claude", "skills", "skelpro", "SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(work, "one", ".agents", "skills", "skelpro", "SKILL.md"))).toBe(true);

    expect((await runCli(work, ["create", "two", "./t.json", "--no-skill"])).status).toBe(0);
    expect(fs.existsSync(path.join(work, "two", ".claude"))).toBe(false);
  });

  it("v1 templates stay exactly as they are", async () => {
    fs.writeFileSync(path.join(work, "v1.json"), JSON.stringify({ "a.txt": "a" }));
    expect((await runCli(work, ["create", "old", "./v1.json"])).status).toBe(0);
    expect(fs.readdirSync(path.join(work, "old"))).toEqual(["a.txt"]);
  });

  it("init-agents installs the skill", async () => {
    fs.mkdirSync(path.join(work, "proj", "src"), { recursive: true });
    const r = await runCli(path.join(work, "proj"), ["init-agents", "--json"]);
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.result.skill.map((s: { action: string }) => s.action)).toEqual(["created", "created"]);
    expect(fs.existsSync(path.join(work, "proj", ".claude", "skills", "skelpro", "SKILL.md"))).toBe(true);
  });

  it("install-skill --json", async () => {
    const r = await runCli(work, ["install-skill", "--agent", "claude", "--json"]);
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ ok: true, command: "install-skill", result: { skills: [{ agent: "claude", action: "created" }] } });

    const bad = await runCli(work, ["install-skill", "--agent", "windsurf", "--json"]);
    expect(bad.status).toBe(1);
    expect(JSON.parse(bad.stdout).error.message).toMatch(/Unknown --agent windsurf; use claude, codex, gemini, cursor, copilot or all/);
  });

  it("install-skill --agent all, comma lists and repeats", async () => {
    const r = await runCli(work, ["install-skill", "--agent", "copilot,cursor", "--agent", "gemini", "--dry-run", "--json"]);
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout).result.skills.map((s: { agent: string }) => s.agent)).toEqual(["copilot", "cursor", "gemini"]);
  });
});

describe("mcp --print-config", { timeout: 60_000 }, () => {
  it.each([
    [[], /"mcpServers"/],
    [["json"], /"command": "npx"/],
    [["claude"], /^claude mcp add skelpro -- npx -y skelpro mcp$/m],
    [["codex"], /^codex mcp add skelpro -- npx -y skelpro mcp$[\s\S]*^\[mcp_servers\.skelpro\]$/m],
  ])("%j", async (client, expected) => {
    const r = await runCli(work, ["mcp", "--print-config", ...client]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(expected);
  });

  it("rejects an unknown client", async () => {
    const r = await runCli(work, ["mcp", "--print-config", "emacs"]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/use json, claude or codex/);
  });
});
