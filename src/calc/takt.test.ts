import { describe, expect, it } from 'vitest';
import { berechneEinkauf } from './einkauf';
import { RechenFehler } from './fehler';
import { berechne } from './rechner';
import { stromBeiTakt } from './strom';
import { TAKT_MAX, TAKT_MIN, kleinsterTakt, planeMaschinen, shardsFuerTakt, taktGueltig } from './takt';

const E = 1.321928;
const ca = (a: number, b: number, stellen = 6) => expect(a).toBeCloseTo(b, stellen);

describe('Stromfaktor nach Takt (Wiki-Tabelle „Clock speed“)', () => {
  // Wiki: 10 % -> 4,76 %, 50 % -> 40 %, 100 % -> 100 %, 150 % -> 170,91 %, 200 % -> 250 %, 250 % -> 335,77 %
  it.each([
    [10, 0.0476],
    [50, 0.4],
    [100, 1],
    [150, 1.7091],
    [200, 2.5],
    [250, 3.3577],
  ])('%s %% Takt -> Faktor %s', (takt, faktor) => {
    ca(stromBeiTakt(1, takt), faktor, 3);
  });

  it('150 % genau: 1,5^1,321928', () => {
    ca(stromBeiTakt(10, 150), 10 * Math.pow(1.5, E));
    ca(Math.pow(1.5, E), 1.709149, 6); // nachgerechnet, nicht 1,7188
  });
});

describe('Power-Shards je Maschine', () => {
  it.each([
    [1, 0],
    [50, 0],
    [100, 0],
    [100.0001, 1],
    [101, 1],
    [150, 1],
    [150.0001, 2],
    [151, 2],
    [200, 2],
    [201, 3],
    [250, 3],
  ])('%s %% -> %s Shards', (takt, shards) => {
    expect(shardsFuerTakt(takt)).toBe(shards);
  });

  it('Rechenrauschen an der Grenze zählt nicht (150,00000000000003 bleibt 1 Shard)', () => {
    expect(shardsFuerTakt(150 + 3e-14)).toBe(1);
    expect(shardsFuerTakt(100 + 1e-12)).toBe(0);
  });

  it('Grenzfälle der Gültigkeit: 0, 1, 100, 101, 150, 151, 250, 251', () => {
    const ergebnis = [0, 1, 100, 101, 150, 151, 250, 251].map((t) => taktGueltig(t));
    expect(ergebnis).toEqual([false, true, true, true, true, true, true, false]);
    expect(TAKT_MIN).toBe(1);
    expect(TAKT_MAX).toBe(250);
    expect([NaN, Infinity, -5, '100', null, undefined].map((t) => taktGueltig(t))).toEqual(Array(6).fill(false));
  });
});

