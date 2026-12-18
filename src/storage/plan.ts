// Format der Pläne, Migration und Validierung. Kein DOM, kein localStorage.
//
// Plan (gespeichert):
//   { schemaVersion, id, name, erstellt, geändert, daten: { zielItem, rate, rezeptAuswahl } }
// Zeiten sind Millisekunden seit 1970. Spätere Aufgaben erweitern `daten` um weitere Felder
// (jeweils mit eigener schemaVersion und Migration).
//
// Alles, was von außen kommt (Speicher, Datei, Link), geht durch migriere() und dann durch
// liesPlan() oder liesEntwurf(). Dabei werden nur bekannte Felder übernommen.
import { SpeicherFehler } from './fehler';

export const SCHEMA_VERSION = 1;
/** Größenlimit für Dateien und Links (Bytes bzw. Zeichen) */
export const MAX_GROESSE = 1_000_000;
const MAX_NAME = 100;
const MAX_TEXT = 100;
const MAX_AUSWAHL = 500;
const MAX_RATE = 1e9;

export interface PlanDaten {
  zielItem: string;
  rate: number;
  /** Item-ID -> Rezept-ID, siehe src/calc/typen.ts */
  rezeptAuswahl: Record<string, string>;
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

/** Migrationen von Version n auf n+1. Noch leer, weil es erst Version 1 gibt. */
export const MIGRATIONEN: Record<number, Migration> = {};

export function istObjekt(x: unknown): x is Roh {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

export function neueStandardDaten(): PlanDaten {
  return { zielItem: 'iron-plate', rate: 60, rezeptAuswahl: {} };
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
  return { zielItem, rate, rezeptAuswahl };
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
