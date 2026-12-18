// Auswahl der aktiven Fabriken für die Übersicht. Eigener Schlüssel mit eigener Version,
// unabhängig vom Plan und vom Plan-Index:
//   satplaner:fabriken        { schemaVersion, aktiv: [planId, ...] }
//   satplaner:fabriken.defekt Kopie eines unlesbaren Eintrags (wird nie überschrieben oder gelöscht)
import { SpeicherFehler } from './fehler';
import { istGueltigeId, istObjekt } from './plan';
import { type KeyValueStore, browserSpeicher } from './speicher';

const SCHLUESSEL = 'satplaner:fabriken';
const SCHLUESSEL_DEFEKT = 'satplaner:fabriken.defekt';
export const FABRIKEN_VERSION = 1;
const MAX_FABRIKEN = 200;

export function erstelleFabrikAuswahl(store: KeyValueStore = browserSpeicher()) {
  const lies = (k: string): string | null => {
    try {
      return store.getItem(k);
    } catch {
      throw new SpeicherFehler('nicht-verfuegbar', 'Der Browser-Speicher lässt sich nicht lesen.');
    }
  };
  const schreibe = (k: string, v: string): void => {
    try {
      store.setItem(k, v);
    } catch (e) {
      const voll = e instanceof Error && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED');
      throw new SpeicherFehler(
        voll ? 'voll' : 'nicht-verfuegbar',
        voll ? 'Der Browser-Speicher ist voll.' : 'Der Browser-Speicher lässt sich nicht beschreiben.',
      );
    }
  };

  return {
    /** IDs der aktiven Fabriken. Unlesbare oder fremde Daten ergeben eine leere Auswahl und werden gesichert. */
    aktive(): string[] {
      const roh = lies(SCHLUESSEL);
      if (roh === null) return [];
      try {
        const doc: unknown = JSON.parse(roh);
        if (istObjekt(doc) && doc.schemaVersion === FABRIKEN_VERSION && Array.isArray(doc.aktiv)) {
          return [...new Set(doc.aktiv.filter(istGueltigeId))].slice(0, MAX_FABRIKEN);
        }
      } catch {
        // fällt in die Sicherung
      }
      if (lies(SCHLUESSEL_DEFEKT) === null) schreibe(SCHLUESSEL_DEFEKT, roh);
      return [];
    },

    setzeAktive(ids: string[]): void {
      const sauber = [...new Set(ids.filter(istGueltigeId))].slice(0, MAX_FABRIKEN);
      schreibe(SCHLUESSEL, JSON.stringify({ schemaVersion: FABRIKEN_VERSION, aktiv: sauber }));
    },
  };
}

export type FabrikAuswahl = ReturnType<typeof erstelleFabrikAuswahl>;
