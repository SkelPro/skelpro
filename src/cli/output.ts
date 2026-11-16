/**
 * One way for every CLI command to report results, for people and programs.
 *
 * With --json, a command prints exactly one JSON object on stdout:
 *
 *   { "ok": true,  "command": "create", "result": {...}, "nextSteps": [...], "warnings": [...] }
 *   { "ok": false, "command": "create", "error": { "code", "message", "fix?", "details?" } }
 *
 * Everything else (progress, logs, spinners) goes to stderr, so stdout stays
 * parseable. Without --json, the command prints its normal text.
 *
 * Exit codes: 0 success; 1 a problem with the input (bad template, missing
 * variable, conflicts...); 2 SkelPro itself failed (an unexpected error).
 */
import { SkelproError, toErrorPayload } from "../core/errors";
import { TemplateError } from "../template/render";

export interface ErrorPayload {
  code: string;
  message: string;
  fix?: string;
  details?: unknown;
}

export interface Envelope {
  ok: boolean;
  command: string;
  result?: unknown;
  nextSteps: string[];
  warnings: string[];
  error?: ErrorPayload;
}

export interface Outcome {
  result: unknown;
  /** What to do next, for the person or agent: shown in text and JSON. */
  nextSteps?: string[];
  warnings?: string[];
  /** Prints the human-readable output (text mode only). */
  text: () => void;
  /** Non-zero for "ran, but found problems" (check, cleanup that kept work). */
  exitCode?: number;
  /** With a non-zero exitCode: what went wrong, for the JSON envelope. */
  error?: ErrorPayload;
}

/** The error as { code, message, fix }, including file-system errors. */
export function errorPayload(error: unknown): ErrorPayload {
  const errno = error as NodeJS.ErrnoException;
  if (errno?.code === "ENOENT" && typeof errno.path === "string") {
    return { code: "not_found", message: `No such file or folder: ${errno.path}`, fix: "Check the path." };
  }
  const payload = toErrorPayload(error);
  // Our own validation errors are plain Errors; give them a stable code.
  return payload.code === "error" && isInputError(error) ? { ...payload, code: "invalid_input" } : payload;
}

/** Plain Errors (and file-system errors) are problems with the input; anything else is a SkelPro bug. */
function isInputError(error: unknown): boolean {
  return (
    error instanceof SkelproError ||
    error instanceof TemplateError ||
    (error instanceof Error && error.constructor === Error)
  );
}

export function exitCodeForError(error: unknown): 1 | 2 {
  return isInputError(error) ? 1 : 2;
}

function emit(envelope: Envelope): void {
  process.stdout.write(`${JSON.stringify(envelope, null, 2)}\n`);
}

/**
 * While a --json command runs, anything printed with console.log goes to
 * stderr instead of stdout. Returns a function that restores console.log.
 */
function redirectConsoleToStderr(): () => void {
  const { log, info } = console;
  console.log = (...args: unknown[]) => console.error(...args);
  console.info = console.log;
  return () => {
    console.log = log;
    console.info = info;
  };
}

/** Prints "Next steps" in text mode. */
export function printNextSteps(steps: string[] | undefined): void {
  if (!steps?.length) return;
  console.log("\nNext steps:");
  for (const step of steps) console.log(`  - ${step}`);
}

/**
 * Runs a command body and reports its outcome (or error) as text or JSON.
 * `errorExitCode` overrides the exit code for thrown errors (check uses 2:
 * "the check couldn't run", as opposed to 1: "the project has problems").
 */
export async function runCommand(
  command: string,
  json: boolean,
  body: () => Promise<Outcome> | Outcome,
  options: { errorExitCode?: number } = {},
): Promise<void> {
  const restore = json ? redirectConsoleToStderr() : () => {};
  try {
    const outcome = await body();
    restore();
    if (json) {
      emit({
        ok: !outcome.exitCode,
        command,
        result: outcome.result,
        nextSteps: outcome.nextSteps ?? [],
        warnings: outcome.warnings ?? [],
        ...(outcome.error ? { error: outcome.error } : {}),
      });
    } else {
      for (const warning of outcome.warnings ?? []) console.error(`Warning: ${warning}`);
      outcome.text();
    }
    if (outcome.exitCode) process.exitCode = outcome.exitCode;
  } catch (error) {
    restore();
    const payload = errorPayload(error);
    if (json) {
      emit({ ok: false, command, nextSteps: [], warnings: [], error: payload });
    } else {
      console.error(`Error: ${payload.message}`);
      if (payload.fix) console.error(`Fix: ${payload.fix}`);
    }
    process.exitCode = options.errorExitCode ?? exitCodeForError(error);
  }
}
