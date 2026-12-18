import { describe, expect, it } from 'vitest';
import { berechne } from './rechner';

describe('Option extern', () => {
  it('ein extern bezogenes Item wird zum Blatt, der Unterbaum entfällt', () => {
    const erg = berechne({ zielItem: 'iron-plate', rate: 60, extern: ['iron-ingot'] });
    const barren = erg.baum.kinder[0];
    expect(barren).toMatchObject({ item: 'iron-ingot', blatt: true, extern: true, rate: 90, rezept: null, kinder: [] });
    // nur die Platten werden hergestellt: 3 Constructor, keine Smelter, kein Erz
    expect(erg.positionen.map((p) => p.item)).toEqual(['iron-plate']);
    expect(erg.maschinen).toEqual([{ maschine: 'constructor', anzahl: 3, anzahlExakt: 3, stromMW: 12, shards: 0 }]);
    expect(erg.gesamtstromMW).toBeCloseTo(12, 9);
    expect(erg.rohstoffe).toEqual([]);
  });

  it('der Bedarf steht als externer Bezug, getrennt von den Rohstoffen', () => {
    const erg = berechne({ zielItem: 'iron-plate', rate: 60, extern: ['iron-ingot'] });
    expect(erg.externBezug).toEqual([{ item: 'iron-ingot', rate: 90 }]);
  });

  it('ohne Option oder mit leerer Liste bleibt alles beim Alten', () => {
    const a = berechne({ zielItem: 'computer', rate: 5 });
    for (const extern of [undefined, []]) {
      const b = berechne({ zielItem: 'computer', rate: 5, extern });
      expect(b.gesamtstromMW).toBe(a.gesamtstromMW);
      expect(b.rohstoffe).toEqual(a.rohstoffe);
      expect(b.externBezug).toEqual([]);
      expect(b.baum.extern).toBe(false);
    }
    expect(a.externBezug).toEqual([]);
  });

  it('das Zielitem kann nicht extern sein', () => {
    const a = berechne({ zielItem: 'iron-plate', rate: 60 });
    const b = berechne({ zielItem: 'iron-plate', rate: 60, extern: ['iron-plate'] });
    expect(b.gesamtstromMW).toBe(a.gesamtstromMW);
    expect(b.externBezug).toEqual([]);
  });

  it('Rohstoffe bleiben Rohstoffe, auch wenn sie als extern markiert sind', () => {
    const erg = berechne({ zielItem: 'iron-plate', rate: 60, extern: ['iron-ore'] });
    expect(erg.rohstoffe).toEqual([{ item: 'iron-ore', rate: 90 }]);
    expect(erg.externBezug).toEqual([]);
  });

  it('ein Item in mehreren Zweigen: Bedarf wird zusammengezählt (Computer, Kupferbarren)', () => {
    const erg = berechne({ zielItem: 'computer', rate: 5, extern: ['copper-ingot'] });
    expect(erg.externBezug).toEqual([{ item: 'copper-ingot', rate: 120 }]); // 40 (Draht) + 80 (Blech)
    expect(erg.rohstoffe.map((r) => r.item)).toEqual(['crude-oil']);
    expect(erg.maschinen.some((m) => m.maschine === 'smelter')).toBe(false);
    const blaetter: number[] = [];
    const suche = (k: typeof erg.baum) => {
      if (k.item === 'copper-ingot') blaetter.push(k.rate);
      k.kinder.forEach(suche);
    };
    suche(erg.baum);
    expect(blaetter.sort((a, b) => a - b)).toEqual([40, 80]);
  });

  it('Unterbaum fällt auch bei tieferen Items weg: Kabel extern spart Draht und Kupferbarren', () => {
    const erg = berechne({ zielItem: 'computer', rate: 5, extern: ['cable'] });
    expect(erg.externBezug).toEqual([{ item: 'cable', rate: 40 }]);
    expect(erg.positionen.some((p) => p.item === 'wire')).toBe(false);
    // Kupferbarren werden nur noch für die Bleche gebraucht: 80/min = 2,67 Smelter
    expect(erg.positionen.find((p) => p.item === 'copper-ingot')!.maschinenExakt).toBeCloseTo(80 / 30, 9);
  });

  it('Unbekannte oder nicht vorkommende IDs in extern stören nicht', () => {
    const a = berechne({ zielItem: 'iron-plate', rate: 60 });
    const b = berechne({ zielItem: 'iron-plate', rate: 60, extern: ['gibt-es-nicht', 'computer', '__proto__'] });
    expect(b.gesamtstromMW).toBe(a.gesamtstromMW);
    expect(b.externBezug).toEqual([]);
  });

  it('die gewählte Auswahl des extern bezogenen Items spielt keine Rolle mehr', () => {
    const erg = berechne({
      zielItem: 'iron-plate', rate: 60, extern: ['iron-ingot'], rezeptAuswahl: { 'iron-ingot': 'iron-ingot-pure' },
    });
    expect(erg.externBezug).toEqual([{ item: 'iron-ingot', rate: 90 }]);
  });

  it('Takt und Einkaufsliste gelten nur für das, was selbst hergestellt wird', () => {
    const erg = berechne({ zielItem: 'iron-plate', rate: 60, extern: ['iron-ingot'], takt: { 'iron-plate': 150, 'iron-ingot': 250 } });
    expect(erg.shards).toBe(2); // nur die Platten-Constructor, der Barren-Takt ist ohne Wirkung
  });
});
