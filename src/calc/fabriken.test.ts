import { describe, expect, it } from 'vitest';
import { ausgaengeUndEingaenge, berechneUebersicht, type FabrikEingabe } from './fabriken';
import { berechne } from './rechner';
import type { Eingabe } from './typen';

const fabrik = (id: string, name: string, eingabe: Eingabe): FabrikEingabe => ({ id, name, ergebnis: berechne(eingabe) });

// Fabrik A: Eisenplatten. Fabrik B: Verstärkte Eisenplatte, Platten kommen von außen (extern).
// B bei 10/min: 6 Platten je Stück = 60 Platten/min extern, 120 Schrauben = 30 Stangen = 30 Barren = 30 Erz.
const A = (rate: number) => fabrik('a', 'A', { zielItem: 'iron-plate', rate });
const B = (rate: number) => fabrik('b', 'B', { zielItem: 'reinforced-iron-plate', rate, extern: ['iron-plate'] });
const zeile = (u: ReturnType<typeof berechneUebersicht>, item: string) =>
  [...u.items, ...u.rohstoffe].find((z) => z.item === item)!;

describe('Ausgänge und Eingänge einer Fabrik', () => {
  it('B: Ausgang Zielitem, Eingänge Erz (Rohstoff) und Platten (extern)', () => {
    const io = ausgaengeUndEingaenge(B(10));
    expect(io.ausgaenge).toEqual([{ item: 'reinforced-iron-plate', rate: 10 }]);
    expect(io.eingaenge).toEqual([
      { item: 'iron-ore', rate: 30, extern: false },
      { item: 'iron-plate', rate: 60, extern: true },
    ]);
  });

  it('Nebenprodukte sind Ausgänge', () => {
    const io = ausgaengeUndEingaenge(fabrik('c', 'C', { zielItem: 'plastic', rate: 20 }));
    expect(io.ausgaenge).toEqual([
      { item: 'plastic', rate: 20 },
      { item: 'heavy-oil-residue', rate: 10 },
    ]);
    expect(io.eingaenge).toEqual([{ item: 'crude-oil', rate: 30, extern: false }]);
  });

  it('Abbau-Fabrik (Ziel ist ein Rohstoff) liefert nur und hat keine Eingänge', () => {
    const io = ausgaengeUndEingaenge(fabrik('m', 'Mine', { zielItem: 'iron-ore', rate: 120 }));
    expect(io.ausgaenge).toEqual([{ item: 'iron-ore', rate: 120 }]);
    expect(io.eingaenge).toEqual([]);
  });
});

