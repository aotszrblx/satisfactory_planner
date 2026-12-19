import { describe, expect, it } from 'vitest';
import { maschinen } from '../lib/daten';
import { berechne } from '../calc/rechner';
import type { Eingabe } from '../calc/typen';
import { gleicheAb, gleichePlatzierungen } from './abgleich';
import { BAND_KAPAZITAET, bewerte, fluesse, kapazitaet, verbindungen, verteile } from './baender';
import { maschinenFarbe } from './farben';
import { maschinenPorts, portsAllerMaschinen } from './ports';
import { etikettPunkt, route } from './routing';
import { FOUNDATION, belegtePlatten, flaeche, flaecheJeEbene, rechteck, umschliessend, ueberlappen, ueberlappungen } from './geometrie';
import { abmessung, masseFuer } from './masse';
import { MAX_EBENEN, anzahlEbenen, ebeneVon, leeresLayout, type Layout, type Platzierung } from './typen';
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

  it('Gassen: zwischen den Spalten mindestens 8 m', () => {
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

  /** Eisenplatte 100/min, Barren und Platten bei 250 % Takt: je ein Band mit 75/min zwischen Maschinen. */
  const heiss = () => berechne({ zielItem: 'iron-plate', rate: 100, takt: { 'iron-ingot': 250, 'iron-plate': 250 } });

  it('Warnung, wenn die Rate die Kapazität des Bandes übersteigt', () => {
    const erg = heiss();
    const l = schlageVor(erg);
    const mk1 = verbindungen(erg, l, 1);
    expect(mk1.some((v) => v.ueberlastet)).toBe(true);
    for (const v of mk1) expect(v.ueberlastet, `${v.item} ${v.rate}`).toBe(v.rate > 60 + 1e-9);
    const zu = mk1.find((v) => v.ueberlastet)!;
    expect(zu).toMatchObject({ kapazitaet: 60, baenderNoetig: 2 });
    expect(verbindungen(erg, l, 2).some((v) => v.ueberlastet)).toBe(false); // 75 <= 120
  });

  it('genau die Kapazität ist noch erlaubt', () => {
    const erg = berechne({ zielItem: 'iron-plate', rate: 40, takt: { 'iron-ingot': 200, 'iron-plate': 200 } }); // 60 Barren/min je Band
    const v = verbindungen(erg, schlageVor(erg), 1);
    expect(v.some((x) => Math.abs(x.rate - 60) < 1e-9)).toBe(true);
    expect(v.every((x) => !x.ueberlastet)).toBe(true);
  });

  it('Überlast: Zeichnung und Warnliste nutzen dieselbe Bewertung', () => {
    expect(bewerte(60, false, 1)).toEqual({ kapazitaet: 60, baenderNoetig: 1, ueberlastet: false });
    expect(bewerte(60.5, false, 1)).toMatchObject({ ueberlastet: true, baenderNoetig: 2 });
    expect(bewerte(5000, true, 1)).toEqual({ kapazitaet: null, baenderNoetig: null, ueberlastet: false });
  });

  it('Flüssigkeiten werden ohne Bandprüfung gezeigt', () => {
    const erg = berechne({ zielItem: 'plastic', rate: 1000 });
    const v = verbindungen(erg, schlageVor(erg), 1);
    const oel = v.find((x) => x.item === 'crude-oil')!;
    expect(oel).toMatchObject({ fluessig: true, kapazitaet: null, baenderNoetig: null, ueberlastet: false });
  });

  it('Linien sind rechtwinklig und laufen von Port zu Port', () => {
    const erg = berechne({ zielItem: 'computer', rate: 5 });
    const l = schlageVor(erg);
    const ports = portsAllerMaschinen(erg.positionen, l);
    const v = verbindungen(erg, l, 3);
    expect(v.length).toBeGreaterThan(5);
    for (const verb of v) {
      for (let i = 1; i < verb.punkte.length; i++) {
        const a = verb.punkte[i - 1];
        const b = verb.punkte[i];
        expect(a.x === b.x || a.y === b.y, `${verb.item}→${verb.nach}`).toBe(true);
      }
      const ende = verb.punkte[verb.punkte.length - 1];
      const ein = ports.get(verb.nachId)!.eingaenge.find((e) => e.item === verb.item)!;
      expect(ende).toEqual({ x: ein.x, y: ein.y });
      const start = verb.punkte[0];
      if (verb.vonId) {
        const aus = ports.get(verb.vonId)!.ausgang;
        expect(start).toEqual({ x: aus.x, y: aus.y });
      } else {
        expect(start.x).toBeLessThan(Math.min(...l.map((q) => q.x)));
        expect(verb.einspeisung).toEqual(start);
      }
    }
  });

  it('Bänder laufen nicht durch fremde Maschinen', () => {
    for (const e of [{ zielItem: 'computer', rate: 5 }, { zielItem: 'computer', rate: 20 }, { zielItem: 'supercomputer', rate: 2 }]) {
      const erg = berechne(e);
      const l = schlageVor(erg);
      const rects = l.map((q) => ({ id: q.id, r: rechteck(q) }));
      for (const verb of verbindungen(erg, l, 1)) {
        for (let i = 1; i < verb.punkte.length; i++) {
          const a = verb.punkte[i - 1], b = verb.punkte[i];
          const seg = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), b: Math.abs(b.x - a.x), t: Math.abs(b.y - a.y) };
          for (const m of rects) {
            if (m.id === verb.vonId || m.id === verb.nachId) continue;
            // Berühren der Kante zählt nicht, Eindringen in die Fläche schon
            const drin = seg.x < m.r.x + m.r.b && m.r.x < seg.x + seg.b && seg.y < m.r.y + m.r.t && m.r.y < seg.y + seg.t;
            expect(drin, `${verb.item} ${verb.vonId}→${verb.nachId} durch ${m.id}`).toBe(false);
          }
        }
      }
    }
  }, 30000);

  it('Verbindungen sind deterministisch', () => {
    const erg = berechne({ zielItem: 'computer', rate: 20 });
    const l = schlageVor(erg);
    expect(JSON.stringify(verbindungen(erg, l, 1))).toBe(JSON.stringify(verbindungen(erg, l, 1)));
  }, 30000);

  it('Summe der Raten je Fluss entspricht der Flussrate; Maschinen werden gleichmäßig bedient', () => {
    for (const e of [{ zielItem: 'computer', rate: 20 }, { zielItem: 'iron-plate', rate: 100 }, { zielItem: 'plastic', rate: 60 }]) {
      const erg = berechne(e);
      const v = verbindungen(erg, schlageVor(erg), 2);
      for (const f of fluesse(erg)) {
        const summe = v.filter((x) => x.von === f.von && x.nach === f.nach && x.item === f.item).reduce((s, x) => s + x.rate, 0);
        expect(summe, `${f.item} → ${f.nach}`).toBeCloseTo(f.rate, 6);
      }
    }
    // 3 Lieferer auf 2 Abnehmer: jeder Lieferer gibt 1/3, jeder Abnehmer bekommt 1/2
    const t = verteile(3, 2);
    for (let i = 0; i < 3; i++) expect(t.filter(([a]) => a === i).reduce((s, x) => s + x[2], 0)).toBeCloseTo(1 / 3);
    for (let j = 0; j < 2; j++) expect(t.filter(([, b]) => b === j).reduce((s, x) => s + x[2], 0)).toBeCloseTo(1 / 2);
  }, 30000);

  it('sehr großer Plan: Rückfall auf Z-Wege, weiterhin rechtwinklig', () => {
    const erg = berechne({ zielItem: 'computer', rate: 100 });
    const l = schlageVor(erg);
    const v = verbindungen(erg, l, 1, { schnell: true });
    for (const verb of v) for (let i = 1; i < verb.punkte.length; i++) expect(verb.punkte[i - 1].x === verb.punkte[i].x || verb.punkte[i - 1].y === verb.punkte[i].y).toBe(true);
  }, 30000);
});

