import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "child_process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CLAUDE_HOOK_COMMAND, applyHooks, claudeStopHook, planHooks } from "../src/check/hooks";
import { runCli } from "./helpers/run-cli";

let repo: string;
beforeEach(() => {
  repo = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "skelpro-hooks-")));
});
afterEach(() => {
  fs.rmSync(repo, { recursive: true, force: true });
});

const git = (...args: string[]) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: repo, encoding: "utf8" });
const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
  fs.writeFileSync(path.join(repo, rel), text);
};
const read = (rel: string) => fs.readFileSync(path.join(repo, rel), "utf8");

const MANIFEST = JSON.stringify({
  skelpro: 1,
  template: { name: "svc" },
  layout: { "src/services": { purpose: "Logic" }, "src/routes": { purpose: "HTTP" } },
  rules: [{ id: "services-no-http", from: "src/services/**", mustNotImport: "src/routes/**", severity: "error" }],
});

/** A committed project at `sub` inside a Git repository. */
function project(sub = "") {
  git("init", "-q");
  write(path.posix.join(sub, ".skelpro.json"), MANIFEST);
  write(path.posix.join(sub, "src/routes/index.ts"), "export const r = 1;\n");
  write(path.posix.join(sub, "src/services/ok.ts"), "export const s = 1;\n");
  git("add", "-A");
  git("commit", "-qm", "init");
  return path.join(repo, sub);
}

const byKind = (plan: ReturnType<typeof planHooks>, kind: string) => plan.changes.find((c) => c.kind === kind)!;

describe("planHooks / applyHooks", () => {
  it("creates all three, and a second run changes nothing", () => {
    const dir = project();
    const plan = planHooks(dir);
    expect(plan.changes.map((c) => [c.kind, c.action, c.path])).toEqual([
      ["claude", "create", ".claude/settings.json"],
      ["git", "create", ".git/hooks/pre-commit"],
      ["github", "create", ".github/workflows/skelpro-check.yml"],
    ]);
    applyHooks(plan);

    expect(JSON.parse(read(".claude/settings.json"))).toEqual({
      hooks: { Stop: [{ hooks: [{ type: "command", command: CLAUDE_HOOK_COMMAND, timeout: 120 }] }] },
    });
    expect(read(".git/hooks/pre-commit")).toBe("#!/bin/sh\nnpx -y skelpro check --staged\n");
    expect(read(".github/workflows/skelpro-check.yml")).toContain("run: npx -y skelpro check --format github");

    expect(planHooks(dir).changes.every((c) => c.action === "skip")).toBe(true);
  });

  it("dry run: planning writes nothing", () => {
    const dir = project();
    planHooks(dir);
    expect(fs.existsSync(path.join(repo, ".claude"))).toBe(false);
  });

  it("adds to existing Claude settings, keeping everything there", () => {
    const dir = project();
    write(".claude/settings.json", JSON.stringify({ permissions: { allow: ["Bash(npm test)"] }, hooks: { Stop: [{ hooks: [{ type: "command", command: "echo done" }] }], PreToolUse: [] } }));
    const change = byKind(planHooks(dir, ["claude"]), "claude");
    expect(change.action).toBe("update");
    applyHooks(planHooks(dir, ["claude"]));
    const settings = JSON.parse(read(".claude/settings.json"));
    expect(settings.permissions).toEqual({ allow: ["Bash(npm test)"] });
    expect(settings.hooks.PreToolUse).toEqual([]);
    expect(settings.hooks.Stop.map((s: any) => s.hooks[0].command)).toEqual(["echo done", CLAUDE_HOOK_COMMAND]);
  });

  it("leaves Claude settings that aren't valid JSON alone, with the snippet to add", () => {
    const dir = project();
    write(".claude/settings.json", "{ // comments\n}");
    const change = byKind(planHooks(dir, ["claude"]), "claude");
    expect(change).toMatchObject({ action: "skip", reason: expect.stringMatching(/valid JSON/) });
    expect((change as { snippet?: string }).snippet).toContain(CLAUDE_HOOK_COMMAND);
  });

  it("uses Husky when the project has it", () => {
    const dir = project();
    write(".husky/pre-commit", "npm test\n");
    applyHooks(planHooks(dir, ["git"]));
    expect(read(".husky/pre-commit")).toBe("npm test\nnpx -y skelpro check --staged\n");
    expect(fs.existsSync(path.join(repo, ".git/hooks/pre-commit"))).toBe(false);
  });

  it("gives a snippet for the pre-commit framework and for an existing Git hook, without touching them", () => {
    const dir = project();
    write(".pre-commit-config.yaml", "repos: []\n");
    const framework = byKind(planHooks(dir, ["git"]), "git");
    expect(framework).toMatchObject({ action: "skip", path: ".pre-commit-config.yaml" });
    expect((framework as { snippet?: string }).snippet).toContain("entry: npx -y skelpro check --staged");

    fs.rmSync(path.join(repo, ".pre-commit-config.yaml"));
    write(".git/hooks/pre-commit", "#!/bin/sh\nnpm run lint\n");
    const existing = byKind(planHooks(dir, ["git"]), "git");
    expect(existing).toMatchObject({ action: "skip", snippet: "npx -y skelpro check --staged" });
    expect(read(".git/hooks/pre-commit")).toBe("#!/bin/sh\nnpm run lint\n");
  });

  it("puts the files at the repository root and points them at a project in a subfolder", () => {
    const dir = project("services/api");
    const plan = planHooks(dir);
    expect(plan.project).toBe("services/api");
    applyHooks(plan);
    expect(read(".git/hooks/pre-commit")).toContain("npx -y skelpro check services/api --staged");
    expect(read(".github/workflows/skelpro-check.yml")).toContain("npx -y skelpro check services/api --format github");
    expect(fs.existsSync(path.join(repo, ".claude/settings.json"))).toBe(true);
  });

  it("needs a .skelpro.json", () => {
    expect(() => planHooks(repo)).toThrow(/No \.skelpro\.json/);
  });
});

