// packages/server/src/http.ts
// Stateful Streamable HTTP transport over raw node:http.
// Wiring verified against @modelcontextprotocol/sdk@1.29.0 (plan §F8): one StreamableHTTPServerTransport
// per session, keyed by the `mcp-session-id` header; a fresh buildServer() is connected to each new
// transport (server.connect is per-session) while one read-only Library is shared across all sessions.
// v1 limitations (documented in README): no auth; binds 127.0.0.1 by default.
import { createServer, type IncomingMessage, type ServerResponse, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { Library } from "@mercedes-mcp/knowledge";
import { resolveConfig, resolveEnrichConfig } from "./config";
import { buildServer } from "./server";

/** Cap on a single request body to avoid unbounded buffering (a trivial DoS). 4 MiB is far above any
 *  real MCP JSON-RPC message. The SDK exposes no maxMessageSize, so we enforce it at the node layer. */
const MAX_BODY_BYTES = 4 * 1024 * 1024;
class BodyTooLargeError extends Error {}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const declared = Number(req.headers["content-length"] ?? "");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) throw new BodyTooLargeError();
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const c of req) {
    const buf = c as Buffer;
    total += buf.length;
    if (total > MAX_BODY_BYTES) throw new BodyTooLargeError();
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return undefined;
  try { return JSON.parse(raw); } catch { return undefined; }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

const BAD_REQUEST = { jsonrpc: "2.0" as const, error: { code: -32000, message: "Bad Request: No valid session ID provided" }, id: null };

/** Build the node:http server around an already-loaded Library. Pure (no config/IO) → unit-testable. */
export function createHttpServer(library: Library): Server {
  // Shared read-only Library; one transport (+ its McpServer) per MCP session.
  // NOTE (v1 known gap): idle sessions are reaped only on explicit DELETE /mcp or transport close
  // (`onclose` below) — there is no TTL/idle sweep. Acceptable for the localhost-only v1 posture.
  const transports = new Map<string, StreamableHTTPServerTransport>();

  return createServer(async (req, res) => {
    try {
      // host/port here are only for URL parsing of the path; the literal values are irrelevant.
      const url = new URL(req.url ?? "/", "http://localhost");
      // Liveness probe — no MCP session required. Used by the container HEALTHCHECK and the
      // Traefik load-balancer healthcheck so a crashed/still-loading server is taken out of rotation.
      if (url.pathname === "/health") {
        if (req.method === "GET" || req.method === "HEAD") { sendJson(res, 200, { status: "ok" }); return; }
        sendJson(res, 405, { error: "Method not allowed" }); return;
      }
      if (url.pathname !== "/mcp") { sendJson(res, 404, { error: "Not found" }); return; }
      const sessionId = req.headers["mcp-session-id"];
      const sid = Array.isArray(sessionId) ? sessionId[0] : sessionId;

      if (req.method === "POST") {
        let body: unknown;
        try { body = await readBody(req); }
        catch (e) {
          if (e instanceof BodyTooLargeError) { sendJson(res, 413, { error: "Payload too large" }); return; }
          throw e;
        }
        const transport = sid ? transports.get(sid) : undefined;
        if (!transport && !sid && isInitializeRequest(body)) {
          // New session: create a transport, store it on init, clean it up on close (F9).
          const created = new StreamableHTTPServerTransport({
            sessionIdGenerator: () => randomUUID(),
            onsessioninitialized: (newId) => { transports.set(newId, created); },
          });
          created.onclose = () => { const id = created.sessionId; if (id) transports.delete(id); }; // F9
          await buildServer(library).connect(created);
          await created.handleRequest(req, res, body);
          return;
        }
        if (!transport) { sendJson(res, 400, BAD_REQUEST); return; }
        await transport.handleRequest(req, res, body);
        return;
      }

      if (req.method === "GET" || req.method === "DELETE") {
        const transport = sid ? transports.get(sid) : undefined;
        if (!transport) { sendJson(res, 400, { error: "Invalid or missing session ID" }); return; }
        // DELETE terminates the session; the transport's onclose handler (F9) removes it from the map.
        await transport.handleRequest(req, res);
        return;
      }

      sendJson(res, 405, { error: "Method not allowed" });
    } catch (e) {
      console.error(`[mercedes-mcp] HTTP request error: ${(e as Error).message}`);
      if (!res.headersSent) sendJson(res, 500, { jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
    }
  });
}

export async function startHttp(port = 8765, host = "127.0.0.1"): Promise<void> {
  const { cbfDir, cacheDir, embedder } = resolveConfig();
  let library: Library;
  try {
    // Load the committed LLM enrichment cache (curated overlay is always on regardless).
    // C1: pass enricherId so the loaded cache matches what the enricher wrote.
    const { enrichmentFile, enricherId } = resolveEnrichConfig();
    library = await Library.load(cbfDir, { embedder, cacheDir, buildIfMissing: false, enrichmentFile, enricherId });
  } catch (e) {
    console.error(`[mercedes-mcp] Failed to start: ${(e as Error).message}`);
    console.error(`[mercedes-mcp] Hint: run \`mercedes-mcp build-index\` once to build the embedding cache.`);
    process.exit(1);
  }

  const httpServer = createHttpServer(library);
  await new Promise<void>((ok) => httpServer.listen(port, host, ok));
  console.error(`[mercedes-mcp] Streamable HTTP server listening on http://${host}:${port}/mcp`);
}
