// Automatischer Layout-Vorschlag. Reine Funktionen, deterministisch.
//
// Produktionsstufen werden zu Spalten von links (Stufe 0, bekommt nur Rohstoffe) nach rechts
// (Endprodukt). Maschinen einer Stufe stehen untereinander, ab der Maximalhöhe beginnt eine
// weitere Spalte rechts davon. Zwischen den Spalten liegt eine Gasse (mindestens 8 m) für
// Förderbänder. Alle Spaltenanfänge und Zeilen liegen auf dem 8-m-Raster.
import type { Ergebnis, Knoten } from '../calc/typen';
import { abmessung } from './masse';
import { fluesse, verteile, type Fluss } from './baender';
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
  /** Breite der Gasse nach jeder Stufe (Vielfaches von 8, mindestens GASSE); Standard überall GASSE */
  gassen?: Map<number, number>;
  /** Gassen je nach Zahl der Stämme verbreitern (Standard: aus, siehe PR: macht die Bänder länger, ohne Kreuzungen zu sparen) */
  gassenNachBedarf?: boolean;
  /** Spalten mittig zur höchsten Spalte setzen (Standard: ja) */
  mittig?: boolean;
  /** Verbindungen zwischen den Instanzen: Spalten werden in y so verschoben, dass die Bänder kurz werden */
  kanten?: Kante[];
}

/** Eine Verbindung zwischen zwei Instanzen (`von` = null: Zufuhr von außen). */
export interface Kante {
  von: string | null;
  nach: string;
}

/** Breite einer Gasse: je Band ca. 1 m Spur plus Rand, auf 8 m aufgerundet, zwischen GASSE und GASSE_MAX. */
export const GASSE_MAX = 40;
export function gassenBreite(baender: number): number {
  return Math.min(GASSE_MAX, Math.max(GASSE, auf8(baender + 2)));
}

/** Kanten auf Instanzebene: jeder Fluss gleichmäßig auf Lieferanten und Abnehmer verteilt. */
function kantenAus(liste: Instanz[], fl: Fluss[]): Kante[] {
  const jeItem = new Map<string, Instanz[]>();
  for (const i of liste) jeItem.set(i.item, [...(jeItem.get(i.item) ?? []), i]);
  for (const g of jeItem.values()) g.sort((a, b) => nummer(a.id) - nummer(b.id));
  const aus: Kante[] = [];
  for (const f of fl) {
    const abnehmer = jeItem.get(f.nach);
    if (!abnehmer?.length) continue;
    if (f.von === null) {
      for (const m of abnehmer) aus.push({ von: null, nach: m.id });
      continue;
    }
    const lieferer = jeItem.get(f.von);
    if (!lieferer?.length) continue;
    for (const [i, j] of verteile(lieferer.length, abnehmer.length)) aus.push({ von: lieferer[i].id, nach: abnehmer[j].id });
  }
  return aus;
}

const DURCHLAEUFE = 4;

/**
 * Sortiert die Item-Gruppen jeder Stufe nach dem Schwerpunkt ihrer Nachbarn (Barycenter),
 * mehrfach vorwärts (nach Zulieferern) und rückwärts (nach Abnehmern). Deterministisch und
 * stabil: bei Gleichstand bleibt die bisherige Reihenfolge. Die Instanzen einer Gruppe bleiben
 * beisammen und in Nummernfolge. Rückgabe: Instanzen, nach Stufe und neuer Reihenfolge.
 */
