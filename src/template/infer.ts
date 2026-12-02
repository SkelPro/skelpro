/**
 * `save --infer-layout`: turns a project's file tree into the parts of an
 * agent-ready v2 template, so an existing repository becomes a template
 * in one step.
 *
 * - Layout and rules come from the project's .skelpro.json when it has
 *   one (a project made by SkelPro, or set up with init-agents). Otherwise
 *   the layout is inferred from its folders, like init-agents, with a TODO
 *   purpose for each and a naming style where the file names make it clear.
 * - Files SkelPro generates on `create` are taken out, so the template
 *   doesn't carry stale copies of them: .skelpro.json, the skill, the
 *   default CLAUDE.md, and the generated sections of AGENTS.md (your own
 *   text in AGENTS.md is kept).
 *
 * Pure apart from reading the folder list for inference.
 */
import type { JsonStructure } from "../types/structures";
import { NAMING_PATTERNS, splitName } from "../check/check";
import { inferLayout, TODO_PURPOSE } from "./init-agents";
import { AGENTS_FILE, CLAUDE_FILE, LAYOUT_MARKER, MANIFEST_FILE, pointerContent, type ResolvedLayout } from "./agents";
import { NAMING_STYLES, parseTemplate, type NamingStyle, type Rule } from "./render";

export interface InferredParts {
  /** The tree without the files SkelPro generates. */
  files: JsonStructure;
  layout: ResolvedLayout;
  rules: Rule[];
  /** Where the layout came from. */
  layoutSource: "manifest" | "inferred";
  /** Layout folders whose purpose is still a TODO. */
  todo: string[];
  /** Generated files left out of the template. */
  removed: string[];
}

const SKILL_FOLDERS = [".claude/skills/skelpro", ".agents/skills/skelpro", ".cursor/skills/skelpro", ".github/skills/skelpro"];

const isTree = (v: unknown): v is JsonStructure => typeof v === "object" && v !== null && !Array.isArray(v);

/** Removes the node at a/b/c from a (copied) tree, then any folders it left empty. */
function remove(tree: JsonStructure, p: string): boolean {
  const [head, ...rest] = p.split("/");
  if (!(head in tree)) return false;
  if (!rest.length) {
    delete tree[head];
    return true;
  }
  const child = tree[head];
  if (!isTree(child)) return false;
  const copy = { ...child };
  const removed = remove(copy, rest.join("/"));
  if (removed) {
    if (Object.keys(copy).length) tree[head] = copy;
    else delete tree[head];
  }
  return removed;
}

function get(tree: JsonStructure, p: string): unknown {
  return p.split("/").reduce<unknown>((node, key) => (isTree(node) ? node[key] : undefined), tree);
}

/** Folders in a tree, as "a", "a/b"... */
function folders(tree: JsonStructure, prefix = ""): string[] {
  return Object.entries(tree).flatMap(([k, v]) => (isTree(v) ? [prefix + k, ...folders(v, `${prefix}${k}/`)] : []));
}

/**
 * The naming style every file directly in a folder follows, when exactly
 * one style fits all of them (so one-word names like "index" alone decide
 * nothing). Needs at least two files.
 */
export function inferNaming(fileNames: string[]): NamingStyle | undefined {
  const cores = fileNames
    .map((name) => /^(_*)(.*?)(_*)$/.exec(splitName(name)[0])![2])
    .filter(Boolean);
  if (cores.length < 2) return undefined;
  const fits = NAMING_STYLES.filter((style) => cores.every((core) => NAMING_PATTERNS[style].test(core)));
  return fits.length === 1 ? fits[0] : undefined;
}

/** AGENTS.md without the sections SkelPro generates; undefined if nothing of yours is left. */
export function stripGeneratedAgents(text: string): string | undefined {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let skipping: "layout" | "creating" | undefined;
  let markerPlaced = false;
  for (const line of lines) {
    const heading = /^##\s+(.*?)\s*$/.exec(line);
    if (heading) {
      skipping = /^Project layout$/i.test(heading[1]) ? "layout" : /^Creating new code$/i.test(heading[1]) ? "creating" : undefined;
      if (skipping === "layout" && !markerPlaced) {
        out.push(LAYOUT_MARKER, ""); // keeps your text around the layout in the same place
        markerPlaced = true;
      }
      if (skipping) continue;
    }
    if (!skipping) out.push(line);
  }
  const result = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  // Only a title (and maybe the marker) left: that's what SkelPro writes anyway.
  const own = result
    .split("\n")
    .filter((l) => l.trim() && l.trim() !== LAYOUT_MARKER && !/^#\s/.test(l));
  return own.length ? `${result}\n` : undefined;
}

export function inferTemplateParts(tree: JsonStructure, sourceDir: string): InferredParts {
  const files: JsonStructure = JSON.parse(JSON.stringify(tree));
  const removed: string[] = [];

  // The manifest: its layout and rules are better than a guess.
  let layout: ResolvedLayout | undefined;
  let rules: Rule[] = [];
  const manifestText = files[MANIFEST_FILE];
  if (typeof manifestText === "string") {
    try {
      const manifest = JSON.parse(manifestText);
      const parsed = parseTemplate({ skelpro: 2, files: {}, layout: manifest.layout ?? {}, rules: manifest.rules ?? [] });
      if (Object.keys(parsed.layout).length) layout = parsed.layout;
      rules = parsed.rules;
    } catch {
      // a broken manifest: fall back to inferring
    }
    remove(files, MANIFEST_FILE);
    removed.push(MANIFEST_FILE);
  }

  for (const folder of SKILL_FOLDERS) {
    const skill = get(files, `${folder}/SKILL.md`);
    if (typeof skill === "string" && skill.includes("<!-- skelpro-skill ")) {
      remove(files, folder);
      removed.push(`${folder}/`);
    }
  }

  // .skelpro/ only held base-template.json (never saved): don't leave the empty folder behind.
  const dotSkelpro = files[".skelpro"];
  if (isTree(dotSkelpro) && !Object.keys(dotSkelpro).length) delete files[".skelpro"];

  const claude = files[CLAUDE_FILE];
  if (typeof claude === "string" && claude.replace(/\r\n/g, "\n") === pointerContent(CLAUDE_FILE)) {
    remove(files, CLAUDE_FILE);
    removed.push(CLAUDE_FILE);
  }

  const agents = files[AGENTS_FILE];
  if (typeof agents === "string") {
    const own = stripGeneratedAgents(agents);
    if (own === undefined) {
      remove(files, AGENTS_FILE);
      removed.push(AGENTS_FILE);
    } else if (own !== agents) {
      files[AGENTS_FILE] = own;
    }
  }

  let layoutSource: InferredParts["layoutSource"] = "manifest";
  if (!layout) {
    layoutSource = "inferred";
    // Only folders that are in the template (not excluded or ignored).
    const present = new Set(folders(files));
    layout = {};
    for (const [p, entry] of Object.entries(inferLayout(sourceDir))) {
      if (!present.has(p)) continue;
      const node = get(files, p);
      const names = isTree(node) ? Object.keys(node).filter((k) => typeof node[k] === "string") : [];
      const naming = inferNaming(names);
      layout[p] = { ...entry, ...(naming ? { naming } : {}) };
    }
  }

  const todo = Object.entries(layout)
    .filter(([, e]) => e.purpose === TODO_PURPOSE)
    .map(([p]) => p);
  return { files, layout, rules, layoutSource, todo, removed };
}
