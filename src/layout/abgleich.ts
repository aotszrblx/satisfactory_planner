// Abgleich eines gespeicherten Layouts mit dem aktuellen Plan.
// Passende Platzierungen bleiben, neue Maschinen kommen rechts am Rand dazu,
// verschwundene fallen weg.
import { rechteKante, GASSE, instanzen, ordneSpalten, schlageVor, type Optionen } from './vorschlag';
import type { Ergebnis } from '../calc/typen';
import { ebeneVon, type Layout, type Platzierung } from './typen';

type Eingabe = Pick<Ergebnis, 'baum' | 'positionen'>;

/**
 * Layout für den aktuellen Plan.
 *  - Ohne manuelle Änderung: frischer Vorschlag (bleibt immer sauber, auch wenn der Plan sich ändert).
 *  - Mit manuellen Änderungen: gespeicherte Platzierungen mit gleicher ID und gleichem Maschinentyp
 *    bleiben, neue Maschinen werden rechts vom bisherigen Layout angefügt.
 */
export function gleicheAb(ergebnis: Eingabe, layout: Layout, opt: Optionen = {}): Layout {
  if (!layout.manuell || layout.platzierungen.length === 0) {
    return { ...layout, platzierungen: schlageVor(ergebnis, opt) };
  }
  const gespeichert = new Map(layout.platzierungen.map((p) => [p.id, p]));
  const alle = instanzen(ergebnis);
  const behalten: Platzierung[] = [];
  const neu = [];
  for (const inst of alle) {
    const alt = gespeichert.get(inst.id);
    if (alt && alt.maschine === inst.maschine) behalten.push({ ...alt });
    else neu.push(inst);
  }
  const angefuegt = neu.length > 0 ? ordneSpalten(neu, rechteKante(behalten) + (behalten.length > 0 ? GASSE : 0), { ...opt, mittig: false }) : [];
  return { ...layout, platzierungen: [...behalten, ...angefuegt] };
}

/** true, wenn zwei Layouts dieselben Platzierungen enthalten (Reihenfolge egal). */
export function gleichePlatzierungen(a: Platzierung[], b: Platzierung[]): boolean {
  if (a.length !== b.length) return false;
  const m = new Map(a.map((p) => [p.id, p]));
  return b.every((p) => {
    const q = m.get(p.id);
    return q !== undefined && q.maschine === p.maschine && q.x === p.x && q.y === p.y && q.drehung === p.drehung && ebeneVon(q) === ebeneVon(p);
  });
}
