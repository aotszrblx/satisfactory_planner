// Produktionsrechner: reine Funktionen, kein DOM, kein Zustand.
//
// Ablauf von berechne():
//  1. Für jedes Item das Rezept bestimmen (Auswahl oder Standard). Rohstoffe
//     (alles, was gefördert wird) und Items ohne Herstellrezept sind Blätter.
//  2. Den Item-Graphen auf Kreise prüfen (ZyklusFehler statt Endlosschleife).
//  3. Den Bedarf je Item über alle Zweige aufsummieren (Reihenfolge der Abhängigkeiten).
//     Daraus entstehen die Positionen und die Summen.
//  4. Den Ergebnisbaum bauen. Seine Zahlen gelten je Zweig, ein Item, das in
//     zwei Zweigen vorkommt, taucht zweimal mit dem jeweiligen Anteil auf.
//
// Nebenprodukte werden nicht gegen Bedarfe verrechnet, nur ausgewiesen.
import { item as itemNachId, rezept as rezeptNachId, rezepte, maschine as maschineNachId } from '../lib/daten';
import type { Rezept } from '../lib/typen';
import { RechenFehler, ZyklusFehler } from './fehler';
import { NICHT_UEBERTAKTBAR, planeMaschinen, taktGueltig, TAKT_MAX, TAKT_MIN } from './takt';
import type { Eingabe, Ergebnis, Knoten, Menge, MaschinenSumme, Position } from './typen';

/** Schutz vor riesigen Bäumen (Zweige werden einzeln ausgeklappt). */
const MAX_KNOTEN = 20000;

// ---------- Rezeptwahl ----------

const rohstoffe = new Set(
  rezepte.filter((r) => r.abbau).flatMap((r) => r.ausgang.map((z) => z.item)),
);

/** true, wenn das Item gefördert wird (Erz, Wasser, Öl ...) und deshalb immer ein Blatt ist. */
export function istRohstoff(itemId: string): boolean {
  return rohstoffe.has(itemId);
}

/**
 * Standardrezept, wenn die Daten mehrere nicht-alternative Rezepte liefern:
 * Für diese Items legen wir eines fest, sonst würde die Datenreihenfolge entscheiden.
 */
const STANDARD_UEBERSCHREIBUNG: Record<string, string> = {
  biomass: 'biomass-leaves',
  'alien-protein': 'hog-protein',
  'power-shard': 'power-shard-1',
  'ficsite-ingot': 'iron-ficsite-ingot',
};

function stelltHer(r: Rezept, itemId: string): boolean {
  return r.ausgang.some((z) => z.item === itemId);
}

const herstellRezepte = rezepte.filter((r) => !r.abbau);

/**
 * Alle Rezepte, die das Item herstellen (auch als Nebenprodukt), Standardrezept zuerst,
 * dann übrige Standardrezepte, dann Alternativrezepte. Leer bei Rohstoffen.
 */
export function rezeptKandidaten(itemId: string): Rezept[] {
  if (istRohstoff(itemId)) return [];
  const alle = herstellRezepte.filter((r) => stelltHer(r, itemId));
  const standard = standardRezept(itemId);
  const rang = (r: Rezept) => (r === standard ? 0 : r.alternativ ? 2 : 1);
  return alle
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rang(a.r) - rang(b.r) || a.i - b.i)
    .map((e) => e.r);
}

/**
 * Standardrezept eines Items, `undefined` bei Rohstoffen und Items ohne Rezept.
 * Reihenfolge der Regeln:
 *  1. Festlegung in STANDARD_UEBERSCHREIBUNG
 *  2. Nicht-alternatives Rezept mit der Item-ID als Rezept-ID (Plastic -> "plastic")
 *  3. Nicht-alternatives Rezept, bei dem das Item das erste Produkt ist (kein "unpackage-")
 *  4. Nicht-alternatives Rezept, bei dem das Item Nebenprodukt ist (kein "unpackage-")
 *  5. Alternativrezept, bei dem das Item das erste Produkt ist
 *  6. irgendein Rezept, das das Item herstellt
 */
export function standardRezept(itemId: string): Rezept | undefined {
  if (istRohstoff(itemId)) return undefined;
  const alle = herstellRezepte.filter((r) => stelltHer(r, itemId));
  if (alle.length === 0) return undefined;
  const ueberschrieben = STANDARD_UEBERSCHREIBUNG[itemId];
  if (ueberschrieben) {
    const r = alle.find((x) => x.id === ueberschrieben);
    if (r) return r;
  }
  const normal = (r: Rezept) => !r.alternativ && !r.id.startsWith('unpackage-');
  return (
    alle.find((r) => !r.alternativ && r.id === itemId) ??
    alle.find((r) => normal(r) && r.ausgang[0].item === itemId) ??
    alle.find((r) => normal(r)) ??
    alle.find((r) => r.alternativ && r.ausgang[0].item === itemId) ??
    alle[0]
  );
}

// ---------- Hilfen ----------

function name(itemId: string): string {
  return itemNachId(itemId)?.name ?? itemId;
}

