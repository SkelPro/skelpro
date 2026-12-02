import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { extractImports, resolveImport } from "../src/check/imports";
import { buildReport, listProjectPaths, type CheckConfig } from "../src/check/check";
import { parseTemplate } from "../src/template/render";
import { resolveRules } from "../src/template/agents";
import { formatGithub } from "../src/check/format";

const specs = (file: string, text: string) => extractImports(file, text).map((i) => i.spec);

describe("extractImports: JavaScript and TypeScript", () => {
  it("finds every import form", () => {
    const text = [
      'import a from "./a";',
      "import { b, c } from './b';",
      'import type { T } from "./types";',
      'import "./side-effect";',
      'import * as ns from "./ns";',
      'export * from "./reexport";',
      'export { x } from "./x";',
      'const r = require("./req");',
      'const d = await import("./dyn");',
      "import {",
      "  multi,",
      "  line,",
      '} from "./multi";',
      'import react from "react";',
    ].join("\n");
    expect(specs("src/a.ts", text).sort()).toEqual(
      ["./a", "./b", "./types", "./side-effect", "./ns", "./reexport", "./x", "./req", "./dyn", "./multi", "react"].sort(),
    );
  });

  it("ignores imports in comments, and reports line numbers", () => {
    const text = '// import x from "./commented";\n/* import y from "./block";\n */\nimport z from "./real";\n';
    expect(extractImports("a.js", text)).toEqual([{ spec: "./real", line: 4 }]);
  });

  it("keeps URLs in strings from looking like comments", () => {
    expect(specs("a.ts", 'const u = "http://x"; import a from "./a";')).toEqual(["./a"]);
  });

  it("reads nothing from other kinds of file", () => {
    expect(extractImports("README.md", 'import a from "./a"')).toEqual([]);
  });
});

describe("extractImports: Python", () => {
  it("finds import and from-import, relative and absolute", () => {
    const text = ["import os", "import app.db, app.models as m", "from .services import billing", "from . import models, db as database", "from ..core.db import (", "    session,", ")", "# import commented"].join("\n");
    expect(extractImports("app/routes/api.py", text)).toEqual([
      { spec: "os", line: 1 },
      { spec: "app.db", line: 2 },
      { spec: "app.models", line: 2 },
      { spec: ".services", line: 3 },
      { spec: ".models", line: 4 },
      { spec: ".db", line: 4 },
      { spec: "..core.db", line: 5 },
    ]);
  });
});

describe("resolveImport", () => {
  const files = new Set(["src/db/client.ts", "src/db/index.ts", "src/lib/util.js", "app/db.py", "app/core/__init__.py", "src/pkg/mod.py"]);

  it("resolves relative imports with extensions and index files", () => {
    expect(resolveImport("src/routes/a.ts", "../db/client", files)).toBe("src/db/client.ts");
    expect(resolveImport("src/routes/a.ts", "../db", files)).toBe("src/db/index.ts");
    expect(resolveImport("src/routes/a.ts", "../db/client.js", files)).toBe("src/db/client.ts"); // TS ESM style
    expect(resolveImport("src/routes/a.ts", "../lib/util", files)).toBe("src/lib/util.js");
  });

  it("returns the path even when the file doesn't exist, so rules still match", () => {
    expect(resolveImport("src/routes/a.ts", "../db/missing", files)).toBe("src/db/missing");
  });

  it("skips packages and paths outside the project", () => {
    expect(resolveImport("src/a.ts", "react", files)).toBeUndefined();
    expect(resolveImport("src/a.ts", "@/db", files)).toBeUndefined();
    expect(resolveImport("a.ts", "../../outside", files)).toBeUndefined();
  });

  it("resolves Python modules", () => {
    expect(resolveImport("app/routes/api.py", "app.db", files)).toBe("app/db.py");
    expect(resolveImport("app/routes/api.py", "..db", files)).toBe("app/db.py");
    expect(resolveImport("app/routes/api.py", "..core", files)).toBe("app/core/__init__.py");
    expect(resolveImport("src/pkg/x.py", "pkg.mod", files)).toBe("src/pkg/mod.py"); // src layout
    expect(resolveImport("app/x.py", "os", files)).toBeUndefined();
  });
});

