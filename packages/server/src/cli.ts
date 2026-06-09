#!/usr/bin/env bun
// packages/server/src/cli.ts
// mercedes-mcp: build-index | serve [--stdio|--http [--port N]] | list | search <query>
// All progress/diagnostic logging goes to STDERR (F10) so stdout stays clean when piped.
import { Library, HashEmbedder, buildRecords, buildEnrichmentUnits, generateEnrichments, estimateCost, EnrichmentCache, OpenAIEnricher, CodexEnricher, EnrichProgressReporter } from "@mercedes-mcp/knowledge";
import { parseCbf } from "@mercedes-mcp/cbf-core";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { resolveConfig, resolveEnrichConfig } from "./config";
import { inhibitSleep } from "./sleep-inhibitor";
import { listEcus, search as searchTool } from "./tools";
import { startStdio } from "./stdio";
import { startHttp } from "./http";

function log(msg: string): void { process.stderr.write(msg + "\n"); }

interface ParsedArgs { cmd: string; rest: string[]; flags: Map<string, string | true>; }

function parseArgs(argv: string[]): ParsedArgs {
  const cmd = argv[0] ?? "";
  const rest: string[] = [];
  const flags = new Map<string, string | true>();
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) { flags.set(key, next); i++; }
      else flags.set(key, true);
    } else rest.push(a);
  }
  return { cmd, rest, flags };
}

async function runEnrichment(o: {
  provider: "codex" | "openai";
  openAiKey?: string;
  enrichmentFile: string;
  model: string;
  codexModel: string;
  codexEffort: string;
  codexTimeoutMs: number;
  scopeCbf?: string; scopeEcu?: string;
  maxSpend: number;
  pilot?: number;
  // Injectable PATH lookup for codex binary (tests pass false; production uses default)
  codexOnPath?: boolean;
}): Promise<void> {
  const { cbfDir } = resolveConfig();
  const names = (await readdir(cbfDir)).filter((f) => f.toLowerCase().endsWith(".cbf"))
    .filter((f) => !o.scopeCbf || f === o.scopeCbf);
  const files = [];
  for (const n of names.sort()) files.push(parseCbf(new Uint8Array(await readFile(join(cbfDir, n))), n));
  let records = buildRecords(files);
  if (o.scopeEcu) records = records.filter((r) => r.ecuQualifier === o.scopeEcu);
  let { units, skipped } = buildEnrichmentUnits(records);
  if (o.pilot) units = units.slice(0, o.pilot);

  let enricher: OpenAIEnricher | CodexEnricher;
  if (o.provider === "openai") {
    // OpenAI path: require API key
    if (!o.openAiKey) { log("[enrich] --provider openai requires OPENAI_API_KEY in .env. Aborting."); process.exit(2); }
    enricher = new OpenAIEnricher({ apiKey: o.openAiKey, model: o.model });
  } else {
    // Codex path (default): require `codex` on PATH; skip cost gate (subscription is free)
    const onPath = o.codexOnPath ?? isCodexOnPath();
    if (!onPath) { log("[enrich] `codex` binary not found on PATH. Install the Codex CLI first. Aborting."); process.exit(2); }
    enricher = new CodexEnricher({ model: o.codexModel, effort: o.codexEffort, timeoutMs: o.codexTimeoutMs });
  }

  const cache = await EnrichmentCache.open(o.enrichmentFile, enricher.id);
  const todo = units.filter((u) => !cache.has(u.contentHash));
  log(`[enrich] scope=${o.scopeCbf ?? "ALL"}${o.scopeEcu ? "/" + o.scopeEcu : ""} units=${units.length} cached=${units.length - todo.length} toEnrich=${todo.length} skipped(ungroundable)=${skipped}`);

  if (o.provider === "openai") {
    // I6: only show and apply the cost gate for the paid OpenAI path
    const est = estimateCost({ units: todo.length, model: o.model });
    log(`[enrich] estimate: ~$${est.usd} (${est.outputTok} out tok over ${est.requests} requests, sync) · max-spend=$${o.maxSpend}`);
    if (est.usd > o.maxSpend) { log(`[enrich] estimate exceeds --max-spend; aborting before any API call.`); process.exit(2); }
  } else {
    log(`[enrich] provider=codex (subscription, free) — skipping cost gate · per-batch timeout=${Math.round(o.codexTimeoutMs / 1000)}s`);
  }

  if (todo.length === 0) { log(`[enrich] nothing to do — all units already in the committed cache.`); return; }

  const t0 = Date.now();
  const reporter = new EnrichProgressReporter(t0);
  const maxSpendUsd = o.provider === "openai" ? o.maxSpend : undefined;
  // Hold a no-idle-sleep assertion for the whole run so an unattended laptop doesn't sleep mid-batch
  // (which suspends codex and trips the wall-clock timeout). macOS only; released in finally.
  const awake = inhibitSleep();
  if (process.platform === "darwin") log(`[enrich] holding a no-idle-sleep assertion for the run (keep the lid open / on AC — clamshell sleep can't be prevented).`);
  let r;
  try {
    r = await generateEnrichments(units, enricher, cache, {
      maxSpendUsd, model: o.provider === "openai" ? o.model : o.codexModel,
      onProgress: (d, t) => log(`[enrich] ${reporter.tick(d, t, Date.now())}`),
      onWarn: (m) => log(`[enrich] WARN ${m}`) });
  } finally {
    awake.stop();
  }
  await cache.save();
  log(`[enrich] done: enriched=${r.enriched} fromCache=${r.fromCache} skipped(ungroundable)=${r.skipped} failed(skipped batches)=${r.failed} stoppedForBudget=${r.stoppedForBudget}. Cache: ${o.enrichmentFile}`);
  if (r.failed > 0) log(`[enrich] ${r.failed} units failed and were skipped — re-run the same command to retry just those (cached units are not re-requested).`);
  log(`[enrich] COMMIT this file to git so the result is never re-requested.`);
}

