# Golden-diff harness (optional)

`scripts/golden-diff.ts` validates our native TypeScript parse of `cbf/MED177.cbf` against the
output of the reference C# tool, **Trafo** (part of CaesarSuite). It is a dev-only backstop and is
**not** wired into `bun test`. When the golden JSON is absent it prints `golden file absent — skipped`
and exits 0, so it is safe to run anywhere (there is no .NET in this environment).

## Producing the golden JSON (Windows / .NET)

Trafo only builds and runs on a .NET toolchain (Windows is simplest).

1. Open `reference/CaesarSuite/Caesar.sln` (or the `Trafo` project) in Visual Studio, or build from
   the CLI:

   ```
   msbuild reference/CaesarSuite/Trafo/Trafo.csproj /p:Configuration=Release
   ```

2. Run Trafo against MED177, exporting **all** variants (omit the variant-name argument):

   ```
   trafo.exe path\to\cbf\MED177.cbf
   ```

   This writes `MED177_.json` next to the input CBF (Trafo appends `_<mode>`; with no mode the
   suffix is empty, yielding `MED177_.json`).

3. Copy that file to `packages/cbf-core/scripts/MED177.json`.

## Running the diff

```
cd packages/cbf-core
bun scripts/golden-diff.ts
```

- **Golden file present:** the script walks Trafo's `Variants[].VarcodingDomains[].VCDFragments[]`,
  matches each domain by `VCDName` against our `ecu.codingDomains[].qualifier`, and for each Trafo
  fragment (matched to ours by resolved `FragName`/`name`) compares `BitPos`/`BitLen` and the
  presentation qualifier. Any mismatch is printed and the script exits non-zero.
- **Golden file absent:** prints `golden file absent — skipped` and exits 0.

## Notes on the mapping

- Trafo organizes coding by *variant → domains*; our model exposes a *global per-ECU domain pool*
  referenced by `Variant.domainRefs`. The diff collapses Trafo's per-variant domains and matches by
  qualifier, so duplicate domain qualifiers across variants are expected.
- Trafo's per-fragment `Info.Qualifier` is the **presentation** qualifier (resolved via `MeaningB`),
  while `FragName` is the CTF-resolved fragment name. Our `CodingFragment.qualifier` is the
  fragment's own inline qualifier; we therefore match on `name` (CTF-resolved) for the diff.