describe("import rules in skelpro check", () => {
  let root: string;
  beforeEach(() => {
    root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "skelpro-imports-")));
  });
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const write = (rel: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };

  const rule = { id: "routes-use-services", from: "src/routes/**", mustNotImport: "src/db/**", fix: "call a service in src/services/ instead", severity: "error" as const };
  const config = (extra: Partial<CheckConfig> = {}): CheckConfig => ({ layout: {}, rules: [rule], ...extra });

  beforeEach(() => {
    write("src/db/client.ts", "export const db = {};\n");
    write("src/services/users.ts", 'import { db } from "../db/client";\n');
    write("src/routes/users.ts", 'import { list } from "../services/users";\nimport { db } from "../db/client";\n');
    write("src/routes/health.ts", 'import express from "express";\n');
  });

  it("reports a route importing the database layer, with the line and the fix", () => {
    const report = buildReport(config(), listProjectPaths(root));
    expect(report.findings).toEqual([
      {
        severity: "error",
        path: "src/routes/users.ts",
        line: 2,
        message: "imports src/db/client.ts (line 2): call a service in src/services/ instead",
        rule: "routes-use-services",
      },
    ]);
    expect(report.counts.error).toBe(1);
    expect(formatGithub(report, "t")).toContain("::error file=src/routes/users.ts,line=2,title=");
  });

  it("honours except, and ignore in .skelpro.json", () => {
    expect(buildReport({ layout: {}, rules: [{ ...rule, except: ["src/routes/users.ts"] }] }, listProjectPaths(root)).findings).toEqual([]);
    expect(buildReport(config({ ignore: { "routes-use-services": ["src/routes/users.ts"] } }), listProjectPaths(root)).findings).toEqual([]);
  });

  it("only reports changed files with a scope (--staged / --changed)", () => {
    const scoped = buildReport(config(), listProjectPaths(root), undefined, { scope: { kind: "staged", files: ["src/routes/health.ts"] } });
    expect(scoped.findings).toEqual([]);
  });

  it("needs the project folder to read files", () => {
    const { files, dirs } = listProjectPaths(root);
    expect(buildReport(config(), { files, dirs }).findings).toEqual([]);
  });

  it("works for Python projects", () => {
    write("app/db.py", "x = 1\n");
    write("app/routes/api.py", "from ..db import x\n");
    const py = { id: "py-routes", from: "app/routes/**", mustNotImport: "app/db.py", severity: "warn" as const };
    const report = buildReport({ layout: {}, rules: [py] }, listProjectPaths(root));
    expect(report.findings).toMatchObject([{ path: "app/routes/api.py", line: 1, severity: "warn", rule: "py-routes" }]);
    expect(report.findings[0].message).toMatch(/files in app\/routes\/\*\* must not import app\/db\.py/);
  });
});

describe("import rules in templates", () => {
  it("parse, with error as the default severity, and render placeholders", () => {
    const t = parseTemplate({
      skelpro: 2,
      variables: { name: { type: "string" } },
      files: {},
      rules: [{ id: "boundary", from: "src/{{name}}/**", mustNotImport: "src/db/**", fix: "use {{name}} services" }],
    });
    expect(t.rules[0]).toEqual({ id: "boundary", from: "src/{{name}}/**", mustNotImport: "src/db/**", fix: "use {{name}} services", severity: "error" });
    expect(resolveRules(t, { name: "api" })).toEqual([{ id: "boundary", from: "src/api/**", mustNotImport: "src/db/**", fix: "use api services", severity: "error" }]);
  });

  it("reject incomplete or unknown fields with a clear message", () => {
    expect(() => parseTemplate({ skelpro: 2, files: {}, rules: [{ id: "x", from: "src/**" }] })).toThrow(/import rule has "from" and "mustNotImport"/);
    expect(() => parseTemplate({ skelpro: 2, files: {}, rules: [{ id: "x", from: "a", mustNotImport: "b", bogus: 1 }] })).toThrow(/import rule/);
    expect(() => parseTemplate({ skelpro: 2, files: {}, rules: [{ id: "x", from: "{{nope}}/**", mustNotImport: "b" }] })).toThrow();
  });
});
