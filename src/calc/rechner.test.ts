import { describe, expect, it } from 'vitest';
import { RechenFehler, ZyklusFehler } from './fehler';
import { berechne, istRohstoff, rezeptKandidaten, rezeptWaehlbar, standardRezept } from './rechner';
import { stromBeiTakt, stromFuerAnzahl, taktLetzte } from './strom';
import { items } from '../lib/daten';

const E = 1.321928;
const ca = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);
const rate = (liste: { item: string; rate: number }[], id: string) =>
  liste.find((m) => m.item === id)?.rate;

describe('Strom', () => {
  it('Takt-Exponent: 50 % Takt braucht 0,5^1,321928 des Grundverbrauchs', () => {
    ca(stromBeiTakt(10, 50), 10 * Math.pow(0.5, E)); // ≈ 4,0 MW
    ca(stromBeiTakt(10, 100), 10);
  });

  it('ganze Maschinen mit 100 %, die letzte anteilig', () => {
    ca(stromFuerAnzahl(4, 3), 12);
    ca(stromFuerAnzahl(4, 2.5), 8 + 4 * Math.pow(0.5, E));
    ca(stromFuerAnzahl(4, 0.5), 4 * Math.pow(0.5, E));
  });

  it('Rechenrauschen zählt nicht als Teilmaschine', () => {
    expect(taktLetzte(3 - 1e-12)).toBe(100);
    ca(stromFuerAnzahl(4, 3 - 1e-12), 12);
    expect(taktLetzte(2.25)).toBeCloseTo(25, 9);
  });
});

describe('Standardrezept', () => {
  it('nimmt das nicht-alternative Rezept mit gleicher ID', () => {
    expect(standardRezept('plastic')?.id).toBe('plastic');
    expect(standardRezept('iron-plate')?.id).toBe('iron-plate');
  });

  it('Rohstoffe haben keins und sind Blätter', () => {
    expect(istRohstoff('iron-ore')).toBe(true);
    expect(standardRezept('iron-ore')).toBeUndefined();
    expect(rezeptKandidaten('iron-ore')).toEqual([]);
  });

  it('Kandidaten: Standard zuerst, Alternativen danach', () => {
    const ids = rezeptKandidaten('screw').map((r) => r.id);
    expect(ids[0]).toBe('screw');
    expect(ids).toContain('screw-cast');
  });

  it('jedes herstellbare Item rechnet mit Standardrezepten ohne Fehler', () => {
    for (const i of items) {
      expect(() => berechne({ zielItem: i.id, rate: 1 }), i.id).not.toThrow();
    }
  });
});

describe('Eisenplatte: 60/min', () => {
  const erg = berechne({ zielItem: 'iron-plate', rate: 60 });

  it('braucht 90 Eisenerz pro Minute', () => {
    expect(erg.rohstoffe).toEqual([{ item: 'iron-ore', rate: 90 }]);
  });

  it('3 Constructor + 3 Smelter, alle voll ausgelastet', () => {
    // Platte: 2 je 6 s = 20/min je Constructor -> 3; Barren: 90/min, 30/min je Smelter -> 3
    expect(erg.maschinen).toEqual([
      { maschine: 'constructor', anzahl: 3, anzahlExakt: 3, stromMW: 12, shards: 0 },
      { maschine: 'smelter', anzahl: 3, anzahlExakt: 3, stromMW: 12, shards: 0 },
    ]);
    expect(erg.gesamtstromMW).toBeCloseTo(24, 9);
    expect(erg.nebenprodukte).toEqual([]);
  });

  it('Baum: Platte -> Barren -> Erz (Blatt)', () => {
    expect(erg.baum.item).toBe('iron-plate');
    const barren = erg.baum.kinder[0];
    expect(barren).toMatchObject({ item: 'iron-ingot', rate: 90, maschinenAufgerundet: 3 });
    expect(barren.kinder[0]).toMatchObject({ item: 'iron-ore', blatt: true, rate: 90, rezept: null });
  });
});

describe('Schraube 40/min und Eisenstange (Teilmaschinen)', () => {
  it('Schraube 40/min: 1 Constructor, Stangen 10/min = 2/3 Constructor', () => {
    const erg = berechne({ zielItem: 'screw', rate: 40 });
    // Schraube: 4 je 6 s = 40/min -> 1,0; Stange: 1 je 4 s = 15/min, 10 gebraucht -> 0,6667;
    // Barren: 10/min, 30/min je Smelter -> 0,3333
    const stange = erg.positionen.find((p) => p.item === 'iron-rod')!;
    ca(stange.maschinenExakt, 2 / 3);
    expect(stange.maschinenAufgerundet).toBe(1);
    ca(stange.taktLetzte, 100 * (2 / 3));
    ca(stange.stromMW, 4 * Math.pow(2 / 3, E));
    const barren = erg.positionen.find((p) => p.item === 'iron-ingot')!;
    ca(barren.maschinenExakt, 1 / 3);
    ca(erg.gesamtstromMW, 4 + 4 * Math.pow(2 / 3, E) + 4 * Math.pow(1 / 3, E));
    ca(rate(erg.rohstoffe, 'iron-ore')!, 10);
  });

  it('Eisenstange 15/min: genau 1 Constructor, 1 Barren-Smelter zur Hälfte', () => {
    const erg = berechne({ zielItem: 'iron-rod', rate: 15 });
    expect(erg.positionen[0]).toMatchObject({ maschinenExakt: 1, taktLetzte: 100, stromMW: 4 });
    ca(erg.positionen[1].maschinenExakt, 0.5);
    ca(erg.positionen[1].stromMW, 4 * Math.pow(0.5, E));
  });
});