function menge(r: Rezept, itemId: string): number {
  return r.ausgang.find((z) => z.item === itemId)!.menge;
}

function takteFuer(eingabe: Eingabe, itemId: string): number {
  const t = eingabe.takt && Object.hasOwn(eingabe.takt, itemId) ? eingabe.takt[itemId] : 100;
  if (!taktGueltig(t)) {
    throw new RechenFehler(
      `Der Takt für ${name(itemId)} muss zwischen ${TAKT_MIN} und ${TAKT_MAX} % liegen.`,
    );
  }
  return t;
}

function pruefeEingabe(eingabe: Eingabe): void {
  if (!itemNachId(eingabe.zielItem)) {
    throw new RechenFehler(`Unbekanntes Item: ${eingabe.zielItem}`);
  }
  if (!Number.isFinite(eingabe.rate) || eingabe.rate <= 0) {
    throw new RechenFehler('Die Rate muss eine Zahl größer als 0 sein.');
  }
}

// ---------- Hauptfunktion ----------

export function berechne(eingabe: Eingabe): Ergebnis {
  pruefeEingabe(eingabe);
  const auswahl = eingabe.rezeptAuswahl ?? {};
  // Extern bezogene Items werden nicht hergestellt, sondern kommen von außen (Blatt im Baum).
  // Das Zielitem selbst kann nicht extern sein, Rohstoffe und Items ohne Rezept sind ohnehin Blätter.
  const extern = new Set(eingabe.extern ?? []);
  const externGenutzt = new Set<string>();

  // Rezept je Item (null = Blatt), mit Zwischenspeicher
  const gewaehlt = new Map<string, Rezept | null>();
  const rezeptFuer = (itemId: string): Rezept | null => {
    const bekannt = gewaehlt.get(itemId);
    if (bekannt !== undefined) return bekannt;
    let r: Rezept | null;
    if (istRohstoff(itemId)) {
      r = null;
    } else if (auswahl[itemId] !== undefined) {
      const gefunden = rezeptNachId(auswahl[itemId]);
      if (!gefunden || gefunden.abbau || !stelltHer(gefunden, itemId)) {
        throw new RechenFehler(
          `Das Rezept „${auswahl[itemId]}“ stellt ${name(itemId)} nicht her.`,
        );
      }
      r = gefunden;
    } else {
      r = standardRezept(itemId) ?? null;
    }
    if (r && itemId !== eingabe.zielItem && extern.has(itemId)) {
      externGenutzt.add(itemId);
      r = null;
    }
    gewaehlt.set(itemId, r);
    return r;
  };

  // Schritt 2: Kreise suchen, dabei die Reihenfolge für Schritt 3 gewinnen
  const zustand = new Map<string, 1 | 2>(); // 1 = in Arbeit, 2 = fertig
  const pfad: string[] = [];
  const nachfolger: string[] = []; // Reihenfolge: zuerst die Blätter
  const besuche = (itemId: string): void => {
    zustand.set(itemId, 1);
    pfad.push(itemId);
    const r = rezeptFuer(itemId);
    for (const z of r?.eingang ?? []) {
      const s = zustand.get(z.item);
      if (s === 1) {
        const kreis = [...pfad.slice(pfad.indexOf(z.item)), z.item];
        throw new ZyklusFehler(
          kreis,
          `Zirkulärer Bezug: ${kreis.map(name).join(' → ')}. ` +
            'Die gewählten Rezepte brauchen sich gegenseitig, bitte ein anderes Rezept wählen.',
        );
      }
      if (s === undefined) besuche(z.item);
    }
    pfad.pop();
    zustand.set(itemId, 2);
    nachfolger.push(itemId);
  };
  besuche(eingabe.zielItem);
  const reihenfolge = nachfolger.reverse(); // Ziel zuerst

  // Schritt 3: Bedarf aufsummieren
  const bedarf = new Map<string, number>([[eingabe.zielItem, eingabe.rate]]);
  const durchlaeufe = new Map<string, number>(); // Durchläufe pro Minute je Item
  const positionen: Position[] = [];
  const nebenprodukt = new Map<string, number>();
  const rohstoffBedarf = new Map<string, number>();
  const externBedarf = new Map<string, number>();

  for (const itemId of reihenfolge) {
    const rate = bedarf.get(itemId) ?? 0;
    const r = rezeptFuer(itemId);
    if (!r) {
      (externGenutzt.has(itemId) ? externBedarf : rohstoffBedarf).set(itemId, rate);
      continue;
    }
    const lauf = rate / menge(r, itemId);
    durchlaeufe.set(itemId, lauf);
    for (const z of r.eingang) bedarf.set(z.item, (bedarf.get(z.item) ?? 0) + lauf * z.menge);
    for (const z of r.ausgang) {
      if (z.item !== itemId) nebenprodukt.set(z.item, (nebenprodukt.get(z.item) ?? 0) + lauf * z.menge);
    }
    positionen.push(position(itemId, r, rate, eingabe));
  }

  // Schritt 4: Baum
  let knotenZahl = 0;
  const baue = (itemId: string, rate: number): Knoten => {
    if (++knotenZahl > MAX_KNOTEN) {
      throw new RechenFehler('Der Ergebnisbaum ist zu groß, bitte ein einfacheres Ziel wählen.');
    }
    const r = rezeptFuer(itemId);
    if (!r) {
      return {
        item: itemId, rezept: null, rate, blatt: true, maschine: null,
        maschinenExakt: 0, maschinenAufgerundet: 0, takt: 100, taktLetzte: 100, stromMW: 0, shards: 0,
        extern: externGenutzt.has(itemId), kinder: [],
      };
    }
    const p = position(itemId, r, rate, eingabe);
    const lauf = rate / menge(r, itemId);
    return {
      item: itemId,
      rezept: r.id,
      rate,
      blatt: false,
      maschine: p.maschine,
      maschinenExakt: p.maschinenExakt,
      maschinenAufgerundet: p.maschinenAufgerundet,
      takt: p.takt,
      taktLetzte: p.taktLetzte,
      stromMW: p.stromMW,
      shards: p.shards,
      extern: false,
      kinder: r.eingang.map((z) => baue(z.item, lauf * z.menge)),
    };
  };
  const baum = baue(eingabe.zielItem, eingabe.rate);

  // Summen
  const nachMaschine = new Map<string, MaschinenSumme>();
  for (const p of positionen) {
    const s = nachMaschine.get(p.maschine) ?? { maschine: p.maschine, anzahl: 0, anzahlExakt: 0, stromMW: 0, shards: 0 };
    s.anzahl += p.maschinenAufgerundet;
    s.anzahlExakt += p.maschinenExakt;
    s.stromMW += p.stromMW;
    s.shards += p.shards;
    nachMaschine.set(p.maschine, s);
  }
  const alsListe = (m: Map<string, number>): Menge[] =>
    [...m].map(([item, rate]) => ({ item, rate })).sort((a, b) => name(a.item).localeCompare(name(b.item)));

  return {
    eingabe,
    baum,
    positionen,
    rohstoffe: alsListe(rohstoffBedarf),
    externBezug: alsListe(externBedarf),
    maschinen: [...nachMaschine.values()].sort((a, b) =>
      (maschineNachId(a.maschine)?.name ?? a.maschine).localeCompare(maschineNachId(b.maschine)?.name ?? b.maschine),
    ),
    gesamtstromMW: positionen.reduce((s, p) => s + p.stromMW, 0),
    shards: positionen.reduce((s, p) => s + p.shards, 0),
    nebenprodukte: alsListe(nebenprodukt),
  };
}

