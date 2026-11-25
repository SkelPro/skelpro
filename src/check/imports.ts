/**
 * Finds the imports in a source file and resolves them to project paths,
 * for import rules ("src/routes/** must not import src/db/**").
 *
 * Deliberately simple: regular expressions over the text, no parser and no
 * dependency. Covers JavaScript/TypeScript (import, export ... from,
 * require, dynamic import) and Python (import, from ... import). Imports
 * of packages (react, os) are skipped; only imports of project files count.
 * Path aliases such as "@/db" aren't resolved.
 */
import path from "path";

export interface FoundImport {
  /** The module as written: "../db/client", ".models", "app.db". */
  spec: string;
  /** 1-based line of the import. */
  line: number;
}

const JS_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
const PY_EXTENSIONS = [".py"];

/** True for files whose imports can be read. */
export function isSourceFile(file: string): boolean {
  const ext = path.posix.extname(file).toLowerCase();
  return JS_EXTENSIONS.includes(ext) || PY_EXTENSIONS.includes(ext);
}

const lineAt = (text: string, index: number) => text.slice(0, index).split("\n").length;

/** Blanks out comments, keeping line breaks so line numbers stay right. */
function stripJsComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (_m, before: string) => before);
}

const JS_PATTERNS = [
  // import x from "a"; import { a, b } from "a"; import type { T } from "a"; import "a"
  /\bimport\s+(?:type\s+)?(?:[\w$*{}\s,]+?\s+from\s+)?["']([^"'\n]+)["']/g,
  // export * from "a"; export { a } from "a"
  /\bexport\s+(?:type\s+)?(?:\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s+from\s+["']([^"'\n]+)["']/g,
  // require("a"), import("a")
  /\b(?:require|import)\s*\(\s*["']([^"'\n]+)["']\s*\)/g,
];

function jsImports(source: string): FoundImport[] {
  const text = stripJsComments(source);
  const found: FoundImport[] = [];
  for (const pattern of JS_PATTERNS) {
    for (const m of text.matchAll(pattern)) {
      found.push({ spec: m[1], line: lineAt(text, m.index! + m[0].indexOf(m[1]) - 1) });
    }
  }
  return found;
}

function pyImports(source: string): FoundImport[] {
  const found: FoundImport[] = [];
  source.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/#.*$/, "");
    const from = /^\s*from\s+(\.*[\w.]*)\s+import\s+\(?\s*([^)]*)/.exec(line);
    if (from) {
      const [, module, names] = from;
      if (/^\.+$/.test(module)) {
        // from . import models, db  →  .models, .db
        for (const name of names.split(",").map((n) => n.trim().split(/\s+/)[0]).filter((n) => /^\w+$/.test(n))) {
          found.push({ spec: `${module}${name}`, line: i + 1 });
        }
      } else if (module) {
        found.push({ spec: module, line: i + 1 });
      }
      return;
    }
    const plain = /^\s*import\s+(.+)$/.exec(line);
    if (plain) {
      for (const part of plain[1].split(",")) {
        const module = part.trim().split(/\s+/)[0];
        if (/^[\w.]+$/.test(module)) found.push({ spec: module, line: i + 1 });
      }
    }
  });
  return found;
}

/** The imports in a file, by its extension. Files of other kinds have none. */
export function extractImports(file: string, text: string): FoundImport[] {
  const ext = path.posix.extname(file).toLowerCase();
  if (JS_EXTENSIONS.includes(ext)) return jsImports(text);
  if (PY_EXTENSIONS.includes(ext)) return pyImports(text);
  return [];
}

/** A normalised project path, or undefined if it leaves the project. */
function inside(p: string): string | undefined {
  const n = path.posix.normalize(p);
  return n === ".." || n.startsWith("../") || path.posix.isAbsolute(n) ? undefined : n.replace(/^\.\//, "");
}

/**
 * The project file an import refers to, relative to the project root.
 * `files` is every file in the project. For a relative import whose file
 * isn't there, the path it points at is returned anyway, so rules still
 * match it. Package imports return undefined.
 */
export function resolveImport(fromFile: string, spec: string, files: Set<string>): string | undefined {
  const ext = path.posix.extname(fromFile).toLowerCase();
  const dir = path.posix.dirname(fromFile);

  if (PY_EXTENSIONS.includes(ext)) {
    const dots = /^\.*/.exec(spec)![0].length;
    const modulePath = spec.slice(dots).split(".").filter(Boolean).join("/");
    const bases: string[] = [];
    if (dots) {
      let base = dir;
      for (let i = 1; i < dots; i++) base = path.posix.dirname(base);
      bases.push(path.posix.join(base, modulePath));
    } else {
      bases.push(modulePath, `src/${modulePath}`);
    }
    for (const b of bases) {
      const base = inside(b);
      if (!base) continue;
      for (const candidate of [`${base}.py`, `${base}/__init__.py`]) if (files.has(candidate)) return candidate;
    }
    // A relative import always means the project; an absolute one that isn't here is a package.
    return dots ? inside(bases[0]) : undefined;
  }

  if (!spec.startsWith("./") && !spec.startsWith("../") && spec !== "." && spec !== "..") return undefined;
  const base = inside(path.posix.join(dir, spec));
  if (!base) return undefined;
  const stem = base.replace(/\.(m|c)?js$/, ""); // TypeScript's "./x.js" means ./x.ts
  const candidates = [
    base,
    ...JS_EXTENSIONS.map((e) => `${base}${e}`),
    ...JS_EXTENSIONS.map((e) => `${stem}${e}`),
    ...JS_EXTENSIONS.map((e) => `${base}/index${e}`),
  ];
  return candidates.find((c) => files.has(c)) ?? base;
}
