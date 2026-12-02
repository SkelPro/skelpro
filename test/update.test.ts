import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "child_process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { prepareTree, planTree, writePlan } from "../src/core/scaffold";
import { mergeText, updateProject, type UpdateRequest } from "../src/core/update";
import { DEFAULT_LIMITS } from "../src/core/templates";
import { BASE_TEMPLATE_FILE } from "../src/template/agents";
import { runCli } from "./helpers/run-cli";

let work: string;
let project: string;
beforeEach(() => {
  work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "skelpro-update-")));
  project = path.join(work, "app");
});
afterEach(() => {
  fs.rmSync(work, { recursive: true, force: true });
});

const read = (rel: string) => fs.readFileSync(path.join(project, rel), "utf8");
const write = (rel: string, text: string) => fs.writeFileSync(path.join(project, rel), text);
const exists = (rel: string) => fs.existsSync(path.join(project, rel));
const manifest = () => JSON.parse(read(".skelpro.json"));

/** Version 1 of a small template. */
function v1(): any {
  return {
    skelpro: 2,
    name: "svc",
    version: "1.0.0",
    variables: { owner: { type: "string", default: "core" } },
    layout: { src: { purpose: "Code" } },
    files: {
      "README.md": "# {{projectName}}\n\nOwned by {{owner}}.\n",
      src: { "index.ts": "export const a = 1;\nexport const b = 2;\nexport const c = 3;\n", "old.ts": "// old\n" },
      "config.json": '{ "port": 3000 }\n',
    },
  };
}

/** Creates the project from a template, like `skelpro create`. */
async function create(json: unknown, variables: Record<string, unknown> = {}) {
  const prepared = await prepareTree({ json, source: path.join(work, "tpl.json"), targetDir: project, variables });
  writePlan(project, planTree(project, prepared.tree, DEFAULT_LIMITS).plan);
}

const update = (json: unknown, extra: Partial<UpdateRequest> = {}) =>
  updateProject({ projectDir: project, json, source: path.join(work, "tpl.json"), dryRun: false, limits: DEFAULT_LIMITS, ...extra });

const action = (result: { changes: { path: string; action: string }[] }, p: string) => result.changes.find((c) => c.path === p)?.action;

describe("the base record", () => {
  it("every new v2 project records the template it was made from", async () => {
    await create(v1());
    const base = JSON.parse(read(BASE_TEMPLATE_FILE));
    expect(base).toEqual({ skelproBase: 1, projectName: "app", template: v1() });
  });
});

