// packages/knowledge/src/enrichment/codex.ts
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import type { Enricher, EnrichmentUnit, Enrichment, EnrichProgress } from "./types";
import { ENRICHMENT_JSON_SCHEMA } from "./schema";
import { ENRICH_PROMPT_VERSION, buildBatchPrompt, parseEnrichmentResponse } from "./openai";

/** Thrown when a single codex batch exceeds its time budget. Detected by name in generate.ts so a
 *  hang gets a longer back-off (the batch failed differently from a transient parse error). */
export class CodexTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`codex batch timed out after ${Math.round(timeoutMs / 1000)}s`);
    this.name = "CodexTimeoutError";
  }
}

/** Injectable spawn seam: receives the codex argv (without the "codex" binary name), the prompt, and an
 *  AbortSignal that fires on timeout. Real impl spawns the codex CLI and kills the process tree on abort;
 *  tests inject a fake that returns canned JSON without touching the filesystem or a real binary. */
export type RunCodex = (args: string[], prompt: string, signal?: AbortSignal) => Promise<string>;

export interface CodexEnricherOptions {
  model?: string;
  /** Reasoning effort. Default "low": `minimal` is rejected by codex's built-in web_search/image_gen tools. */
  effort?: string;
  batchSize?: number;
  /** Per-batch time budget in ms (default 360000 = 6 min — generous enough that a slow-but-working
   *  batch under subscription throttling still lands, while a true hang is still caught). On expiry the
   *  codex process tree is killed and the batch fails with CodexTimeoutError so generate.ts can back off
   *  and retry instead of the whole run hanging forever on a stuck codex. */
  timeoutMs?: number;
  /** Injectable seam (tests pass a fake; production omits and gets the real spawn impl). */
  runCodex?: RunCodex;
}

// Placeholders in the argv that spawnCodex swaps for real temp-file paths (so the argv is pure/testable).
const SCHEMA_PLACEHOLDER = "__SCHEMA_FILE__";
const OUT_PLACEHOLDER = "__OUT_FILE__";

// Live detached codex children + their temp dirs, tracked so a SIGINT/SIGTERM on THIS process tears them
// down instead of orphaning them. Orphaned codex sessions keep consuming the shared ChatGPT-subscription
// quota (and were observed surviving a Ctrl-C'd run for ~12h), which throttles every later run.
// NOTE: this is module-level, CLI-lifetime state (the enrich CLI exits after the run). The exit handler
// is installed once; only the real spawn path touches it, so the offline test suite never installs it.
const activeChildren = new Set<ChildProcess>();
const activeDirs = new Set<string>();
let signalHandlersInstalled = false;
function installSignalHandlers(): void {
  if (signalHandlersInstalled) return;
  signalHandlersInstalled = true;
  const killAll = () => {
    for (const c of activeChildren) killTree(c);
    // Ctrl-C exits synchronously before the in-flight promise's `.finally` runs, so reap temp dirs here
    // too — otherwise an interrupted run leaks a codex-enrich-* dir in tmpdir on every interrupt.
    for (const d of activeDirs) { try { rmSync(d, { recursive: true, force: true }); } catch { /* best-effort */ } }
  };
  process.once("SIGINT", () => { killAll(); process.exit(130); });
  process.once("SIGTERM", () => { killAll(); process.exit(143); });
  process.once("exit", killAll);
}

/** Kill the codex process *group*. Spawned detached → the child is a group leader, so a negative-PID
 *  signal reaps the node wrapper AND the rust binary it spawns. Killing only the direct child would
 *  leave the rust grandchild orphaned — exactly the zombie that survived a Ctrl-C'd run. */
function killTree(child: ChildProcess): void {
  const pid = child.pid;
  if (pid === undefined) return;
  try { process.kill(-pid, "SIGKILL"); }
  catch { try { child.kill("SIGKILL"); } catch { /* already gone */ } }
}

/** Real spawn: writes the schema to a temp file, spawns `codex exec ...` detached (its own process group)
 *  with stdin ignored (codex hangs reading stdin otherwise), reads the last-message file, cleans up. On
 *  the AbortSignal (timeout) it kills the whole codex tree so nothing is left running. */
