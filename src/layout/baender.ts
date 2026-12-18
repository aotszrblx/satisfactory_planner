// Förderbänder grob: Verbindungslinien zwischen liefernder und abnehmender Stufe, ohne Routing.
//
// Kapazität je Band in Stück pro Minute (Wiki "Conveyor Belt", Satisfactory 1.2):
//   Mk.1 60, Mk.2 120, Mk.3 270, Mk.4 480, Mk.5 780, Mk.6 1200.
// Flüssigkeiten laufen in Rohren, die es in Version 1 des Layout-Planers nicht gibt:
// Sie werden als Linie gezeigt (in m³/min), aber ohne Kapazitätsprüfung.
import type { Ergebnis } from '../calc/typen';
import { item as itemNachId, rezept as rezeptNachId } from '../lib/daten';
import { rechteck } from './geometrie';
import type { Platzierung } from './typen';

export const BAND_KAPAZITAET = [60, 120, 270, 480, 780, 1200] as const;
export const BAND_TIERS = [1, 2, 3, 4, 5, 6];

export function kapazitaet(tier: number): number {
  return BAND_KAPAZITAET[Math.min(Math.max(Math.round(tier), 1), 6) - 1];
}

/** Ein Materialfluss zwischen zwei Item-Gruppen. `von` ist null bei Zufuhr von außen (Rohstoff, extern). */
export interface Fluss {
  /** Item-ID der liefernden Maschinengruppe, `null` bei Zufuhr von außen */
  von: string | null;
  /** Item-ID der abnehmenden Maschinengruppe */
  nach: string;
  /** transportiertes Item */
  item: string;
  /** Stück (bzw. m³) pro Minute */
  rate: number;
  fluessig: boolean;
}

/** Alle Flüsse eines Plans: je Eingang jeder hergestellten Position ein Fluss. */
export function fluesse(ergebnis: Pick<Ergebnis, 'positionen'>): Fluss[] {
  const hergestellt = new Set(ergebnis.positionen.map((p) => p.item));
  const aus: Fluss[] = [];
  for (const p of ergebnis.positionen) {
    const r = rezeptNachId(p.rezept);
    if (!r) continue;
    const ausMenge = r.ausgang.find((z) => z.item === p.item)!.menge;
    const durchlaeufe = p.rate / ausMenge;
    for (const z of r.eingang) {
      aus.push({
        von: hergestellt.has(z.item) ? z.item : null,
        nach: p.item,
        item: z.item,
        rate: durchlaeufe * z.menge,
        fluessig: itemNachId(z.item)?.fluessig === true,
      });
    }
  }
  return aus.sort((a, b) => (a.nach + a.item < b.nach + b.item ? -1 : 1));
}

export interface Punkt {
  x: number;
  y: number;
}

export interface Verbindung extends Fluss {
  /** Rechtwinkliger Linienzug */
  punkte: Punkt[];
  /** Kapazität des gewählten Bandes, `null` bei Flüssigkeiten */
  kapazitaet: number | null;
  /** Wie viele Bänder dieses Tiers nötig wären, `null` bei Flüssigkeiten */
  baenderNoetig: number | null;
  /** true, wenn die Rate die Kapazität eines Bandes übersteigt */
  ueberlastet: boolean;
}

/** Rechteck um alle Maschinen eines Items. */
function gruppenRechteck(platzierungen: Platzierung[], item: string) {
  const r = platzierungen.filter((p) => p.id.slice(0, p.id.lastIndexOf('#')) === item).map(rechteck);
  if (r.length === 0) return null;
  const x0 = Math.min(...r.map((q) => q.x));
  const y0 = Math.min(...r.map((q) => q.y));
  const x1 = Math.max(...r.map((q) => q.x + q.b));
  const y1 = Math.max(...r.map((q) => q.y + q.t));
  return { x0, y0, x1, y1 };
}

/**
 * Verbindungen mit Linien und Kapazitätsprüfung. Linie: vom rechten Rand der liefernden Gruppe
 * (Mitte) waagrecht, senkrecht, waagrecht zum linken Rand der abnehmenden Gruppe (Mitte).
 * Zufuhr von außen kommt von links vom Rand des Layouts.
 */
export function verbindungen(
  ergebnis: Pick<Ergebnis, 'positionen'>,
  platzierungen: Platzierung[],
  bandTier: number,
): Verbindung[] {
  const links = platzierungen.length ? Math.min(...platzierungen.map((p) => rechteck(p).x)) : 0;
  const kap = kapazitaet(bandTier);
  const aus: Verbindung[] = [];
  for (const f of fluesse(ergebnis)) {
    const ziel = gruppenRechteck(platzierungen, f.nach);
    if (!ziel) continue;
    const zy = (ziel.y0 + ziel.y1) / 2;
    let punkte: Punkt[];
    if (f.von === null) {
      const sx = links - 6;
      punkte = [{ x: sx, y: zy }, { x: ziel.x0, y: zy }];
    } else {
      const quelle = gruppenRechteck(platzierungen, f.von);
      if (!quelle) continue;
      const sy = (quelle.y0 + quelle.y1) / 2;
      const mx = (quelle.x1 + ziel.x0) / 2;
      punkte = [{ x: quelle.x1, y: sy }, { x: mx, y: sy }, { x: mx, y: zy }, { x: ziel.x0, y: zy }];
    }
    aus.push({
      ...f,
      punkte,
      kapazitaet: f.fluessig ? null : kap,
      baenderNoetig: f.fluessig ? null : Math.ceil(f.rate / kap - 1e-9),
      ueberlastet: !f.fluessig && f.rate > kap + 1e-9,
    });
  }
  return aus;
}
