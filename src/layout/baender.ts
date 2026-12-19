// Förderbänder: Verbindungen von Maschine zu Maschine (Port zu Port), rechtwinklig geführt.
//
// Kapazität je Band in Stück pro Minute (Wiki "Conveyor Belt", Satisfactory 1.2):
//   Mk.1 60, Mk.2 120, Mk.3 270, Mk.4 480, Mk.5 780, Mk.6 1200.
// Flüssigkeiten laufen in Rohren, die es in Version 1 des Layout-Planers nicht gibt:
// Sie werden als Linie gezeigt (in m³/min), aber ohne Kapazitätsprüfung.
import type { Ergebnis } from '../calc/typen';
import { item as itemNachId, rezept as rezeptNachId } from '../lib/daten';
import { rechteck, umschliessend } from './geometrie';
import { itemVonId, portsAllerMaschinen } from './ports';
import { erstelleRouter, etikettPunkt, type Punkt } from './routing';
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

export type { Punkt };

export interface Verbindung extends Fluss {
  /** Platzierungs-ID der liefernden Maschine, `null` bei Zufuhr von außen */
  vonId: string | null;
  /** Platzierungs-ID der abnehmenden Maschine */
  nachId: string;
  /** Rechtwinkliger Linienzug von Port zu Port */
  punkte: Punkt[];
  /** Einspeisepunkt links außerhalb des Layouts (Zufuhr von außen), sonst `null` */
  einspeisung: Punkt | null;
  /** Position des Etiketts (Mitte des längsten Abschnitts) */
  etikett: Punkt;
  /** Kapazität des gewählten Bandes, `null` bei Flüssigkeiten */
  kapazitaet: number | null;
  /** Wie viele Bänder dieses Tiers nötig wären, `null` bei Flüssigkeiten */
  baenderNoetig: number | null;
  /** true, wenn die Rate die Kapazität eines Bandes übersteigt */
  ueberlastet: boolean;
}

/** Abstand des Einspeisepunkts links vom Layout in m. */
export const EINSPEISE_ABSTAND = 8;

/** Anteile einer gleichmäßigen Verteilung von `ns` Lieferanten auf `nc` Abnehmer: [lieferant, abnehmer, Anteil]. */
export function verteile(ns: number, nc: number): [number, number, number][] {
  const aus: [number, number, number][] = [];
  const gesamt = ns * nc;
  for (let i = 0; i < ns; i++) {
    for (let j = 0; j < nc; j++) {
      const ueberlapp = Math.min((i + 1) * nc, (j + 1) * ns) - Math.max(i * nc, j * ns);
      if (ueberlapp > 0) aus.push([i, j, ueberlapp / gesamt]);
    }
  }
  return aus;
}

const nummer = (id: string) => Number(id.slice(id.lastIndexOf('#') + 1));

/** Überlastung einer Rate auf einem Band: eine Berechnung für Zeichnung und Warnliste. */
export function bewerte(rate: number, fluessig: boolean, bandTier: number) {
  const kap = kapazitaet(bandTier);
  return {
    kapazitaet: fluessig ? null : kap,
    baenderNoetig: fluessig ? null : Math.ceil(rate / kap - 1e-9),
    ueberlastet: !fluessig && rate > kap + 1e-9,
  };
}

export interface VerbindungsOptionen {
  /** Nur einfache Z-Wege statt Suche (schnell, z. B. beim Ziehen) */
  schnell?: boolean;
}

/** Suchschritte für alle Wege eines Plans zusammen; danach gibt es nur noch Z-Wege. */
const GESAMT_BUDGET = 600_000;

/**
 * Verbindungen auf Maschinenebene. Jeder Fluss zwischen zwei Item-Gruppen wird gleichmäßig
 * auf die Maschinen beider Gruppen verteilt (Summe der Raten = Flussrate). Zufuhr von außen
 * kommt von einem Einspeisepunkt links außerhalb des Layouts zum Eingangs-Port.
 */
export function verbindungen(
  ergebnis: Pick<Ergebnis, 'positionen'>,
  platzierungen: Platzierung[],
  bandTier: number,
  opt: VerbindungsOptionen = {},
): Verbindung[] {
  const ports = portsAllerMaschinen(ergebnis.positionen, platzierungen);
  const eingangsItems = (id: string) => ports.get(id)!.eingaenge;
  const gruppen = new Map<string, Platzierung[]>();
  for (const p of platzierungen) {
    const k = itemVonId(p.id);
    gruppen.set(k, [...(gruppen.get(k) ?? []), p]);
  }
  for (const g of gruppen.values()) g.sort((a, b) => nummer(a.id) - nummer(b.id));

  const u = umschliessend(platzierungen);
  const links = u ? u.x : 0;
  const einspeiseX = links - EINSPEISE_ABSTAND;
  const hindernisse = platzierungen.map(rechteck);
  // Bereich: Maschinen plus Einspeisepunkte
  const bereich = u ? { x: einspeiseX, y: u.y, b: u.b + EINSPEISE_ABSTAND, t: u.t } : { x: 0, y: 0, b: 0, t: 0 };
  const budget = { rest: opt.schnell ? 0 : GESAMT_BUDGET };
  const router = erstelleRouter(hindernisse, bereich, { budget });

  const aus: Verbindung[] = [];
  const fertig = (f: Fluss, rate: number, vonId: string | null, nachId: string, punkte: Punkt[], einspeisung: Punkt | null) => {
    aus.push({
      ...f,
      rate,
      vonId,
      nachId,
      punkte,
      einspeisung,
      etikett: etikettPunkt(punkte),
      ...bewerte(rate, f.fluessig, bandTier),
    });
  };

  for (const f of fluesse(ergebnis)) {
    const abnehmer = gruppen.get(f.nach);
    if (!abnehmer?.length) continue;
    const eingang = (m: Platzierung) => eingangsItems(m.id).find((e) => e.item === f.item);
    if (f.von === null) {
      abnehmer.forEach((m) => {
        const e = eingang(m);
        if (!e) return;
        const start = { x: einspeiseX, y: e.y };
        fertig(f, f.rate / abnehmer.length, null, m.id, router.route(start, { dx: 1, dy: 0 }, e, e.aus), start);
      });
      continue;
    }
    const lieferer = gruppen.get(f.von);
    if (!lieferer?.length) continue;
    for (const [i, j, anteil] of verteile(lieferer.length, abnehmer.length)) {
      const e = eingang(abnehmer[j]);
      if (!e) continue;
      const a = ports.get(lieferer[i].id)!.ausgang;
      fertig(f, f.rate * anteil, lieferer[i].id, abnehmer[j].id, router.route(a, a.aus, e, e.aus, `${lieferer[i].id}|${f.item}`), null);
    }
  }
  return aus;
}