function spawnCodex(args: string[], prompt: string, signal?: AbortSignal): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), "codex-enrich-"));
  const schemaFile = join(dir, "schema.json");
  const outFile = join(dir, "out.json");
  writeFileSync(schemaFile, JSON.stringify(ENRICHMENT_JSON_SCHEMA));
  const fullArgs = args.map((a) => (a === SCHEMA_PLACEHOLDER ? schemaFile : a === OUT_PLACEHOLDER ? outFile : a));
  installSignalHandlers();
  activeDirs.add(dir); // so an interrupt's killAll can reap it (the `.finally` below won't run on exit)

  return new Promise<string>((resolve, reject) => {
    const child = spawn("codex", [...fullArgs, prompt], { stdio: ["ignore", "ignore", "pipe"], detached: true });
    activeChildren.add(child);
    let stderr = "";
    child.stderr?.on("data", (d: Buffer) => { stderr += d.toString(); });

    const onAbort = () => killTree(child); // timeout → reap the tree; 'close' then settles this promise
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    }
    // Untrack on settle; the actual dir removal stays in `.finally` (after readFileSync reads outFile).
    const cleanup = () => { activeChildren.delete(child); activeDirs.delete(dir); signal?.removeEventListener("abort", onAbort); };

    child.on("error", (err) => { cleanup(); reject(err); });
    child.on("close", (code) => {
      cleanup();
      if (code !== 0) { reject(new Error(`codex exited with code ${code}: ${stderr}`)); return; }
      try { resolve(readFileSync(outFile, "utf-8")); }
      catch (e) { reject(new Error(`codex exited 0 but produced no output: ${(e as Error).message}`)); }
    });
  }).finally(() => rmSync(dir, { recursive: true, force: true }));
}

/** Enricher that drives the `codex exec` CLI (ChatGPT subscription; no API key needed).
 *  The real codex spawn lives behind the injectable `runCodex` seam — tests never spawn codex. */
export class CodexEnricher implements Enricher {
  readonly id: string;
  private readonly model: string;
  private readonly effort: string;
  private readonly batchSize: number;
  private readonly timeoutMs: number;
  private readonly runCodex: RunCodex;

  constructor(opts: CodexEnricherOptions = {}) {
    this.model = opts.model ?? "gpt-5.5";
    this.effort = opts.effort ?? "low";
    // Default 20 to match generateEnrichments' batch size (which governs production batching) so the
    // "~2× median batch" timeout rationale holds for the units a single codex call actually sees.
    this.batchSize = opts.batchSize ?? 20;
    this.timeoutMs = opts.timeoutMs ?? 360_000;
    this.id = `codex:${this.model}:${ENRICH_PROMPT_VERSION}`;
    this.runCodex = opts.runCodex ?? spawnCodex;
  }

  /** The codex argv (without the "codex" binary name and the trailing prompt). Schema/out paths are
   *  placeholders that spawnCodex swaps for real temp paths; a fake runCodex just sees the placeholders. */
  private buildArgv(): string[] {
    return [
      "exec",
      "--model", this.model,
      "-c", `model_reasoning_effort=${this.effort}`,
      "--ignore-user-config",
      "--ignore-rules",
      "--ephemeral",
      "--skip-git-repo-check",
      "--sandbox", "read-only",
      "--color", "never",
      "--output-schema", SCHEMA_PLACEHOLDER,
      "--output-last-message", OUT_PLACEHOLDER,
    ];
  }

  /** Run one batch under a wall-clock budget. Races the runCodex call against a timer: on expiry it
   *  aborts the signal (real spawn kills the codex tree) AND rejects with CodexTimeoutError, so a stuck
   *  codex can never freeze the run. A non-positive timeoutMs disables the budget. */
  private runWithTimeout(args: string[], prompt: string): Promise<string> {
    if (this.timeoutMs <= 0) return this.runCodex(args, prompt);
    const ac = new AbortController();
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        ac.abort();
        reject(new CodexTimeoutError(this.timeoutMs));
      }, this.timeoutMs);
      this.runCodex(args, prompt, ac.signal).then(
        (v) => { clearTimeout(timer); resolve(v); },
        (e) => { clearTimeout(timer); reject(e); },
      );
    });
  }

  async enrich(units: EnrichmentUnit[], onProgress?: EnrichProgress): Promise<(Enrichment | null)[]> {
    const out: Enrichment[] = [];
    for (let i = 0; i < units.length; i += this.batchSize) {
      const batch = units.slice(i, i + this.batchSize);
      const { user } = buildBatchPrompt(batch);
      const content = await this.runWithTimeout(this.buildArgv(), user);
      out.push(...parseEnrichmentResponse(content, batch.length));
      onProgress?.(Math.min(i + this.batchSize, units.length), units.length);
    }
    return out;
  }
}
