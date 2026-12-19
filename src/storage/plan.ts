// Format der Pläne, Migration und Validierung. Kein DOM, kein localStorage.
//
// Plan (gespeichert):
//   { schemaVersion, id, name, erstellt, geändert, daten: { zielItem, rate, rezeptAuswahl, einkauf } }
// Zeiten sind Millisekunden seit 1970. Spätere Aufgaben erweitern `daten` um weitere Felder
// (jeweils mit eigener schemaVersion und Migration).
//
// Versionen:
//   1  zielItem, rate, rezeptAuswahl
//   2  neu: einkauf (Stand der Einkaufsliste, Eintrags-ID -> Anzahl)
//   3  neu: takt (Item-ID -> Takt in %, fehlt = 100) und gleichmaessig (alle Maschinen gleich getaktet)
//   4  neu: extern (Item-IDs, die von außen bezogen werden)
//   5  neu: layout ({ platzierungen, bandTier, manuell }, Maschinen auf dem 1-m-Raster)
//      5 erweitert: optional ebene je Platzierung und ebenenAnzahl im Layout, fehlt = 0 bzw. 1,
//      ohne neue Version (alte Pläne bleiben gültig; 0 und 1 werden nicht gespeichert)
//
// Alles, was von außen kommt (Speicher, Datei, Link), geht durch migriere() und dann durch
// liesPlan() oder liesEntwurf(). Dabei werden nur bekannte Felder übernommen.
import { taktGueltig } from '../calc/takt';
import { type Layout, type Platzierung, MAX_EBENEN, leeresLayout } from '../layout/typen';
import { SpeicherFehler } from './fehler';

export const SCHEMA_VERSION = 5;
/** Größenlimit für Dateien und Links (Bytes bzw. Zeichen) */
export const MAX_GROESSE = 1_000_000;
const MAX_NAME = 100;
const MAX_TEXT = 100;
const MAX_AUSWAHL = 500;
const MAX_EINKAUF = 1000;
const MAX_ANZAHL = 1_000_000;
const MAX_RATE = 1e9;

export interface PlanDaten {
  zielItem: string;
  rate: number;
  /** Item-ID -> Rezept-ID, siehe src/calc/typen.ts */
  rezeptAuswahl: Record<string, string>;
  /**
   * Stand der Einkaufsliste: Eintrags-ID (siehe src/calc/einkauf.ts) -> Anzahl gebaut/besorgt.
   * Beim Lesen immer gesetzt (ggf. leer), beim Schreiben darf es fehlen.
   */
  einkauf?: Record<string, number>;
  /** Takt in % je Item (1 bis 250). Fehlt ein Item, gilt 100 %. Beim Lesen immer gesetzt. */
  takt?: Record<string, number>;
  /** true: Maschinen eines Items gleichmäßig takten. Beim Lesen immer gesetzt. */
  gleichmaessig?: boolean;
  /** Items, die extern bezogen werden (z. B. aus einer anderen Fabrik). Beim Lesen immer gesetzt. */
  extern?: string[];
  /** Layout auf dem Raster (V7). Beim Lesen immer gesetzt, anfangs leer. */
  layout?: Layout;
}

export interface Plan {
  schemaVersion: number;
  id: string;
  name: string;
  erstellt: number;
  geändert: number;
  daten: PlanDaten;
}

/** Ein Plan ohne Verwaltungsdaten, so wie er per Datei oder Link ankommt. */
export interface Entwurf {
  name: string;
  daten: PlanDaten;
}

type Roh = Record<string, unknown>;
/** Hebt ein Dokument von Version n auf n+1. Das Setzen der neuen Nummer macht migriere(). */
export type Migration = (roh: Roh) => Roh;

