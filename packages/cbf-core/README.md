# @mercedes-mcp/cbf-core

Native TypeScript parser for Mercedes-Benz **Vediamo CBF** files. Turns a `.cbf` byte buffer into a
normalized variant-coding model and decodes coding dumps into human-readable values. **Pure** — no
filesystem/network in the parse path, no runtime dependencies.

A focused port of the variant-coding subset of [jglim/CaesarSuite](https://github.com/jglim/CaesarSuite)'s
C# `Caesar` library (we do **not** depend on it or run .NET). Each module cites its reference
`file:line`. Flash/firmware, DTC management, and read/write **request-byte** assembly are out of scope.

## API

```ts
import { parseCbf, valueOptions, decodeCoding, bytesFromHex, CbfParseError } from "@mercedes-mcp/cbf-core";

const cbf = parseCbf(bytes, "MED177.cbf");          // -> CbfFile
const ecu = cbf.ecus[0];
const domain = ecu.codingDomains.find((d) => d.qualifier === "VCD_Implizite_Variantenkodierung");
const frag = domain.fragments.find((f) => f.qualifier === "Sound_Design");
valueOptions(frag);                                  // [{ label: "Sounddesign nicht aktiviert", dump }, { label: "Sounddesign aktiviert", dump }]
decodeCoding(domain, bytesFromHex("…"));             // per-fragment: which subfragment the dump matches
```

### Model (shape)

```
CbfFile { fileName, header, languages[], ecus[], warnings[] }
  Ecu { qualifier, name, variants[], codingDomains[] }   // codingDomains is the ECU's global pool
    Variant { qualifier, name, domainRefs[] }            // indices into codingDomains
    CodingDomain { qualifier, name, dumpSize, fragments[], defaults[] }
      CodingFragment { qualifier, name, description, bitPos /*bits*/, bitLen /*derived*/,
                       readAccessLevel, writeAccessLevel, unparseable, subfragments[], presentation? }
        Subfragment { label, dump, … }                   // the selectable coding values
```

## Key facts / footguns (handled, but know them)

- **Value list = `subfragments`**, not the presentation's scales. Enum coding values (e.g. `aktiv`)
  come from `CodingFragment.subfragments[].label`; the presentation carries metadata (unit, type).
- **`bitPos` is a BIT offset**; **`bitLen` is derived** (`findFragmentSize`), not stored. ITT/`0x340`
  fragments can't be sized — they're surfaced with `unparseable: true`, `bitLen: 0` (never a crash).
- **Domain qualifiers are NOT unique within an ECU** — the global pool may hold several domains with
  the same qualifier (one per variant family). Resolve via a variant's `domainRefs` when it matters.
- **Decode** converts the dump to a little-endian bit array, slices `[bitPos, bitPos+bitLen)`, and
  matches it against each subfragment's `dump` (under-length dumps never match — see `DecodeResult`).
- Deliberate divergences from the C# reference: `readBitflagInt8` reads a raw signed byte (not
  UTF-8 `ReadChar`); all multi-byte reads are little-endian. CTF language tables share one string pool.
- The trailing CRC32 is present but not verified (v1), matching the reference default.

## Tests & golden harness

```sh
bun test                       # parses all 21 fixtures in ../../cbf, incl. the Sound_Design reference case + decode round-trip
bun scripts/golden-diff.ts     # optional: diff against a Trafo JSON export (see GOLDEN.md); skips cleanly if absent
```
