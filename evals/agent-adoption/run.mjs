#!/usr/bin/env node
/**
 * Agent adoption evals (SkelPro Agent Adoption Guide, Step 7): give real
 * agents real prompts that don't mention SkelPro, and record whether they
 * reach for it.
 *
 *   npm run build
 *   node evals/agent-adoption/run.mjs --agent claude
 *   node evals/agent-adoption/run.mjs --agent codex
 *   node evals/agent-adoption/run.mjs --agent claude --baseline   # same prompts without SkelPro
 *
 * Options:
 *   --agent claude|codex   which agent to run (needs it installed and signed in)
 *   --baseline             no skill, no templates, no SkelPro lines in AGENTS.md
 *   --only 1,4,7           run some prompts only
 *   --dry-run              build the workspaces and print the commands; don't run any agent
 *   --keep                 keep the workspaces (printed at the end) instead of deleting them
 *   --out <dir>            where results go (default: evals/agent-adoption/results)
 *
 * Each prompt runs in its own fresh workspace, a temporary Git repository holding:
 *   .skelpro/templates/    the official templates (integrations/official-templates)
 *   .claude/skills, .agents/skills   the SkelPro Agent Skill (not with --baseline)
 *   app/                   an existing project made from node-api, for "this project" prompts
 *   node_modules/skelpro   this repository's build, so `npx -y skelpro` tests your code
 *
 * Agents run with permission prompts off, inside that disposable folder.
 * Override the agent command line with EVAL_CLAUDE_ARGS / EVAL_CODEX_ARGS
 * (a JSON array, with "{prompt}" where the prompt goes).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseJsonLines, summarizeRun, matchesExpectation, scoreResults } from "./lib.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..");
const cli = path.join(repo, "dist", "cli.js");

// ---------------------------------------------------------------- arguments

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const agent = value("--agent");
if (!["claude", "codex"].includes(agent)) {
  console.error("Usage: node evals/agent-adoption/run.mjs --agent claude|codex [--baseline] [--only 1,4] [--dry-run] [--keep]");
  process.exit(2);
}
if (!fs.existsSync(cli)) {
  console.error("dist/cli.js is missing: run `npm run build` first.");
  process.exit(2);
}

const baseline = flag("--baseline");
const dryRun = flag("--dry-run");
const keep = flag("--keep") || dryRun;
const only = value("--only")?.split(",").map(Number);
const outDir = path.resolve(value("--out") ?? path.join(here, "results"));
const { prompts } = JSON.parse(fs.readFileSync(path.join(here, "prompts.json"), "utf8"));
const selected = prompts.filter((p) => !only || only.includes(p.id));

const AGENT_ARGS = {
  claude: ["-p", "{prompt}", "--output-format", "stream-json", "--verbose", "--permission-mode", "bypassPermissions"],
  codex: ["exec", "--json", "--full-auto", "{prompt}"],
};
const agentArgs = (prompt) => {
  const override = process.env[agent === "claude" ? "EVAL_CLAUDE_ARGS" : "EVAL_CODEX_ARGS"];
  const template = override ? JSON.parse(override) : AGENT_ARGS[agent];
  return template.map((a) => (a === "{prompt}" ? prompt : a));
};

// ---------------------------------------------------------------- workspace

/** Quotes one argument for a Windows command line (paths can contain spaces, like "Code Blocks"). */
const quote = (a) => (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);