/** Maschinen, Strom, Takt und Shards für ein Item bei einer bestimmten Rate. */
function position(itemId: string, r: Rezept, rate: number, eingabe: Eingabe): Position {
  const maschineId = r.maschinen[0];
  const m = maschineNachId(maschineId);
  if (!m) throw new RechenFehler(`Rezept ${r.id}: unbekannte Maschine ${maschineId}`);
  // Ausbeute einer Maschine bei 100 % Takt: Durchläufe pro Minute × Menge je Durchlauf
  const proMaschine = (60 / r.dauerS) * m.geschwindigkeit * menge(r, itemId);
  // Rezepte mit eigenem Verbrauch (Converter, Quantum Encoder ...) gehen vor dem Maschinenwert
  const grundMW = r.verbrauchMW ?? m.verbrauchMW;
  const uebertaktbar = m.uebertaktbar !== false && !NICHT_UEBERTAKTBAR.has(maschineId);
  const p = planeMaschinen({
    rate,
    proMaschine,
    grundMW,
    takt: takteFuer(eingabe, itemId),
    gleichmaessig: eingabe.gleichmaessig === true,
    uebertaktbar,
  });
  return {
    item: itemId,
    rezept: r.id,
    rate,
    maschine: maschineId,
    maschinenExakt: p.anzahlExakt,
    maschinenAufgerundet: p.anzahl,
    takt: p.takt,
    taktLetzte: p.taktLetzte,
    stromMW: p.stromMW,
    shards: p.shards,
    proMaschine,
    uebertaktbar,
  };
}

// ---------- Auswahlhilfe für die Oberfläche ----------

export type Waehlbarkeit = { waehlbar: true } | { waehlbar: false; grund: string };

/**
 * Prüft, ob ein Rezept für ein Item im aktuellen Plan wählbar ist, d.h. ob es
 * mit den übrigen Auswahlen keinen Kreis bildet. Andere Fehler (z.B. ungültige
 * Eingabe) werden nicht verschluckt.
 */
export function rezeptWaehlbar(eingabe: Eingabe, itemId: string, rezeptId: string): Waehlbarkeit {
  try {
    berechne({ ...eingabe, rezeptAuswahl: { ...eingabe.rezeptAuswahl, [itemId]: rezeptId } });
    return { waehlbar: true };
  } catch (e) {
    if (e instanceof ZyklusFehler) return { waehlbar: false, grund: e.message };
    throw e;
  }
}