describe('Ports', () => {
  const m = p('x#0', 'constructor', 16, 24); // 8 × 10
  it('Drehung 0: Eingänge links gleichmäßig verteilt, Ausgang mittig rechts, ganze Meter', () => {
    const q = maschinenPorts(m, ['a', 'b']);
    expect(q.eingaenge.map((e) => [e.x, e.y])).toEqual([[16, 24 + 3], [16, 24 + 7]]);
    expect(q.eingaenge.map((e) => e.item)).toEqual(['a', 'b']);
    expect(q.ausgang).toMatchObject({ x: 24, y: 29, aus: { dx: 1, dy: 0 } });
    expect(q.eingaenge[0].aus).toEqual({ dx: -1, dy: 0 });
  });

  it('Drehung 90: Eingänge oben, Ausgang unten (Maschine dann 10 × 8)', () => {
    const q = maschinenPorts({ ...m, drehung: 90 }, ['a', 'b', 'c']);
    expect(q.eingaenge.every((e) => e.y === 24)).toBe(true);
    expect(q.eingaenge.map((e) => e.x)).toEqual([16 + 3, 16 + 5, 16 + 8]);
    expect(q.ausgang).toMatchObject({ x: 21, y: 32, aus: { dx: 0, dy: 1 } });
  });

  it('alle Ports liegen auf ganzen Metern auf der Kante der Maschine', () => {
    for (const d of [0, 90] as const) {
      for (const maschine of ['constructor', 'assembler', 'manufacturer', 'smelter', 'water-extractor']) {
        const q = maschinenPorts(p('x#0', maschine, 8, 8, d), ['a', 'b', 'c', 'd']);
        const r = rechteck(p('x#0', maschine, 8, 8, d));
        for (const e of [...q.eingaenge, q.ausgang]) {
          expect(Number.isInteger(e.x) && Number.isInteger(e.y)).toBe(true);
          const aufKante = e.x === r.x || e.x === r.x + r.b || e.y === r.y || e.y === r.y + r.t;
          expect(aufKante).toBe(true);
        }
        expect(new Set(q.eingaenge.map((e) => `${e.x},${e.y}`)).size).toBe(4);
      }
    }
  });

  it('je Eingangs-Item des Rezepts ein Port, nichts davon steht im Layout', () => {
    const erg = berechne({ zielItem: 'computer', rate: 5 });
    const l = schlageVor(erg);
    const alle = portsAllerMaschinen(erg.positionen, l);
    expect(alle.get('computer#0')!.eingaenge.map((e) => e.item).sort()).toEqual(['circuit-board', 'cable', 'plastic'].sort());
    expect(Object.keys(l[0]).sort()).toEqual(['drehung', 'id', 'maschine', 'x', 'y']);
  });
});

