#!/usr/bin/env node
/**
 * Builds the SkelPro Claude Code plugin marketplace from the Agent Skill in
 * skills/skelpro, so the plugin's skill never drifts from the CLI's.
 *
 *   node scripts/build-claude-plugin.mjs [outDir]   (default: integrations/claude-plugin)
 *
 * The output is a marketplace repository: publish it as SkelPro/skelpro-plugin,
 * then users run:
 *   claude plugin marketplace add SkelPro/skelpro-plugin
 *   claude plugin install skelpro@skelpro
 *
 * Layout (https://code.claude.com/docs/en/plugin-marketplaces):
 *   .claude-plugin/marketplace.json
 *   plugins/skelpro/.claude-plugin/plugin.json
 *   plugins/skelpro/skills/skelpro/SKILL.md (+ references/)
 *   plugins/skelpro/.mcp.json
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.resolve(process.argv[2] ?? path.join(root, "integrations", "claude-plugin"));
const skillSrc = path.join(root, "skills", "skelpro");

const DESCRIPTION =
  "Create projects and feature modules from your team's SkelPro templates, and check project structure, instead of hand-writing boilerplate.";

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** Every file under dir, relative, with forward slashes. */
function listFiles(dir, rel = "") {
  return fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => {
    const p = rel ? `${rel}/${e.name}` : e.name;
    return e.isDirectory() ? listFiles(dir, p) : [p];
  });
}

const files = {
  ".claude-plugin/marketplace.json": json({
    name: "skelpro",
    description: "The SkelPro plugin for Claude Code",
    owner: { name: "SkelPro" },
    plugins: [{ name: "skelpro", source: "./plugins/skelpro", description: DESCRIPTION }],
  }),
  // No "version": Claude Code then follows the repository's commits, so users get updates.
  "plugins/skelpro/.claude-plugin/plugin.json": json({ name: "skelpro", description: DESCRIPTION }),
  "plugins/skelpro/.mcp.json": json({
    mcpServers: { skelpro: { command: "npx", args: ["-y", "skelpro", "mcp"] } },
  }),
  "README.md": [
    "# SkelPro plugin for Claude Code",
    "",
    DESCRIPTION,
    "",
    "It installs two things:",
    "",
    "- the **SkelPro Agent Skill**, which tells Claude when to use SkelPro (starting a project, adding a module, checking structure);",
    "- the **SkelPro MCP server** (`npx -y skelpro mcp`), which gives Claude typed tools for templates.",
    "",
    "## Install",
    "",
    "```bash",
    "claude plugin marketplace add SkelPro/skelpro-plugin",
    "claude plugin install skelpro@skelpro",
    "```",
    "",
    "Inside a session, `/plugin marketplace add SkelPro/skelpro-plugin` and `/plugin install skelpro@skelpro` do the same.",
    "",
    "SkelPro needs Node.js 20.19+, 22.12+ or 23+. Templates come from `.skelpro/templates/` in your repository, `~/.skelpro/templates/`, and URLs in `~/.skelpro/config.json`; see https://github.com/SkelPro/skelpro.",
    "",
    "This repository is generated from the SkelPro repository by `node scripts/build-claude-plugin.mjs`; change the skill there, not here.",
    "",
  ].join("\n"),
};

for (const rel of listFiles(skillSrc)) {
  files[`plugins/skelpro/skills/skelpro/${rel}`] = fs.readFileSync(path.join(skillSrc, rel), "utf8").replace(/\r\n/g, "\n");
}

fs.rmSync(outDir, { recursive: true, force: true });
for (const [rel, content] of Object.entries(files)) {
  const target = path.join(outDir, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}
console.log(`Wrote the SkelPro Claude Code plugin marketplace to ${path.relative(process.cwd(), outDir) || "."} (${Object.keys(files).length} files)`);
