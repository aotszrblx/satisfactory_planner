import itemsRoh from '../data/items.json';
import maschinenRoh from '../data/maschinen.json';
import metaRoh from '../data/meta.json';
import rezepteRoh from '../data/rezepte.json';
import type { Item, Maschine, Meta, Rezept } from './typen';

export const items = itemsRoh as Item[];
export const rezepte = rezepteRoh as Rezept[];
export const maschinen = maschinenRoh as Maschine[];
export const meta = metaRoh as Meta;

function indexiere<T extends { id: string }>(liste: T[]): Map<string, T> {
  return new Map(liste.map((e) => [e.id, e]));
}

const itemIndex = indexiere(items);
const rezeptIndex = indexiere(rezepte);
const maschinenIndex = indexiere(maschinen);

/** Item nach ID, `undefined` wenn es keins mit dieser ID gibt. */
export function item(id: string): Item | undefined {
  return itemIndex.get(id);
}

/** Rezept nach ID, `undefined` wenn es keins mit dieser ID gibt. */
export function rezept(id: string): Rezept | undefined {
  return rezeptIndex.get(id);
}

/** Maschine nach ID, `undefined` wenn es keine mit dieser ID gibt. */
export function maschine(id: string): Maschine | undefined {
  return maschinenIndex.get(id);
}

/** Alle Rezepte, die das Item herstellen. */
export function rezepteFuerItem(itemId: string): Rezept[] {
  return rezepte.filter((r) => r.ausgang.some((z) => z.item === itemId));
}

/** Alle Rezepte, die eine bestimmte Maschine ausführen kann. */
export function rezepteFuerMaschine(maschinenId: string): Rezept[] {
  return rezepte.filter((r) => r.maschinen.includes(maschinenId));
}
