import fs from "fs";
import os from "os";
import path from "path";
import Ajv2020 from "ajv/dist/2020";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { parseTemplate } from "../src/template/render";
import { scaffoldProject } from "../src/core/scaffold";
import { DEFAULT_LIMITS } from "../src/core/templates";
import { buildReport, listProjectPaths } from "../src/check/check";
import { loadCheckConfig } from "../src/check/config";
import { REPO_ROOT } from "./helpers/paths";

// The quality bar for integrations/official-templates (published as SkelPro/templates):
// each template matches the schema, creates a project with its defaults,
// and that project passes skelpro check with no errors.

const dir = path.join(REPO_ROOT, "integrations", "official-templates");
const templates = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();

const schema = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "schema", "template-v2.json"), "utf8"));
const ajv = new Ajv2020({ allErrors: true, formats: { regex: true } });
const validate = ajv.compile(schema);

let work: string;
beforeAll(() => {
  work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "skelpro-official-")));
});
afterAll(() => {
  fs.rmSync(work, { recursive: true, force: true });
});

it("has the starters the README lists", () => {
  expect(templates).toEqual([
    "cli-tool.json",
    "fastapi-service.json",
    "feature-module.json",
    "go-service.json",
    "node-api.json",
    "python-package.json",
  ]);
  const readme = fs.readFileSync(path.join(dir, "README.md"), "utf8");
  for (const t of templates) expect(readme).toContain(`\`${t.replace(/\.json$/, "")}\``);
});

describe.each(templates)("%s", (file) => {
  const json = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));

  it("matches the template schema, and its name matches the file", () => {
    expect(validate(json), ajv.errorsText(validate.errors)).toBe(true);
    expect(json.name).toBe(file.replace(/\.json$/, ""));
    expect(() => parseTemplate(json)).not.toThrow();
  });

  it("creates a project with its defaults that passes skelpro check", async () => {
    const target = path.join(work, `my-${json.name}`);
    const result = await scaffoldProject({
      json,
      source: path.join(dir, file),
      targetDir: target,
      dryRun: false,
      overwrite: false,
      limits: DEFAULT_LIMITS,
    });
    expect(result.written).toBe(true);

    if (fs.existsSync(path.join(target, ".skelpro.json"))) {
      const { config } = await loadCheckConfig(target);
      const report = buildReport(config, listProjectPaths(target));
      expect(report.findings.filter((f) => f.severity === "error"), JSON.stringify(report.findings)).toEqual([]);
      expect(report.counts.warn, JSON.stringify(report.findings)).toBe(0);
    }
  });
});

describe.each(["node-api.json", "fastapi-service.json", "go-service.json"])("%s options", (file) => {
  const json = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
  const make = async (name: string, variables: Record<string, unknown>) => {
    const target = path.join(work, name);
    await scaffoldProject({ json, source: "x", targetDir: target, variables, dryRun: false, overwrite: false, limits: DEFAULT_LIMITS });
    return target;
  };
  const has = (dir: string, rel: string) => fs.existsSync(path.join(dir, rel));

  it("has Docker and CI by default, and no specs", async () => {
    const t = await make(`defaults-${json.name}`, {});
    expect(has(t, "Dockerfile") && has(t, ".dockerignore") && has(t, ".github/workflows/ci.yml")).toBe(true);
    expect(fs.readFileSync(path.join(t, ".github/workflows/ci.yml"), "utf8")).toContain("npx -y skelpro check --format github");
    expect(has(t, ".env.example")).toBe(true);
    expect(has(t, "specs")).toBe(false);
  });

  it("specs=true adds the specs folder, listed in AGENTS.md, and still passes check", async () => {
    const t = await make(`specs-${json.name}`, { specs: true, docker: false, ci: false });
    for (const f of ["specs/README.md", "specs/constitution.md", "specs/_template/spec.md", "specs/_template/plan.md", "specs/_template/tasks.md"]) {
      expect(has(t, f), f).toBe(true);
    }
    expect(has(t, "Dockerfile") || has(t, ".github")).toBe(false);
    expect(fs.readFileSync(path.join(t, "AGENTS.md"), "utf8")).toContain("- `specs/`: specs, one folder per feature");
    const { config } = await loadCheckConfig(t);
    expect(buildReport(config, listProjectPaths(t)).findings).toEqual([]);
  });
});

it("node-api and cli-tool run their compiled tests with a glob Node expands itself", () => {
  for (const file of ["node-api.json", "cli-tool.json"]) {
    const json = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
    const pkg = JSON.parse(json.files["package.json"].replace(/{{\w+}}/g, "x"));
    expect(pkg.scripts.test, file).toBe('node --test "dist/**/*.test.js"');
  }
});

it("python-package names its import package from projectName", async () => {
  const json = JSON.parse(fs.readFileSync(path.join(dir, "python-package.json"), "utf8"));
  const target = path.join(work, "csv-parse");
  await scaffoldProject({ json, source: "x", targetDir: target, dryRun: false, overwrite: false, limits: DEFAULT_LIMITS });
  expect(fs.readFileSync(path.join(target, "tests", "test_core.py"), "utf8")).toContain("from csv_parse.core import greet");
  expect(fs.readFileSync(path.join(target, "pyproject.toml"), "utf8")).toContain('packages = ["src/csv_parse"]');
});
