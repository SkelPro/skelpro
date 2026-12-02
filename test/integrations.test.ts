import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "child_process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { REPO_ROOT } from "./helpers/paths";

// @ts-expect-error: plain JavaScript module without types
import * as lib from "../evals/agent-adoption/lib.mjs";

let work: string;
beforeEach(() => {
  work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "skelpro-integ-")));
});
afterEach(() => {
  fs.rmSync(work, { recursive: true, force: true });
});

function filesUnder(dir: string, rel = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) Object.assign(out, filesUnder(dir, p));
    else out[p] = fs.readFileSync(path.join(dir, p), "utf8").replace(/\r\n/g, "\n");
  }
  return out;
}

describe("MCP Registry entry (server.json)", () => {
  const read = (f: string) => JSON.parse(fs.readFileSync(path.join(REPO_ROOT, f), "utf8"));

  it("matches package.json, as the registry requires", () => {
    const pkg = read("package.json");
    const server = read("server.json");
    expect(server.name).toBe(pkg.mcpName);
    expect(server.name).toMatch(/^io\.github\.SkelPro\//); // namespace proven by the SkelPro org's OIDC token
    expect(server.description.length).toBeLessThanOrEqual(100);
    expect(server.packages).toEqual([
      expect.objectContaining({
        registryType: "npm",
        identifier: pkg.name,
        transport: { type: "stdio" },
        packageArguments: [{ type: "positional", value: "mcp" }],
      }),
    ]);
  });

  const syncIn = (args: string[], pkgVersion = "9.8.7") => {
    for (const f of ["package.json", "server.json", "scripts/sync-server-json.mjs"]) {
      fs.mkdirSync(path.dirname(path.join(work, f)), { recursive: true });
      fs.copyFileSync(path.join(REPO_ROOT, f), path.join(work, f));
    }
    const pkg = JSON.parse(fs.readFileSync(path.join(work, "package.json"), "utf8"));
    fs.writeFileSync(path.join(work, "package.json"), JSON.stringify({ ...pkg, version: pkgVersion }));
    const r = spawnSync(process.execPath, [path.join(work, "scripts", "sync-server-json.mjs"), ...args], { encoding: "utf8" });
    return { r, server: JSON.parse(fs.readFileSync(path.join(work, "server.json"), "utf8")) };
  };

  it("the sync script copies the version (run by the release workflow)", () => {
    const { r, server } = syncIn([]);
    expect(r.status, r.stderr).toBe(0);
    expect(server.version).toBe("9.8.7");
    expect(server.packages[0].version).toBe("9.8.7");
  });

  it("the sync script takes a version to register a release already on npm", () => {
    const { r, server } = syncIn(["v3.0.0"]);
    expect(r.status, r.stderr).toBe(0);
    expect(server.version).toBe("3.0.0");
    expect(server.packages[0].version).toBe("3.0.0");
  });

  it("the sync script rejects something that isn't a version", () => {
    const { r, server } = syncIn(["latest"]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/not a version/);
    expect(server.version).not.toBe("latest");
  });
});

describe("Claude Code plugin (integrations/claude-plugin)", () => {
  it("is up to date with the skill: regenerating changes nothing", () => {
    const r = spawnSync(process.execPath, [path.join(REPO_ROOT, "scripts", "build-claude-plugin.mjs"), work], { encoding: "utf8" });
    expect(r.status, r.stderr).toBe(0);
    expect(filesUnder(work)).toEqual(filesUnder(path.join(REPO_ROOT, "integrations", "claude-plugin")));
  });

  it("has the documented marketplace layout", () => {
    const base = path.join(REPO_ROOT, "integrations", "claude-plugin");
    const marketplace = JSON.parse(fs.readFileSync(path.join(base, ".claude-plugin", "marketplace.json"), "utf8"));
    expect(marketplace).toMatchObject({ name: "skelpro", owner: { name: "SkelPro" } });
    expect(marketplace.plugins).toEqual([expect.objectContaining({ name: "skelpro", source: "./plugins/skelpro" })]);

    const plugin = JSON.parse(fs.readFileSync(path.join(base, "plugins", "skelpro", ".claude-plugin", "plugin.json"), "utf8"));
    expect(plugin.name).toBe(marketplace.plugins[0].name); // entry name must equal manifest name

    const mcp = JSON.parse(fs.readFileSync(path.join(base, "plugins", "skelpro", ".mcp.json"), "utf8"));
    expect(mcp.mcpServers.skelpro).toEqual({ command: "npx", args: ["-y", "skelpro", "mcp"] });

    const skill = fs.readFileSync(path.join(base, "plugins", "skelpro", "skills", "skelpro", "SKILL.md"), "utf8").replace(/\r\n/g, "\n");
    expect(skill.startsWith("---\nname: skelpro\n")).toBe(true);
  });
});

describe("agent adoption evals (evals/agent-adoption)", () => {
  const claudeStream = [
    '{"type":"system","subtype":"init"}',
    "not json, a banner",
    '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"npx -y skelpro list --json"}}]}}',
    '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t2","name":"Bash","input":{"command":"npx -y skelpro create invoices node-api --yes --json"}}]}}',
    '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t3","name":"Read","input":{"file_path":"AGENTS.md"}}]}}',
    '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t3","name":"Read","input":{"file_path":"AGENTS.md"}}]}}',
  ].join("\n");

  const codexStream = [
    '{"type":"item.completed","item":{"id":"i1","type":"command_execution","command":"npx -y skelpro check --json"}}',
    '{"type":"item.completed","item":{"id":"i2","type":"mcp_tool_call","server":"skelpro","tool":"scaffold_project"}}',
    '{"type":"item.completed","item":{"id":"i3","type":"command_execution","command":"cat README.md"}}',
  ].join("\n");

  it("reads Claude Code's stream: tool calls (deduplicated) and SkelPro actions", () => {
    const summary = lib.summarizeRun(lib.parseJsonLines(claudeStream));
    expect(summary).toEqual({ toolCalls: 3, usedSkelpro: true, actions: ["other", "create"] });
  });

  it("reads Codex's stream, including MCP tool calls", () => {
    expect(lib.summarizeRun(lib.parseJsonLines(codexStream))).toEqual({ toolCalls: 3, usedSkelpro: true, actions: ["check", "create"] });
  });

  it.each([
    ["npx -y skelpro create payments feature-module --into src/modules", "create --into"],
    ["npx -y skelpro@latest save api ./app", "save"],
    ["skelpro check", "check"],
    ["echo skelpro is great", null],
    ["npm test", null],
  ])("classifies %s", (command, expected) => {
    expect(lib.skelproAction({ name: "Bash", command })).toBe(expected);
  });

  it("scores results against the guide's targets", () => {
    const { prompts } = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "evals", "agent-adoption", "prompts.json"), "utf8"));
    expect(prompts).toHaveLength(10);
    const results = prompts.map((p: { id: number; expect: string | null }) => ({
      id: p.id,
      usedSkelpro: p.expect !== null && p.id !== 8, // misses one of eight
      ...(p.expect === "create" ? { checkPassed: true } : {}),
    }));
    const score = lib.scoreResults(results, prompts);
    expect(score.usedWhenExpected).toEqual({ value: 7, of: 8, pass: true });
    expect(score.usedWhenNotExpected).toEqual({ value: 0, of: 2, pass: true });
    expect(score.checkPasses.pass).toBe(true);
  });

  it("--dry-run builds a workspace with templates, the skill and a project, without running an agent", { timeout: 300_000 }, () => {
    const r = spawnSync(
      process.execPath,
      [path.join(REPO_ROOT, "evals", "agent-adoption", "run.mjs"), "--agent", "claude", "--only", "4", "--dry-run"],
      { cwd: work, encoding: "utf8", env: { ...process.env, SKELPRO_QUIET: "1" } },
    );
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toMatch(/#4 in .*app/);
    expect(r.stdout).toContain('"Add a payments module to this project"');

    const ws = /Workspaces kept:\n\s+(\S.*)/.exec(r.stdout)![1].trim();
    try {
      expect(fs.existsSync(path.join(ws, ".skelpro", "templates", "feature-module.json"))).toBe(true);
      expect(fs.existsSync(path.join(ws, ".claude", "skills", "skelpro", "SKILL.md"))).toBe(true);
      expect(fs.existsSync(path.join(ws, "app", ".skelpro.json"))).toBe(true);
      expect(fs.readFileSync(path.join(ws, "app", "README.md"), "utf8")).toContain("recieve");
      // `npx -y skelpro` in the workspace runs this repository's build.
      expect(fs.existsSync(path.join(ws, "node_modules", "skelpro", "package.json"))).toBe(true);
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });
});
