import { describe, expect, it } from 'vitest';
import { maschinen } from '../lib/daten';
import { berechne } from '../calc/rechner';
import type { Eingabe } from '../calc/typen';
import { gleicheAb, gleichePlatzierungen } from './abgleich';
import { BAND_KAPAZITAET, fluesse, kapazitaet, verbindungen } from './baender';
import { FOUNDATION, flaeche, rechteck, ueberlappen, ueberlappungen } from './geometrie';
import { abmessung, masseFuer } from './masse';
import type { Layout, Platzierung } from './typen';
import { GASSE, instanzen, schlageVor } from './vorschlag';

const p = (id: string, maschine: string, x: number, y: number, drehung: 0 | 90 = 0): Platzierung => ({ id, maschine, x, y, drehung });

describe('Maße', () => {
  it('jeder Maschinentyp der Daten hat ein Maß', () => {
    for (const m of maschinen) expect(masseFuer(m.id).standard, m.id).toBe(false);
  });

  it('Werte aus dem Wiki: Constructor 8 × 10, Manufacturer 18 × 20', () => {
    expect(masseFuer('constructor')).toMatchObject({ breite: 8, tiefe: 10 });
    expect(masseFuer('manufacturer')).toMatchObject({ breite: 18, tiefe: 20 });
  });

  it('unbekannter Typ: Standardmaß 10 × 10 mit Kennzeichnung', () => {
    expect(masseFuer('gibt-es-nicht')).toEqual({ breite: 10, tiefe: 10, standard: true });
    expect(masseFuer('constructor').standard).toBe(false);
  });

  it('Drehung vertauscht die Seiten, Maße werden auf ganze Meter aufgerundet', () => {
    expect(abmessung('constructor', 0)).toEqual({ b: 8, t: 10 });
    expect(abmessung('constructor', 90)).toEqual({ b: 10, t: 8 });
    expect(abmessung('water-extractor', 0)).toEqual({ b: 20, t: 20 }); // 19,5 -> 20
  });

  it('Prototyp-Namen treffen nicht auf Objekt-Eigenschaften', () => {
    expect(masseFuer('constructor').standard).toBe(false); // echte Maschine
    expect(masseFuer('toString').standard).toBe(true);
    expect(masseFuer('__proto__').standard).toBe(true);
  });
});

describe('Überlappung', () => {
  it('Berühren ist keine Überlappung, Eindringen schon', () => {
    const a = { x: 0, y: 0, b: 8, t: 10 };
    expect(ueberlappen(a, { x: 8, y: 0, b: 8, t: 10 })).toBe(false);
    expect(ueberlappen(a, { x: 0, y: 10, b: 8, t: 10 })).toBe(false);
    expect(ueberlappen(a, { x: 7, y: 9, b: 8, t: 10 })).toBe(true);
  });

  it('meldet alle beteiligten IDs, nach Drehung', () => {
    const l = [p('a', 'constructor', 0, 0), p('b', 'constructor', 7, 0), p('c', 'constructor', 30, 0)];
    expect([...ueberlappungen(l)].sort()).toEqual(['a', 'b']);
    // a gedreht (10 × 8) reicht jetzt bis x = 10
    expect([...ueberlappungen([p('a', 'constructor', 0, 0, 90), p('b', 'constructor', 9, 0)])].sort()).toEqual(['a', 'b']);
    expect(ueberlappungen([p('a', 'constructor', 0, 0, 90), p('b', 'constructor', 10, 0)]).size).toBe(0);
  });

  it('mehrere Maschinen mit gleicher Position überlappen', () => {
    expect(ueberlappungen([p('a', 'smelter', 5, 5), p('b', 'smelter', 5, 5)]).size).toBe(2);
  });
});

