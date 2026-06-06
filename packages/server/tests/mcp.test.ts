import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Library, HashEmbedder } from "@mercedes-mcp/knowledge";
import { buildServer } from "../src/index";

async function connected() {
  const lib = await Library.load(resolve(import.meta.dir, "../../../cbf"), { embedder: new HashEmbedder(256), cacheDir: mkdtempSync(join(tmpdir(), "mmcp-")) });
  const server = buildServer(lib);
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1.0.0" });
  await Promise.all([server.connect(serverT), client.connect(clientT)]);
  return client;
}

// Client.callTool is loosely typed (Promise<{[x:string]:unknown}>), so the content cast is required.
function textOf(res: unknown): string {
  return (res as { content: Array<{ type: string; text: string }> }).content[0]!.text;
}

test("lists all 7 tools and calls search via MCP", async () => {
  const client = await connected();
  const tools = await client.listTools();
  expect(tools.tools.map((t) => t.name).sort()).toEqual(
    ["decode_coding", "get_domain", "get_fragment", "list_ecus", "list_variants", "search", "suggest_for_intent"].sort(),
  );
  // topK 10 (matching library.test.ts/tools.test.ts): the default-on curated overlay adds meaning to
  // many fragments, so an UNSCOPED cross-corpus search ranks Sound_Design a few places lower than before.
  const res = await client.callTool({ name: "search", arguments: { query: "sound design aktiv", topK: 10 } });
  const rows = JSON.parse(textOf(res));
  expect(rows.some((r: { fragment: string }) => r.fragment === "Sound_Design")).toBe(true);
});

test("get_fragment via MCP returns a card", async () => {
  const client = await connected();
  const res = await client.callTool({ name: "get_fragment", arguments: { cbf: "MED177.cbf", domain: "VCD_Implizite_Variantenkodierung", fragment: "Sound_Design" } });
  const card = JSON.parse(textOf(res));
  expect(card.values.length).toBeGreaterThan(0);
});

test("a failed tool call is reported as an MCP error (F2/F3)", async () => {
  const client = await connected();
  const res = await client.callTool({ name: "get_fragment", arguments: { cbf: "MED177.cbf", domain: "NOPE", fragment: "NOPE" } });
  expect((res as { isError?: boolean }).isError).toBe(true);
  const payload = JSON.parse(textOf(res));
  expect(payload.error).toBeDefined();
});