describe('planeMaschinen', () => {
  const basis = { grundMW: 4, gleichmaessig: false, uebertaktbar: true };

  it('100 % ist wie ohne Takt: 2,5 Maschinen = 2 voll + 1 mit 50 %', () => {
    const r = planeMaschinen({ ...basis, rate: 50, proMaschine: 20, takt: 100 });
    expect(r).toMatchObject({ takt: 100, taktLetzte: 50, anzahl: 3, shards: 0 });
    ca(r.anzahlExakt, 2.5);
    ca(r.stromMW, 8 + 4 * Math.pow(0.5, E));
  });

  it('200 %: Bedarf 60 bei 20/min je Maschine -> 1,5 Maschinen; 1 mit 200 % (2 Shards), 1 mit 100 %', () => {
    const r = planeMaschinen({ ...basis, rate: 60, proMaschine: 20, takt: 200 });
    ca(r.anzahlExakt, 1.5);
    expect(r).toMatchObject({ takt: 200, taktLetzte: 100, anzahl: 2, shards: 2 });
    ca(r.stromMW, 4 * Math.pow(2, E) + 4); // ≈ 10 + 4
  });

  it('150 %: 60/min -> genau 2 Maschinen mit 150 %, je 1 Shard', () => {
    const r = planeMaschinen({ ...basis, rate: 60, proMaschine: 20, takt: 150 });
    expect(r).toMatchObject({ anzahl: 2, shards: 2, takt: 150, taktLetzte: 150 });
    ca(r.stromMW, 2 * 4 * Math.pow(1.5, E));
  });

  it('250 %: 1,2 Maschinen; die volle braucht 3 Shards, die Restmaschine (50 %) keinen', () => {
    const r = planeMaschinen({ ...basis, rate: 60, proMaschine: 20, takt: 250 });
    ca(r.anzahlExakt, 1.2);
    expect(r).toMatchObject({ anzahl: 2, shards: 3 });
    ca(r.taktLetzte, 50);
    ca(r.stromMW, 4 * Math.pow(2.5, E) + 4 * Math.pow(0.5, E)); // ≈ 13,43 + 1,6
  });

  it('Rest über 100 %: 1,5 Maschinen bei 250 % -> Restmaschine mit 125 % braucht auch einen Shard', () => {
    // Bedarf 75 bei 20/min × 2,5 = 50/min je Maschine -> 1,5 Maschinen: eine mit 250 %, eine mit 125 %
    const r = planeMaschinen({ ...basis, rate: 75, proMaschine: 20, takt: 250 });
    ca(r.taktLetzte, 125);
    expect(r.shards).toBe(3 + 1);
  });

  it('50 %: 6 Maschinen bei 10/min, alle unterhalb 100 %, keine Shards', () => {
    const r = planeMaschinen({ ...basis, rate: 60, proMaschine: 20, takt: 50 });
    expect(r).toMatchObject({ anzahl: 6, shards: 0, taktLetzte: 50 });
    ca(r.stromMW, 6 * 4 * Math.pow(0.5, E));
    ca(r.stromMW, 9.6, 3); // 6 × 4 MW × 40 %
  });

  it('gleichmäßig: 2,5 Maschinen werden zu 3 mit je 83,33 %', () => {
    const r = planeMaschinen({ ...basis, gleichmaessig: true, rate: 50, proMaschine: 20, takt: 100 });
    expect(r).toMatchObject({ anzahl: 3, shards: 0 });
    ca(r.takt, 250 / 3);
    ca(r.taktLetzte, 250 / 3);
    ca(r.stromMW, 3 * 4 * Math.pow(250 / 300, E));
    // gleichmäßig spart gegenüber „ganze Maschinen + Rest“ Strom
    const standard = planeMaschinen({ ...basis, rate: 50, proMaschine: 20, takt: 100 });
    expect(r.stromMW).toBeLessThan(standard.stromMW);
  });

  it('gleichmäßig mit Übertaktung: Takt sinkt unter die Grenze, spart Shards', () => {
    // 1,2 Maschinen bei 250 % -> 2 Maschinen mit je 150 % -> 1 Shard je Maschine
    const r = planeMaschinen({ ...basis, gleichmaessig: true, rate: 60, proMaschine: 20, takt: 250 });
    expect(r.anzahl).toBe(2);
    ca(r.takt, 150);
    expect(r.shards).toBe(2);
  });

  it('nicht übertaktbare Maschinen bleiben bei 100 %', () => {
    const r = planeMaschinen({ ...basis, uebertaktbar: false, rate: 60, proMaschine: 20, takt: 200 });
    expect(r).toMatchObject({ takt: 100, anzahl: 3, shards: 0 });
    ca(r.stromMW, 12);
  });
});

describe('kleinsterTakt', () => {
  it('50/min bei 20/min je Maschine: 3 Maschinen genügen mit 83,33 %', () => {
    ca(kleinsterTakt(50, 20, 3), 250 / 3);
  });

  it('ergibt in berechne() volle Maschinen ohne Restmaschine', () => {
    const t = kleinsterTakt(50, 20, 3);
    const erg = berechne({ zielItem: 'iron-plate', rate: 50, takt: { 'iron-plate': t } });
    const p = erg.positionen.find((x) => x.item === 'iron-plate')!;
    expect(p).toMatchObject({ maschinenAufgerundet: 3 });
    ca(p.maschinenExakt, 3, 9);
    ca(p.taktLetzte, p.takt);
  });

  it('nie unter 1 % und bei 0 Maschinen 100 %', () => {
    expect(kleinsterTakt(0.001, 20, 5)).toBe(1);
    expect(kleinsterTakt(10, 20, 0)).toBe(100);
  });

  it('ein übertakteter Plan kann auf weniger Takt schrumpfen', () => {
    // 60/min bei 200 %: 1,5 -> 2 Maschinen; mit 2 Maschinen reichen 150 %
    ca(kleinsterTakt(60, 20, 2), 150);
  });
});