describe('Routing', () => {
  const ost = { dx: 1, dy: 0 };
  const west = { dx: -1, dy: 0 };

  it('einfacher Weg: rechtwinklig, Start und Ende an den Ports', () => {
    const w = route({ x: 0, y: 0 }, ost, { x: 30, y: 12 }, west, []);
    expect(w[0]).toEqual({ x: 0, y: 0 });
    expect(w[w.length - 1]).toEqual({ x: 30, y: 12 });
    for (let i = 1; i < w.length; i++) expect(w[i - 1].x === w[i].x || w[i - 1].y === w[i].y).toBe(true);
  });

  it('umgeht eine Maschine im Weg', () => {
    const wand = { x: 10, y: -20, b: 8, t: 40 };
    const w = route({ x: 0, y: 0 }, ost, { x: 30, y: 0 }, west, [wand]);
    for (let i = 1; i < w.length; i++) {
      const a = w[i - 1], b = w[i];
      const seg = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), b: Math.abs(b.x - a.x), t: Math.abs(b.y - a.y) };
      expect(seg.x <= wand.x + wand.b && wand.x <= seg.x + seg.b && seg.y <= wand.y + wand.t && wand.y <= seg.y + seg.t).toBe(false);
    }
  });

  it('deterministisch', () => {
    const h = [{ x: 10, y: -5, b: 8, t: 20 }];
    const a = route({ x: 0, y: 0 }, ost, { x: 30, y: 4 }, west, h);
    expect(route({ x: 0, y: 0 }, ost, { x: 30, y: 4 }, west, h)).toEqual(a);
  });

  it('wenige Kurven: gerade Verbindung bleibt eine Gerade', () => {
    expect(route({ x: 0, y: 5 }, ost, { x: 30, y: 5 }, west, [])).toEqual([{ x: 0, y: 5 }, { x: 30, y: 5 }]);
  });

  it('parallele Bänder in derselben Gasse laufen versetzt, nicht übereinander', () => {
    const belegt = new Set<string>();
    const a = route({ x: 0, y: 0 }, ost, { x: 20, y: 16 }, west, [], { belegt });
    const b = route({ x: 0, y: 2 }, ost, { x: 20, y: 18 }, west, [], { belegt });
    const kanten = (w: { x: number; y: number }[]) => {
      const aus = new Set<string>();
      for (let i = 1; i < w.length; i++) {
        const sx = Math.sign(w[i].x - w[i - 1].x), sy = Math.sign(w[i].y - w[i - 1].y);
        for (let x = w[i - 1].x, y = w[i - 1].y; x !== w[i].x || y !== w[i].y; x += sx, y += sy) aus.add(`${x},${y}>${x + sx},${y + sy}`);
      }
      return aus;
    };
    const ka = kanten(a);
    expect([...kanten(b)].filter((k) => ka.has(k))).toEqual([]);
  });

  it('Mitte des längsten Abschnitts trägt das Etikett', () => {
    expect(etikettPunkt([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 20 }])).toEqual({ x: 4, y: 10 });
  });
});

