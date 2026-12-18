import { item as itemNachId } from '../lib/daten';

/** Anzeigename eines Items, bei unbekannter ID die ID selbst. */
export function itemMitName(id: string): string {
  return itemNachId(id)?.name ?? id;
}
