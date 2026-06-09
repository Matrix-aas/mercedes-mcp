import { expect, test, beforeAll, afterAll } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Server } from "node:http";
import { Library, HashEmbedder } from "@mercedes-mcp/knowledge";
import { createHttpServer } from "../src/index";

// Offline HTTP routing/error-handling lock-in (no real model, no MCP handshake — just the node layer).
let server: Server;
let base = "";
let cacheDir = "";

beforeAll(async () => {
  cacheDir = mkdtempSync(join(tmpdir(), "mhttp-"));
  const lib = await Library.load(resolve(import.meta.dir, "../../../cbf"), { embedder: new HashEmbedder(256), cacheDir });
  server = createHttpServer(lib);
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => ok()));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  base = `http://127.0.0.1:${port}`;
});

afterAll(() => {
  server?.close();
  rmSync(cacheDir, { recursive: true, force: true });
});

test("GET /health -> 200 with {status:'ok'} (ops/Traefik healthcheck, no MCP session needed)", async () => {
  const r = await fetch(`${base}/health`);
  expect(r.status).toBe(200);
  expect(await r.json()).toEqual({ status: "ok" });
});

test("unknown path -> 404", async () => {
  const r = await fetch(`${base}/nope`);
  expect(r.status).toBe(404);
});

test("unsupported method on /mcp -> 405", async () => {
  const r = await fetch(`${base}/mcp`, { method: "PUT" });
  expect(r.status).toBe(405);
});

test("POST /mcp without session and a non-init body -> 400", async () => {
  const r = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
  });
  expect(r.status).toBe(400);
});

test("GET /mcp without a session id -> 400", async () => {
  const r = await fetch(`${base}/mcp`);
  expect(r.status).toBe(400);
});

test("malformed JSON body on POST -> 400 (not a crash)", async () => {
  const r = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: "{ not json",
  });
  expect(r.status).toBe(400);
});
