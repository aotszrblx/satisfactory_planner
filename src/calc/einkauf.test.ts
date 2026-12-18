import { describe, expect, it } from 'vitest';
import {
  type Baukosten,
  baukostenAusDaten,
  berechneEinkauf,
  bereinigterStand,
  fortschritt,
  hatBaukosten,
  wirksamerStand,
} from './einkauf';
import { maschinen } from '../lib/daten';
import { berechne } from './rechner';

// Eigene Beispiel-Baukosten, damit die Tests nicht von den Spieldaten abhängen
const kosten: Baukosten = {
  constructor: [{ item: 'iron-plate', menge: 2 }, { item: 'cable', menge: 8 }],
  smelter: [{ item: 'iron-rod', menge: 5 }, { item: 'cable', menge: 2 }],
};

describe('Einkaufsliste berechnen', () => {
  // Eisenplatte 60/min: 3 Constructor + 3 Smelter (siehe rechner.test.ts)
  const erg = berechne({ zielItem: 'iron-plate', rate: 60 });

  it('ohne Baukosten nur Maschinen, sortiert nach Name', () => {
    expect(berechneEinkauf(erg, {})).toEqual([
      { id: 'maschine:constructor', kategorie: 'maschinen', name: 'Constructor', soll: 3 },
      { id: 'maschine:smelter', kategorie: 'maschinen', name: 'Smelter', soll: 3 },
    ]);
  });

  it('Maschinen werden aufgerundet (Teilmaschine zählt als ganze)', () => {
    const e = berechne({ zielItem: 'iron-rod', rate: 10 }); // 0,67 Constructor, 0,33 Smelter
    expect(berechneEinkauf(e, {}).map((x) => x.soll)).toEqual([1, 1]);
  });

  it('Baumaterial wird je Item zusammengefasst, Materialien nach den Maschinen', () => {
    // Constructor ×3: Platten 6, Kabel 24. Smelter ×3: Stangen 15, Kabel 6 -> Kabel zusammen 30
    const liste = berechneEinkauf(erg, kosten);
    expect(liste.map((e) => `${e.kategorie}:${e.name}:${e.soll}`)).toEqual([
      'maschinen:Constructor:3',
      'maschinen:Smelter:3',
      'materialien:Cable:30',
      'materialien:Iron Plate:6',
      'materialien:Iron Rod:15',
    ]);
    expect(liste.find((e) => e.id === 'material:cable')).toBeDefined();
  });

  it('Maschinen mit Namen „constructor“ treffen nicht auf den Objekt-Prototyp', () => {
    expect(() => berechneEinkauf(erg, {})).not.toThrow();
  });

  it('Summe über mehrere Positionen: Computer 5/min', () => {
    const e = berechne({ zielItem: 'computer', rate: 5 });
    const l = berechneEinkauf(e, {});
    // 2 Manufacturer, 3 Assembler, 8 Refinery, 4 Smelter, 4+3... siehe Summen im Rechner
    for (const m of e.maschinen) {
      expect(l.find((x) => x.id === `maschine:${m.maschine}`)?.soll).toBe(m.anzahl);
    }
    expect(l.find((x) => x.id === 'maschine:refinery')?.soll).toBe(8);
  });

  it('Rohstoff als Ziel: leere Liste', () => {
    expect(berechneEinkauf(berechne({ zielItem: 'iron-ore', rate: 30 }), kosten)).toEqual([]);
  });

  it('die Spieldaten enthalten Baukosten für alle Maschinen', () => {
    expect(Object.keys(baukostenAusDaten()).sort()).toEqual(maschinen.map((m) => m.id).sort());
    expect(hatBaukosten()).toBe(true);
    expect(hatBaukosten({})).toBe(false);
  });

  it('mit den Spieldaten: Eisenplatte 60/min braucht das Material von 3 Constructor und 3 Smelter', () => {
    const l = berechneEinkauf(erg);
    const menge = (item: string) => l.find((e) => e.id === `material:${item}`)?.soll;
    expect(menge('reinforced-iron-plate')).toBe(6);
    expect(menge('cable')).toBe(24);
    expect(menge('iron-rod')).toBe(15);
    expect(menge('wire')).toBe(24);
  });
});

describe('Stand begrenzen', () => {
  const liste = berechneEinkauf(berechne({ zielItem: 'iron-plate', rate: 60 }), {});

  it('Stand wird auf das Soll begrenzt, unbekannte Einträge fallen weg', () => {
    const w = wirksamerStand(liste, { 'maschine:constructor': 99, 'maschine:smelter': 2, 'maschine:weg': 5 });
    expect(w).toEqual({ 'maschine:constructor': 3, 'maschine:smelter': 2 });
  });

  it('sinkt das Soll, sinkt der wirksame Stand mit; der gespeicherte bleibt unberührt', () => {
    const gespeichert = { 'maschine:constructor': 3, 'maschine:smelter': 3 };
    const weniger = berechneEinkauf(berechne({ zielItem: 'iron-plate', rate: 20 }), {}); // je 1
    expect(wirksamerStand(weniger, gespeichert)).toEqual({ 'maschine:constructor': 1, 'maschine:smelter': 1 });
    expect(gespeichert).toEqual({ 'maschine:constructor': 3, 'maschine:smelter': 3 });
    // steigt es wieder, ist der alte Stand wieder da
    expect(wirksamerStand(liste, gespeichert)).toEqual(gespeichert);
  });

  it('ungültige Werte zählen als 0', () => {
    const w = wirksamerStand(liste, { 'maschine:constructor': NaN, 'maschine:smelter': -4 });
    expect(w).toEqual({ 'maschine:constructor': 0, 'maschine:smelter': 0 });
    expect(wirksamerStand(liste, { 'maschine:smelter': 1.9 })['maschine:smelter']).toBe(1);
  });

  it('Einträge namens „constructor“ oder „__proto__“ im Stand stören nicht', () => {
    const stand = JSON.parse('{"__proto__": 4, "constructor": 2}');
    expect(wirksamerStand(liste, stand)).toEqual({ 'maschine:constructor': 0, 'maschine:smelter': 0 });
  });

  it('bereinigter Stand lässt Nullen und Fremdes weg', () => {
    expect(bereinigterStand(liste, { 'maschine:constructor': 2, 'maschine:smelter': 0, x: 3 })).toEqual({
      'maschine:constructor': 2,
    });
  });

  it('Fortschritt gesamt', () => {
    expect(fortschritt(liste, {})).toEqual({ erledigt: 0, soll: 6, anteil: 0 });
    expect(fortschritt(liste, { 'maschine:constructor': 3, 'maschine:smelter': 0 })).toEqual({ erledigt: 3, soll: 6, anteil: 0.5 });
    expect(fortschritt(liste, { 'maschine:constructor': 99, 'maschine:smelter': 3 }).anteil).toBe(1);
    expect(fortschritt([], {}).anteil).toBe(0);
  });
});