describe("updateProject", () => {
  it("applies template-only changes, keeps project-only changes, merges both", async () => {
    await create(v1());
    write("src/index.ts", "export const a = 100;\nexport const b = 2;\nexport const c = 3;\n"); // yours
    write("config.json", '{ "port": 4000 }\n'); // yours, and the template changes it too

    const next = v1();
    next.version = "1.1.0";
    next.files["README.md"] = "# {{projectName}}\n\nOwned by {{owner}}, team {{team}}.\n";
    next.files.src["index.ts"] = "export const a = 1;\nexport const b = 2;\nexport const c = 30;\n";
    delete next.files.src["old.ts"];
    next.files.src["new.ts"] = "// new\n";
    next.files["config.json"] = '{ "port": 5000 }\n';
    next.variables.team = { type: "string" };
    next.layout.tests = { purpose: "Tests" };

    const r = await update(next, { variables: { team: "payments" } });

    expect(r.template).toMatchObject({ name: "svc", from: "1.0.0", to: "1.1.0" });
    expect(r.hadBase).toBe(true);
    expect(action(r, "README.md")).toBe("update");
    expect(action(r, "src/index.ts")).toBe("merge");
    expect(action(r, "src/new.ts")).toBe("create");
    expect(action(r, "src/old.ts")).toBe("delete");
    expect(action(r, "config.json")).toBe("conflict");
    expect(r.conflicts).toEqual(["config.json"]);

    expect(read("README.md")).toBe("# app\n\nOwned by core, team payments.\n");
    expect(read("src/index.ts")).toBe("export const a = 100;\nexport const b = 2;\nexport const c = 30;\n");
    expect(read("src/new.ts")).toBe("// new\n");
    expect(exists("src/old.ts")).toBe(false);
    expect(read("config.json")).toMatch(/<<<<<<< yours\n\{ "port": 4000 \}\n=======\n\{ "port": 5000 \}\n>>>>>>> template 1\.1\.0/);

    const m = manifest();
    expect(m.template.version).toBe("1.1.0");
    expect(m.variables).toEqual({ owner: "core", team: "payments" });
    expect(Object.keys(m.layout)).toEqual(["src", "tests"]);
    expect(m.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(JSON.parse(read(BASE_TEMPLATE_FILE)).template).toEqual(next);
  });

  it("a dry run reports the same changes and writes nothing", async () => {
    await create(v1());
    const next = v1();
    next.files["README.md"] = "# changed\n";
    const before = read(".skelpro.json");
    const r = await update(next, { dryRun: true });
    expect(r.changes).toEqual([{ path: "README.md", action: "update" }]);
    expect(read("README.md")).toBe("# app\n\nOwned by core.\n");
    expect(read(".skelpro.json")).toBe(before);
  });

  it("is up to date when the template hasn't changed", async () => {
    await create(v1());
    write("src/index.ts", "// mine\n");
    const r = await update(v1());
    expect(r.upToDate).toBe(true);
    expect(r.changes).toEqual([]);
    expect(read("src/index.ts")).toBe("// mine\n");
  });

  it("keeps a removed file you changed, and doesn't restore a file you deleted", async () => {
    await create(v1());
    write("src/old.ts", "// still mine\n");
    fs.rmSync(path.join(project, "README.md"));
    const next = v1();
    delete next.files.src["old.ts"];
    next.files["README.md"] = "# new readme\n";
    const r = await update(next);
    expect(r.changes).toEqual([
      expect.objectContaining({ path: "README.md", action: "skip" }),
      expect.objectContaining({ path: "src/old.ts", action: "skip" }),
    ]);
    expect(read("src/old.ts")).toBe("// still mine\n");
    expect(exists("README.md")).toBe(false);
  });

  it("renders {{date}} and {{projectName}} as they were at creation", async () => {
    const t = v1();
    t.files["NOTICE"] = "{{projectName}} {{date}}\n";
    await create(t);
    const original = read("NOTICE");
    fs.renameSync(project, path.join(work, "renamed"));
    project = path.join(work, "renamed");
    const next = JSON.parse(JSON.stringify(t));
    next.files["config.json"] = '{ "port": 1 }\n';
    const r = await update(next, { now: new Date(2099, 0, 1) });
    expect(r.changes.map((c) => c.path)).toEqual(["config.json"]);
    expect(read("NOTICE")).toBe(original);
  });

  it("keeps CRLF line endings in files it rewrites", async () => {
    await create(v1());
    write("src/index.ts", "export const a = 1;\r\nexport const b = 2;\r\nexport const c = 3;\r\n");
    const next = v1();
    next.files.src["index.ts"] = "export const a = 1;\nexport const b = 22;\nexport const c = 3;\n";
    const r = await update(next);
    expect(action(r, "src/index.ts")).toBe("update");
    expect(read("src/index.ts")).toBe("export const a = 1;\r\nexport const b = 22;\r\nexport const c = 3;\r\n");
  });

  it("without a base record: adds new files only, then records one", async () => {
    await create(v1());
    fs.rmSync(path.join(project, BASE_TEMPLATE_FILE));
    write("README.md", "# custom\n");
    const next = v1();
    next.files["README.md"] = "# template readme\n";
    next.files["LICENSE"] = "MIT\n";
    const r = await update(next);
    expect(r.hadBase).toBe(false);
    expect(action(r, "LICENSE")).toBe("create");
    expect(r.changes.find((c) => c.path === "README.md")).toMatchObject({ action: "skip" });
    expect(read("README.md")).toBe("# custom\n");
    expect(exists(BASE_TEMPLATE_FILE)).toBe(true);
  });

  it("keeps fields you added to .skelpro.json, such as ignore", async () => {
    await create(v1());
    fs.writeFileSync(path.join(project, ".skelpro.json"), JSON.stringify({ ...manifest(), ignore: { naming: ["src/legacy/**"] } }));
    const next = v1();
    next.version = "2.0.0";
    await update(next);
    expect(manifest()).toMatchObject({ ignore: { naming: ["src/legacy/**"] }, template: { version: "2.0.0" } });
  });

  it("refuses to write over uncommitted changes, unless forced", async () => {
    await create(v1());
    const git = (...args: string[]) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: project, encoding: "utf8" });
    git("init", "-q");
    git("add", "-A");
    git("commit", "-qm", "init");
    write("src/index.ts", "// uncommitted\n");

    const next = v1();
    next.files["README.md"] = "# changed\n";
    await expect(update(next)).rejects.toMatchObject({ code: "uncommitted_changes" });
    expect(read("README.md")).toBe("# app\n\nOwned by core.\n");

    await update(next, { force: true });
    expect(read("README.md")).toBe("# changed\n");
  });

  it("needs a .skelpro.json", async () => {
    fs.mkdirSync(project);
    await expect(update(v1())).rejects.toMatchObject({ code: "not_found" });
  });

  it("can't escape the project through a template path", async () => {
    await create(v1());
    const next = v1();
    next.files["../outside.txt"] = "x";
    await expect(update(next)).rejects.toThrow();
    expect(fs.existsSync(path.join(work, "outside.txt"))).toBe(false);
  });
});

