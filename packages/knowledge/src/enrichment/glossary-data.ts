// packages/knowledge/src/enrichment/glossary-data.ts
// Hand-authored authoritative overlay. Domain facts confirmed with the repo owner (W204 enthusiast):
//   Emotionsstart = exhaust pop / rev blip on engine start; Sound_Design = overrun exhaust crackle
//   ("отстрелы на сбросе газа") — NOT cabin-speaker sound. These are forum/tribal facts absent from the CBF.
import type { CuratedEntry } from "./types";

export const CURATED_ENTRIES: CuratedEntry[] = [
  {
    qualifier: "Emotionsstart",
    meaning: "Emotion start: a louder, higher-rev engine start that produces a characteristic exhaust pop/blip on startup.",
    synonyms: {
      de: ["Emotionsstart", "Startgeräusch", "Auspuffknall beim Start", "Knall aus dem Auspuff beim Starten"],
      en: ["exhaust pop on startup", "startup rev", "emotion start", "start-up blip", "bang from the exhaust on startup", "exhaust pop at engine start"],
      ru: ["хлопок из выхлопа при запуске", "хлопок из выхлопа при заводе", "хлопок из выхлопа на старте", "хлопок при заводе", "выстрел из выхлопа при запуске двигателя", "эмоциональный старт", "рык при запуске"],
    },
    enthusiastEffect: "exhaust pop / rev on engine startup",
    risk: "Louder cold start; may be unwanted in residential areas. No mechanical risk by itself.",
    relatedFragments: ["Sound_Design"],
  },
  {
    qualifier: "Sound_Design",
    meaning: "Sound design / overrun exhaust character: enables exhaust crackles and pops on throttle lift-off and deceleration.",
    synonyms: {
      de: ["Sounddesign", "Auspuffknall", "Knattern im Schub"],
      en: ["exhaust crackle", "pops and bangs on overrun", "burble on deceleration", "overrun crackle"],
      ru: ["отстрелы на сбросе газа", "стрельба в выхлоп", "выхлопные хлопки на торможении двигателем"],
    },
    enthusiastEffect: "exhaust crackle/pops on overrun (lift-off / deceleration)",
    risk: "Unburnt fuel ignites in the exhaust; can stress the catalyst over time.",
    relatedFragments: ["Erweiterte_Schubabschaltung", "Emotionsstart"],
    commonMisconception: "Not cabin-speaker synthesis — on a real (especially decatted) exhaust these are genuine overrun pops, not a sound played through the speakers.",
  },
  {
    qualifier: "Erweiterte_Schubabschaltung",
    meaning: "Extended overrun fuel cut-off: cuts injection on a closed throttle / deceleration over a wider range to save fuel.",
    synonyms: {
      de: ["Erweiterte Schubabschaltung", "Schubabschaltung", "Kraftstoffabschaltung im Schub"],
      en: ["extended overrun fuel cut", "deceleration fuel cut-off", "overrun fuel shut-off"],
      ru: ["расширенная отсечка топлива", "отсечка топлива на сбросе газа", "отключение подачи топлива при торможении двигателем"],
    },
    enthusiastEffect: "none desirable for sound — it removes overrun fuelling",
    risk: "Comfort/economy feature; not a sound mod.",
    antagonisticWith: ["Sound_Design"],
    doesNotDo: "Does not create or strengthen exhaust pops. It CUTS fuel on overrun, removing the unburnt fuel that would otherwise ignite in the exhaust — enabling it works against pops; to get pops you DISABLE it (and enable Sound_Design).",
  },
];