export function sortiereStufen(liste: Instanz[], fl: Fluss[], maxHoehe = STANDARD_MAX_HOEHE): Instanz[] {
  const kanten = kantenAus(liste, fl);
  const nachbarn = new Map<string, { zu: string[]; ab: string[] }>();
  for (const i of liste) nachbarn.set(i.id, { zu: [], ab: [] });
  for (const k of kanten) {
    if (k.von === null) continue;
    nachbarn.get(k.nach)?.zu.push(k.von);
    nachbarn.get(k.von)?.ab.push(k.nach);
  }
  // Stufen -> Gruppen (nach Item) -> Instanzen
  const stufenListe: Instanz[][][] = [];
  for (const inst of liste) {
    let st = stufenListe[stufenListe.length - 1];
    if (!st || st[0][0].stufe !== inst.stufe) {
      st = [];
      stufenListe.push(st);
    }
    const g = st[st.length - 1];
    if (g && g[0].item === inst.item) g.push(inst);
    else st.push([inst]);
  }
  const mitte = new Map<string, number>();
  const hoehen = () => {
    for (const st of stufenListe) {
      let y = 0;
      for (const inst of st.flat()) {
        const t = abmessung(inst.maschine, 0).t;
        if (y > 0 && y + t > maxHoehe) y = 0;
        mitte.set(inst.id, y + t / 2);
        y += auf8(t + ABSTAND);
      }
    }
  };
  hoehen();
  const sortiere = (si: number, richtung: 'zu' | 'ab') => {
    const st = stufenListe[si];
    const m = st.map((g, i) => {
      let summe = 0, n = 0;
      for (const inst of g) for (const nb of nachbarn.get(inst.id)![richtung]) {
        const h = mitte.get(nb);
        if (h !== undefined) { summe += h; n++; }
      }
      const eigen = g.reduce((a, x) => a + mitte.get(x.id)!, 0) / g.length;
      return { g, i, k: n > 0 ? summe / n : eigen };
    });
    m.sort((a, b) => a.k - b.k || a.i - b.i);
    stufenListe[si] = m.map((x) => x.g);
    hoehen();
  };
  for (let d = 0; d < DURCHLAEUFE; d++) {
    for (let si = 1; si < stufenListe.length; si++) sortiere(si, 'zu');
    for (let si = stufenListe.length - 2; si >= 0; si--) sortiere(si, 'ab');
  }
  for (let si = 1; si < stufenListe.length; si++) sortiere(si, 'zu');
  return stufenListe.flat(2);
}

/**
 * Spuren je Gasse nach Stufe `s`: Anzahl der Stämme (Quelle + Item), die sie durchqueren. Bänder derselben
 * Quelle teilen sich einen Stamm. Zufuhr von außen läuft links ein und zählt für jede Gasse bis zu ihrem Ziel.
 */
export function baenderJeGasse(liste: Instanz[], fl: Fluss[]): Map<number, number> {
  const stufe = new Map(liste.map((i) => [i.id, i.stufe]));
  const staemme = new Map<number, Set<string>>();
  for (const k of kantenAus(liste, fl)) {
    const z = stufe.get(k.nach) ?? 0;
    const q = k.von === null ? 0 : stufe.get(k.von) ?? 0;
    for (let s = q; s < z; s++) {
      const l = staemme.get(s) ?? new Set<string>();
      l.add(k.von ?? `extern:${k.nach}`);
      staemme.set(s, l);
    }
  }
  return new Map([...staemme].map(([s, l]) => [s, l.size]));
}

/**
 * Ordnet Instanzen in Spalten an, beginnend bei `startX` (aufgerundet auf ein Vielfaches von 8).
 * Spaltenanfänge und Zeilen liegen auf dem 8-m-Raster: Eine Maschine belegt für den Abstand
 * ganze 8-m-Zellen, ihre echte Fläche bleibt wie in den Maßen. Die Instanzen müssen nach Stufe
 * vorsortiert sein; ihre Reihenfolge innerhalb der Stufe bleibt erhalten (siehe `sortiereStufen`).
 */