describe('Computer 5/min (mehrstufig)', () => {
  // Computer: 4 Platine, 8 Kabel, 16 Plastik je 24 s im Manufacturer = 2,5/min je Maschine
  //  -> 5/min: 2 Manufacturer; 20 Platinen, 40 Kabel, 80 Plastik pro Minute.
  // Platine: 2 Kupferblech + 4 Plastik je 8 s im Assembler = 7,5/min -> 20/min = 2,6667 Assembler;
  //  braucht 40 Blech und 80 Plastik.
  // Kabel: 1 je 2 s = 30/min -> 40/min = 1,3333; braucht 80 Draht.
  // Draht: 2 je 4 s = 30/min -> 80/min = 2,6667; braucht 40 Kupferbarren.
  // Kupferblech: 1 je 6 s = 10/min -> 40/min = 4,0; braucht 80 Kupferbarren.
  // Kupferbarren: 40 + 80 = 120/min -> 4,0 Smelter (in zwei Zweigen je 1,33 und 2,67!).
  // Plastik: 80 + 80 = 160/min, 20/min je Refinery -> 8,0; Rohöl 3 je 2 Plastik = 240/min,
  //  Nebenprodukt Schweröl 1 je 2 Plastik = 80/min.
  const erg = berechne({ zielItem: 'computer', rate: 5 });
  const pos = (id: string) => erg.positionen.find((p) => p.item === id)!;

  it('Rohstoffe', () => {
    ca(rate(erg.rohstoffe, 'copper-ore')!, 120);
    ca(rate(erg.rohstoffe, 'crude-oil')!, 240);
    expect(erg.rohstoffe).toHaveLength(2);
  });

  it('Maschinen je Position', () => {
    ca(pos('computer').maschinenExakt, 2);
    ca(pos('circuit-board').maschinenExakt, 20 / 7.5);
    ca(pos('cable').maschinenExakt, 40 / 30);
    ca(pos('wire').maschinenExakt, 80 / 30);
    ca(pos('copper-sheet').maschinenExakt, 4);
    ca(pos('copper-ingot').maschinenExakt, 4);
    ca(pos('plastic').maschinenExakt, 8);
  });

  it('gleiche Items aus zwei Zweigen werden für die Summen zusammengelegt', () => {
    // Im Baum steht Kupferbarren zweimal mit je einem Teil des Bedarfs
    const zweige: number[] = [];
    const suche = (k: typeof erg.baum) => {
      if (k.item === 'copper-ingot') zweige.push(k.rate);
      k.kinder.forEach(suche);
    };
    suche(erg.baum);
    expect(zweige.sort((a, b) => a - b)).toEqual([40, 80]);
    // Zusammen genau 4 Smelter, nicht ceil(1,33)+ceil(2,67) = 5
    expect(erg.maschinen.find((m) => m.maschine === 'smelter')).toMatchObject({ anzahl: 4 });
  });

  it('Maschinen je Typ und Gesamtstrom', () => {
    const typ = (id: string) => erg.maschinen.find((m) => m.maschine === id)!;
    expect(typ('manufacturer').anzahl).toBe(2);
    expect(typ('assembler').anzahl).toBe(3);
    expect(typ('refinery').anzahl).toBe(8);
    const erwartet =
      2 * 55 + // Manufacturer
      (2 * 15 + 15 * Math.pow(2 / 3, E)) + // Assembler: 2 voll, 1 mit 66,7 %
      (4 + 4 * Math.pow(1 / 3, E)) + // Kabel: 1 voll, 1 mit 33,3 %
      (2 * 4 + 4 * Math.pow(2 / 3, E)) + // Draht: 2 voll, 1 mit 66,7 %
      4 * 4 + // Kupferblech
      4 * 4 + // Kupferbarren
      8 * 30; // Refinery
    ca(erg.gesamtstromMW, erwartet);
  });

  it('Nebenprodukt Schweröl wird ausgewiesen, nicht verrechnet', () => {
    ca(rate(erg.nebenprodukte, 'heavy-oil-residue')!, 80);
    expect(erg.nebenprodukte).toHaveLength(1);
  });
});

