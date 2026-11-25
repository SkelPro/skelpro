import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { errorPayload, exitCodeForError } from "../src/cli/output";
import { SkelproError } from "../src/core/errors";
import { runCli } from "./helpers/run-cli";

let work: string;

const svc = {
  skelpro: 2,
  name: "svc",
  description: "A small HTTP service",
  variables: { owner: { type: "string", description: "owning team" }, port: { type: "number", default: 3000 } },
  files: {
    "README.md": "# {{projectName}}\nOwned by {{owner}} on port {{port}}.\n",
    "package.json": '{ "name": "{{projectName}}" }\n',
    src: { "index.ts": "export const port = {{port}};\n" },
  },
  agents: { instructions: "Run npm test." },
};

beforeEach(() => {
  work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skelpro-agentcli-")));
  fs.mkdirSync(path.join(work, ".skelpro", "templates"), { recursive: true });
  fs.writeFileSync(path.join(work, ".skelpro", "templates", "svc.json"), JSON.stringify(svc));
});

afterEach(() => {
  fs.rmSync(work, { recursive: true, force: true });
});

const cli = (...args: string[]) => runCli(work, args);
const exists = (rel: string) => fs.existsSync(path.join(work, rel));

/** The whole of stdout must be exactly one JSON object. */
function envelope(stdout: string) {
  const parsed = JSON.parse(stdout);
  expect(Object.keys(parsed)).toEqual(expect.arrayContaining(["ok", "command", "nextSteps", "warnings"]));
  return parsed;
}

describe("--json envelope", { timeout: 90_000 }, () => {
  it("create: a dry run lists files and writes nothing; stdout is only JSON", async () => {
    const r = await cli("create", "billing", "svc", "--var", "owner=payments", "--dry-run", "--json");
    expect(r.status, r.stderr).toBe(0);
    const out = envelope(r.stdout);
    expect(out).toMatchObject({ ok: true, command: "create", result: { dryRun: true, filesCreated: 11, conflicts: [] } });
    expect(out.result.files.sort()).toEqual([
      ".agents/skills/skelpro/SKILL.md", ".agents/skills/skelpro/references/reference.md", ".claude/skills/skelpro/SKILL.md", ".claude/skills/skelpro/references/reference.md", ".skelpro.json", ".skelpro/base-template.json", "AGENTS.md", "CLAUDE.md", "README.md", "package.json", "src/index.ts",
    ]);
    expect(out.result.template).toMatchObject({ name: "svc" });
    expect(out.result.variables).toEqual({ owner: "payments", port: 3000 });
    expect(exists("billing")).toBe(false);
  });

  it("create: writes, with next steps and no file list", async () => {
    const r = await cli("create", "billing", "svc", "--var", "owner=payments", "--yes", "--json");
    expect(r.status, r.stderr).toBe(0);
    const out = envelope(r.stdout);
    expect(out.result).toMatchObject({ dryRun: false, filesCreated: 11, agentsMd: true, installed: false });
    expect(out.result.files).toBeUndefined();
    expect(out.nextSteps).toEqual(["cd billing", "npm install", "Read AGENTS.md for this project's conventions"]);
    expect(fs.readFileSync(path.join(work, "billing", "README.md"), "utf8")).toContain("Owned by payments");
  });

  it("errors carry a code and a fix, and exit 1", async () => {
    const r = await cli("create", "billing", "svc", "--json");
    expect(r.status).toBe(1);
    const out = envelope(r.stdout);
    expect(out).toMatchObject({ ok: false, command: "create", error: { code: "missing_variable" } });
    expect(out.error.fix).toMatch(/variables/);
    expect(out.error.details).toEqual([{ variable: "owner", type: "string", description: "owning team" }]);
  });

  it("never overwrites existing files without --force", async () => {
    fs.mkdirSync(path.join(work, "billing"));
    fs.writeFileSync(path.join(work, "billing", "README.md"), "mine");

    const dry = envelope((await cli("create", "billing", "svc", "--var", "owner=a", "--dry-run", "--json")).stdout);
    expect(dry.result.conflicts).toEqual(["README.md"]);

    const refused = await cli("create", "billing", "svc", "--var", "owner=a", "--json");
    expect(refused.status).toBe(1);
    expect(envelope(refused.stdout).error).toMatchObject({ code: "conflicts", details: { conflicts: ["README.md"] } });
    expect(fs.readFileSync(path.join(work, "billing", "README.md"), "utf8")).toBe("mine");

    const forced = await cli("create", "billing", "svc", "--var", "owner=a", "--force", "--json");
    expect(forced.status, forced.stderr).toBe(0);
    expect(fs.readFileSync(path.join(work, "billing", "README.md"), "utf8")).toContain("Owned by a");
  });

  it("list and info, by template name", async () => {
    const list = envelope((await cli("list", "--json")).stdout);
    expect(list.result.templates).toEqual([
      expect.objectContaining({ name: "svc", origin: "repo", description: "A small HTTP service", format: 2 }),
    ]);
    const info = envelope((await cli("info", "svc", "--json")).stdout);
    expect(info.result).toMatchObject({ name: "svc", version: 2 });
    expect(Object.keys(info.result.variables)).toEqual(["owner", "port"]);
  });

  it("an unknown template name lists what exists", async () => {
    const r = await cli("info", "nope", "--json");
    expect(r.status).toBe(1);
    expect(envelope(r.stdout).error).toMatchObject({ code: "template_not_found", fix: expect.stringMatching(/svc/) });
  });

  it("save: --dry-run writes nothing; an existing template needs --force", async () => {
    fs.mkdirSync(path.join(work, "proj"));
    fs.writeFileSync(path.join(work, "proj", "a.txt"), "a");

    const dry = envelope((await cli("save", "t", "./proj", "--dry-run", "--json")).stdout);
    expect(dry.result).toMatchObject({ dryRun: true, written: false, fileCount: 1 });
    expect(exists("t.json")).toBe(false);

    expect((await cli("save", "t", "./proj", "--json")).status).toBe(0);
    const again = await cli("save", "t", "./proj", "--json");
    expect(again.status).toBe(1);
    expect(envelope(again.stdout).error.code).toBe("conflicts");
    expect((await cli("save", "t", "./proj", "--force", "--json")).status).toBe(0);
  });
});

