import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { inferNaming, inferTemplateParts, stripGeneratedAgents } from "../src/template/infer";
import { saveTemplate } from "../src/core/save";
import { prepareTree, planTree, writePlan } from "../src/core/scaffold";
import { DEFAULT_LIMITS } from "../src/core/templates";
import { parseTemplate } from "../src/template/render";
import { buildReport, listProjectPaths } from "../src/check/check";
import { loadCheckConfig } from "../src/check/config";
import { LAYOUT_MARKER } from "../src/template/agents";
import { REPO_ROOT } from "./helpers/paths";
import { runCli } from "./helpers/run-cli";

let work: string;
beforeEach(() => {
  work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "skelpro-infer-")));
});
afterEach(() => {
  fs.rmSync(work, { recursive: true, force: true });
});

const write = (rel: string, text = "x") => {
  fs.mkdirSync(path.dirname(path.join(work, rel)), { recursive: true });
  fs.writeFileSync(path.join(work, rel), text);
};

describe("inferNaming", () => {
  it("picks the one style every file name fits", () => {
    expect(inferNaming(["UserCard.tsx", "OrderList.tsx"])).toBe("PascalCase");
    expect(inferNaming(["format-date.ts", "parse-money.ts", "index.ts"])).toBe("kebab-case");
    expect(inferNaming(["test_health.py", "__init__.py"])).toBe("snake_case");
  });

  it("decides nothing from ambiguous, mixed or too few names", () => {
    expect(inferNaming(["index.ts", "users.ts"])).toBeUndefined(); // one-word names fit several styles
    expect(inferNaming(["format-date.ts", "parse_money.ts"])).toBeUndefined();
    expect(inferNaming(["UserCard.tsx"])).toBeUndefined();
  });
});

describe("stripGeneratedAgents", () => {
  it("keeps your sections, puts a marker where the layout was, drops Creating new code", () => {
    const text = "# app\n\nRun tests.\n\n## Project layout\n\n- `src/`: code\n\n## Team notes\n\nCents only.\n\n## Creating new code\n\n- use skelpro\n";
    expect(stripGeneratedAgents(text)).toBe(`# app\n\nRun tests.\n\n${LAYOUT_MARKER}\n\n## Team notes\n\nCents only.\n`);
  });

  it("returns undefined when only SkelPro's own content is left", () => {
    expect(stripGeneratedAgents("# app\n\n## Project layout\n\n- `src/`: code\n\n## Creating new code\n\n- x\n")).toBeUndefined();
  });
});

describe("inferTemplateParts", () => {
  it("infers a layout from the folders that are in the template", () => {
    write("src/components/UserCard.tsx");
    write("src/components/OrderList.tsx");
    write("docs/a.md");
    const tree = { src: { components: { "UserCard.tsx": "x", "OrderList.tsx": "x" } } }; // docs excluded
    const parts = inferTemplateParts(tree, work);
    expect(parts.layoutSource).toBe("inferred");
    expect(Object.keys(parts.layout)).toEqual(["src", "src/components"]);
    expect(parts.layout["src/components"].naming).toBe("PascalCase");
    expect(parts.todo).toEqual(["src", "src/components"]);
  });

  it("takes the layout and rules from .skelpro.json, and leaves out generated files", () => {
    const manifest = { skelpro: 1, layout: { src: { purpose: "Code" } }, rules: [{ id: "no-js", forbid: "*.js", severity: "error" }] };
    const tree = {
      ".skelpro.json": JSON.stringify(manifest),
      ".skelpro": {},
      "CLAUDE.md": "This project's conventions and layout are in AGENTS.md, imported here for Claude Code.\n\n@AGENTS.md\n",
      ".claude": { skills: { skelpro: { "SKILL.md": "---\nname: skelpro\n---\n<!-- skelpro-skill 1 sha256:abc -->\n" } }, "settings.json": "{}" },
      "AGENTS.md": "# app\n\n## Project layout\n\n- `src/`: Code\n\n## Creating new code\n\n- x\n",
      src: { "a.ts": "x" },
    };
    const parts = inferTemplateParts(tree, work);
    expect(parts.layoutSource).toBe("manifest");
    expect(parts.layout).toEqual({ src: { purpose: "Code" } });
    expect(parts.rules).toEqual(manifest.rules);
    expect(parts.removed).toEqual([".skelpro.json", ".claude/skills/skelpro/", "CLAUDE.md", "AGENTS.md"]);
    expect(parts.files).toEqual({ ".claude": { "settings.json": "{}" }, src: { "a.ts": "x" } });
  });

  it("keeps a CLAUDE.md you wrote, and a skill SkelPro didn't install", () => {
    const tree = { "CLAUDE.md": "My notes\n@AGENTS.md\n", ".agents": { skills: { skelpro: { "SKILL.md": "mine" } } } };
    expect(inferTemplateParts(tree, work).files).toEqual(tree);
  });
});

