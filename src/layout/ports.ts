// Ein- und Ausgänge (Ports) der Maschinen. Nichts davon wird gespeichert:
// Position und Anzahl ergeben sich aus Platzierung, Drehung und Rezept.
//
// Drehung 0:  Eingänge links (gleichmäßig verteilt), Ausgang mittig rechts.
// Drehung 90: Eingänge oben (gleichmäßig verteilt), Ausgang mittig unten.
// Alle Positionen liegen auf ganzen Metern, direkt auf der Kante der Maschine.
import type { Position } from '../calc/typen';
import { rezept as rezeptNachId } from '../lib/daten';
import { rechteck, type Rechteck } from './geometrie';
import type { Platzierung } from './typen';

export interface Port {
  x: number;
  y: number;
  /** Richtung, in die ein Band den Port verlässt (aus der Maschine heraus), je ein Schritt */
  aus: { dx: number; dy: number };
  /** Item, das hier ein- bzw. ausgeht */
  item: string;
}

export interface MaschinenPorts {
  eingaenge: Port[];
  ausgang: Port;
}

/** Item-ID aus einer Platzierungs-ID (`iron-plate#0` -> `iron-plate`). */
export function itemVonId(id: string): string {
  return id.slice(0, id.lastIndexOf('#'));
}

/** Ports einer Maschine. `eingangsItems` sind die Eingangs-Items des Rezepts in Rezeptreihenfolge. */
export function maschinenPorts(p: Platzierung, eingangsItems: string[]): MaschinenPorts {
  const r: Rechteck = rechteck(p);
  const n = eingangsItems.length;
  const item = itemVonId(p.id);
  if (p.drehung === 90) {
    return {
      eingaenge: eingangsItems.map((it, i) => ({ x: r.x + Math.round((r.b * (i + 1)) / (n + 1)), y: r.y, aus: { dx: 0, dy: -1 }, item: it })),
      ausgang: { x: r.x + Math.round(r.b / 2), y: r.y + r.t, aus: { dx: 0, dy: 1 }, item },
    };
  }
  return {
    eingaenge: eingangsItems.map((it, i) => ({ x: r.x, y: r.y + Math.round((r.t * (i + 1)) / (n + 1)), aus: { dx: -1, dy: 0 }, item: it })),
    ausgang: { x: r.x + r.b, y: r.y + Math.round(r.t / 2), aus: { dx: 1, dy: 0 }, item },
  };
}

/** Eingangs-Items je hergestelltem Item (aus den Positionen des Rechners). */
export function eingangsItemsJeItem(positionen: Pick<Position, 'item' | 'rezept'>[]): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const q of positionen) m.set(q.item, rezeptNachId(q.rezept)?.eingang.map((z) => z.item) ?? []);
  return m;
}

/** Ports aller Platzierungen eines Plans, nach Platzierungs-ID. */
export function portsAllerMaschinen(positionen: Pick<Position, 'item' | 'rezept'>[], platzierungen: Platzierung[]): Map<string, MaschinenPorts> {
  const eingang = eingangsItemsJeItem(positionen);
  return new Map(platzierungen.map((p) => [p.id, maschinenPorts(p, eingang.get(itemVonId(p.id)) ?? [])]));
}