const PLAENE: [string, Eingabe][] = [
  ['Eisenplatte 60', { zielItem: 'iron-plate', rate: 60 }],
  ['Computer 5', { zielItem: 'computer', rate: 5 }],
  ['Computer 50 (viele Maschinen)', { zielItem: 'computer', rate: 50 }],
  ['Computer mit Recycling-Plastik', { zielItem: 'computer', rate: 10, rezeptAuswahl: { plastic: 'plastic-recycled' } }],
  ['Supercomputer 3', { zielItem: 'supercomputer', rate: 3 }],
  ['Schwerer Modularrahmen 20', { zielItem: 'heavy-modular-frame', rate: 20 }],
  ['Atom-Nudeln 2 (große Maschinen)', { zielItem: 'nuclear-pasta', rate: 2 }],
];

describe('Vorschlag', () => {
  it.each(PLAENE)('%s: keine Überlappungen, alle Maschinen platziert', (_n, e) => {
    const erg = berechne(e);
    const l = schlageVor(erg);
    expect(l).toHaveLength(erg.positionen.reduce((s, q) => s + q.maschinenAufgerundet, 0));
    expect(ueberlappungen(l).size).toBe(0);
    expect(new Set(l.map((x) => x.id)).size).toBe(l.length);
    for (const x of l) {
      expect(Number.isInteger(x.x) && Number.isInteger(x.y)).toBe(true);
      expect(x.x).toBeGreaterThanOrEqual(0);
      expect(x.y).toBeGreaterThanOrEqual(0);
    }
  });

  it('jedes herstellbare Item rechnet mit Standardwerten ohne Überlappung', () => {
    // Rate 100 erzeugt für viele Items mehrere Maschinen
    for (const e of [{ zielItem: 'computer', rate: 100 }, { zielItem: 'turbo-motor', rate: 30 }, { zielItem: 'rocket-fuel', rate: 200 }]) {
      expect(ueberlappungen(schlageVor(berechne(e))).size, e.zielItem).toBe(0);
    }
  });

  it('Stufen: Rohstoff-Verarbeiter links, Endprodukt rechts (Computer-Kette)', () => {
    const inst = instanzen(berechne({ zielItem: 'computer', rate: 5 }));
    const stufe = (item: string) => inst.find((i) => i.item === item)!.stufe;
    expect(stufe('copper-ingot')).toBe(0);
    expect(stufe('plastic')).toBe(0);
    expect(stufe('wire')).toBe(1);
    expect(stufe('copper-sheet')).toBe(1);
    expect(stufe('cable')).toBe(2);
    expect(stufe('circuit-board')).toBe(2);
    expect(stufe('computer')).toBe(3);
    const l = schlageVor(berechne({ zielItem: 'computer', rate: 5 }));
    const x = (item: string) => l.find((q) => q.id.startsWith(item + '#'))!.x;
    expect(x('copper-ingot')).toBe(0);
    expect(x('copper-ingot')).toBeLessThan(x('wire'));
    expect(x('wire')).toBeLessThan(x('cable'));
    expect(x('cable')).toBeLessThan(x('computer'));
  });

  it('Gassen: zwischen den Spalten mindestens 4 m', () => {
    const erg = berechne({ zielItem: 'computer', rate: 50 });
    const l = schlageVor(erg);
    const stufe = new Map(instanzen(erg).map((i) => [i.id, i.stufe]));
    for (const a of l) {
      for (const b of l) {
        const ra = rechteck(a);
        const rb = rechteck(b);
        // Maschinen verschiedener Spalten: Abstand in x mindestens GASSE, wenn sie sich in y-Bereichen "sehen"
        if (ra.x + ra.b <= rb.x && stufe.get(a.id) !== stufe.get(b.id)) {
          expect(rb.x - (ra.x + ra.b)).toBeGreaterThanOrEqual(GASSE);
        }
      }
    }
  });

  it('Reihen brechen an der Maximalhöhe um', () => {
    const erg = berechne({ zielItem: 'computer', rate: 50 });
    const hoch = schlageVor(erg, { maxHoehe: 200 });
    const niedrig = schlageVor(erg, { maxHoehe: 40 });
    const unten = (l: Platzierung[]) => Math.max(...l.map((q) => rechteck(q).y + rechteck(q).t));
    expect(unten(niedrig)).toBeLessThanOrEqual(40 + 50); // nur Maschinen, die allein höher sind, dürfen überstehen
    for (const q of niedrig) {
      const r = rechteck(q);
      if (r.y > 0) expect(r.y + r.t).toBeLessThanOrEqual(40);
    }
    expect(unten(niedrig)).toBeLessThan(unten(hoch));
    expect(Math.max(...niedrig.map((q) => q.x))).toBeGreaterThan(Math.max(...hoch.map((q) => q.x)));
    expect(ueberlappungen(niedrig).size).toBe(0);
  });

  it('Standard-Maximalhöhe 64 m', () => {
    const l = schlageVor(berechne({ zielItem: 'computer', rate: 50 }));
    for (const q of l) {
      const r = rechteck(q);
      if (r.y > 0) expect(r.y + r.t).toBeLessThanOrEqual(64);
    }
  });

  it('deterministisch: gleiche Eingabe gleiches Layout, auch bei neu berechnetem Ergebnis', () => {
    const a = schlageVor(berechne({ zielItem: 'computer', rate: 50 }));
    const b = schlageVor(berechne({ zielItem: 'computer', rate: 50 }));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('Rohstoff als Ziel: leeres Layout', () => {
    expect(schlageVor(berechne({ zielItem: 'iron-ore', rate: 30 }))).toEqual([]);
  });

  it('Maschine ohne Maß bekommt 10 × 10 und der Vorschlag bleibt überlappungsfrei', () => {
    const erg = berechne({ zielItem: 'iron-plate', rate: 60 });
    const l = schlageVor({ ...erg, positionen: erg.positionen.map((q) => ({ ...q, maschine: 'unbekannte-maschine' })) });
    expect(ueberlappungen(l).size).toBe(0);
    expect(rechteck(l[0])).toMatchObject({ b: 10, t: 10 });
  });
});

describe('Abgleich bei Planänderung', () => {
  const leer: Layout = { platzierungen: [], bandTier: 2, manuell: false };

  it('ohne manuelle Änderung: immer frischer Vorschlag, Band-Tier bleibt', () => {
    const erg = berechne({ zielItem: 'computer', rate: 5 });
    const l = gleicheAb(erg, { ...leer, platzierungen: [p('computer#0', 'manufacturer', 500, 500)] });
    expect(l.platzierungen).toEqual(schlageVor(erg));
    expect(l.bandTier).toBe(2);
  });

  it('manuell: passende Platzierungen bleiben, wo sie sind', () => {
    const erg = berechne({ zielItem: 'computer', rate: 5 });
    const basis = gleicheAb(erg, { ...leer, manuell: true });
    const verschoben = basis.platzierungen.map((q) => (q.id === 'computer#0' ? { ...q, x: q.x + 100, y: 7, drehung: 90 as const } : q));
    const l = gleicheAb(erg, { ...basis, platzierungen: verschoben, manuell: true });
    expect(l.platzierungen.find((q) => q.id === 'computer#0')).toMatchObject({ x: verschoben.find((q) => q.id === 'computer#0')!.x, y: 7, drehung: 90 });
    expect(gleichePlatzierungen(l.platzierungen, verschoben)).toBe(true);
  });

  it('mehr Maschinen: neue werden rechts am Rand angefügt, ohne Überlappung, alte bleiben', () => {
    const klein = berechne({ zielItem: 'iron-plate', rate: 60 });
    const start = { ...gleicheAb(klein, leer), manuell: true };
    const gross = berechne({ zielItem: 'iron-plate', rate: 120 });
    const l = gleicheAb(gross, start);
    expect(l.platzierungen).toHaveLength(gross.positionen.reduce((s, q) => s + q.maschinenAufgerundet, 0));
    for (const alt of start.platzierungen) expect(l.platzierungen.find((q) => q.id === alt.id)).toEqual(alt);
    const altRechts = Math.max(...start.platzierungen.map((q) => rechteck(q).x + rechteck(q).b));
    const neu = l.platzierungen.filter((q) => !start.platzierungen.some((a) => a.id === q.id));
    expect(neu.length).toBeGreaterThan(0);
    for (const q of neu) expect(q.x).toBeGreaterThanOrEqual(altRechts + GASSE);
    expect(ueberlappungen(l.platzierungen).size).toBe(0);
  });

  it('weniger Maschinen: verschwundene werden entfernt', () => {
    const gross = berechne({ zielItem: 'iron-plate', rate: 120 });
    const start = { ...gleicheAb(gross, leer), manuell: true };
    const klein = berechne({ zielItem: 'iron-plate', rate: 60 });
    const l = gleicheAb(klein, start);
    const erwartet = new Set(instanzen(klein).map((i) => i.id));
    expect(new Set(l.platzierungen.map((q) => q.id))).toEqual(erwartet);
  });

  it('anderer Maschinentyp unter gleicher ID gilt als neue Maschine', () => {
    const erg = berechne({ zielItem: 'iron-plate', rate: 60 });
    const start: Layout = { bandTier: 1, manuell: true, platzierungen: [p('iron-plate#0', 'manufacturer', 0, 0)] };
    const l = gleicheAb(erg, start);
    const q = l.platzierungen.find((x) => x.id === 'iron-plate#0')!;
    expect(q.maschine).toBe('constructor');
    expect(q.x).toBeGreaterThan(0);
    expect(ueberlappungen(l.platzierungen).size).toBe(0);
  });

  it('manuell, aber leer: Vorschlag', () => {
    const erg = berechne({ zielItem: 'iron-plate', rate: 60 });
    expect(gleicheAb(erg, { ...leer, manuell: true }).platzierungen).toEqual(schlageVor(erg));
  });
});

describe('Förderbänder', () => {
  it('Kapazitäten Mk.1 bis Mk.6', () => {
    expect([...BAND_KAPAZITAET]).toEqual([60, 120, 270, 480, 780, 1200]);
    expect([1, 2, 3, 4, 5, 6].map(kapazitaet)).toEqual([60, 120, 270, 480, 780, 1200]);
    expect([kapazitaet(0), kapazitaet(9)]).toEqual([60, 1200]); // außerhalb wird begrenzt
  });

  it('Flüsse: Eisenplatte 60/min braucht 90 Barren/min und 90 Erz/min', () => {
    const f = fluesse(berechne({ zielItem: 'iron-plate', rate: 60 }));
    expect(f).toHaveLength(2);
    expect(f).toContainEqual({ von: 'iron-ingot', nach: 'iron-plate', item: 'iron-ingot', rate: 90, fluessig: false });
    expect(f).toContainEqual({ von: null, nach: 'iron-ingot', item: 'iron-ore', rate: 90, fluessig: false });
  });

  it('Warnung, wenn die Rate die Kapazität des Bandes übersteigt', () => {
    const erg = berechne({ zielItem: 'iron-plate', rate: 60 });
    const l = schlageVor(erg);
    const mk1 = verbindungen(erg, l, 1);
    expect(mk1.map((v) => v.ueberlastet)).toEqual([true, true]); // 90 > 60
    expect(mk1[0]).toMatchObject({ kapazitaet: 60, baenderNoetig: 2, rate: 90 });
    const mk2 = verbindungen(erg, l, 2);
    expect(mk2.map((v) => v.ueberlastet)).toEqual([false, false]); // 90 <= 120
    expect(mk2[0].baenderNoetig).toBe(1);
  });

  it('genau die Kapazität ist noch erlaubt', () => {
    const erg = berechne({ zielItem: 'iron-plate', rate: 40 }); // 60 Barren/min
    const v = verbindungen(erg, schlageVor(erg), 1);
    expect(v[0]).toMatchObject({ rate: 60, ueberlastet: false, baenderNoetig: 1 });
  });

  it('Flüssigkeiten werden ohne Bandprüfung gezeigt', () => {
    const erg = berechne({ zielItem: 'plastic', rate: 1000 });
    const v = verbindungen(erg, schlageVor(erg), 1);
    const oel = v.find((x) => x.item === 'crude-oil')!;
    expect(oel).toMatchObject({ fluessig: true, kapazitaet: null, baenderNoetig: null, ueberlastet: false });
  });

  it('Linien sind rechtwinklig und laufen von der liefernden zur abnehmenden Gruppe', () => {
    const erg = berechne({ zielItem: 'computer', rate: 5 });
    const l = schlageVor(erg);
    const v = verbindungen(erg, l, 3);
    expect(v.length).toBeGreaterThan(5);
    for (const verb of v) {
      for (let i = 1; i < verb.punkte.length; i++) {
        const a = verb.punkte[i - 1];
        const b = verb.punkte[i];
        expect(a.x === b.x || a.y === b.y, `${verb.item}→${verb.nach}`).toBe(true);
      }
      const ziel = l.filter((q) => q.id.startsWith(verb.nach + '#')).map(rechteck);
      expect(verb.punkte[verb.punkte.length - 1].x).toBe(Math.min(...ziel.map((r) => r.x)));
    }
    // Zufuhr von außen beginnt links vom Layout
    const roh = v.find((x) => x.von === null)!;
    expect(roh.punkte[0].x).toBeLessThan(0);
  });
});

describe('Fläche und Foundations', () => {
  it('leeres Layout: 0', () => {
    expect(flaeche([])).toMatchObject({ gesamt: 0, foundations: 0 });
  });

  it('eine Maschine 8 × 10: 2 Foundations (1 × 2)', () => {
    expect(flaeche([p('a', 'constructor', 0, 0)])).toMatchObject({ breite: 8, hoehe: 10, gesamt: 80, maschinen: 80, foundationsX: 1, foundationsY: 2, foundations: 2 });
  });

  it('Rundung auf 8 m: 9 m = 2 Foundations, 8 m = 1, 16 m = 2, 17 m = 3', () => {
    expect(FOUNDATION).toBe(8);
    const f = (breite: number) => flaeche([{ id: 'a', maschine: 'unbekannt', x: 0, y: 0, drehung: 0 }, { id: 'b', maschine: 'unbekannt', x: breite - 10, y: 0, drehung: 0 }]);
    expect(f(10).foundationsX).toBe(2); // 10 m breit
    expect(f(16).foundationsX).toBe(2);
    expect(f(17).foundationsX).toBe(3);
    expect(f(8 + 10).foundationsX).toBe(3); // 18 m
  });

  it('Drei Constructor übereinander mit 2 m Abstand: 8 × 34 m -> 1 × 5 Foundations', () => {
    const l = [p('a', 'constructor', 0, 0), p('b', 'constructor', 0, 12), p('c', 'constructor', 0, 24)];
    expect(flaeche(l)).toMatchObject({ breite: 8, hoehe: 34, gesamt: 272, maschinen: 240, foundationsX: 1, foundationsY: 5, foundations: 5 });
  });

  it('ein Layout mit Versatz zählt nur das umschließende Rechteck, nicht den Nullpunkt', () => {
    const f = flaeche([p('a', 'constructor', 100, 200)]);
    expect(f).toMatchObject({ breite: 8, hoehe: 10, foundations: 2 });
  });

  it('Vorschlag Computer 5/min: Foundations aus der Rechteckfläche', () => {
    const l = schlageVor(berechne({ zielItem: 'computer', rate: 5 }));
    const f = flaeche(l);
    expect(f.foundations).toBe(Math.ceil(f.breite / 8) * Math.ceil(f.hoehe / 8));
    expect(f.gesamt).toBeGreaterThan(f.maschinen);
  });
});
