// Automatischer Layout-Vorschlag. Reine Funktionen, deterministisch.
//
// Produktionsstufen werden zu Spalten von links (Stufe 0, bekommt nur Rohstoffe) nach rechts
// (Endprodukt). Maschinen einer Stufe stehen untereinander, ab der Maximalhöhe beginnt eine
// weitere Spalte rechts davon. Zwischen den Spalten liegt eine Gasse für Förderbänder.
import type { Ergebnis, Knoten } from '../calc/typen';
import { abmessung } from './masse';
import { rechteck } from './geometrie';
import type { Instanz, Platzierung } from './typen';

export const GASSE = 4; // m zwischen den Spalten, für Förderbänder
export const ABSTAND = 2; // m zwischen Maschinen in einer Spalte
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
 * Ordnet Instanzen in Spalten an, beginnend bei `startX`.
 * Gibt die Platzierungen zurück. Die Instanzen müssen nach Stufe vorsortiert sein.
 */
export function ordneSpalten(liste: Instanz[], startX: number, opt: Optionen = {}): Platzierung[] {
  const maxH = Math.max(opt.maxHoehe ?? STANDARD_MAX_HOEHE, 1);
  const aus: Platzierung[] = [];
  let spalteX = startX;
  let y = 0;
  let spaltenBreite = 0;
  let stufe: number | null = null;

  for (const inst of liste) {
    const a = abmessung(inst.maschine, 0);
    const neueStufe = stufe !== null && inst.stufe !== stufe;
    const umbruch = y > 0 && y + a.t > maxH;
    if (neueStufe || umbruch) {
      if (spaltenBreite > 0) spalteX += spaltenBreite + GASSE;
      y = 0;
      spaltenBreite = 0;
    }
    stufe = inst.stufe;
    aus.push({ id: inst.id, maschine: inst.maschine, x: spalteX, y, drehung: 0 });
    y += a.t + ABSTAND;
    spaltenBreite = Math.max(spaltenBreite, a.b);
  }
  return aus;
}

/** Vollständiger Vorschlag für ein Rechenergebnis. */
export function schlageVor(ergebnis: Pick<Ergebnis, 'baum' | 'positionen'>, opt: Optionen = {}): Platzierung[] {
  return ordneSpalten(instanzen(ergebnis), 0, opt);
}

/** Rechtsste Kante aller Platzierungen. */
export function rechteKante(platzierungen: Platzierung[]): number {
  return platzierungen.reduce((m, p) => Math.max(m, rechteck(p).x + rechteck(p).b), 0);
}