describe("the Claude Code Stop hook", () => {
  it("blocks with the problems when a file Claude changed breaks a rule, from any folder in the project", async () => {
    const dir = project();
    write("src/services/billing.ts", 'import { r } from "../routes/index";\n');
    const decision = await claudeStopHook({ cwd: path.join(dir, "src") }, repo);
    expect(decision?.decision).toBe("block");
    expect(decision?.reason).toMatch(/found 1 error\(s\) in files you changed/);
    expect(decision?.reason).toContain("src/services/billing.ts  imports src/routes/index.ts (line 1)");
  });

  it("lets Claude stop when the changes are clean", async () => {
    const dir = project();
    write("src/services/fine.ts", "export const f = 1;\n");
    expect(await claudeStopHook({ cwd: dir }, repo)).toBeUndefined();
  });

  it("ignores problems that were already committed before Claude started", async () => {
    const dir = project();
    write("src/services/old.ts", 'import { r } from "../routes/index";\n');
    git("add", "-A");
    git("commit", "-qm", "old problem");
    expect(await claudeStopHook({ cwd: dir }, repo)).toBeUndefined();
  });

  it("doesn't loop: lets Claude stop when it's already continuing because of the hook", async () => {
    const dir = project();
    write("src/services/billing.ts", 'import { r } from "../routes/index";\n');
    expect(await claudeStopHook({ cwd: dir, stop_hook_active: true }, repo)).toBeUndefined();
  });

  it("does nothing outside a SkelPro project, or when the check can't run", async () => {
    expect(await claudeStopHook({ cwd: repo }, repo)).toBeUndefined();
    write(".skelpro.json", "{ broken");
    expect(await claudeStopHook({ cwd: repo }, repo)).toBeUndefined();
  });
});

describe("skelpro install-hooks (CLI)", { timeout: 120_000 }, () => {
  it("--dry-run --json lists the plan and writes nothing", async () => {
    project();
    const r = await runCli(repo, ["install-hooks", "--dry-run", "--json"]);
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out).toMatchObject({ ok: true, command: "install-hooks", result: { dryRun: true } });
    expect(out.result.changes.map((c: { kind: string }) => c.kind)).toEqual(["claude", "git", "github"]);
    expect(fs.existsSync(path.join(repo, ".claude"))).toBe(false);
  });

  it("--only picks the hooks, and rejects unknown ones", async () => {
    project();
    let r = await runCli(repo, ["install-hooks", "--only", "github", "--json"]);
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout).result.changes).toEqual([{ kind: "github", path: ".github/workflows/skelpro-check.yml", action: "create" }]);
    r = await runCli(repo, ["install-hooks", "--only", "jenkins", "--json"]);
    expect(r.status).toBe(1);
    expect(JSON.parse(r.stdout).error.message).toMatch(/Unknown --only jenkins/);
  });

  it("check --hook claude prints nothing and exits 0 with no input outside a project", async () => {
    const r = await runCli(repo, ["check", "--hook", "claude"]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toBe("");
  });
});