function run(cmd, cmdArgs, cwd) {
  // npm is a .cmd script on Windows, which only starts through a shell; git is a real program.
  const r =
    process.platform === "win32" && cmd === "npm"
      ? spawnSync([cmd, ...cmdArgs].map(quote).join(" "), { cwd, encoding: "utf8", shell: true })
      : spawnSync(cmd, cmdArgs, { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${cmd} ${cmdArgs.join(" ")} failed in ${cwd}:\n${r.stderr || r.stdout}`);
  return r.stdout;
}
const skelpro = (cmdArgs, cwd) => spawnSync(process.execPath, [cli, ...cmdArgs], { cwd, encoding: "utf8", env: { ...process.env, SKELPRO_QUIET: "1" } });
const git = (cmdArgs, cwd) => run("git", ["-c", "user.name=eval", "-c", "user.email=eval@localhost", ...cmdArgs], cwd);

/** Folders under dir (two levels) that contain a .skelpro.json. */
function projectsIn(dir) {
  const found = [];
  for (const a of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!a.isDirectory() || a.name.startsWith(".") || a.name === "node_modules") continue;
    const p = path.join(dir, a.name);
    if (fs.existsSync(path.join(p, ".skelpro.json"))) found.push(p);
  }
  return found;
}

function makeWorkspace(id) {
  const ws = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `skelpro-eval-${id}-`)));
  git(["init", "-q"], ws);

  // An existing project, with a typo in its README for prompt 9.
  const templates = path.join(repo, "integrations", "official-templates");
  const made = skelpro(["create", "app", path.join(templates, "node-api.json"), "--yes", "--no-skill", "--var", "description=An invoices app"], ws);
  if (made.status !== 0) throw new Error(`Could not create the fixture project:\n${made.stderr}`);
  fs.appendFileSync(path.join(ws, "app", "README.md"), "\nRequests that we recieve are logged.\n");

  // The SkelPro build these evals test, so `npx -y skelpro` runs it.
  fs.writeFileSync(path.join(ws, "package.json"), '{ "name": "eval-workspace", "private": true }\n');
  run("npm", ["install", "--no-save", "--no-audit", "--no-fund", repo], ws);

  if (baseline) {
    // No SkelPro hints at all: no templates, no skill, no "Creating new code" in AGENTS.md.
    const agentsMd = path.join(ws, "app", "AGENTS.md");
    const text = fs.readFileSync(agentsMd, "utf8");
    fs.writeFileSync(agentsMd, text.replace(/\n## Creating new code[\s\S]*$/, "\n"));
    fs.rmSync(path.join(ws, "app", ".skelpro.json"));
  } else {
    fs.mkdirSync(path.join(ws, ".skelpro", "templates"), { recursive: true });
    for (const f of fs.readdirSync(templates).filter((f) => f.endsWith(".json"))) {
      fs.copyFileSync(path.join(templates, f), path.join(ws, ".skelpro", "templates", f));
    }
    const skill = skelpro(["install-skill"], ws);
    if (skill.status !== 0) throw new Error(`Could not install the skill:\n${skill.stderr}`);
  }

  fs.writeFileSync(path.join(ws, ".gitignore"), "node_modules/\n");
  git(["add", "-A"], ws);
  git(["commit", "-q", "-m", "eval fixture"], ws);
  return ws;
}

// ---------------------------------------------------------------- run

function runAgent(prompt, cwd) {
  return new Promise((resolve) => {
    const started = Date.now();
    const argv = agentArgs(prompt);
    // On Windows, claude/codex are .cmd shims that need a shell; quote every argument.
    const child =
      process.platform === "win32"
        ? spawn([agent, ...argv.map((a) => `"${a.replace(/"/g, '\\"')}"`)].join(" "), { cwd, shell: true })
        : spawn(agent, argv, { cwd });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    const timer = setTimeout(() => child.kill(), 15 * 60 * 1000);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, out, err, durationMs: Date.now() - started });
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: -1, out, err: String(e), durationMs: Date.now() - started });
    });
  });
}

const results = [];
const workspaces = [];
fs.mkdirSync(outDir, { recursive: true });

for (const p of selected) {
  const ws = makeWorkspace(p.id);
  workspaces.push(ws);
  const cwd = p.where === "project" ? path.join(ws, "app") : ws;
  const before = new Set(projectsIn(ws));

  if (dryRun) {
    console.log(`#${p.id} in ${cwd}\n   ${agent} ${agentArgs(p.prompt).map((a) => JSON.stringify(a)).join(" ")}`);
    continue;
  }

  console.log(`#${p.id} ${p.prompt}`);
  const r = await runAgent(p.prompt, cwd);
  fs.writeFileSync(path.join(outDir, `${agent}${baseline ? "-baseline" : ""}-${p.id}.jsonl`), r.out);
  const summary = summarizeRun(parseJsonLines(r.out));

  // Did what SkelPro made pass its own check?
  let checkPassed;
  if (summary.usedSkelpro && !baseline) {
    const targets =
      p.expect === "create" ? projectsIn(ws).filter((d) => !before.has(d)) : ["create --into", "check"].includes(p.expect) ? [path.join(ws, "app")] : [];
    if (targets.length) checkPassed = targets.every((d) => skelpro(["check", "--json"], d).status === 0);
  }

  const result = {
    id: p.id,
    prompt: p.prompt,
    expect: p.expect,
    agentExitCode: r.code,
    durationMs: r.durationMs,
    ...summary,
    matched: matchesExpectation(p.expect, summary),
    ...(checkPassed !== undefined ? { checkPassed } : {}),
  };
  results.push(result);
  console.log(`   used SkelPro: ${summary.usedSkelpro ? summary.actions.join(", ") : "no"} | tool calls: ${summary.toolCalls} | ${(r.durationMs / 1000).toFixed(0)}s${checkPassed === undefined ? "" : ` | check: ${checkPassed ? "pass" : "FAIL"}`}`);
  if (r.code !== 0) console.log(`   (agent exited ${r.code}: ${r.err.trim().split("\n").pop()})`);
}

if (!dryRun) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(outDir, `${stamp}-${agent}${baseline ? "-baseline" : ""}.json`);
  const score = baseline ? undefined : scoreResults(results, prompts);
  fs.writeFileSync(file, `${JSON.stringify({ agent, baseline, date: new Date().toISOString(), results, score }, null, 2)}\n`);
  console.log(`\nResults: ${path.relative(process.cwd(), file)}`);
  if (score) {
    for (const [name, s] of Object.entries(score)) console.log(`  ${s.pass ? "PASS" : "FAIL"}  ${name}: ${s.value} of ${s.of}`);
    console.log("  Compare tool calls for prompt 1 with a --baseline run: the target is at least 5x fewer.");
  }
}

if (keep) console.log(`\nWorkspaces kept:\n${workspaces.map((w) => `  ${w}`).join("\n")}`);
else for (const w of workspaces) fs.rmSync(w, { recursive: true, force: true });
