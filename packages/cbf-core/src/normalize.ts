// packages/cbf-core/src/normalize.ts
import type { CbfFile, CodingDomain, CodingFragment, Ecu, Presentation, Subfragment, Variant } from "./model";
import { getString } from "./ctf";
import { parseContainer } from "./container";
import { CbfParseError } from "./binary-reader";
import type { RawPresentation } from "./presentation";

export function parseCbf(bytes: Uint8Array, fileName: string): CbfFile {
  const cursor = { position: 0 };
  try {
    return parseCbfInner(bytes, fileName, cursor);
  } catch (err) {
    // Bare RangeErrors from out-of-bounds reads carry no file/offset context. Annotate them.
    if (err instanceof CbfParseError) throw err;
    const message = err instanceof Error ? err.message : String(err);
    throw new CbfParseError(`Failed to parse CBF "${fileName}" at position ${cursor.position}: ${message}`, fileName, cursor.position, { cause: err });
  }
}

function parseCbfInner(bytes: Uint8Array, fileName: string, cursor: { position: number }): CbfFile {
  const { stub, cff, ctf, ecus, warnings } = parseContainer(bytes, [], cursor);
  const lang = ctf.languages[0]?.strings ?? [];

  // GUARD (from plan review, Important #2): meaningB defaults to -1 when its bitflag is clear and may
  // exceed the pool length for non-presentation/ITT fragments. NEVER index blindly — return null.
  // (Trafo/Program.cs:116 indexes blindly and would throw; we must not.)
  const resolvePresentation = (meaningB: number, pool: RawPresentation[]): Presentation | null => {
    if (meaningB < 0 || meaningB >= pool.length) return null;
    const p = pool[meaningB]!;
    return {
      qualifier: p.qualifier ?? "",
      descriptionId: p.descriptionId, description: getString(lang, p.descriptionId),
      unitId: p.unitId, unit: getString(lang, p.unitId),
      description2: getString(lang, p.description2Id),
      enumMaxValue: p.enumMaxValue,
      typeLength: p.typeLength, typeLengthBytes: p.typeLengthBytes,
      internalDataType: p.internalDataType, type1c: p.type1c, signBit: p.signBit, byteOrder: p.byteOrder,
      scaleCount: p.scaleCount,
      scales: p.scales.map((s) => ({
        enumLowBound: s.enumLowBound, enumUpBound: s.enumUpBound,
        multiplyFactor: s.multiplyFactor, addConstOffset: s.addConstOffset,
        enumDescriptionId: s.enumDescriptionId, enumDescription: getString(lang, s.enumDescriptionId),
      })),
    };
  };

  const modelEcus: Ecu[] = ecus.map((rawEcu) => {
    // Same order as rawEcu.globalVcDomains so Variant.domainRefs indices stay valid.
    const codingDomains: CodingDomain[] = rawEcu.globalVcDomains.map((d) => {
      const fragments: CodingFragment[] = d.fragments.map((fr) => {
        const subfragments: Subfragment[] = fr.subfragments.map((sf) => ({
          nameId: sf.nameId,
          descriptionId: sf.descriptionId,
          label: getString(lang, sf.descriptionId),
          dump: sf.dump,
          qualifier: sf.qualifier,
          supplementKey: sf.supplementKey,
        }));
        return {
          qualifier: fr.qualifier ?? "",
          nameId: fr.nameId,
          name: getString(lang, fr.nameId),
          descriptionId: fr.descriptionId,
          description: getString(lang, fr.descriptionId),
          bitPos: fr.bitPos,
          bitLen: fr.bitLen,
          byteOrder: fr.byteOrder,
          readAccessLevel: fr.readAccessLevel,
          writeAccessLevel: fr.writeAccessLevel,
          implementationType: fr.implementationType,
          infoPoolIndex: fr.infoPoolIndex,
          meaningB: fr.meaningB,
          unparseable: fr.unparseable,
          subfragments,
          presentation: resolvePresentation(fr.meaningB, rawEcu.globalPresentations),
        };
      });
      return {
        qualifier: d.qualifier ?? "",
        nameId: d.nameId,
        name: getString(lang, d.nameId),
        descriptionId: d.descriptionId,
        description: getString(lang, d.descriptionId),
        dumpSize: d.dumpSize,
        readServiceName: d.readServiceName,
        writeServiceName: d.writeServiceName,
        fragments,
        defaults: d.defaults,
      };
    });

    const variants: Variant[] = rawEcu.variants.map((v) => ({
      qualifier: v.qualifier ?? "",
      nameId: v.nameId,
      name: getString(lang, v.nameId),
      descriptionId: v.descriptionId,
      description: getString(lang, v.descriptionId),
      domainRefs: v.domainRefs,
    }));

    return {
      qualifier: rawEcu.qualifier,
      nameId: rawEcu.nameId,
      name: getString(lang, rawEcu.nameId),
      descriptionId: rawEcu.descriptionId,
      description: getString(lang, rawEcu.descriptionId),
      variants,
      codingDomains,
    };
  });

  return {
    fileName,
    header: {
      translatorVersion: stub.translatorVersion,
      targetRelease: stub.targetRelease,
      date: stub.date,
      gpdVersion: stub.gpdVersion,
      fingerprint: stub.fingerprint,
      cbfName: stub.cbfName,
      language: stub.language,
      cbfVersionString: cff.cbfVersionString ?? "",
      gpdVersionString: cff.gpdVersionString ?? "",
    },
    languages: ctf.languages.map((l) => ({ qualifier: l.qualifier, strings: l.strings })),
    ecus: modelEcus,
    warnings,
  };
}