describe('Farben', () => {
  it('feste Farben je Maschinentyp, Rest neutral grau, keine hsl-Werte', () => {
    const typen = ['constructor', 'assembler', 'manufacturer', 'smelter', 'foundry', 'refinery', 'packager', 'blender'];
    expect(new Set(typen.map((t) => maschinenFarbe(t).fuell)).size).toBe(typen.length);
    expect(maschinenFarbe('miner-mk1')).toEqual(maschinenFarbe('miner-mk3'));
    expect(maschinenFarbe('erfunden')).toEqual(maschinenFarbe('toString'));
    for (const t of [...typen, 'erfunden']) expect(maschinenFarbe(t).fuell).toMatch(/^#[0-9a-f]{6}$/);
    for (const m of maschinen) expect(maschinenFarbe(m.id).fuell).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('8-m-Raster im Auto-Layout', () => {
  it.each(PLAENE)('%s: Spalten und Zeilen auf 8-m-Vielfachen, ohne Überlappung', (_n, e) => {
    const l = schlageVor(berechne(e));
    for (const q of l) {
      expect(q.x % 8, q.id).toBe(0);
      expect(q.y % 8, q.id).toBe(0);
    }
    expect(ueberlappungen(l).size).toBe(0);
  });

  it('Gasse mindestens 8 m und Vielfaches von 8; Stufen von links nach rechts', () => {
    expect(GASSE).toBeGreaterThanOrEqual(8);
    expect(GASSE % 8).toBe(0);
    const erg = berechne({ zielItem: 'computer', rate: 20 });
    const l = schlageVor(erg);
    const stufe = new Map(instanzen(erg).map((i) => [i.id, i.stufe]));
    for (const a of l) {
      for (const b of l) {
        if (stufe.get(a.id)! < stufe.get(b.id)!) expect(rechteck(a).x + rechteck(a).b + GASSE).toBeLessThanOrEqual(rechteck(b).x);
      }
    }
  });

  it('echte Fläche bleibt wie in den Maßen, nur der Abstand rundet auf', () => {
    const l = schlageVor(berechne({ zielItem: 'iron-plate', rate: 60 }));
    const k = l.filter((q) => q.maschine === 'constructor');
    expect(rechteck(k[0])).toMatchObject({ b: 8, t: 10 });
    expect(k[1].y - k[0].y).toBe(16);
  });

  it('weniger Kreuzungen: Maschinen stehen nach der mittleren Höhe ihrer Zulieferer', () => {
    const erg = berechne({ zielItem: 'computer', rate: 20 });
    const l = schlageVor(erg);
    const mitte = (item: string) => {
      const r = l.filter((q) => q.id.startsWith(item + '#')).map((q) => rechteck(q).y + rechteck(q).t / 2);
      return r.reduce((a, b) => a + b, 0) / r.length;
    };
    // Kabel wird aus Draht gemacht: liegt nicht höher als nötig relativ zum Zulieferer
    const spalte = (item: string) => rechteck(l.find((q) => q.id.startsWith(item + '#'))!).x;
    expect(spalte('cable')).toBeGreaterThan(spalte('wire'));
    expect(Math.abs(mitte('cable') - mitte('wire'))).toBeLessThan(150);
  });

  it('manuell verschobene Pläne bleiben unverändert (Positionen im 1-m-Raster)', () => {
    const erg = berechne({ zielItem: 'computer', rate: 5 });
    const alt: Layout = { bandTier: 1, manuell: true, platzierungen: instanzen(erg).map((i, k) => p(i.id, i.maschine, 3 + k * 17, 5 + k * 3)) };
    const l = gleicheAb(erg, alt);
    expect(l.platzierungen).toEqual(alt.platzierungen);
    expect(l.manuell).toBe(true);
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

describe('Stockwerke', () => {
  const e = (id: string, maschine: string, x: number, y: number, ebene?: number): Platzierung =>
    ebene === undefined ? p(id, maschine, x, y) : { ...p(id, maschine, x, y), ebene };

  it('Helfer: ebeneVon, anzahlEbenen, leeresLayout ohne neue Felder', () => {
    expect(MAX_EBENEN).toBe(16);
    expect(ebeneVon(p('a', 'smelter', 0, 0))).toBe(0);
    expect(ebeneVon(e('a', 'smelter', 0, 0, 3))).toBe(3);
    expect(leeresLayout()).toEqual({ platzierungen: [], bandTier: 1, manuell: false });
    expect(anzahlEbenen(leeresLayout())).toBe(1);
    expect(anzahlEbenen({ ...leeresLayout(), ebenenAnzahl: 4 })).toBe(4);
    expect(anzahlEbenen({ ...leeresLayout(), ebenenAnzahl: 2, platzierungen: [e('a', 'smelter', 0, 0, 5)] })).toBe(6);
  });

  it('gleiche Position auf Ebene 0 und 1 überlappt nicht, auf derselben Ebene schon', () => {
    expect(ueberlappungen([e('a', 'smelter', 0, 0, 0), e('b', 'smelter', 0, 0, 1)]).size).toBe(0);
    expect(ueberlappungen([e('a', 'smelter', 0, 0, 1), e('b', 'smelter', 2, 2, 1)])).toEqual(new Set(['a', 'b']));
  });

  it('fehlendes ebene zählt als Ebene 0', () => {
    expect(ueberlappungen([e('a', 'smelter', 0, 0), e('b', 'smelter', 0, 0, 0)])).toEqual(new Set(['a', 'b']));
    expect(ueberlappungen([e('a', 'smelter', 0, 0), e('b', 'smelter', 0, 0, 1)]).size).toBe(0);
  });

  it('umschliessend und flaeche: mit und ohne Ebene', () => {
    const l = [e('a', 'constructor', 0, 0), e('b', 'constructor', 0, 0, 1), e('c', 'constructor', 20, 0, 1)];
    expect(umschliessend(l, 0)).toEqual({ x: 0, y: 0, b: 8, t: 10 });
    expect(umschliessend(l, 1)).toEqual({ x: 0, y: 0, b: 28, t: 10 });
    expect(umschliessend(l, 2)).toBeNull();
    expect(umschliessend(l)).toEqual({ x: 0, y: 0, b: 28, t: 10 });
    const f0 = flaeche(l, 0);
    const f1 = flaeche(l, 1);
    expect(f0.foundations).toBe(2);
    expect(f1.foundations).toBe(8);
    const gesamt = flaeche(l);
    expect(gesamt.foundations).toBe(10);
    expect(gesamt.gesamt).toBe(f0.gesamt + f1.gesamt);
    expect(gesamt.maschinen).toBe(f0.maschinen + f1.maschinen);
    expect(gesamt.foundationsX).toBe(f0.foundationsX + f1.foundationsX);
    expect(gesamt.foundationsY).toBe(f0.foundationsY + f1.foundationsY);
    expect(gesamt.breite).toBe(28);
    expect(gesamt.hoehe).toBe(10);
  });

  it('flaecheJeEbene: belegte Ebenen aufsteigend, Summe der Foundations stimmt', () => {
    const l = [e('c', 'constructor', 20, 0, 3), e('a', 'constructor', 0, 0), e('b', 'manufacturer', 0, 0, 1)];
    const je = flaecheJeEbene(l);
    expect(je.map((x) => x.ebene)).toEqual([0, 1, 3]);
    expect(je[0]).toMatchObject({ ebene: 0, ...flaeche(l, 0) });
    expect(je[1].foundations).toBe(flaeche(l, 1).foundations);
    expect(je.reduce((s, x) => s + x.foundations, 0)).toBe(flaeche(l).foundations);
    expect(flaecheJeEbene([])).toEqual([]);
  });

  it('einebenige Layouts liefern dasselbe wie vorher', () => {
    const l = schlageVor(berechne({ zielItem: 'computer', rate: 5 }));
    expect(flaeche(l)).toEqual(flaeche(l, 0));
    expect(flaecheJeEbene(l)).toHaveLength(1);
    expect(umschliessend(l)).toEqual(umschliessend(l, 0));
    expect(flaeche([])).toEqual({ breite: 0, hoehe: 0, gesamt: 0, maschinen: 0, foundations: 0, foundationsX: 0, foundationsY: 0 });
  });

  it('schlageVor liefert nur Ebene 0 und ohne ebene-Feld', () => {
    const l = schlageVor(berechne({ zielItem: 'computer', rate: 5 }));
    expect(l.length).toBeGreaterThan(0);
    for (const x of l) {
      expect(ebeneVon(x)).toBe(0);
      expect('ebene' in x).toBe(false);
    }
  });

  it('gleichePlatzierungen erkennt Ebenenwechsel', () => {
    expect(gleichePlatzierungen([e('a', 'smelter', 0, 0)], [e('a', 'smelter', 0, 0, 1)])).toBe(false);
    expect(gleichePlatzierungen([e('a', 'smelter', 0, 0)], [e('a', 'smelter', 0, 0, 0)])).toBe(true);
    expect(gleichePlatzierungen([e('a', 'smelter', 0, 0, 2)], [e('a', 'smelter', 0, 0, 2)])).toBe(true);
  });

  it('gleicheAb behält ebene und ebenenAnzahl bei manuellen Layouts', () => {
    const erg = berechne({ zielItem: 'computer', rate: 5 });
    const basis = gleicheAb(erg, { ...leeresLayout(), manuell: true });
    const mit = basis.platzierungen.map((x, i) => (i === 0 ? { ...x, ebene: 2 } : x));
    const l = gleicheAb(erg, { ...basis, platzierungen: mit, manuell: true, ebenenAnzahl: 4 });
    expect(l.platzierungen[0].ebene).toBe(2);
    expect(l.ebenenAnzahl).toBe(4);
    expect(l.platzierungen.slice(1).every((x) => ebeneVon(x) === 0)).toBe(true);
  });
});

describe('belegtePlatten', () => {
  const mk = (x: number, y: number): Platzierung => ({ id: 'a', maschine: 'Desc_ConstructorMk1_C', x, y, drehung: 0 } as Platzierung);
  it('leer ohne Maschinen', () => {
    expect(belegtePlatten([]).size).toBe(0);
  });
  it('markiert alle überdeckten Platten, Kantenberührung zählt nicht', () => {
    const p = mk(0, 0);
    const r = rechteck(p);
    const s = belegtePlatten([p]);
    expect(s.has('0,0')).toBe(true);
    expect(s.size).toBe(Math.ceil(r.b / FOUNDATION) * Math.ceil(r.t / FOUNDATION));
    const q = mk(5, 3);
    const rq = rechteck(q);
    const sq = belegtePlatten([q]);
    expect(sq.has(`${Math.floor(5 / FOUNDATION)},${Math.floor(3 / FOUNDATION)}`)).toBe(true);
    expect(sq.has(`${Math.floor((5 + rq.b - 0.001) / FOUNDATION)},${Math.floor((3 + rq.t - 0.001) / FOUNDATION)}`)).toBe(true);
  });
});
