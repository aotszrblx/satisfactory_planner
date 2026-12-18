// Einkaufsliste aus einem Rechenergebnis: Maschinen und (wenn bekannt) ihr Baumaterial.
// Reine Funktion, kein DOM, kein Zustand.
//
// Eintrags-IDs sind stabil und stehen im gespeicherten Plan (Stand der Einkaufsliste):
//   maschine:<maschinen-id>   z.B. "maschine:smelter"
//   material:<item-id>        z.B. "material:iron-plate"
import { item as itemNachId, maschine as maschineNachId, maschinen } from '../lib/daten';
import type { Zutat } from '../lib/typen';
import type { Ergebnis } from './typen';

export type Kategorie = 'maschinen' | 'materialien';

export interface Eintrag {
  id: string;
  kategorie: Kategorie;
  name: string;
  /** Sollmenge (ganze Zahl) */
  soll: number;
}

/** Baukosten je Maschinen-ID. */
export type Baukosten = Record<string, Zutat[]>;

/** Baukosten aus den Spieldaten. Leer, solange src/data/maschinen.json keine enthält. */
export function baukostenAusDaten(): Baukosten {
  const k: Baukosten = {};
  for (const m of maschinen) if (m.baukosten?.length) k[m.id] = m.baukosten;
  return k;
}

/** true, wenn die Daten Baukosten enthalten (sonst zeigt die Liste nur Maschinen). */
export function hatBaukosten(baukosten: Baukosten = baukostenAusDaten()): boolean {
  return Object.keys(baukosten).length > 0;
}

/** Item-ID der Power-Shards in den Spieldaten */
export const SHARD_ITEM = 'power-shard';

const KATEGORIE_REIHE: Record<Kategorie, number> = { maschinen: 0, materialien: 1 };

/**
 * Maschinen (aufgerundet je Position, wie in den Summen des Rechners) und Baumaterial
 * aller Maschinen, gleiche Items zusammengefasst. Sortiert nach Kategorie, dann Name.
 */
export function berechneEinkauf(
  ergebnis: Pick<Ergebnis, 'maschinen'> & Partial<Pick<Ergebnis, 'shards'>>,
  baukosten: Baukosten = baukostenAusDaten(),
): Eintrag[] {
  const liste: Eintrag[] = [];
  const material = new Map<string, number>();

  for (const m of ergebnis.maschinen) {
    if (m.anzahl <= 0) continue;
    liste.push({
      id: `maschine:${m.maschine}`,
      kategorie: 'maschinen',
      name: maschineNachId(m.maschine)?.name ?? m.maschine,
      soll: m.anzahl,
    });
    // hasOwn: Die Maschine „constructor“ darf nicht auf Object.prototype.constructor treffen
    for (const z of (Object.hasOwn(baukosten, m.maschine) ? baukosten[m.maschine] : [])) {
      material.set(z.item, (material.get(z.item) ?? 0) + z.menge * m.anzahl);
    }
  }
  // Power-Shards für übertaktete Maschinen (siehe takt.ts)
  if ((ergebnis.shards ?? 0) > 0) {
    material.set(SHARD_ITEM, (material.get(SHARD_ITEM) ?? 0) + ergebnis.shards!);
  }
  for (const [item, menge] of material) {
    liste.push({
      id: `material:${item}`,
      kategorie: 'materialien',
      name: itemNachId(item)?.name ?? item,
      soll: menge,
    });
  }
  return liste.sort(
    (a, b) => KATEGORIE_REIHE[a.kategorie] - KATEGORIE_REIHE[b.kategorie] || a.name.localeCompare(b.name, 'de'),
  );
}

/**
 * Wirksamer Stand: je Eintrag der gespeicherte Wert, begrenzt auf 0 bis Soll.
 * Einträge, die es im Plan nicht mehr gibt, kommen nicht vor. Ungültige Werte zählen als 0.
 * Der gespeicherte Stand wird dabei nicht verändert.
 */
export function wirksamerStand(
  eintraege: Eintrag[],
  stand: Record<string, number> = {},
): Record<string, number> {
  const aus: Record<string, number> = {};
  for (const e of eintraege) {
    const wert = Object.hasOwn(stand, e.id) ? stand[e.id] : 0;
    aus[e.id] = Number.isFinite(wert) ? Math.min(Math.max(Math.floor(wert), 0), e.soll) : 0;
  }
  return aus;
}

/** Fortschritt über alle Einträge: Summe der erledigten Stücke zu Summe des Solls. */
export function fortschritt(
  eintraege: Eintrag[],
  stand: Record<string, number> = {},
): { erledigt: number; soll: number; anteil: number } {
  const w = wirksamerStand(eintraege, stand);
  const soll = eintraege.reduce((s, e) => s + e.soll, 0);
  const erledigt = eintraege.reduce((s, e) => s + w[e.id], 0);
  return { erledigt, soll, anteil: soll === 0 ? 0 : erledigt / soll };
}

/** Wie wirksamerStand, aber ohne Nullen: so wird der Stand gespeichert. */
export function bereinigterStand(
  eintraege: Eintrag[],
  stand: Record<string, number> = {},
): Record<string, number> {
  const w = wirksamerStand(eintraege, stand);
  return Object.fromEntries(Object.entries(w).filter(([, n]) => n > 0));
}