describe('berechne() mit Takt', () => {
  it('Eisenplatte 60/min mit 200 %: 1,5 Constructor, 2 Shards, 14 MW + 12 MW Smelter', () => {
    const erg = berechne({ zielItem: 'iron-plate', rate: 60, takt: { 'iron-plate': 200 } });
    const platte = erg.positionen.find((p) => p.item === 'iron-plate')!;
    expect(platte).toMatchObject({ maschinenAufgerundet: 2, takt: 200, shards: 2 });
    ca(platte.maschinenExakt, 1.5);
    ca(platte.stromMW, 14, 4); // 4 × 2,5 + 4
    ca(erg.gesamtstromMW, 14 + 12, 4);
    expect(erg.shards).toBe(2);
    // Barren sind unberührt: 90/min -> 3 Smelter mit 100 %
    expect(erg.positionen.find((p) => p.item === 'iron-ingot')).toMatchObject({ takt: 100, shards: 0, maschinenAufgerundet: 3 });
  });

  it('Summen je Maschinentyp und Shards gesamt', () => {
    const erg = berechne({ zielItem: 'iron-plate', rate: 60, takt: { 'iron-plate': 150, 'iron-ingot': 120 } });
    // Platte: 2 Constructor mit 150 % -> 2 Shards. Barren: 90/min, 36/min je Smelter -> 2,5: 2 mit 120 % + 1 mit 60 %
    const smelter = erg.maschinen.find((m) => m.maschine === 'smelter')!;
    ca(smelter.anzahlExakt, 2.5);
    expect(smelter.shards).toBe(2); // 2 Maschinen × 1 Shard, die Restmaschine (60 %) keinen
    ca(smelter.stromMW, 2 * 4 * Math.pow(1.2, E) + 4 * Math.pow(0.6, E));
    expect(erg.maschinen.find((m) => m.maschine === 'constructor')!.shards).toBe(2);
    expect(erg.shards).toBe(4);
    ca(erg.gesamtstromMW, erg.maschinen.reduce((s, m) => s + m.stromMW, 0));
  });

  it('Knoten im Baum tragen Takt und Shards', () => {
    const erg = berechne({ zielItem: 'iron-plate', rate: 60, takt: { 'iron-plate': 150 } });
    expect(erg.baum).toMatchObject({ takt: 150, shards: 2 });
    expect(erg.baum.kinder[0]).toMatchObject({ item: 'iron-ingot', takt: 100, shards: 0 });
  });

  it('der Takt gilt für ein Item in allen Zweigen', () => {
    // Computer: Kupferbarren kommen in zwei Zweigen vor
    const erg = berechne({ zielItem: 'computer', rate: 5, takt: { 'copper-ingot': 200 } });
    const zweige: { takt: number; shards: number }[] = [];
    const suche = (k: typeof erg.baum) => {
      if (k.item === 'copper-ingot') zweige.push(k);
      k.kinder.forEach(suche);
    };
    suche(erg.baum);
    expect(zweige).toHaveLength(2);
    expect(zweige.every((z) => z.takt === 200)).toBe(true);
    // Summe: 120/min, 60/min je Smelter bei 200 % -> genau 2 Smelter à 2 Shards
    const barren = erg.positionen.find((p) => p.item === 'copper-ingot')!;
    expect(barren).toMatchObject({ maschinenAufgerundet: 2, shards: 4 });
  });

  it('Standard (kein Takt) ändert nichts gegenüber V2', () => {
    const a = berechne({ zielItem: 'computer', rate: 5 });
    const b = berechne({ zielItem: 'computer', rate: 5, takt: {}, gleichmaessig: false });
    expect(b.gesamtstromMW).toBe(a.gesamtstromMW);
    expect(a.shards).toBe(0);
  });

  it('Takt = 100 ausdrücklich gesetzt ist gleich dem Standard', () => {
    const a = berechne({ zielItem: 'computer', rate: 5 });
    const b = berechne({ zielItem: 'computer', rate: 5, takt: { computer: 100 } });
    expect(b.gesamtstromMW).toBe(a.gesamtstromMW);
  });

  it('gleichmäßig verteilen senkt den Strom und verändert die Anzahl nicht', () => {
    const a = berechne({ zielItem: 'iron-plate', rate: 50 });
    const b = berechne({ zielItem: 'iron-plate', rate: 50, gleichmaessig: true });
    expect(b.positionen[0].maschinenAufgerundet).toBe(a.positionen[0].maschinenAufgerundet);
    expect(b.gesamtstromMW).toBeLessThan(a.gesamtstromMW);
  });

  it('Maschine ohne Übertaktbarkeit: Space Elevator bleibt bei 100 %', () => {
    const erg = berechne({ zielItem: 'phase-1', rate: 1, takt: { 'phase-1': 250 } });
    const p = erg.positionen.find((x) => x.item === 'phase-1')!;
    expect(p).toMatchObject({ uebertaktbar: false, takt: 100, shards: 0 });
  });

  it.each([0, 0.99, 251, NaN, Infinity, -1])('ungültiger Takt %s wird abgelehnt', (t) => {
    expect(() => berechne({ zielItem: 'iron-plate', rate: 60, takt: { 'iron-plate': t } })).toThrow(RechenFehler);
  });

  it('Grenzen 1 und 250 sind erlaubt', () => {
    expect(() => berechne({ zielItem: 'iron-plate', rate: 60, takt: { 'iron-plate': 1 } })).not.toThrow();
    expect(() => berechne({ zielItem: 'iron-plate', rate: 60, takt: { 'iron-plate': 250 } })).not.toThrow();
  });

  it('Takt für Items, die nicht im Baum vorkommen, wird ignoriert', () => {
    expect(() => berechne({ zielItem: 'iron-plate', rate: 60, takt: { computer: 9999, 'iron-ore': 0 } })).not.toThrow();
  });

  it('ein Item namens „constructor“ im Takt trifft nicht den Objekt-Prototyp', () => {
    const erg = berechne({ zielItem: 'iron-plate', rate: 60, takt: JSON.parse('{"__proto__": 500}') });
    expect(erg.shards).toBe(0);
  });
});

