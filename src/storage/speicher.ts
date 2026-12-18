// Planspeicher auf Basis von localStorage (oder einem Ersatz mit gleicher Schnittstelle).
//
// Schlüssel:
//   satplaner:index          Reihenfolge und aktueller Plan: { schemaVersion, ids, aktuell }
//   satplaner:plan:<id>      ein Plan (siehe plan.ts)
//   satplaner:index.defekt   Kopie eines unlesbaren Index (wird nie überschrieben oder gelöscht)
//
// Kaputte oder unbekannte Pläne werden beim Auflisten übersprungen und gemeldet. Ihre
// Rohdaten bleiben im Speicher. Die Liste der Pläne ergibt sich aus den vorhandenen
// Plan-Schlüsseln, der Index hält nur den aktuellen Plan.
import { SpeicherFehler } from './fehler';
import {
  type Entwurf,
  type Plan,
  type PlanDaten,
  SCHEMA_VERSION,
  istGueltigeId,
  istObjekt,
  liesPlan,
  neueStandardDaten,
  saubererName,
} from './plan';

const INDEX = 'satplaner:index';
/** Version des Index-Dokuments. Unabhängig von der Planversion (SCHEMA_VERSION), damit eine neue Planversion den Index nicht ungültig macht. */
export const INDEX_VERSION = 1;
const INDEX_DEFEKT = 'satplaner:index.defekt';
const PLAN_PRAEFIX = 'satplaner:plan:';

/** Teil der Web-Storage-Schnittstelle, den wir brauchen. */
export interface KeyValueStore {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface Problem {
  /** Speicherschlüssel der übersprungenen Daten */
  schluessel: string;
  grund: string;
}

export interface Liste {
  plaene: Plan[];
  probleme: Problem[];
}

/** localStorage des Browsers, oder SpeicherFehler('nicht-verfuegbar'). */
export function browserSpeicher(): KeyValueStore {
  try {
    const s = globalThis.localStorage;
    if (!s) throw new Error('fehlt');
    // Zugriff ausprobieren: Manche Browser werfen erst beim Schreiben (privater Modus, Sperre)
    const probe = 'satplaner:probe';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    throw new SpeicherFehler(
      'nicht-verfuegbar',
      'Der Browser-Speicher ist nicht verfügbar (privater Modus oder gesperrt). Pläne können nicht gespeichert werden.',
    );
  }
}

function neueZufallsId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
}

interface Optionen {
  store?: KeyValueStore;
  jetzt?: () => number;
  neueId?: () => string;
}

