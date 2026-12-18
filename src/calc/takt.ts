// Takt (Übertaktung) und Power-Shards. Reine Funktionen.
//
// Regeln (Satisfactory 1.2, Wiki "Clock speed", geprüft am 2026-12-18):
//  - Takt 1 bis 250 %, im Spiel mit bis zu 4 Nachkommastellen.
//  - Über 100 % braucht jede Maschine Power-Shards: bis 150 % einen, bis 200 % zwei, bis 250 % drei
//    (jeder Shard erhöht die Obergrenze um 50 %). Unter 100 % und bei 100 % keinen.
//  - Strom = Grundverbrauch × (Takt / 100)^1,321928 (Produktionsmaschinen und Förderer;
//    nur Kraftwerke skalieren linear, die sind hier ohne Verbrauch).
//    Wiki-Tabelle zur Kontrolle: 50 % -> 40 %, 150 % -> 170,91 %, 200 % -> 250 %, 250 % -> 335,77 %.
//  - Die Ausbeute einer Maschine wächst linear mit dem Takt (200 % = doppelt so schnell).
import { glatt, stromBeiTakt } from './strom';

export const TAKT_MIN = 1;
export const TAKT_MAX = 250;

/** Maschinen, die laut Spiel keinen einstellbaren Takt haben (Daten kennen das noch nicht). */
export const NICHT_UEBERTAKTBAR = new Set(['space-elevator']);

export function taktGueltig(t: unknown): t is number {
  return typeof t === 'number' && Number.isFinite(t) && t >= TAKT_MIN && t <= TAKT_MAX;
}

/** Power-Shards je Maschine für einen Takt in Prozent (0 bis 3). */
export function shardsFuerTakt(takt: number): number {
  if (takt <= 100) return 0;
  // 1e-9: Rechenrauschen wie 150,00000000000003 zählt noch als 150
  return Math.min(3, Math.max(0, Math.ceil((takt - 100) / 50 - 1e-9)));
}

/**
 * Kleinster Takt, bei dem `anzahl` Maschinen den Bedarf noch decken (alle gleich getaktet).
 * `proMaschine` ist die Ausbeute einer Maschine bei 100 % (Stück pro Minute).
 * Nicht kleiner als 1 % (Spielgrenze).
 */
export function kleinsterTakt(rate: number, proMaschine: number, anzahl: number): number {
  if (anzahl <= 0) return 100;
  return Math.max(TAKT_MIN, (rate / (anzahl * proMaschine)) * 100);
}

export interface MaschinenEingabe {
  /** Benötigte Rate des Items pro Minute */
  rate: number;
  /** Ausbeute einer Maschine bei 100 % (Stück pro Minute) */
  proMaschine: number;
  /** Stromverbrauch einer Maschine bei 100 % in MW */
  grundMW: number;
  /** Gewählter Takt in %, gilt für alle Maschinen dieses Items */
  takt: number;
  /** false: ganze Maschinen mit dem Takt, die letzte mit dem Rest. true: alle gleich */
  gleichmaessig: boolean;
  uebertaktbar: boolean;
}

export interface MaschinenErgebnis {
  /** Takt der vollen Maschinen in % (bei nicht übertaktbaren immer 100) */
  takt: number;
  /** Takt der letzten Maschine in % (gleich `takt`, wenn alle gleich laufen) */
  taktLetzte: number;
  /** Maschinen, gerechnet in Maschinen mit dem gewählten Takt (Bruch) */
  anzahlExakt: number;
  anzahl: number;
  stromMW: number;
  shards: number;
}

const aufrunden = (n: number) => Math.ceil(glatt(n));

/**
 * Maschinen, Strom und Shards für ein Item.
 *  n = Bedarf / (Ausbeute × Takt/100) Maschinen mit dem gewählten Takt T.
 *  Standard:      floor(n) Maschinen mit T, die letzte mit T × (n - floor(n)).
 *  Gleichmäßig:   ceil(n) Maschinen, alle mit T × n / ceil(n).
 * Bei T = 100 und Standardverteilung ergibt das genau die Werte ohne Übertaktung.
 * Unter 1 % lässt sich im Spiel nichts einstellen; der Strom ist dort ohnehin winzig.
 */
export function planeMaschinen(e: MaschinenEingabe): MaschinenErgebnis {
  const t = e.uebertaktbar ? e.takt : 100;
  const n = glatt(e.rate / ((e.proMaschine * t) / 100));
  const anzahl = aufrunden(n);

  if (e.gleichmaessig) {
    const te = (t * n) / anzahl;
    return {
      takt: te,
      taktLetzte: te,
      anzahlExakt: n,
      anzahl,
      stromMW: anzahl * stromBeiTakt(e.grundMW, te),
      shards: anzahl * shardsFuerTakt(te),
    };
  }

  const voll = Math.floor(n);
  const rest = n - voll;
  if (rest === 0) {
    return {
      takt: t,
      taktLetzte: t,
      anzahlExakt: n,
      anzahl,
      stromMW: voll * stromBeiTakt(e.grundMW, t),
      shards: voll * shardsFuerTakt(t),
    };
  }
  const tl = t * rest;
  return {
    takt: t,
    taktLetzte: tl,
    anzahlExakt: n,
    anzahl,
    stromMW: voll * stromBeiTakt(e.grundMW, t) + stromBeiTakt(e.grundMW, tl),
    shards: voll * shardsFuerTakt(t) + shardsFuerTakt(tl),
  };
}