describe('Einkaufsliste mit Power-Shards', () => {
  it('Shards erscheinen als Material, auch ohne Baukosten', () => {
    const erg = berechne({ zielItem: 'iron-plate', rate: 60, takt: { 'iron-plate': 150 } });
    const liste = berechneEinkauf(erg, {});
    const s = liste.find((e) => e.id === 'material:power-shard')!;
    expect(s).toMatchObject({ kategorie: 'materialien', name: 'Power Shard', soll: 2 });
    expect(liste.map((e) => e.kategorie)).toEqual(['maschinen', 'maschinen', 'materialien']);
  });

  it('ohne Übertaktung keine Shard-Zeile', () => {
    const liste = berechneEinkauf(berechne({ zielItem: 'iron-plate', rate: 60 }), {});
    expect(liste.some((e) => e.id === 'material:power-shard')).toBe(false);
  });

  it('Shards werden mit Shards aus Baukosten zusammengefasst', () => {
    const erg = berechne({ zielItem: 'iron-plate', rate: 60, takt: { 'iron-plate': 150 } });
    const liste = berechneEinkauf(erg, { smelter: [{ item: 'power-shard', menge: 1 }] });
    expect(liste.find((e) => e.id === 'material:power-shard')!.soll).toBe(2 + 3);
  });
});
