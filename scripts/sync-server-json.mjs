#!/usr/bin/env node
/**
 * Writes a version into server.json (the MCP Registry entry), so the
 * registry points at an npm release. Defaults to package.json's version,
 * which semantic-release has just bumped when the release workflow runs it.
 * Pass a version to register a release that is already on npm.
 *
 *   node scripts/sync-server-json.mjs [version]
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

const version = (process.argv[2] ?? pkg.version).replace(/^v/, "");
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`"${version}" is not a version like 3.0.0.`);
  process.exit(1);
}

server.version = version;
for (const p of server.packages) if (p.registryType === "npm" && p.identifier === pkg.name) p.version = version;

fs.writeFileSync(file, `${JSON.stringify(server, null, 2)}\n`);
console.log(`server.json now at ${version}`);