describe("text mode for people", { timeout: 90_000 }, () => {
  it("list prints a table", async () => {
    const r = await cli("list");
    expect(r.stdout).toMatch(/^NAME +ORIGIN +DESCRIPTION$/m);
    expect(r.stdout).toMatch(/^svc +repo +A small HTTP service$/m);
  });

  it("errors print the fix", async () => {
    const r = await cli("create", "billing", "svc", "--yes");
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/Error: Missing required variable/);
    expect(r.stderr).toMatch(/Fix: /);
  });

  it("launch refuses without a terminal instead of hanging", async () => {
    const r = await cli("launch");
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/interactive menu and needs a terminal/);
    expect(r.stderr).toMatch(/Fix: Use the commands directly/);
  });

  it.each([
    ["list"],
    ["info"],
    ["create"],
    ["save"],
    ["check"],
    ["init-agents"],
    ["agents", "spawn"],
    ["agents", "list"],
    ["agents", "cleanup"],
  ])("`%s --help` has examples and --json", async (...command) => {
    const r = await cli(...command, "--help");
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/Examples:\n {2}\$ skelpro/);
    expect(r.stdout).toMatch(/--json/);
  });
});

describe("exit codes", () => {
  it("1 for input problems, 2 for SkelPro bugs", () => {
    expect(exitCodeForError(new SkelproError("conflicts", "x"))).toBe(1);
    expect(exitCodeForError(new Error("bad flag"))).toBe(1);
    expect(exitCodeForError(new TypeError("undefined is not a function"))).toBe(2);
  });

  it("file-system errors become not_found", () => {
    const err = Object.assign(new Error("ENOENT"), { code: "ENOENT", path: "/x/y.json" });
    expect(errorPayload(err)).toMatchObject({ code: "not_found", message: "No such file or folder: /x/y.json" });
  });
});
