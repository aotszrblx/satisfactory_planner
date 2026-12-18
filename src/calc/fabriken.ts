// Übersicht über mehrere Fabriken. Reine Funktion, kein DOM, kein Zustand.
//
// Eine Fabrik ist ein gerechneter Plan (Ergebnis von berechne()).
//  - Ausgänge: das Zielitem mit der geplanten Rate plus die Nebenprodukte.
//  - Eingänge: Rohstoffe (und Items ohne Rezept) plus Items, die der Plan als extern markiert hat.
//  - Ist das Ziel selbst ein Rohstoff (Abbau), ist die Fabrik nur Lieferant und hat keine Eingänge.
// Je Item wird alles Produzierte mit allem Gebrauchten verrechnet: Saldo > 0 ist Überschuss,
// Saldo < 0 ein Defizit. Nebenprodukte zählen als Produktion.
import { itemMitName } from './namen';
import { istRohstoff, standardRezept } from './rechner';
import type { Ergebnis, Menge } from './typen';

export interface FabrikEingabe {
  id: string;
  name: string;
  ergebnis: Ergebnis;
}

export interface Beitrag {
  fabrikId: string;
  fabrik: string;
  rate: number;
}

export type Status = 'ueberschuss' | 'defizit' | 'ausgeglichen';

export interface Zeile {
  item: string;
  /** Rohstoffe (gefördert oder ohne Rezept) stehen in einer eigenen Gruppe */
  rohstoff: boolean;
  produktion: number;
  bedarf: number;
  saldo: number;
  status: Status;
  lieferanten: Beitrag[];
  verbraucher: Beitrag[];
}

export interface FabrikAnsicht {
  id: string;
  name: string;
  ausgaenge: Menge[];
  /** Eingänge, `extern` unterscheidet Bezug von außen von Rohstoffen */
  eingaenge: (Menge & { extern: boolean })[];
  stromMW: number;
  shards: number;
}

export interface Uebersicht {
  fabriken: FabrikAnsicht[];
  /** Hergestellte oder extern bezogene Items, Defizite zuerst */
  items: Zeile[];
  rohstoffe: Zeile[];
  gesamtstromMW: number;
  shards: number;
  /** Hinweise zu Defiziten, schon ausformuliert */
  hinweise: string[];
}

const zahl = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

/** Unter dieser Menge (pro Minute) gilt ein Saldo als 0. */
const TOLERANZ = 1e-6;

function istRohstoffItem(item: string): boolean {
  return istRohstoff(item) || standardRezept(item) === undefined;
}

/** Ausgänge und Eingänge einer einzelnen Fabrik. */
export function ausgaengeUndEingaenge(f: FabrikEingabe): Pick<FabrikAnsicht, 'ausgaenge' | 'eingaenge'> {
  const e = f.ergebnis;
  const ausgaenge = new Map<string, number>([[e.eingabe.zielItem, e.eingabe.rate]]);
  for (const n of e.nebenprodukte) ausgaenge.set(n.item, (ausgaenge.get(n.item) ?? 0) + n.rate);
  // Abbau-Fabrik: Das Ziel ist selbst ein Blatt, es gibt keine Eingänge
  const nurLieferant = e.baum.blatt;
  const eingaenge = nurLieferant
    ? []
    : [
        ...e.rohstoffe.map((m) => ({ ...m, extern: false })),
        ...e.externBezug.map((m) => ({ ...m, extern: true })),
      ];
  return {
    ausgaenge: [...ausgaenge].map(([item, rate]) => ({ item, rate })),
    eingaenge,
  };
}

function status(saldo: number): Status {
  if (Math.abs(saldo) < TOLERANZ) return 'ausgeglichen';
  return saldo > 0 ? 'ueberschuss' : 'defizit';
}

const REIHE: Record<Status, number> = { defizit: 0, ueberschuss: 1, ausgeglichen: 2 };

export function berechneUebersicht(eingabe: FabrikEingabe[]): Uebersicht {
  const lieferung = new Map<string, Beitrag[]>();
  const verbrauch = new Map<string, Beitrag[]>();
  const merke = (m: Map<string, Beitrag[]>, item: string, f: FabrikEingabe, rate: number) => {
    const liste = m.get(item) ?? [];
    liste.push({ fabrikId: f.id, fabrik: f.name, rate });
    m.set(item, liste);
  };

  const fabriken: FabrikAnsicht[] = eingabe.map((f) => {
    const io = ausgaengeUndEingaenge(f);
    for (const a of io.ausgaenge) merke(lieferung, a.item, f, a.rate);
    for (const b of io.eingaenge) merke(verbrauch, b.item, f, b.rate);
    return { id: f.id, name: f.name, ...io, stromMW: f.ergebnis.gesamtstromMW, shards: f.ergebnis.shards };
  });

  const summe = (l: Beitrag[] | undefined) => (l ?? []).reduce((s, b) => s + b.rate, 0);
  const alleItems = new Set([...lieferung.keys(), ...verbrauch.keys()]);
  const zeilen: Zeile[] = [...alleItems].map((item) => {
    const produktion = summe(lieferung.get(item));
    const bedarf = summe(verbrauch.get(item));
    const saldo = produktion - bedarf;
    return {
      item,
      rohstoff: istRohstoffItem(item),
      produktion,
      bedarf,
      saldo,
      status: status(saldo),
      lieferanten: lieferung.get(item) ?? [],
      verbraucher: verbrauch.get(item) ?? [],
    };
  });
  const sortiere = (a: Zeile, b: Zeile) =>
    REIHE[a.status] - REIHE[b.status] || itemMitName(a.item).localeCompare(itemMitName(b.item), 'de');
  const items = zeilen.filter((z) => !z.rohstoff).sort(sortiere);
  const rohstoffe = zeilen
    .filter((z) => z.rohstoff)
    .sort((a, b) => itemMitName(a.item).localeCompare(itemMitName(b.item), 'de'));

  // Hinweise nur für hergestellte Items. Rohstoffe müssen von außen kommen.
  const hinweise: string[] = [];
  for (const z of items) {
    if (z.status !== 'defizit') continue;
    const name = itemMitName(z.item);
    const wer = z.verbraucher.map((v) => v.fabrik).join(', ');
    hinweise.push(
      z.produktion === 0
        ? `Keine aktive Fabrik liefert ${name}. ${wer} braucht es.`
        : `Die aktiven Fabriken liefern ${name} nicht in ausreichender Menge: ${zahl(z.produktion)} von ${zahl(z.bedarf)} pro Minute, es fehlen ${zahl(-z.saldo)}. ${wer} braucht es.`,
    );
  }

  return {
    fabriken,
    items,
    rohstoffe,
    gesamtstromMW: fabriken.reduce((s, f) => s + f.stromMW, 0),
    shards: fabriken.reduce((s, f) => s + f.shards, 0),
    hinweise,
  };
}