/** Migrationen von Version n auf n+1. */
export const MIGRATIONEN: Record<number, Migration> = {
  // 1 -> 2: Einkaufsliste kommt dazu, alte Pläne starten mit leerem Stand
  1: (roh) => (istObjekt(roh.daten) ? { ...roh, daten: { ...roh.daten, einkauf: {} } } : roh),
  // 2 -> 3: Takt kommt dazu, alte Pläne laufen mit 100 % und der bisherigen Verteilung
  2: (roh) => (istObjekt(roh.daten) ? { ...roh, daten: { ...roh.daten, takt: {}, gleichmaessig: false } } : roh),
  // 3 -> 4: Externbezug kommt dazu, alte Pläne stellen alles selbst her
  3: (roh) => (istObjekt(roh.daten) ? { ...roh, daten: { ...roh.daten, extern: [] } } : roh),
  // 4 -> 5: Layout kommt dazu, alte Pläne starten mit leerem Layout (der Vorschlag wird bei Bedarf berechnet)
  4: (roh) => (istObjekt(roh.daten) ? { ...roh, daten: { ...roh.daten, layout: leeresLayout() } } : roh),
};

export function istObjekt(x: unknown): x is Roh {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

export function neueStandardDaten(): PlanDaten {
  return { zielItem: 'iron-plate', rate: 60, rezeptAuswahl: {}, einkauf: {}, takt: {}, gleichmaessig: false, extern: [], layout: leeresLayout() };
}

/**
 * Bringt ein Dokument auf die aktuelle Version. Wirft SpeicherFehler bei neueren Versionen
 * ('neuer') und bei unbekannten oder fehlenden Versionen ('ungueltig').
 */
export function migriere(
  roh: unknown,
  optionen: { aktuell?: number; migrationen?: Record<number, Migration> } = {},
): Roh {
  const aktuell = optionen.aktuell ?? SCHEMA_VERSION;
  const migrationen = optionen.migrationen ?? MIGRATIONEN;
  if (!istObjekt(roh)) throw new SpeicherFehler('ungueltig', 'Das ist kein Plan.');
  let version = roh.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    throw new SpeicherFehler('ungueltig', 'Dem Plan fehlt die Versionsnummer (schemaVersion).');
  }
  if (version > aktuell) {
    throw new SpeicherFehler(
      'neuer',
      `Der Plan stammt aus einer neueren Version der App (Format ${version}, diese kennt bis ${aktuell}).`,
    );
  }
  let doc: Roh = roh;
  while (version < aktuell) {
    const schritt = migrationen[version];
    if (!schritt) {
      throw new SpeicherFehler('ungueltig', `Für Planformat ${version} gibt es keine Umwandlung.`);
    }
    doc = { ...schritt(doc), schemaVersion: version + 1 };
    version += 1;
  }
  return doc;
}

function text(x: unknown, was: string, max = MAX_TEXT): string {
  if (typeof x !== 'string' || x.length === 0 || x.length > max) {
    throw new SpeicherFehler('ungueltig', `${was} fehlt oder ist ungültig.`);
  }
  return x;
}

const GEFAEHRLICHE_SCHLUESSEL = new Set(['__proto__', 'constructor', 'prototype']);

/** Entfernt Steuerzeichen und Leerraum am Rand. */
export function saubererName(x: unknown): string {
  if (typeof x !== 'string') throw new SpeicherFehler('ungueltig', 'Der Planname fehlt.');
  // eslint-disable-next-line no-control-regex
  const name = x.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (name.length === 0 || name.length > MAX_NAME) {
    throw new SpeicherFehler('ungueltig', `Der Planname muss 1 bis ${MAX_NAME} Zeichen lang sein.`);
  }
  return name;
}

function liesDaten(x: unknown): PlanDaten {
  if (!istObjekt(x)) throw new SpeicherFehler('ungueltig', 'Die Plandaten fehlen.');
  const zielItem = text(x.zielItem, 'Das Zielitem');
  const rate = x.rate;
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > MAX_RATE) {
    throw new SpeicherFehler('ungueltig', 'Die Rate ist keine gültige Zahl.');
  }
  const auswahlRoh = x.rezeptAuswahl ?? {};
  if (!istObjekt(auswahlRoh)) throw new SpeicherFehler('ungueltig', 'Die Rezeptauswahl ist ungültig.');
  const eintraege = Object.entries(auswahlRoh);
  if (eintraege.length > MAX_AUSWAHL) {
    throw new SpeicherFehler('ungueltig', 'Die Rezeptauswahl ist zu groß.');
  }
  const rezeptAuswahl: Record<string, string> = {};
  for (const [item, rezept] of eintraege) {
    if (GEFAEHRLICHE_SCHLUESSEL.has(item)) continue;
    rezeptAuswahl[item] = text(rezept, 'Ein Rezept der Auswahl');
    if (item.length === 0 || item.length > MAX_TEXT) {
      throw new SpeicherFehler('ungueltig', 'Ein Item der Rezeptauswahl ist ungültig.');
    }
  }
  return {
    zielItem,
    rate,
    rezeptAuswahl,
    einkauf: liesEinkauf(x.einkauf),
    takt: liesTakt(x.takt),
    gleichmaessig: liesGleichmaessig(x.gleichmaessig),
    extern: liesExtern(x.extern),
    layout: liesLayout(x.layout),
  };
}

