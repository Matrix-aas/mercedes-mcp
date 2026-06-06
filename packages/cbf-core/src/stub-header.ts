// packages/cbf-core/src/stub-header.ts
export const STUB_HEADER_SIZE = 0x410;

export interface StubHeaderFields {
  translatorVersion: string;
  targetRelease: string;
  date: string;
  gpdVersion: string;
  fingerprint: string;
  cbfName: string;
  language: string;
}

/** The stub is a 0x410 ASCII blob of `KEY:value` lines (newline-separated), then zero padding. */
export function parseStubHeader(fileBytes: Uint8Array, warnings: string[] = []): StubHeaderFields {
  if (fileBytes.length < STUB_HEADER_SIZE) throw new Error("File too small for CBF stub header");
  if (fileBytes[0x401] !== 3) {
    // not fatal in the reference; record but continue
    warnings.push(`Unexpected CBF target-release magic at 0x401: ${fileBytes[0x401]}`);
  }
  const blob = new TextDecoder("ascii").decode(fileBytes.subarray(0, STUB_HEADER_SIZE));
  const map = new Map<string, string>();
  for (const rawLine of blob.split("\n")) {
    const line = rawLine.replace(/\0.*$/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    map.set(line.slice(0, idx).trim(), line.slice(idx + 1).trim());
  }
  return {
    translatorVersion: map.get("CBF-TRANSLATOR-VERSION") ?? "",
    targetRelease: map.get("TARGET-RELEASE") ?? "",
    date: map.get("DATE") ?? "",
    gpdVersion: map.get("GPD-TRANSLATOR-VERSION") ?? "",
    fingerprint: map.get("FINGERPRINT") ?? "",
    cbfName: map.get("CBF") ?? "",
    language: map.get("LANGUAGE") ?? "",
  };
}