describe("save --infer-layout", () => {
  it("round-trips: project → template → project, with the same layout and rules and no duplicates", async () => {
    const json = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "integrations", "official-templates", "node-api.json"), "utf8"));
    const first = path.join(work, "shop");
    const prepared = await prepareTree({ json, source: "x", targetDir: first, variables: { port: 4100 } });
    writePlan(first, planTree(first, prepared.tree, DEFAULT_LIMITS).plan);
    fs.appendFileSync(path.join(first, "AGENTS.md"), "\n## Team notes\n\nAll money is in cents.\n");

    const result = saveTemplate({
      sourceDir: first,
      name: "shop-api",
      outDir: work,
      variables: { projectName: "shop", port: "4100" },
      overwrite: false,
      limits: DEFAULT_LIMITS,
      inferLayout: true,
    });
    expect(result.format).toBe(2);
    expect(result.layout).toEqual({ source: "manifest", folders: ["src/routes", "src/services", "tests"], todo: [], rules: 3 });
    expect(result.removed).toEqual(expect.arrayContaining([".skelpro.json", "CLAUDE.md", ".claude/skills/skelpro/", ".agents/skills/skelpro/"]));

    const saved = JSON.parse(fs.readFileSync(path.join(work, "shop-api.json"), "utf8"));
    expect(() => parseTemplate(saved)).not.toThrow();
    expect(saved.rules.map((r: { id: string }) => r.id)).toEqual(["service-tests", "no-root-scripts", "services-no-http"]);
    expect(Object.keys(saved.files)).not.toContain(".skelpro");
    expect(saved.variables.port).toEqual({ type: "number", default: 4100 });

    const second = path.join(work, "orders");
    const again = await prepareTree({ json: saved, source: "x", targetDir: second });
    writePlan(second, planTree(second, again.tree, DEFAULT_LIMITS).plan);
    const agents = fs.readFileSync(path.join(second, "AGENTS.md"), "utf8");
    expect(agents.startsWith("# orders\n")).toBe(true);
    expect(agents.match(/## Project layout/g)).toHaveLength(1);
    expect(agents.match(/## Creating new code/g)).toHaveLength(1);
    expect(agents).toContain("\n\n## Team notes\n\nAll money is in cents.\n");
    const { config } = await loadCheckConfig(second);
    expect(buildReport(config, listProjectPaths(second)).findings).toEqual([]);
  });

  it("puts placeholders in the layout and rules too", () => {
    write("src/my_lib/core.py", "x");
    write(".skelpro.json", JSON.stringify({ skelpro: 1, layout: { "src/my_lib": { purpose: "The my_lib package" } }, rules: [{ id: "t", match: "src/my_lib/*.py", expect: "tests/test_*.py", severity: "info" }] }));
    saveTemplate({ sourceDir: work, name: "lib", outDir: path.join(work, "out"), variables: { projectName: "my-lib" }, overwrite: false, limits: DEFAULT_LIMITS, inferLayout: true });
    const saved = JSON.parse(fs.readFileSync(path.join(work, "out", "lib.json"), "utf8"));
    expect(saved.layout).toEqual({ "src/{{snake projectName}}": { purpose: "The {{snake projectName}} package" } });
    expect(saved.rules[0].match).toBe("src/{{snake projectName}}/*.py");
  });

  it("works without --var, escaping any {{ in the files", () => {
    write("src/a.ts", "const t = `{{x}}`;\n");
    const result = saveTemplate({ sourceDir: work, name: "t", outDir: path.join(work, "out"), overwrite: false, limits: DEFAULT_LIMITS, inferLayout: true });
    expect(result.format).toBe(2);
    expect(result.replacements).toBeUndefined();
    const saved = JSON.parse(fs.readFileSync(path.join(work, "out", "t.json"), "utf8"));
    expect(saved.variables).toEqual({});
    expect(saved.files.src["a.ts"]).toBe("const t = `\\{{x}}`;\n");
    expect(() => parseTemplate(saved)).not.toThrow();
  });
});

describe("skelpro save --infer-layout (CLI)", { timeout: 120_000 }, () => {
  it("reports the layout, warns about TODO purposes and allows --description without --var", async () => {
    write("proj/src/utils/format-date.ts");
    write("proj/src/utils/parse-money.ts");
    const r = await runCli(work, ["save", "proj-tpl", "proj", "--infer-layout", "--description", "A project", "--json"]);
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.result.layout).toMatchObject({ source: "inferred", folders: ["src", "src/utils"], todo: ["src", "src/utils"] });
    expect(out.warnings[0]).toMatch(/2 folder\(s\) in the layout still say "TODO/);
    expect(out.nextSteps[0]).toMatch(/Replace the TODO purposes/);
    const saved = JSON.parse(fs.readFileSync(path.join(work, "proj-tpl.json"), "utf8"));
    expect(saved).toMatchObject({ skelpro: 2, description: "A project", layout: { "src/utils": { naming: "kebab-case" } } });
  });
});