describe("mergeText", () => {
  it("merges changes to different lines cleanly", () => {
    const m = mergeText("A\nb\nc\n", "a\nb\nc\n", "a\nb\nC\n", ["yours", "old", "new"]);
    expect(m).toEqual({ text: "A\nb\nC\n", conflicts: false });
  });
});

describe("skelpro update (CLI)", { timeout: 120_000 }, () => {
  it("finds the template from .skelpro.json, reports JSON, and --check exits 1 while an update is pending", async () => {
    const tpl = path.join(work, "tpl.json");
    fs.writeFileSync(tpl, JSON.stringify(v1()));
    let r = await runCli(work, ["create", "app", "tpl.json", "--yes", "--json"]);
    expect(r.status, r.stderr).toBe(0);

    r = await runCli(project, ["update", "--check", "--json"]);
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout).result.upToDate).toBe(true);

    const next = v1();
    next.version = "1.1.0";
    next.files["README.md"] = "# {{projectName}} v2\n";
    fs.writeFileSync(tpl, JSON.stringify(next));

    r = await runCli(project, ["update", "--check", "--json"]);
    expect(r.status).toBe(1);
    expect(JSON.parse(r.stdout).error.code).toBe("update_available");

    r = await runCli(project, ["update", "--json"]);
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out).toMatchObject({ ok: true, command: "update", result: { template: { from: "1.0.0", to: "1.1.0" }, conflicts: [] } });
    expect(out.result.changes).toEqual([{ path: "README.md", action: "update" }]);
    expect(out.nextSteps).toContain("Run npx -y skelpro check");
    expect(read("README.md")).toBe("# app v2\n");
  });

  it("exits 1 with merge_conflicts when files need resolving", async () => {
    const tpl = path.join(work, "tpl.json");
    fs.writeFileSync(tpl, JSON.stringify(v1()));
    expect((await runCli(work, ["create", "app", "tpl.json", "--yes"])).status).toBe(0);
    write("config.json", '{ "port": 1 }\n');
    const next = v1();
    next.files["config.json"] = '{ "port": 2 }\n';
    fs.writeFileSync(tpl, JSON.stringify(next));

    const r = await runCli(project, ["update", "--json"]);
    expect(r.status).toBe(1);
    const out = JSON.parse(r.stdout);
    expect(out).toMatchObject({ ok: false, error: { code: "merge_conflicts" }, result: { conflicts: ["config.json"] } });
    expect(out.nextSteps[0]).toMatch(/Resolve the conflict markers .* in config\.json/);
  });
});
