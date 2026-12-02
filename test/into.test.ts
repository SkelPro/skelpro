import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { createServer } from "../src/mcp/server";
import { REPO_ROOT } from "./helpers/paths";
import { runCli } from "./helpers/run-cli";

/** The feature-module example from docs/templates.md, so the docs stay true. */
function docsFeatureModule(): unknown {
  const md = fs.readFileSync(path.join(REPO_ROOT, "docs", "templates.md"), "utf8").replace(/\r\n/g, "\n");
  const section = md.slice(md.indexOf("## Adding a module to an existing project"));
  return JSON.parse(/```json\n([\s\S]*?)```/.exec(section)![1]);
}

let project: string;
const manifest = JSON.stringify({ skelpro: 1, template: { name: "app" }, layout: {}, rules: [] });

beforeEach(() => {
  project = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "skelpro-into-")));
  fs.mkdirSync(path.join(project, ".skelpro", "templates"), { recursive: true });
  fs.writeFileSync(path.join(project, ".skelpro", "templates", "feature-module.json"), JSON.stringify(docsFeatureModule()));
  fs.mkdirSync(path.join(project, "src", "modules"), { recursive: true });
  fs.writeFileSync(path.join(project, ".skelpro.json"), manifest);
  fs.writeFileSync(path.join(project, "AGENTS.md"), "# app\n");
});

afterEach(() => {
  fs.rmSync(project, { recursive: true, force: true });
});

const cli = (...args: string[]) => runCli(project, args);
const read = (rel: string) => fs.readFileSync(path.join(project, rel), "utf8");
const exists = (rel: string) => fs.existsSync(path.join(project, rel));

describe("create --into", { timeout: 120_000 }, () => {
  it("adds the module's files to the folder, and nothing else", async () => {
    const r = await cli("create", "payments", "feature-module", "--into", "./src/modules", "--yes", "--json");
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.result).toMatchObject({ mode: "into", filesCreated: 3, dryRun: false, agentsMd: false });
    expect(out.result.files.sort()).toEqual([
      "payments/payments.routes.ts",
      "payments/payments.service.ts",
      "payments/payments.test.ts",
    ]);
    expect(out.nextSteps[0]).toMatch(/Review the 3 file\(s\) added/);

    expect(read("src/modules/payments/payments.service.ts")).toBe("export const paymentsService = {};\n");
    expect(read("src/modules/payments/payments.routes.ts")).toContain('from "./payments.service"');

    // The project's own files are untouched, and nothing project-level was added.
    expect(read(".skelpro.json")).toBe(manifest);
    expect(read("AGENTS.md")).toBe("# app\n");
    expect(exists("src/modules/.skelpro.json") || exists("src/modules/AGENTS.md") || exists("src/modules/.claude")).toBe(false);
  });

  it("text output lists the files added", async () => {
    const r = await cli("create", "orders", "feature-module", "--into", "./src/modules");
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/Added 3 file\(s\) to src[\\/]modules:/);
    expect(r.stdout).toMatch(/orders\/orders\.service\.ts/);
  });

  it("a dry run lists conflicts; a real run refuses them without --force", async () => {
    fs.mkdirSync(path.join(project, "src", "modules", "payments"));
    fs.writeFileSync(path.join(project, "src", "modules", "payments", "payments.service.ts"), "mine");

    const dry = JSON.parse((await cli("create", "payments", "feature-module", "--into", "src/modules", "--dry-run", "--json")).stdout);
    expect(dry.result.conflicts).toEqual(["payments/payments.service.ts"]);

    const refused = await cli("create", "payments", "feature-module", "--into", "src/modules", "--json");
    expect(refused.status).toBe(1);
    expect(JSON.parse(refused.stdout).error.code).toBe("conflicts");
    expect(read("src/modules/payments/payments.service.ts")).toBe("mine");
    expect(exists("src/modules/payments/payments.routes.ts")).toBe(false); // nothing half-written

    expect((await cli("create", "payments", "feature-module", "--into", "src/modules", "--force")).status).toBe(0);
    expect(read("src/modules/payments/payments.service.ts")).toBe("export const paymentsService = {};\n");
  });

  it.each([
    [["--into", "./nope"], /doesn't exist/],
    [["--into", "src/modules", "--worktree", "--branch", "x"], /can't be combined with --worktree/],
    [["--into", "src/modules", "--install"], /--install/],
  ])("refuses %j", async (flags, message) => {
    const r = await cli("create", "payments", "feature-module", ...flags, "--json");
    expect(r.status).toBe(1);
    expect(JSON.parse(r.stdout).error.message).toMatch(message);
  });
});

describe("MCP scaffold_project with addToExisting", () => {
  async function call(args: Record<string, unknown>) {
    const server = createServer({ cwd: project, home: path.join(project, "no-home") });
    const [c, s] = InMemoryTransport.createLinkedPair();
    await server.connect(s);
    const client = new Client({ name: "t", version: "0" });
    await client.connect(c);
    const r = (await client.callTool({ name: "scaffold_project", arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
    return { isError: Boolean(r.isError), data: JSON.parse(r.content[0].text) };
  }

  it("adds a module with the given name, without project files", async () => {
    const { isError, data } = await call({
      template: "feature-module",
      targetDir: "src/modules",
      addToExisting: true,
      name: "invoices",
      dryRun: false,
    });
    expect(isError).toBe(false);
    expect(data.files.sort()).toEqual([
      "invoices/invoices.routes.ts",
      "invoices/invoices.service.ts",
      "invoices/invoices.test.ts",
    ]);
    expect(data.nextStep).toMatch(/check_structure/);
    expect(read(".skelpro.json")).toBe(manifest);
  });

  it("refuses a folder that doesn't exist", async () => {
    const { isError, data } = await call({ template: "feature-module", targetDir: "src/nope", addToExisting: true });
    expect(isError).toBe(true);
    expect(data.error.code).toBe("not_found");
  });
});
