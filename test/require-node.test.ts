import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import { describe, expect, it } from "vitest";

import { SUPPORTED_NODE, isSupportedNode } from "../src/utils/require-node";
import { COMPILED_DIR, REPO_ROOT } from "./helpers/paths";

describe("Node.js version check", () => {
  it.each([
    ["v18.20.4", false],
    ["v20.0.0", false],
    ["v20.18.3", false], // can't require() ES modules yet
    ["v20.19.0", true],
    ["v21.7.3", false],
    ["v22.11.0", false],
    ["v22.12.0", true],
    ["v23.0.0", true],
    ["24.1.0", true],
    ["nonsense", false],
  ])("%s supported: %s", (version, expected) => {
    expect(isSupportedNode(version)).toBe(expected);
  });

  it("agrees with package.json engines", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));
    expect(pkg.engines.node).toBe("^20.19.0 || ^22.12.0 || >=23.0.0");
    expect(SUPPORTED_NODE).toBe("20.19+, 22.12+ or 23+");
  });

  it("stops with a clear message on an old Node.js", { timeout: 30_000 }, () => {
    // Pretend to be Node 20.18, then load the compiled check the way cli.js does.
    const checkModule = path.join(COMPILED_DIR, "src", "utils", "require-node.js");
    const r = spawnSync(
      process.execPath,
      ["-e", `Object.defineProperty(process, "version", { value: "v20.18.0" }); require(${JSON.stringify(checkModule)});`],
      { encoding: "utf8" },
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/SkelPro requires Node\.js 20\.19\+, 22\.12\+ or 23\+; you are running v20\.18\.0/);
  });

  it("loads before anything else in the CLI", () => {
    const compiled = fs.readFileSync(path.join(COMPILED_DIR, "cli.js"), "utf8");
    const firstRequire = /require\("([^"]+)"\)/.exec(compiled)?.[1];
    expect(firstRequire).toBe("./src/utils/require-node");
  });
});
