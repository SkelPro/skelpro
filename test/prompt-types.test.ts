import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import inquirer from "inquirer";

import { REPO_ROOT } from "./helpers/paths";

// inquirer has renamed prompt types across major versions (14 dropped "list"
// in favour of "select"). An unknown type only fails when a person runs the
// prompt, so check every type SkelPro uses against what inquirer registers.
const FILES_WITH_PROMPTS = ["src/index.ts", "src/template/prompt.ts"];

describe("inquirer prompt types", () => {
  const registered = Object.keys((inquirer.prompt as unknown as { prompts: Record<string, unknown> }).prompts);

  it.each(FILES_WITH_PROMPTS)("%s only uses prompt types inquirer has", (file) => {
    const source = fs.readFileSync(path.join(REPO_ROOT, file), "utf8");
    const used = [...source.matchAll(/type:\s*"(\w+)"/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(0);
    for (const type of used) expect(registered, `prompt type "${type}" in ${file}`).toContain(type);
  });
});
