// Typen des Layout-Kerns. Alle Maße in Metern, Koordinaten auf dem 1-m-Raster.
// Ursprung links oben, x nach rechts (Richtung Endprodukt), y nach unten.

export type Drehung = 0 | 90;

/** Eine platzierte Maschine, so wie sie im Plan gespeichert wird. */
export interface Platzierung {
  /** `<item-id>#<laufende Nummer>`, z. B. "iron-plate#0" */
  id: string;
  maschine: string;
  x: number;
  y: number;
  drehung: Drehung;
  /** Stockwerk, ganze Zahl 0..MAX_EBENEN-1. Fehlt = 0 (Erdgeschoss). */
  ebene?: number;
}

/** Höchste Anzahl Stockwerke je Layout. */
export const MAX_EBENEN = 16;

/** Layout eines Plans (Teil der Plandaten). */
export interface Layout {
  platzierungen: Platzierung[];
  /** Fördergeschwindigkeit des gewählten Bandes, 1 bis 6 (Mk.1 bis Mk.6) */
  bandTier: number;
  /** true, sobald der Nutzer etwas von Hand verändert hat */
  manuell: boolean;
  /** Anzahl Stockwerke, ganze Zahl 1..MAX_EBENEN. Fehlt = 1. */
  ebenenAnzahl?: number;
}

/** Eine Maschine, die der Rechner für einen Plan verlangt (noch ohne Ort). */
export interface Instanz {
  id: string;
  item: string;
  maschine: string;
  /** Produktionsstufe: 0 = nur Rohstoffe als Eingang, Zielitem hat die höchste Stufe */
  stufe: number;
}

export interface Abmessung {
  /** Ausdehnung in x (nach Drehung) */
  b: number;
  /** Ausdehnung in y (nach Drehung) */
  t: number;
}

export function leeresLayout(): Layout {
  return { platzierungen: [], bandTier: 1, manuell: false };
}

/** Stockwerk einer Platzierung (fehlendes Feld = 0). */
export function ebeneVon(p: Pick<Platzierung, 'ebene'>): number {
  return p.ebene ?? 0;
}

/** Anzahl Stockwerke: Angabe im Layout, mindestens aber so viele, wie die Platzierungen brauchen. */
export function anzahlEbenen(layout: Layout): number {
  let hoechste = 0;
  for (const p of layout.platzierungen) hoechste = Math.max(hoechste, ebeneVon(p));
  return Math.max(layout.ebenenAnzahl ?? 1, hoechste + 1);
}