export function ordneSpalten(liste: Instanz[], startX: number, opt: Optionen = {}): Platzierung[] {
  const maxH = Math.max(opt.maxHoehe ?? STANDARD_MAX_HOEHE, 1);
  const aus: Platzierung[] = [];
  let spalteX = auf8(startX);

  const stufen: Instanz[][] = [];
  for (const inst of liste) {
    const l = stufen[stufen.length - 1];
    if (l && l[0].stufe === inst.stufe) l.push(inst);
    else stufen.push([inst]);
  }

  // erst Spalten bilden (je Stufe ein oder mehrere), dann mittig zur höchsten Spalte setzen: kürzere Bänder
  interface Spalte { x: number; punkte: { inst: Instanz; y: number }[]; hoehe: number }
  const spalten: Spalte[] = [];
  for (const reihe of stufen) {
    const gasse = Math.max(GASSE, opt.gassen?.get(reihe[0].stufe) ?? GASSE);
    let y = 0;
    let spaltenBreite = 0;
    let sp: Spalte = { x: spalteX, punkte: [], hoehe: 0 };
    for (const inst of reihe) {
      const a = abmessung(inst.maschine, 0);
      if (y > 0 && y + a.t > maxH) {
        sp.hoehe = y;
        spalten.push(sp);
        spalteX += auf8(spaltenBreite) + gasse;
        sp = { x: spalteX, punkte: [], hoehe: 0 };
        y = 0;
        spaltenBreite = 0;
      }
      sp.punkte.push({ inst, y });
      y += auf8(a.t + ABSTAND);
      spaltenBreite = Math.max(spaltenBreite, a.b);
    }
    sp.hoehe = y;
    spalten.push(sp);
    if (spaltenBreite > 0) spalteX += auf8(spaltenBreite) + gasse;
  }
  const hoechste = Math.max(0, ...spalten.map((c) => c.hoehe));
  const versatz = spalten.map((sp) => (opt.mittig === false ? 0 : auf8((hoechste - sp.hoehe) / 2)));
  if (opt.kanten && opt.mittig !== false) {
    // y-Mitte je Instanz; Spaltenversatz so wählen, dass die angeschlossenen Bänder kurz werden
    const spalteVon = new Map<string, number>();
    const rel = new Map<string, number>();
    spalten.forEach((sp, ci) => {
      for (const { inst, y } of sp.punkte) {
        spalteVon.set(inst.id, ci);
        rel.set(inst.id, y + abmessung(inst.maschine, 0).t / 2);
      }
    });
    const nachbarn = spalten.map(() => [] as [string, string][]);
    for (const k of opt.kanten) {
      if (k.von === null || !spalteVon.has(k.von) || !spalteVon.has(k.nach)) continue;
      const a = spalteVon.get(k.von)!, b = spalteVon.get(k.nach)!;
      if (a === b) continue;
      nachbarn[a].push([k.von, k.nach]);
      nachbarn[b].push([k.von, k.nach]);
    }
    const yMitte = (id: string) => rel.get(id)! + versatz[spalteVon.get(id)!];
    for (let durchlauf = 0; durchlauf < 3; durchlauf++) {
      spalten.forEach((sp, ci) => {
        if (nachbarn[ci].length === 0 || sp.hoehe >= hoechste) return;
        const mitteVersatz = auf8((hoechste - sp.hoehe) / 2);
        let beste = versatz[ci], besteKosten = Infinity;
        for (let o = 0; o <= hoechste - sp.hoehe; o += 8) {
          versatz[ci] = o;
          const kosten = nachbarn[ci].reduce((n, [v, w]) => n + Math.abs(yMitte(v) - yMitte(w)), 0);
          if (kosten < besteKosten - 1e-9 || (Math.abs(kosten - besteKosten) <= 1e-9 && Math.abs(o - mitteVersatz) < Math.abs(beste - mitteVersatz))) {
            besteKosten = kosten;
            beste = o;
          }
        }
        versatz[ci] = beste;
      });
    }
  }
  spalten.forEach((sp, ci) => {
    for (const { inst, y } of sp.punkte) aus.push({ id: inst.id, maschine: inst.maschine, x: sp.x, y: y + versatz[ci], drehung: 0 });
  });
  return aus;
}

/** Vollständiger Vorschlag für ein Rechenergebnis. */
export function schlageVor(ergebnis: Pick<Ergebnis, 'baum' | 'positionen'>, opt: Optionen = {}): Platzierung[] {
  const fl = fluesse(ergebnis);
  const liste = sortiereStufen(instanzen(ergebnis), fl, opt.maxHoehe ?? STANDARD_MAX_HOEHE);
  let gassen = opt.gassen;
  if (!gassen && opt.gassenNachBedarf) {
    gassen = new Map<number, number>();
    for (const [s, n] of baenderJeGasse(liste, fl)) gassen.set(s, gassenBreite(n));
  }
  return ordneSpalten(liste, 0, { ...opt, kanten: kantenAus(liste, fl), gassen });
}

/** Rechtsste Kante aller Platzierungen. */
export function rechteKante(platzierungen: Platzierung[]): number {
  return platzierungen.reduce((m, p) => Math.max(m, rechteck(p).x + rechteck(p).b), 0);
}
