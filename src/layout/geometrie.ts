import { abmessung } from './masse';
import { ebeneVon, type Platzierung } from './typen';

export interface Rechteck {
  x: number;
  y: number;
  b: number;
  t: number;
}

export function rechteck(p: Platzierung): Rechteck {
  const a = abmessung(p.maschine, p.drehung);
  return { x: p.x, y: p.y, b: a.b, t: a.t };
}

/** Zwei Rechtecke überlappen, wenn sie eine Fläche gemeinsam haben (bloßes Berühren zählt nicht). */
export function ueberlappen(a: Rechteck, b: Rechteck): boolean {
  return a.x < b.x + b.b && b.x < a.x + a.b && a.y < b.y + b.t && b.y < a.y + a.t;
}

/** IDs aller Platzierungen, die mit mindestens einer anderen auf derselben Ebene überlappen. */
export function ueberlappungen(platzierungen: Platzierung[]): Set<string> {
  const jeEbene = new Map<number, Platzierung[]>();
  for (const p of platzierungen) {
    const e = ebeneVon(p);
    const liste = jeEbene.get(e);
    if (liste) liste.push(p);
    else jeEbene.set(e, [p]);
  }
  const treffer = new Set<string>();
  for (const gruppe of jeEbene.values()) {
    for (const id of ueberlappungenEbene(gruppe)) treffer.add(id);
  }
  return treffer;
}

function ueberlappungenEbene(platzierungen: Platzierung[]): Set<string> {
  const r = platzierungen.map((p) => ({ id: p.id, r: rechteck(p) }));
  // nach x sortieren, dann nur Nachbarn im x-Bereich prüfen
  const sortiert = [...r].sort((a, b) => a.r.x - b.r.x);
  const treffer = new Set<string>();
  for (let i = 0; i < sortiert.length; i++) {
    for (let j = i + 1; j < sortiert.length; j++) {
      if (sortiert[j].r.x >= sortiert[i].r.x + sortiert[i].r.b) break;
      if (ueberlappen(sortiert[i].r, sortiert[j].r)) {
        treffer.add(sortiert[i].id);
        treffer.add(sortiert[j].id);
      }
    }
  }
  return treffer;
}

/** Umschließendes Rechteck, `null` ohne Platzierungen. Mit `ebene` nur diese Ebene, sonst alle. */
export function umschliessend(platzierungen: Platzierung[], ebene?: number): Rechteck | null {
  if (ebene !== undefined) platzierungen = platzierungen.filter((p) => ebeneVon(p) === ebene);
  if (platzierungen.length === 0) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of platzierungen) {
    const r = rechteck(p);
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.b);
    y1 = Math.max(y1, r.y + r.t);
  }
  return { x: x0, y: y0, b: x1 - x0, t: y1 - y0 };
}

/** Kantenlänge einer Foundation in Metern. */
export const FOUNDATION = 8;

export interface Flaeche {
  /** Umschließendes Rechteck in m */
  breite: number;
  hoehe: number;
  /** Fläche des umschließenden Rechtecks in m² */
  gesamt: number;
  /** Summe der Maschinengrundflächen in m² */
  maschinen: number;
  /** Foundations (8 m × 8 m), die das umschließende Rechteck auf dem 8-m-Raster abdecken */
  foundations: number;
  foundationsX: number;
  foundationsY: number;
}

/**
 * Gesamtfläche und Foundations. Mit `ebene`: nur dieses Stockwerk. Das umschließende Rechteck
 * wird in Breite und Höhe auf ganze 8-m-Schritte aufgerundet. Gassen für Förderbänder sind
 * mit eingerechnet.
 * Ohne `ebene`: Gesamt über alle Stockwerke. Jedes Stockwerk braucht eigene Foundations, daher
 * werden Foundations, Fläche und Maschinenfläche summiert; breite/hoehe sind das Maximum.
 */
export function flaeche(platzierungen: Platzierung[], ebene?: number): Flaeche {
  if (ebene !== undefined) return flaecheEbene(platzierungen.filter((p) => ebeneVon(p) === ebene));
  const summe = flaecheEbene([]);
  for (const f of flaecheJeEbene(platzierungen)) {
    summe.breite = Math.max(summe.breite, f.breite);
    summe.hoehe = Math.max(summe.hoehe, f.hoehe);
    summe.gesamt += f.gesamt;
    summe.maschinen += f.maschinen;
    summe.foundations += f.foundations;
    summe.foundationsX += f.foundationsX;
    summe.foundationsY += f.foundationsY;
  }
  return summe;
}

/** Fläche je belegtem Stockwerk, aufsteigend nach Ebene sortiert. */
export function flaecheJeEbene(platzierungen: Platzierung[]): (Flaeche & { ebene: number })[] {
  const ebenen = [...new Set(platzierungen.map(ebeneVon))].sort((a, b) => a - b);
  return ebenen.map((e) => ({ ebene: e, ...flaecheEbene(platzierungen.filter((p) => ebeneVon(p) === e)) }));
}

function flaecheEbene(platzierungen: Platzierung[]): Flaeche {
  const u = umschliessend(platzierungen);
  if (!u) return { breite: 0, hoehe: 0, gesamt: 0, maschinen: 0, foundations: 0, foundationsX: 0, foundationsY: 0 };
  const fx = Math.ceil(u.b / FOUNDATION);
  const fy = Math.ceil(u.t / FOUNDATION);
  return {
    breite: u.b,
    hoehe: u.t,
    gesamt: u.b * u.t,
    maschinen: platzierungen.reduce((s, p) => {
      const r = rechteck(p);
      return s + r.b * r.t;
    }, 0),
    foundations: fx * fy,
    foundationsX: fx,
    foundationsY: fy,
  };
}

/** Rundet auf das nächste Vielfache von 8 m auf (Raster des Auto-Layouts). */
export function auf8(n: number): number {
  return Math.ceil(n / FOUNDATION - 1e-9) * FOUNDATION + 0; // + 0 vermeidet -0
}

/**
 * Alle 8-m-Platten, die von mindestens einer Maschine überdeckt werden.
 * Schlüssel 'px,py' mit Plattenindex (Weltkoordinate / 8, abgerundet). Bloßes Berühren der Kante zählt nicht.
 */
export function belegtePlatten(platzierungen: Platzierung[]): Set<string> {
  const menge = new Set<string>();
  for (const p of platzierungen) {
    const r = rechteck(p);
    if (r.b <= 0 || r.t <= 0) continue;
    const x0 = Math.floor(r.x / FOUNDATION), x1 = Math.ceil((r.x + r.b) / FOUNDATION) - 1;
    const y0 = Math.floor(r.y / FOUNDATION), y1 = Math.ceil((r.y + r.t) / FOUNDATION) - 1;
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) menge.add(`${x},${y}`);
  }
  return menge;
}
