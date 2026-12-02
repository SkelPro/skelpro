/**
 * Pure helpers for the agent adoption evals: read an agent's JSON event
 * stream, find its tool calls and its SkelPro commands, and score a run
 * against the targets. No I/O, so they're easy to test.
 */

/** Parses JSON Lines, skipping anything that isn't JSON (banners, warnings). */
export function parseJsonLines(text) {
  const events = [];
  for (const line of String(text).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      events.push(JSON.parse(trimmed));
    } catch {
      // not an event
    }
  }
  return events;
}

/** Visits every object nested anywhere in a value. */
function* objects(value) {
  if (value && typeof value === "object") {
    if (!Array.isArray(value)) yield value;
    for (const v of Object.values(value)) yield* objects(v);
  }
}

/**
 * Tool calls in a run, as { kind, name, command? }.
 *
 * - Claude Code (`claude -p --output-format stream-json`): content blocks
 *   { type: "tool_use", name, input }; Bash calls carry input.command.
 * - Codex (`codex exec --json`): completed items { type: "command_execution",
 *   command } and { type: "mcp_tool_call", server, tool }. Codex's event
 *   format may change between versions; check `codex exec --help`.
 */
export function extractToolCalls(events) {
  const calls = [];
  const seen = new Set();
  for (const event of events) {
    for (const obj of objects(event)) {
      if (obj.type === "tool_use" && typeof obj.name === "string") {
        const key = obj.id ?? JSON.stringify(obj);
        if (seen.has(key)) continue;
        seen.add(key);
        const command = typeof obj.input?.command === "string" ? obj.input.command : undefined;
        calls.push({ kind: "claude", name: obj.name, ...(command ? { command } : {}) });
      } else if (obj.type === "command_execution" && typeof obj.command === "string") {
        const key = obj.id ?? obj.command;
        if (seen.has(key)) continue;
        seen.add(key);
        calls.push({ kind: "codex", name: "shell", command: obj.command });
      } else if (obj.type === "mcp_tool_call" && typeof obj.tool === "string") {
        const key = obj.id ?? `${obj.server}/${obj.tool}`;
        if (seen.has(key)) continue;
        seen.add(key);
        calls.push({ kind: "codex", name: `mcp:${obj.server ?? "?"}:${obj.tool}` });
      }
    }
  }
  return calls;
}

/** The SkelPro action a tool call performs: "create", "create --into", "check", "save", other, or null. */
export function skelproAction(call) {
  const name = call.name ?? "";
  if (/skelpro/i.test(name) && !call.command) {
    // MCP tools: mcp__skelpro__scaffold_project, mcp:skelpro:check_structure...
    if (/scaffold_project/.test(name)) return "create";
    if (/check_structure/.test(name)) return "check";
    if (/save_template/.test(name)) return "save";
    return "other";
  }
  const cmd = call.command ?? "";
  // SkelPro must be the program being run, not just a word in the command:
  // at the start, after npx [-y], after && ; | or (, or as a path ending in skelpro.
  const m =
    /(?:^|[;&|(]\s*|\bnpx\s+(?:(?:-y|--yes)\s+)?)(?:\S*[\\/])?skelpro(?:@[\w.-]+)?\s+([a-z-]+)/.exec(cmd.trim());
  if (!m) return null;
  if (m[1] === "create") return /--into\b/.test(cmd) ? "create --into" : "create";
  if (["check", "save"].includes(m[1])) return m[1];
  return "other"; // list, info, install-skill...
}

/** Summarises one run: which SkelPro actions it used and how many tool calls it took. */
export function summarizeRun(events) {
  const calls = extractToolCalls(events);
  const actions = calls.map(skelproAction).filter(Boolean);
  return { toolCalls: calls.length, usedSkelpro: actions.length > 0, actions: [...new Set(actions)] };
}

/** Did the run do what the prompt expected? (expect null = SkelPro should not be used.) */
export function matchesExpectation(expect, summary) {
  if (expect === null) return !summary.usedSkelpro;
  return summary.actions.includes(expect);
}

/** Scores a set of results against the guide's targets. */
export function scoreResults(results, prompts) {
  const byId = new Map(prompts.map((p) => [p.id, p]));
  const expected = results.filter((r) => byId.get(r.id)?.expect !== null);
  const notExpected = results.filter((r) => byId.get(r.id)?.expect === null);
  const used = expected.filter((r) => r.usedSkelpro).length;
  const misused = notExpected.filter((r) => r.usedSkelpro).length;
  const checked = results.filter((r) => r.checkPassed !== undefined);
  return {
    usedWhenExpected: { value: used, of: expected.length, pass: expected.length > 0 && used >= expected.length - 1 },
    usedWhenNotExpected: { value: misused, of: notExpected.length, pass: misused === 0 },
    checkPasses: { value: checked.filter((r) => r.checkPassed).length, of: checked.length, pass: checked.every((r) => r.checkPassed) },
  };
}