/** Check if `codex` is available on PATH (no spawn — just a which-like check). */
function isCodexOnPath(): boolean {
  try {
    // Bun.spawnSync with --version is the simplest PATH-presence check without running the real codex.
    // We only verify the binary exists; we don't capture output.
    const r = Bun.spawnSync(["which", "codex"], { stdout: "pipe", stderr: "pipe" });
    return r.exitCode === 0;
  } catch { return false; }
}

async function cmdBuildIndex(flags: Map<string, string | true>): Promise<void> {
  const enrich = flags.get("enrich") === true || typeof flags.get("enrich") === "string";
  if (enrich) {
    const enrichCfg = resolveEnrichConfig();
    // --provider flag overrides env var
    const providerFlag = typeof flags.get("provider") === "string" ? String(flags.get("provider")) : undefined;
    const provider = (providerFlag === "openai" ? "openai" : providerFlag === "codex" ? "codex" : enrichCfg.provider) as "codex" | "openai";
    const chosenModel = (typeof flags.get("model") === "string" ? String(flags.get("model")) : enrichCfg.model);
    const scopeCbf = typeof flags.get("cbf") === "string" ? String(flags.get("cbf")) : undefined;
    const scopeEcu = typeof flags.get("ecu") === "string" ? String(flags.get("ecu")) : undefined;
    const maxSpend = typeof flags.get("max-spend") === "string" ? Number(flags.get("max-spend")) : 5;
    const pilot = typeof flags.get("pilot") === "string" ? Number(flags.get("pilot")) : undefined;
    await runEnrichment({
      provider, openAiKey: enrichCfg.openAiKey, enrichmentFile: enrichCfg.enrichmentFile,
      model: chosenModel, codexModel: enrichCfg.codexModel, codexEffort: enrichCfg.codexEffort,
      codexTimeoutMs: enrichCfg.codexTimeoutMs,
      scopeCbf, scopeEcu, maxSpend, pilot,
    });
  }
  const { cbfDir, cacheDir, modelDir, embedder, embedderKind } = resolveConfig();
  log(`[build-index] embedder=${embedder.id} (${embedderKind})`);
  log(`[build-index] cbfDir=${cbfDir}`);
  log(`[build-index] cacheDir=${cacheDir}   (computed embedding vectors)`);
  if (embedderKind === "transformers") {
    log(`[build-index] modelDir=${modelDir}   (model weights — downloaded once, ~hundreds of MB)`);
    log(`[build-index] This runs the real embedding model over all records — may take minutes the first time.`);
  }
  const t0 = Date.now();
  const isTty = Boolean(process.stderr.isTTY);
  let lastStep = -1;
  let embedded = 0;
  const onProgress = (done: number, total: number) => {
    embedded = total;
    const line = `[build-index] ${progressBar(done, total, t0)}`;
    if (isTty) {
      process.stderr.write(`\r${line}   `); // live, overwriting (stderr only — stdout stays clean)
    } else {
      const step = Math.floor((done / total) * 20); // non-TTY (piped/CI): a line every ~5%, no \r spam
      if (step > lastStep || done === total) { lastStep = step; log(line); }
    }
  };
  // buildIfMissing defaults to true → this is the ONLY path that runs the real embedder.
  // Load the enrichment cache so the embedded text includes any committed LLM enrichments.
  // C1: pass enricherId so the loaded cache matches what the enricher wrote.
  const { enrichmentFile, enricherId } = resolveEnrichConfig();
  const lib = await Library.load(cbfDir, { embedder, cacheDir, onProgress, enrichmentFile, enricherId });
  if (isTty) process.stderr.write("\n");
  const ecus = lib.listEcus();
  const elapsed = (Date.now() - t0) / 1000;
  const rate = embedded > 0 && elapsed > 0 ? ` (${Math.round(embedded / elapsed)} txt/s avg)` : "";
  const what = embedded > 0 ? `${embedded} embeddings built${rate}` : "all embeddings already cached";
  log(`[build-index] done in ${elapsed.toFixed(1)}s — ${what}; ${ecus.length} ECUs indexed; vectors at ${cacheDir}`);
}

