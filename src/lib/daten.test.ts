import { describe, expect, it } from 'vitest';
import {
  item,
  items,
  maschine,
  maschinen,
  meta,
  rezept,
  rezepte,
  rezepteFuerItem,
  rezepteFuerMaschine,
} from './daten';

describe('Lesefunktionen', () => {
  it('item() findet ein Item nach ID', () => {
    expect(item('iron-plate')).toMatchObject({ name: 'Iron Plate', fluessig: false });
  });

  it('item() kennt Flüssigkeiten', () => {
    expect(item('water')?.fluessig).toBe(true);
    expect(item('crude-oil')?.fluessig).toBe(true);
  });

  it('item() gibt bei unbekannter ID undefined zurück', () => {
    expect(item('gibt-es-nicht')).toBeUndefined();
  });

  it('rezept() findet das Standardrezept', () => {
    const r = rezept('iron-plate');
    expect(r).toBeDefined();
    expect(r?.dauerS).toBe(6);
    expect(r?.eingang).toEqual([{ item: 'iron-ingot', menge: 3 }]);
    expect(r?.ausgang).toEqual([{ item: 'iron-plate', menge: 2 }]);
    expect(r?.maschinen).toEqual(['constructor']);
    expect(r?.alternativ).toBe(false);
  });

  it('rezept() erkennt Alternativrezepte', () => {
    expect(rezept('screw-cast')?.alternativ).toBe(true);
    expect(rezept('charcoal')?.alternativ).toBe(true);
  });

  it('rezept() gibt bei unbekannter ID undefined zurück', () => {
    expect(rezept('gibt-es-nicht')).toBeUndefined();
  });

  it('maschine() liefert Stromverbrauch in MW', () => {
    expect(maschine('constructor')).toMatchObject({ name: 'Constructor', verbrauchMW: 4 });
    expect(maschine('assembler')?.verbrauchMW).toBe(15);
    expect(maschine('manufacturer')?.verbrauchMW).toBe(55);
  });

  it('maschine() kennt Kraftwerke und variable Maschinen', () => {
    expect(maschine('nuclear-power-plant')?.erzeugungMW).toBe(2500);
    expect(maschine('converter')?.stromVariabel).toBe(true);
    expect(maschine('constructor')?.stromVariabel).toBe(false);
  });

  it('maschine() gibt bei unbekannter ID undefined zurück', () => {
    expect(maschine('gibt-es-nicht')).toBeUndefined();
  });

  it('rezepteFuerItem() findet Standard- und Alternativrezepte', () => {
    const ids = rezepteFuerItem('screw').map((r) => r.id);
    expect(ids).toContain('screw');
    expect(ids).toContain('screw-cast');
  });

  it('rezepteFuerMaschine() findet Rezepte einer Maschine', () => {
    const ids = rezepteFuerMaschine('smelter').map((r) => r.id);
    expect(ids).toContain('iron-ingot');
  });
});

describe('Datenbestand', () => {
  it('IDs sind eindeutig', () => {
    for (const liste of [items, rezepte, maschinen]) {
      expect(new Set(liste.map((e) => e.id)).size).toBe(liste.length);
    }
  });

  it('alle Rezepte verweisen auf bekannte Items und Maschinen', () => {
    for (const r of rezepte) {
      for (const m of r.maschinen) expect(maschine(m), `${r.id}: ${m}`).toBeDefined();
      for (const z of [...r.eingang, ...r.ausgang]) {
        expect(item(z.item), `${r.id}: ${z.item}`).toBeDefined();
        expect(z.menge).toBeGreaterThan(0);
      }
      expect(r.dauerS).toBeGreaterThan(0);
      expect(r.ausgang.length).toBeGreaterThan(0);
    }
  });

  it('meta stimmt mit den Dateien überein', () => {
    expect(meta.spielversion).toBe('1.2');
    expect(meta.anzahl.items).toBe(items.length);
    expect(meta.anzahl.rezepte).toBe(rezepte.length);
    expect(meta.anzahl.maschinen).toBe(maschinen.length);
    expect(meta.anzahl.alternativrezepte).toBe(rezepte.filter((r) => r.alternativ).length);
  });

  it('enthält Alternativrezepte', () => {
    expect(rezepte.filter((r) => r.alternativ).length).toBeGreaterThan(100);
  });
});