describe('Nebenprodukt', () => {
  it('Plastik 20/min: 30 Rohöl, 10 Schweröl, 1 Refinery mit 30 MW', () => {
    const erg = berechne({ zielItem: 'plastic', rate: 20 });
    expect(erg.rohstoffe).toEqual([{ item: 'crude-oil', rate: 30 }]);
    expect(erg.nebenprodukte).toEqual([{ item: 'heavy-oil-residue', rate: 10 }]);
    expect(erg.gesamtstromMW).toBeCloseTo(30, 9);
  });

  it('Gummi 20/min: 30 Rohöl, 20 Schweröl (2 je 2 Gummi)', () => {
    const gummi = berechne({ zielItem: 'rubber', rate: 20 });
    ca(rate(gummi.nebenprodukte, 'heavy-oil-residue')!, 20);
  });
});

describe('Alternativrezept', () => {
  it('Cast Screw: 5 Barren -> 20 Schrauben je 24 s', () => {
    // 50 Schrauben/min: je Maschine 20 je 24 s = 50/min -> 1 Constructor, 12,5 Barren/min
    const erg = berechne({ zielItem: 'screw', rate: 50, rezeptAuswahl: { screw: 'screw-cast' } });
    expect(erg.positionen[0]).toMatchObject({ rezept: 'screw-cast', maschinenExakt: 1 });
    ca(rate(erg.rohstoffe, 'iron-ore')!, 12.5);
    // gleiche Rate mit Standardrezept braucht 12,5 Stangen = 12,5 Barren, aber 1,25 Constructor + Stangen
    const standard = berechne({ zielItem: 'screw', rate: 50 });
    ca(rate(standard.rohstoffe, 'iron-ore')!, 12.5);
    expect(standard.positionen).toHaveLength(3);
    expect(erg.positionen).toHaveLength(2);
  });

  it('Auswahl wirkt in tieferen Ebenen', () => {
    const erg = berechne({ zielItem: 'iron-rod', rate: 15, rezeptAuswahl: { 'iron-ingot': 'iron-ingot-pure' } });
    expect(erg.positionen.find((p) => p.item === 'iron-ingot')?.rezept).toBe('iron-ingot-pure');
  });

  it('Einträge für nicht vorkommende Items und Rohstoffe werden ignoriert', () => {
    const a = berechne({ zielItem: 'iron-plate', rate: 60 });
    const b = berechne({
      zielItem: 'iron-plate',
      rate: 60,
      rezeptAuswahl: { computer: 'computer', 'iron-ore': 'quatsch' },
    });
    expect(b.gesamtstromMW).toBe(a.gesamtstromMW);
  });
});

describe('Zyklus', () => {
  const kreis = { plastic: 'plastic-recycled', rubber: 'rubber-recycled' };

  it('Plastik <-> Gummi aus Recycling bricht mit klarer Meldung ab', () => {
    const fehler = (() => {
      try {
        berechne({ zielItem: 'plastic', rate: 10, rezeptAuswahl: kreis });
      } catch (e) {
        return e;
      }
    })();
    expect(fehler).toBeInstanceOf(ZyklusFehler);
    const z = fehler as ZyklusFehler;
    expect(z.pfad).toEqual(['plastic', 'rubber', 'plastic']);
    expect(z.message).toContain('Zirkulärer Bezug: Plastic → Rubber → Plastic');
  });

  it('einzeln gewählt ist das Recycling-Rezept kein Zyklus', () => {
    expect(() =>
      berechne({ zielItem: 'plastic', rate: 10, rezeptAuswahl: { plastic: 'plastic-recycled' } }),
    ).not.toThrow();
  });

  it('rezeptWaehlbar markiert das zweite Recycling-Rezept als nicht wählbar', () => {
    const eingabe = { zielItem: 'plastic', rate: 10, rezeptAuswahl: { plastic: 'plastic-recycled' } };
    expect(rezeptWaehlbar(eingabe, 'rubber', 'rubber')).toEqual({ waehlbar: true });
    const r = rezeptWaehlbar(eingabe, 'rubber', 'rubber-recycled');
    expect(r.waehlbar).toBe(false);
  });
});

describe('Ungültige Eingaben', () => {
  it.each([0, -5, NaN, Infinity])('Rate %s wird abgelehnt', (rate) => {
    expect(() => berechne({ zielItem: 'iron-plate', rate })).toThrow(RechenFehler);
  });

  it('unbekanntes Item', () => {
    expect(() => berechne({ zielItem: 'gibt-es-nicht', rate: 1 })).toThrow(/Unbekanntes Item/);
  });

  it('Rezept, das das Item nicht herstellt', () => {
    expect(() =>
      berechne({ zielItem: 'iron-plate', rate: 1, rezeptAuswahl: { 'iron-plate': 'iron-rod' } }),
    ).toThrow(RechenFehler);
  });

  it('Rohstoff als Ziel ergibt ein einzelnes Blatt', () => {
    const erg = berechne({ zielItem: 'iron-ore', rate: 30 });
    expect(erg.baum.blatt).toBe(true);
    expect(erg.rohstoffe).toEqual([{ item: 'iron-ore', rate: 30 }]);
    expect(erg.gesamtstromMW).toBe(0);
  });
});