describe('Saldo mit zwei Fabriken', () => {
  it('Überschuss: A liefert 90 Platten, B braucht 60', () => {
    const u = berechneUebersicht([A(90), B(10)]);
    const platten = zeile(u, 'iron-plate');
    expect(platten).toMatchObject({ produktion: 90, bedarf: 60, status: 'ueberschuss', rohstoff: false });
    expect(platten.saldo).toBeCloseTo(30, 9);
    expect(platten.lieferanten).toEqual([{ fabrikId: 'a', fabrik: 'A', rate: 90 }]);
    expect(platten.verbraucher).toEqual([{ fabrikId: 'b', fabrik: 'B', rate: 60 }]);
    expect(u.hinweise).toEqual([]);
  });

  it('Ausgeglichen: A liefert genau 60', () => {
    const u = berechneUebersicht([A(60), B(10)]);
    expect(zeile(u, 'iron-plate')).toMatchObject({ saldo: 0, status: 'ausgeglichen' });
    expect(u.hinweise).toEqual([]);
  });

  it('Unterdeckung: A liefert 60, B braucht 120 -> Defizit 60 mit Hinweis', () => {
    const u = berechneUebersicht([A(60), B(20)]);
    const platten = zeile(u, 'iron-plate');
    expect(platten).toMatchObject({ produktion: 60, bedarf: 120, saldo: -60, status: 'defizit' });
    expect(u.hinweise).toHaveLength(1);
    expect(u.hinweise[0]).toContain('Iron Plate');
    expect(u.hinweise[0]).toContain('nicht in ausreichender Menge: 60 von 120 pro Minute, es fehlen 60');
    expect(u.hinweise[0]).toContain('B braucht es');
  });

  it('Kein Lieferant: nur B aktiv -> „Keine aktive Fabrik liefert …“', () => {
    const u = berechneUebersicht([B(10)]);
    expect(zeile(u, 'iron-plate')).toMatchObject({ produktion: 0, bedarf: 60, status: 'defizit', lieferanten: [] });
    expect(u.hinweise).toEqual(['Keine aktive Fabrik liefert Iron Plate. B braucht es.']);
  });

  it('Defizite stehen oben, dann Überschüsse, dann Ausgeglichenes', () => {
    const u = berechneUebersicht([A(60), B(20)]);
    expect(u.items.map((z) => z.status)).toEqual(['defizit', 'ueberschuss']); // Platten, dann die Verstärkte Platte (B liefert 20)
    expect(u.items[1]).toMatchObject({ item: 'reinforced-iron-plate', produktion: 20, bedarf: 0 });
  });

  it('Rohstoffe stehen getrennt und über alle Fabriken summiert', () => {
    // A bei 90: 135 Erz. B bei 10: 30 Erz.
    const u = berechneUebersicht([A(90), B(10)]);
    expect(u.rohstoffe.map((z) => z.item)).toEqual(['iron-ore']);
    expect(u.rohstoffe[0]).toMatchObject({ rohstoff: true, produktion: 0, bedarf: 165, saldo: -165 });
    expect(u.rohstoffe[0].verbraucher.map((v) => [v.fabrik, v.rate])).toEqual([['A', 135], ['B', 30]]);
    expect(u.items.some((z) => z.item === 'iron-ore')).toBe(false);
    expect(u.hinweise).toEqual([]); // Rohstoffbedarf ist kein Defizit-Hinweis
  });

  it('eine Abbau-Fabrik deckt den Rohstoffbedarf', () => {
    const mine = fabrik('m', 'Mine', { zielItem: 'iron-ore', rate: 200 });
    const u = berechneUebersicht([mine, A(90), B(10)]);
    expect(u.rohstoffe[0]).toMatchObject({ produktion: 200, bedarf: 165, status: 'ueberschuss' });
    expect(u.rohstoffe[0].saldo).toBeCloseTo(35, 9);
  });

  it('Nebenprodukte zählen als Produktion und können andere Fabriken versorgen', () => {
    // C: Plastik 20/min -> 10 Schweröl/min. D: Fuel aus Schweröl (Residual Fuel), Schweröl extern: 20 Fuel/min = 30 Schweröl.
    const C = fabrik('c', 'C', { zielItem: 'plastic', rate: 20 });
    const D = fabrik('d', 'D', { zielItem: 'fuel', rate: 20, rezeptAuswahl: { fuel: 'fuel-residual' }, extern: ['heavy-oil-residue'] });
    const u = berechneUebersicht([C, D]);
    expect(zeile(u, 'heavy-oil-residue')).toMatchObject({ produktion: 10, bedarf: 30, saldo: -20, status: 'defizit' });
    expect(zeile(u, 'heavy-oil-residue').lieferanten[0].fabrik).toBe('C');
  });

  it('Gesamtstrom und Shards aller aktiven Fabriken', () => {
    const a = fabrik('a', 'A', { zielItem: 'iron-plate', rate: 60, takt: { 'iron-plate': 150 } });
    const b = B(10);
    const u = berechneUebersicht([a, b]);
    expect(u.gesamtstromMW).toBeCloseTo(a.ergebnis.gesamtstromMW + b.ergebnis.gesamtstromMW, 9);
    expect(u.shards).toBe(2);
    expect(u.fabriken.map((f) => [f.id, f.shards])).toEqual([['a', 2], ['b', 0]]);
  });

  it('keine Fabrik, keine Zeilen', () => {
    expect(berechneUebersicht([])).toEqual({ fabriken: [], items: [], rohstoffe: [], gesamtstromMW: 0, shards: 0, hinweise: [] });
  });

  it('zwei Fabriken mit demselben Ziel liefern gemeinsam', () => {
    const u = berechneUebersicht([A(30), fabrik('a2', 'A2', { zielItem: 'iron-plate', rate: 30 }), B(10)]);
    expect(zeile(u, 'iron-plate')).toMatchObject({ produktion: 60, bedarf: 60, status: 'ausgeglichen' });
    expect(zeile(u, 'iron-plate').lieferanten).toHaveLength(2);
  });
});
