/**
 * Finding and loading templates, shared by the CLI and the MCP server.
 *
 * - listTemplates: every named template (repo, personal, configured remote)
 * - loadTemplate: a template given as a name, a local path or a URL
 */
import fs from "fs";
import path from "path";
import { parseTemplate, type VariableDef } from "../template/render";
import { SkelproError, toErrorPayload } from "./errors";
import {
  discoverTemplates,
  findTemplate,
  limitsFrom,
  loadConfig,
  readTemplateEntry,
  skelproHome,
  type TemplateEntry,
  type TemplateOrigin,
} from "./templates";

export interface TemplateSummary {
  name: string;
  origin: TemplateOrigin;
  description?: string;
  version?: string;
  format?: 1 | 2;
  variables?: Record<string, VariableDef>;
  /** Set instead of the fields above when the template can't be read. */
  error?: { code: string; message: string; fix?: string };
}

/** Every named template, nearest source first, optionally filtered by text. */
export async function listTemplates(options: { cwd: string; home?: string; query?: string }): Promise<TemplateSummary[]> {
  const home = options.home ?? skelproHome();
  const config = loadConfig(home);
  const limits = limitsFrom(config);
  const q = options.query?.toLowerCase();
  const out: TemplateSummary[] = [];

  for (const entry of discoverTemplates(options.cwd, home, config)) {
    try {
      const t = parseTemplate(await readTemplateEntry(entry, limits));
      if (q && !`${entry.name} ${t.name ?? ""} ${t.description ?? ""}`.toLowerCase().includes(q)) continue;
      out.push({
        name: entry.name,
        origin: entry.origin,
        ...(t.description ? { description: t.description } : {}),
        ...(t.templateVersion ? { version: t.templateVersion } : {}),
        format: t.version,
        variables: t.variables,
      });
    } catch (error) {
      // One broken template shouldn't hide the others.
      if (!q || entry.name.toLowerCase().includes(q)) {
        out.push({ name: entry.name, origin: entry.origin, error: toErrorPayload(error) });
      }
    }
  }
  return out;
}

export interface LoadedTemplate {
  json: unknown;
  /** Where it came from: a file path or URL (recorded in .skelpro.json). */
  source: string;
  /** Set when the template was given by name. */
  name?: string;
}

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * Loads a template given as an http(s) URL, a path to a JSON file, or the
 * name of a template from `skelpro list`. Size limits apply to all three.
 */
export async function loadTemplate(arg: string, options: { cwd: string; home?: string }): Promise<LoadedTemplate> {
  const home = options.home ?? skelproHome();
  const config = loadConfig(home);
  const limits = limitsFrom(config);

  if (/^https?:\/\//i.test(arg)) {
    const entry: TemplateEntry = { name: arg, origin: "remote", location: arg };
    return { json: await readTemplateEntry(entry, limits), source: arg };
  }

  const file = path.resolve(options.cwd, arg);
  if (fs.existsSync(file) && fs.statSync(file).isFile()) {
    const entry: TemplateEntry = { name: path.basename(file), origin: "user", location: file };
    return { json: await readTemplateEntry(entry, limits), source: file };
  }

  // Not a file: a template name, unless it clearly looks like a path.
  const looksLikePath = /[\\/]/.test(arg) || arg.endsWith(".json");
  if (!looksLikePath && NAME.test(arg)) {
    const entry = findTemplate(arg, discoverTemplates(options.cwd, home, config));
    return { json: await readTemplateEntry(entry, limits), source: entry.location, name: entry.name };
  }

  throw new SkelproError(
    "not_found",
    `No template file at ${file}.`,
    "Pass a path to a template JSON file, a URL, or a template name from `skelpro list`.",
  );
}