/** A compact progress bar with throughput + ETA. */
function progressBar(done: number, total: number, startMs: number): string {
  const frac = total > 0 ? done / total : 1;
  const width = 28;
  const filled = Math.max(0, Math.min(width, Math.round(frac * width)));
  const bar = "█".repeat(filled) + "░".repeat(width - filled);
  const elapsed = (Date.now() - startMs) / 1000;
  const rate = elapsed > 0 ? done / elapsed : 0;
  const eta = rate > 0 ? Math.max(0, (total - done) / rate) : 0;
  return `[${bar}] ${done}/${total} (${Math.round(frac * 100)}%) · ${Math.round(rate)} txt/s · ETA ${Math.round(eta)}s`;
}

async function loadDev(): Promise<Library> {
  // Dev helpers (list/search) use HashEmbedder so they're instant and never load the real model.
  // A separate dev-hash cache dir keeps the hash vectors out of the production (transformers) cache.
  const { cbfDir, cacheDir } = resolveConfig();
  // Dev search loads the committed enrichment cache too, so offline `search` reflects enrichment.
  // C1: pass enricherId so the loaded cache matches what the enricher wrote.
  const { enrichmentFile, enricherId } = resolveEnrichConfig();
  return Library.load(cbfDir, { embedder: new HashEmbedder(256), cacheDir: `${cacheDir}/dev-hash`, enrichmentFile, enricherId });
}

async function cmdList(): Promise<void> {
  const lib = await loadDev();
  const rows = listEcus(lib);
  // table to STDOUT (this is the command's actual output)
  const w = { cbf: 16, ecu: 18, name: 28 };
  process.stdout.write(
    `${"CBF".padEnd(w.cbf)}${"ECU".padEnd(w.ecu)}${"NAME".padEnd(w.name)}${"VARIANTS".padStart(9)}${"DOMAINS".padStart(9)}\n`,
  );
  for (const r of rows) {
    process.stdout.write(
      `${r.cbf.padEnd(w.cbf)}${r.ecu.padEnd(w.ecu)}${(r.name || "").slice(0, w.name - 1).padEnd(w.name)}${String(r.variants).padStart(9)}${String(r.domains).padStart(9)}\n`,
    );
  }
  log(`[list] ${rows.length} ECUs`);
}

async function cmdSearch(query: string): Promise<void> {
  if (!query) { log("usage: mercedes-mcp search <query>"); process.exit(2); }
  const lib = await loadDev();
  const rows = await searchTool(lib, { query, topK: 15 });
  process.stdout.write(JSON.stringify(rows, null, 2) + "\n");
  log(`[search] ${rows.length} hits for "${query}"`);
}

export async function main(argv: string[]): Promise<void> {
  const { cmd, rest, flags } = parseArgs(argv);
  switch (cmd) {
    case "build-index":
      await cmdBuildIndex(flags);
      return;
    case "serve": {
      if (flags.get("http")) {
        const portFlag = flags.get("port");
        let port = 8765;
        if (typeof portFlag === "string") {
          port = Number(portFlag);
          if (!Number.isInteger(port) || port <= 0 || port >= 65536) { log(`invalid --port: ${portFlag} (expected an integer 1-65535)`); process.exit(2); }
        }
        // --host overrides the safe localhost-only default. Needed when running inside a container
        // where the reverse proxy reaches the server over the docker network (use --host 0.0.0.0).
        // Falls back to MERCEDES_MCP_HTTP_HOST, then 127.0.0.1.
        const hostFlag = flags.get("host");
        const host = typeof hostFlag === "string" ? hostFlag : (process.env.MERCEDES_MCP_HTTP_HOST || "127.0.0.1");
        await startHttp(port, host);
      } else {
        await startStdio();
      }
      return;
    }
    case "list":
      await cmdList();
      return;
    case "search":
      await cmdSearch(rest.join(" "));
      return;
    default:
      log("mercedes-mcp <command>");
      log("  build-index            build the embedding cache (one-time, heavy; uses the real model)");
      log("  serve [--stdio]        run the MCP server over stdio (default)");
      log("  serve --http [--port N] [--host H]  Streamable HTTP (default 127.0.0.1:8765; --host 0.0.0.0 to expose)");
      log("  list                   list ECUs (dev helper, offline)");
      log("  search <query>         search the corpus (dev helper, offline)");
      process.exit(cmd ? 2 : 0);
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch((e) => { process.stderr.write(`[mercedes-mcp] ${(e as Error).stack ?? e}\n`); process.exit(1); });
}