export function erstellePlanSpeicher(optionen: Optionen = {}) {
  const store = optionen.store ?? browserSpeicher();
  const jetzt = optionen.jetzt ?? Date.now;
  const neueId = optionen.neueId ?? neueZufallsId;

  // ----- Zugriff mit klaren Fehlern -----
  function lies(schluessel: string): string | null {
    try {
      return store.getItem(schluessel);
    } catch {
      throw new SpeicherFehler('nicht-verfuegbar', 'Der Browser-Speicher lässt sich nicht lesen.');
    }
  }

  function schreibe(schluessel: string, wert: string): void {
    try {
      store.setItem(schluessel, wert);
    } catch (e) {
      const name = e instanceof Error ? e.name : '';
      const voll = name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
      throw new SpeicherFehler(
        voll ? 'voll' : 'nicht-verfuegbar',
        voll
          ? 'Der Browser-Speicher ist voll. Bitte Pläne löschen oder exportieren.'
          : 'Der Browser-Speicher lässt sich nicht beschreiben.',
      );
    }
  }

  function entferne(schluessel: string): void {
    try {
      store.removeItem(schluessel);
    } catch {
      throw new SpeicherFehler('nicht-verfuegbar', 'Der Browser-Speicher lässt sich nicht ändern.');
    }
  }

  function planSchluessel(): string[] {
    const ergebnis: string[] = [];
    try {
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (k?.startsWith(PLAN_PRAEFIX)) ergebnis.push(k);
      }
    } catch {
      throw new SpeicherFehler('nicht-verfuegbar', 'Der Browser-Speicher lässt sich nicht lesen.');
    }
    return ergebnis;
  }

  // ----- Index (nur der aktuelle Plan) -----
  function leseAktuell(): string | null {
    const roh = lies(INDEX);
    if (roh === null) return null;
    try {
      const doc: unknown = JSON.parse(roh);
      if (istObjekt(doc) && doc.schemaVersion === INDEX_VERSION) {
        return istGueltigeId(doc.aktuell) ? doc.aktuell : null;
      }
    } catch {
      // fällt unten in die Sicherung
    }
    // Index unlesbar oder aus anderer Version: Kopie sichern, dann ignorieren
    if (lies(INDEX_DEFEKT) === null) schreibe(INDEX_DEFEKT, roh);
    return null;
  }

  function schreibeAktuell(id: string | null): void {
    schreibe(INDEX, JSON.stringify({ schemaVersion: INDEX_VERSION, aktuell: id }));
  }

  // ----- Pläne -----
  function schluessel(id: string): string {
    return PLAN_PRAEFIX + id;
  }

  function planLesen(id: string): Plan {
    if (!istGueltigeId(id)) throw new SpeicherFehler('unbekannt', 'Der Plan existiert nicht.');
    const roh = lies(schluessel(id));
    if (roh === null) throw new SpeicherFehler('unbekannt', 'Der Plan existiert nicht (mehr).');
    let doc: unknown;
    try {
      doc = JSON.parse(roh);
    } catch {
      throw new SpeicherFehler('ungueltig', 'Die gespeicherten Plandaten sind kaputt.');
    }
    const plan = liesPlan(doc);
    if (plan.id !== id) throw new SpeicherFehler('ungueltig', 'Die Plan-ID passt nicht zum Speicherplatz.');
    return plan;
  }

  function planSchreiben(plan: Plan): void {
    schreibe(schluessel(plan.id), JSON.stringify(plan));
  }

  function kopie(daten: PlanDaten): PlanDaten {
    return {
      zielItem: daten.zielItem,
      rate: daten.rate,
      rezeptAuswahl: { ...daten.rezeptAuswahl },
      einkauf: { ...daten.einkauf },
      takt: { ...daten.takt },
      gleichmaessig: daten.gleichmaessig === true,
      extern: [...(daten.extern ?? [])],
      layout: daten.layout
        ? { ...daten.layout, platzierungen: daten.layout.platzierungen.map((p) => ({ ...p })) }
        : { platzierungen: [], bandTier: 1, manuell: false },
    };
  }

  const api = {
    /** Alle lesbaren Pläne (nach Name sortiert) und die übersprungenen Einträge. */
    liste(): Liste {
      const plaene: Plan[] = [];
      const probleme: Problem[] = [];
      for (const k of planSchluessel()) {
        try {
          plaene.push(planLesen(k.slice(PLAN_PRAEFIX.length)));
        } catch (e) {
          if (e instanceof SpeicherFehler && e.art === 'nicht-verfuegbar') throw e;
          probleme.push({ schluessel: k, grund: e instanceof Error ? e.message : 'Unbekannter Fehler' });
        }
      }
      plaene.sort((a, b) => a.name.localeCompare(b.name, 'de') || a.erstellt - b.erstellt);
      return { plaene, probleme };
    },

    aktuelleId: leseAktuell,

    setzeAktuell(id: string | null): void {
      schreibeAktuell(id);
    },

    anlegen(name: string, daten: PlanDaten = neueStandardDaten()): Plan {
      const t = jetzt();
      const plan: Plan = {
        schemaVersion: SCHEMA_VERSION,
        id: neueId(),
        name: saubererName(name),
        erstellt: t,
        geändert: t,
        daten: kopie(daten),
      };
      // Daten durch die Prüfung schicken, damit nur Gültiges gespeichert wird
      const geprueft = liesPlan(JSON.parse(JSON.stringify(plan)));
      planSchreiben(geprueft);
      return geprueft;
    },

    laden: planLesen,

    speichern(id: string, daten: PlanDaten): Plan {
      const alt = planLesen(id);
      const neu = liesPlan({ ...alt, daten: kopie(daten), geändert: jetzt() });
      planSchreiben(neu);
      return neu;
    },

    umbenennen(id: string, name: string): Plan {
      const alt = planLesen(id);
      const neu = liesPlan({ ...alt, name: saubererName(name), geändert: jetzt() });
      planSchreiben(neu);
      return neu;
    },

    duplizieren(id: string): Plan {
      const alt = planLesen(id);
      // Der Name wird gekürzt, damit "(Kopie)" immer noch ins Limit passt
      const basis = alt.name.length > 90 ? alt.name.slice(0, 90) : alt.name;
      return api.anlegen(`${basis} (Kopie)`, alt.daten);
    },

    loeschen(id: string): void {
      if (!istGueltigeId(id)) return;
      entferne(schluessel(id));
      if (leseAktuell() === id) schreibeAktuell(null);
    },

    /** Legt einen Plan aus Datei oder Link neu an. Immer mit neuer ID, bei Namensgleichheit mit Zähler. */
    importieren(entwurf: Entwurf): Plan {
      const vorhandene = new Set(api.liste().plaene.map((p) => p.name));
      let name = entwurf.name;
      for (let n = 2; vorhandene.has(name); n++) {
        const zusatz = ` (${n})`;
        name = entwurf.name.slice(0, 100 - zusatz.length) + zusatz;
      }
      return api.anlegen(name, entwurf.daten);
    },
  };
  return api;
}

export type PlanSpeicher = ReturnType<typeof erstellePlanSpeicher>;