const MAX_PLATZIERUNGEN = 2000;
const MAX_KOORDINATE = 100_000;

/** Layout: Platzierungen mit ganzzahligen Koordinaten, eindeutigen IDs und Drehung 0 oder 90. */
function liesLayout(x: unknown): Layout {
  if (x === undefined || x === null) return leeresLayout();
  if (!istObjekt(x)) throw new SpeicherFehler('ungueltig', 'Das Layout ist ungültig.');
  const roh = x.platzierungen ?? [];
  if (!Array.isArray(roh)) throw new SpeicherFehler('ungueltig', 'Die Platzierungen des Layouts sind ungültig.');
  if (roh.length > MAX_PLATZIERUNGEN) throw new SpeicherFehler('ungueltig', 'Das Layout enthält zu viele Maschinen.');
  const ids = new Set<string>();
  const platzierungen = roh.map((p: unknown) => {
    if (!istObjekt(p)) throw new SpeicherFehler('ungueltig', 'Eine Platzierung ist ungültig.');
    const id = text(p.id, 'Die ID einer Platzierung');
    if (ids.has(id)) throw new SpeicherFehler('ungueltig', 'Eine Platzierung kommt doppelt vor.');
    ids.add(id);
    const koordinate = (v: unknown) => {
      if (typeof v !== 'number' || !Number.isInteger(v) || Math.abs(v) > MAX_KOORDINATE) {
        throw new SpeicherFehler('ungueltig', 'Eine Koordinate im Layout ist ungültig.');
      }
      return v;
    };
    if (p.drehung !== 0 && p.drehung !== 90) throw new SpeicherFehler('ungueltig', 'Eine Drehung im Layout ist ungültig.');
    const aus: Platzierung = { id, maschine: text(p.maschine, 'Die Maschine einer Platzierung'), x: koordinate(p.x), y: koordinate(p.y), drehung: p.drehung as 0 | 90 };
    if (p.ebene !== undefined) {
      if (typeof p.ebene !== 'number' || !Number.isInteger(p.ebene) || p.ebene < 0 || p.ebene >= MAX_EBENEN) {
        throw new SpeicherFehler('ungueltig', `Das Stockwerk einer Platzierung ist ungültig (erlaubt: 0 bis ${MAX_EBENEN - 1}).`);
      }
      if (p.ebene !== 0) aus.ebene = p.ebene;
    }
    return aus;
  });
  const tier = x.bandTier ?? 1;
  if (typeof tier !== 'number' || !Number.isInteger(tier) || tier < 1 || tier > 6) {
    throw new SpeicherFehler('ungueltig', 'Das Band-Tier im Layout ist ungültig.');
  }
  if (x.manuell !== undefined && typeof x.manuell !== 'boolean') {
    throw new SpeicherFehler('ungueltig', 'Die Layout-Markierung ist ungültig.');
  }
  const layout: Layout = { platzierungen, bandTier: tier, manuell: x.manuell === true };
  if (x.ebenenAnzahl !== undefined) {
    const n = x.ebenenAnzahl;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > MAX_EBENEN) {
      throw new SpeicherFehler('ungueltig', `Die Anzahl der Stockwerke ist ungültig (erlaubt: 1 bis ${MAX_EBENEN}).`);
    }
    // zu kleine Angabe großzügig auf das Nötige anheben
    const noetig = platzierungen.reduce((m, p) => Math.max(m, (p.ebene ?? 0) + 1), 1);
    const anzahl = Math.max(n, noetig);
    if (anzahl > 1) layout.ebenenAnzahl = anzahl;
  }
  return layout;
}

