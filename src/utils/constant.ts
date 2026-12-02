import fs from "fs";
import path from "path";

export const PACKAGE_NAME = "skelpro";

/**
 * Finds SkelPro's own package.json. It sits at a different depth when
 * running from source, from dist/ and from an installed package, so walk
 * up until we find it. Reading the version from there means
 * semantic-release only has one number to bump.
 */
function findPackage(): { dir: string; version: string } {
  let dir = __dirname;
  for (;;) {
    const candidate = path.join(dir, "package.json");
    try {
      const pkg = JSON.parse(fs.readFileSync(candidate, "utf8"));
      if (pkg.name === PACKAGE_NAME && typeof pkg.version === "string") {
        return { dir, version: pkg.version };
      }
    } catch {
      // not here; keep walking up
    }
    const parent = path.dirname(dir);
    if (parent === dir) return { dir: path.resolve(__dirname, "..", ".."), version: "0.0.0" };
    dir = parent;
  }
}

const PACKAGE = findPackage();

export const VERSION = PACKAGE.version;

/** The folder SkelPro is installed in (holds package.json, dist/ and skills/). */
export function packageRoot(): string {
  return PACKAGE.dir;
}
export const NEWS_URL =
  "https://raw.githubusercontent.com/SkelPro/new-updates/refs/heads/main/new-updates.json";

export const ASCII_ART = `
\n  ███████╗ ██╗  ██╗ ███████╗ ██╗      ██████╗  ██████╗   ██████╗ 
  ██╔════╝ ██║ ██╔╝ ██╔════╝ ██║      ██╔══██╗ ██╔══██╗ ██╔═══██╗
  ███████╗ █████╔╝  █████╗   ██║      ██████╔╝ ██████═╝ ██║   ██║
       ██║ ██╔═██╗  ██╔══╝   ██║      ██╔═══╝  ██ ██╗   ██║   ██║
  ███████║ ██║  ██╗ ███████╗ ███████╗ ██║      ██║ ██╗  ╚██████╔╝
  ╚══════╝ ╚═╝  ╚═╝ ╚══════╝ ╚══════╝ ╚═╝      ╚═╝ ╚═╝   ╚═════╝  ${VERSION}
`;
