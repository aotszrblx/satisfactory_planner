// Automatischer Layout-Vorschlag. Reine Funktionen, deterministisch.
//
// Produktionsstufen werden zu Spalten von links (Stufe 0, bekommt nur Rohstoffe) nach rechts
// (Endprodukt). Maschinen einer Stufe stehen untereinander, ab der Maximalhöhe beginnt eine
// weitere Spalte rechts davon. Zwischen den Spalten liegt eine Gasse (mindestens 8 m) für
// Förderbänder. Alle Spaltenanfänge und Zeilen liegen auf dem 8-m-Raster.
import type { Ergebnis, Knoten } from '../calc/typen';
import { abmessung } from './masse';
import { fluesse } from './baender';
import { auf8, rechteck } from './geometrie';
import type { Instanz, Platzierung } from './typen';

export const GASSE = 8; // m zwischen den Spalten (Vielfaches von 8), für Förderbänder
export const ABSTAND = 0; // zusätzlicher Abstand in einer Spalte: jede Maschine belegt ganze 8-m-Zellen
export const STANDARD_MAX_HOEHE = 64;

/** Stufe je Item: Blätter zählen nicht, ein Item mit nur Blättern als Eingang hat Stufe 0. */
function stufen(baum: Knoten): Map<string, number> {
  const ergebnis = new Map<string, number>();
  const rechne = (k: Knoten): number => {
    if (k.blatt) return -1;
    const bekannt = ergebnis.get(k.item);
    if (bekannt !== undefined) return bekannt;
    const s = 1 + Math.max(-1, ...k.kinder.map(rechne));
    ergebnis.set(k.item, s);
    return s;
  };
  rechne(baum);
  return ergebnis;
}

/** Alle Maschinen eines Rechenergebnisses als Instanzen, sortiert nach Stufe, Item-ID, laufender Nummer. */
export function instanzen(ergebnis: Pick<Ergebnis, 'baum' | 'positionen'>): Instanz[] {
  const stufe = stufen(ergebnis.baum);
  const liste: Instanz[] = [];
  for (const p of ergebnis.positionen) {
    for (let i = 0; i < p.maschinenAufgerundet; i++) {
      liste.push({ id: `${p.item}#${i}`, item: p.item, maschine: p.maschine, stufe: stufe.get(p.item) ?? 0 });
    }
  }
  return liste.sort(
    (a, b) => a.stufe - b.stufe || (a.item < b.item ? -1 : a.item > b.item ? 1 : 0) || nummer(a.id) - nummer(b.id),
  );
}

const nummer = (id: string) => Number(id.slice(id.lastIndexOf('#') + 1));

export interface Optionen {
  maxHoehe?: number;
}

/**
 * Ordnet Instanzen in Spalten an, beginnend bei `startX` (aufgerundet auf ein Vielfaches von 8).
 * Spaltenanfänge und Zeilen liegen auf dem 8-m-Raster: Eine Maschine belegt für den Abstand
 * ganze 8-m-Zellen, ihre echte Fläche bleibt wie in den Maßen. Die Instanzen müssen nach Stufe
 * vorsortiert sein. Mit `zulieferer` (Item -> Items, die es beliefern) wird die Reihenfolge
 * innerhalb einer Stufe nach der mittleren Höhe der Zulieferer sortiert (weniger Kreuzungen).
 */
export function ordneSpalten(liste: Instanz[], startX: number, opt: Optionen = {}, zulieferer?: Map<string, string[]>): Platzierung[] {
  const maxH = Math.max(opt.maxHoehe ?? STANDARD_MAX_HOEHE, 1);
  const aus: Platzierung[] = [];
  let spalteX = auf8(startX);
  const summe = new Map<string, { s: number; n: number }>();

  // nach Stufen gruppieren (Reihenfolge der Eingabe bleibt)
  const stufen: Instanz[][] = [];
  for (const inst of liste) {
    const l = stufen[stufen.length - 1];
    if (l && l[0].stufe === inst.stufe) l.push(inst);
    else stufen.push([inst]);
  }

  for (const gruppe of stufen) {
    let reihe = gruppe;
    if (zulieferer) {
      const schluessel = (inst: Instanz): number => {
        const z = (zulieferer.get(inst.item) ?? []).map((i) => summe.get(i)).filter((x) => x !== undefined);
        if (z.length === 0) return Infinity;
        return z.reduce((a, x) => a + x!.s, 0) / z.reduce((a, x) => a + x!.n, 0);
      };
      // stabil: gleiche Schlüssel (z. B. dieselbe Item-Gruppe) behalten ihre Reihenfolge
      const mitSchluessel = gruppe.map((inst, i) => ({ inst, i, k: schluessel(inst) }));
      mitSchluessel.sort((a, b) => (a.k === b.k ? a.i - b.i : a.k === Infinity ? 1 : b.k === Infinity ? -1 : a.k - b.k));
      reihe = mitSchluessel.map((x) => x.inst);
    }
    let y = 0;
    let spaltenBreite = 0;
    for (const inst of reihe) {
      const a = abmessung(inst.maschine, 0);
      if (y > 0 && y + a.t > maxH) {
        spalteX += auf8(spaltenBreite) + GASSE;
        y = 0;
        spaltenBreite = 0;
      }
      aus.push({ id: inst.id, maschine: inst.maschine, x: spalteX, y, drehung: 0 });
      const z = summe.get(inst.item) ?? { s: 0, n: 0 };
      z.s += y + a.t / 2;
      z.n += 1;
      summe.set(inst.item, z);
      y += auf8(a.t + ABSTAND);
      spaltenBreite = Math.max(spaltenBreite, a.b);
    }
    if (spaltenBreite > 0) spalteX += auf8(spaltenBreite) + GASSE;
  }
  return aus;
}

/** Item -> Items, die es direkt beliefern (nur hergestellte Items). */
function zuliefererVon(ergebnis: Pick<Ergebnis, 'positionen'>): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const f of fluesse(ergebnis)) {
    if (f.von === null) continue;
    m.set(f.nach, [...new Set([...(m.get(f.nach) ?? []), f.von])]);
  }
  return m;
}

/** Vollständiger Vorschlag für ein Rechenergebnis. */
export function schlageVor(ergebnis: Pick<Ergebnis, 'baum' | 'positionen'>, opt: Optionen = {}): Platzierung[] {
  return ordneSpalten(instanzen(ergebnis), 0, opt, zuliefererVon(ergebnis));
}

/** Rechtsste Kante aller Platzierungen. */
export function rechteKante(platzierungen: Platzierung[]): number {
  return platzierungen.reduce((m, p) => Math.max(m, rechteck(p).x + rechteck(p).b), 0);
}