/** Externe Items: Liste von Item-IDs, ohne Doppelte, höchstens MAX_AUSWAHL. */
function liesExtern(x: unknown): string[] {
  if (x === undefined || x === null) return [];
  if (!Array.isArray(x)) throw new SpeicherFehler('ungueltig', 'Die Liste der extern bezogenen Items ist ungültig.');
  if (x.length > MAX_AUSWAHL) throw new SpeicherFehler('ungueltig', 'Die Liste der extern bezogenen Items ist zu lang.');
  const aus = new Set<string>();
  for (const id of x) aus.add(text(id, 'Ein extern bezogenes Item'));
  return [...aus];
}

function liesGleichmaessig(x: unknown): boolean {
  if (x === undefined || x === null) return false;
  if (typeof x !== 'boolean') throw new SpeicherFehler('ungueltig', 'Die Taktverteilung ist ungültig.');
  return x;
}

/** Takt je Item: Zahlen von 1 bis 250 (%), sonst Fehler. Der Wert 100 wird nicht gespeichert. */
function liesTakt(x: unknown): Record<string, number> {
  if (x === undefined || x === null) return {};
  if (!istObjekt(x)) throw new SpeicherFehler('ungueltig', 'Die Taktwerte sind ungültig.');
  const eintraege = Object.entries(x);
  if (eintraege.length > MAX_AUSWAHL) throw new SpeicherFehler('ungueltig', 'Die Taktwerte sind zu zahlreich.');
  const aus: Record<string, number> = {};
  for (const [item, t] of eintraege) {
    if (GEFAEHRLICHE_SCHLUESSEL.has(item)) continue;
    if (item.length === 0 || item.length > MAX_TEXT || !taktGueltig(t)) {
      throw new SpeicherFehler('ungueltig', 'Ein Taktwert liegt nicht zwischen 1 und 250 %.');
    }
    if (t !== 100) aus[item] = t;
  }
  return aus;
}

/** Stand der Einkaufsliste: nur ganze Zahlen von 0 bis MAX_ANZAHL, sonst Fehler. */
function liesEinkauf(x: unknown): Record<string, number> {
  if (x === undefined || x === null) return {};
  if (!istObjekt(x)) throw new SpeicherFehler('ungueltig', 'Der Stand der Einkaufsliste ist ungültig.');
  const eintraege = Object.entries(x);
  if (eintraege.length > MAX_EINKAUF) {
    throw new SpeicherFehler('ungueltig', 'Der Stand der Einkaufsliste ist zu groß.');
  }
  const aus: Record<string, number> = {};
  for (const [id, anzahl] of eintraege) {
    if (GEFAEHRLICHE_SCHLUESSEL.has(id)) continue;
    if (id.length === 0 || id.length > MAX_TEXT || typeof anzahl !== 'number' || !Number.isInteger(anzahl) || anzahl < 0 || anzahl > MAX_ANZAHL) {
      throw new SpeicherFehler('ungueltig', 'Ein Eintrag der Einkaufsliste ist ungültig.');
    }
    aus[id] = anzahl;
  }
  return aus;
}

/** IDs kommen in Speicherschlüssel, deshalb nur harmlose Zeichen. */
export function istGueltigeId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id);
}

function zeit(x: unknown, was: string): number {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < 0) {
    throw new SpeicherFehler('ungueltig', `${was} ist ungültig.`);
  }
  return x;
}

/** Liest einen gespeicherten Plan (strikt: Verwaltungsfelder müssen stimmen). */
export function liesPlan(roh: unknown): Plan {
  const doc = migriere(roh);
  if (!istGueltigeId(doc.id)) throw new SpeicherFehler('ungueltig', 'Die Plan-ID ist ungültig.');
  return {
    schemaVersion: SCHEMA_VERSION,
    id: doc.id,
    name: saubererName(doc.name),
    erstellt: zeit(doc.erstellt, 'Das Erstelldatum'),
    geändert: zeit(doc['geändert'], 'Das Änderungsdatum'),
    daten: liesDaten(doc.daten),
  };
}

/** Liest einen Plan aus Datei oder Link. Verwaltungsfelder (ID, Zeiten) werden nicht übernommen. */
export function liesEntwurf(roh: unknown): Entwurf {
  const doc = migriere(roh);
  return { name: saubererName(doc.name), daten: liesDaten(doc.daten) };
}
