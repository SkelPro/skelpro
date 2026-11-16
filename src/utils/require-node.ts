/**
 * SkelPro needs Node.js 20.19+, 22.12+ or 23+. Several of its dependencies
 * (commander, inquirer, ora) are ES modules, and SkelPro is compiled to
 * CommonJS: Node.js can only require() ES modules from those versions on.
 *
 * cli.ts imports this module first, so on an older Node the user gets a
 * clear message instead of a confusing crash from inside a dependency.
 */

/** Human-readable form, for messages. */
export const SUPPORTED_NODE = "20.19+, 22.12+ or 23+";

/** True if a version string like "v20.19.1" or "22.12.0" is supported. */
export function isSupportedNode(version: string): boolean {
  const m = /^v?(\d+)\.(\d+)\./.exec(version);
  if (!m) return false;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  if (major >= 23) return true;
  if (major === 22) return minor >= 12;
  if (major === 20) return minor >= 19;
  return false; // 21 and older, and anything unparseable
}

if (!isSupportedNode(process.version)) {
  process.stderr.write(
    `SkelPro requires Node.js ${SUPPORTED_NODE}; you are running ${process.version}.\n` +
      `Upgrade Node.js (https://nodejs.org), or use skelpro@1.6.0 on older versions.\n`,
  );
  process.exit(1);
}
