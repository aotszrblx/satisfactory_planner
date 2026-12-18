import masseRoh from '../data/masse.json';
import type { Abmessung, Drehung } from './typen';

export interface Masse {
  /** Breite in m (x bei Drehung 0) */
  breite: number;
  /** Tiefe in m (y bei Drehung 0) */
  tiefe: number;
}

/** Standardmaß für Maschinentypen ohne Eintrag in src/data/masse.json */
export const STANDARD_MASS: Masse = { breite: 10, tiefe: 10 };

const tabelle = masseRoh as Record<string, Masse>;

/** Grundfläche eines Maschinentyps. `standard` ist true, wenn der Typ nicht in den Daten steht. */
export function masseFuer(maschinenId: string): Masse & { standard: boolean } {
  if (Object.hasOwn(tabelle, maschinenId)) return { ...tabelle[maschinenId], standard: false };
  return { ...STANDARD_MASS, standard: true };
}

/**
 * Fläche auf dem 1-m-Raster: auf ganze Meter aufgerundet, bei 90 Grad vertauscht.
 * (Maße wie 19,5 m werden so zu 20 m, die Maschine passt dann sicher.)
 */
export function abmessung(maschinenId: string, drehung: Drehung): Abmessung {
  const m = masseFuer(maschinenId);
  const b = Math.ceil(m.breite);
  const t = Math.ceil(m.tiefe);
  return drehung === 90 ? { b: t, t: b } : { b, t };
}
