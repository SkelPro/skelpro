#!/usr/bin/env node
/**
 * Copies package.json's version into server.json (the MCP Registry entry),
 * so the registry points at the npm release that was just published.
 * The release workflow runs it after semantic-release bumps the version.
 *
 *   node scripts/sync-server-json.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8"));
const file = path.join(repo, "server.json");
const server = JSON.parse(fs.readFileSync(file, "utf8"));

if (server.name !== pkg.mcpName) {
  console.error(`server.json name (${server.name}) must match package.json mcpName (${pkg.mcpName}).`);
  process.exit(1);
}

server.version = pkg.version;
for (const p of server.packages) if (p.registryType === "npm" && p.identifier === pkg.name) p.version = pkg.version;

fs.writeFileSync(file, `${JSON.stringify(server, null, 2)}\n`);
console.log(`server.json now at ${pkg.version}`);
