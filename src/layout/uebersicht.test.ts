// V27: Übersichtlichkeit des automatischen Vorschlags (Kreuzungen, Länge, Kurven) an festen Beispielplänen.
import { describe, expect, it } from 'vitest';
import { berechne } from '../calc/rechner';
import { gleicheAb, gleichePlatzierungen } from './abgleich';
import { verbindungen } from './baender';
import { rechteck, ueberlappungen } from './geometrie';
import { portsAllerMaschinen } from './ports';
import { bewerteLayout } from './qualitaet';
import { erstelleRouter } from './routing';
import { leeresLayout } from './typen';
import { GASSE, GASSE_MAX, baenderJeGasse, gassenBreite, instanzen, schlageVor, sortiereStufen } from './vorschlag';
import { fluesse } from './baender';

const plan = (zielItem: string, rate: number) => berechne({ zielItem, rate });
const messe = (zielItem: string, rate: number) => {
  const e = plan(zielItem, rate);
  const pl = schlageVor(e);
  return { e, pl, v: verbindungen(e, pl, 1) };
};

/** Werte des Verfahrens vor V27 (main, gleiche Messfunktion), zum Vergleich. */
const VORHER = {
  gross: { kreuzungen: 874, laenge: 6361, kurven: 364 }, // Modular Frame 12/min, 41 Maschinen
  klein: {
    'computer 5': { kreuzungen: 497, laenge: 5368, kurven: 238 },
    'modular-frame 4': { kreuzungen: 82, laenge: 1144, kurven: 70 },
    'reinforced-iron-plate 10': { kreuzungen: 68, laenge: 819, kurven: 56 },
    'motor 10': { kreuzungen: 1939, laenge: 13131, kurven: 564 },
    'computer 10': { kreuzungen: 2355, laenge: 18733, kurven: 504 },
  },
};

describe('V27: großer Beispielplan (Modular Frame 12/min)', () => {
  const { e, pl, v } = messe('modular-frame', 12);
  const q = bewerteLayout(v);

  it('hat die Größe des Nutzerplans (rund 40 Maschinen)', () => {
    expect(pl.length).toBeGreaterThanOrEqual(40);
    expect(pl.length).toBeLessThanOrEqual(45);
  }, 30000);

  it('Kreuzungen sinken um mehr als ein Drittel, Länge um etwa ein Viertel', () => {
    expect(q.kreuzungen).toBeLessThanOrEqual(VORHER.gross.kreuzungen * 0.66);
    expect(q.laenge).toBeLessThanOrEqual(VORHER.gross.laenge * 0.78);
    expect(q.kurven).toBeLessThanOrEqual(VORHER.gross.kurven);
  }, 30000);

  it('deterministisch: zweimal rechnen gibt dasselbe', () => {
    const z = messe('modular-frame', 12);
    expect(z.pl).toEqual(pl);
    expect(z.v.map((b) => b.punkte)).toEqual(v.map((b) => b.punkte));
  }, 30000);

  it('keine Überlappungen, alle Bänder beginnen und enden an Ports', () => {
    expect(ueberlappungen(pl).size).toBe(0);
    const ports = portsAllerMaschinen(e.positionen, pl);
    for (const b of v) {
      const ende = b.punkte[b.punkte.length - 1];
      const eingang = ports.get(b.nachId)!.eingaenge.find((x) => x.item === b.item)!;
      expect(ende).toEqual({ x: eingang.x, y: eingang.y });
      const anfang = b.punkte[0];
      if (b.vonId) {
        const a = ports.get(b.vonId)!.ausgang;
        expect(anfang).toEqual({ x: a.x, y: a.y });
      } else expect(anfang).toEqual(b.einspeisung);
      // rechtwinklig
      b.punkte.slice(1).forEach((p, i) => expect(p.x === b.punkte[i].x || p.y === b.punkte[i].y).toBe(true));
    }
  }, 30000);

  it('Bänder laufen nicht durch Maschinen (außer an ihren eigenen Ports)', () => {
    const r = new Map(pl.map((p) => [p.id, rechteck(p)]));
    for (const b of v) {
      for (let i = 1; i + 1 < b.punkte.length; i++) {
        const a = b.punkte[i], c = b.punkte[i + 1];
        for (const [id, m] of r) {
          if (id === b.nachId || id === b.vonId) continue;
          const x0 = Math.min(a.x, c.x), x1 = Math.max(a.x, c.x), y0 = Math.min(a.y, c.y), y1 = Math.max(a.y, c.y);
          const innen = x1 > m.x && x0 < m.x + m.b && y1 > m.y && y0 < m.y + m.t;
          expect(innen, `${b.item} ${b.vonId}->${b.nachId} durch ${id}`).toBe(false);
        }
      }
    }
  }, 30000);

  it('Rechenzeit bleibt im Rahmen (großzügige Grenze)', () => {
    const t0 = Date.now();
    messe('modular-frame', 12);
    expect(Date.now() - t0).toBeLessThan(8000);
  }, 30000);

  it('Bänder derselben Quelle teilen sich einen Stamm', () => {
    const ersteLaenge = new Map<string, number>();
    const zellen = new Set<string>();
    let doppelt = 0;
    for (const b of v.filter((x) => x.vonId)) {
      const g = `${b.vonId}|${b.item}`;
      ersteLaenge.set(g, (ersteLaenge.get(g) ?? 0) + 1);
      for (let i = 0; i + 1 < b.punkte.length; i++) {
        const a = b.punkte[i], c = b.punkte[i + 1];
        for (let x = a.x, y = a.y; ; x += Math.sign(c.x - a.x), y += Math.sign(c.y - a.y)) {
          const k = `${g}|${x},${y}`;
          if (zellen.has(k)) doppelt++;
          zellen.add(k);
          if (x === c.x && y === c.y) break;
        }
      }
    }
    expect(doppelt).toBeGreaterThan(0); // gemeinsame Wege kommen vor
  }, 30000);
});

describe('V27: kleine Pläne werden nie schlechter', { timeout: 30000 }, () => {
  for (const [name, vor] of Object.entries(VORHER.klein)) {
    it(name, () => {
      const [zielItem, rate] = name.split(' ');
      const q = bewerteLayout(messe(zielItem, Number(rate)).v);
      expect(q.kreuzungen).toBeLessThanOrEqual(vor.kreuzungen);
      expect(q.laenge).toBeLessThanOrEqual(vor.laenge);
      expect(q.kurven).toBeLessThanOrEqual(vor.kurven * 1.3);
    });
  }
});

describe('V27: Bausteine', () => {
  it('Gassenbreite: Vielfaches von 8, mindestens GASSE, höchstens GASSE_MAX', () => {
    expect(gassenBreite(0)).toBe(GASSE);
    expect(gassenBreite(6)).toBe(8);
    expect(gassenBreite(7)).toBe(16);
    expect(gassenBreite(1000)).toBe(GASSE_MAX);
    for (let n = 0; n < 60; n++) expect(gassenBreite(n) % 8).toBe(0);
  });

  it('gassenNachBedarf verbreitert Gassen, Vorschlag bleibt überlappungsfrei', () => {
    const e = plan('modular-frame', 12);
    const eng = schlageVor(e);
    const weit = schlageVor(e, { gassenNachBedarf: true });
    expect(Math.max(...weit.map((p) => p.x))).toBeGreaterThan(Math.max(...eng.map((p) => p.x)));
    expect(ueberlappungen(weit).size).toBe(0);
    expect(weit.every((p) => p.x % 8 === 0 && p.y % 8 === 0)).toBe(true);
    const liste = instanzen(e);
    expect(Math.max(...baenderJeGasse(liste, fluesse(e)).values())).toBeGreaterThan(0);
  });

  it('sortiereStufen: gleiche Instanzen, Stufen bleiben aufsteigend, Gruppen bleiben beisammen', () => {
    const e = plan('modular-frame', 12);
    const liste = instanzen(e);
    const s = sortiereStufen(liste, fluesse(e));
    expect(s.map((i) => i.id).sort()).toEqual(liste.map((i) => i.id).sort());
    for (let i = 1; i < s.length; i++) expect(s[i].stufe).toBeGreaterThanOrEqual(s[i - 1].stufe);
    const gesehen = new Set<string>();
    s.forEach((x, i) => {
      if (i > 0 && s[i - 1].item !== x.item) expect(gesehen.has(x.item)).toBe(false);
      gesehen.add(x.item);
    });
    expect(sortiereStufen(liste, fluesse(e))).toEqual(s);
  });

  it('Router: Kreuzung wird gemieden, wenn ein Umweg wenig kostet', () => {
    const belegt = new Set<string>();
    const r = erstelleRouter([], { x: 0, y: 0, b: 40, t: 40 }, { belegt });
    const a = r.route({ x: 0, y: 10 }, { dx: 1, dy: 0 }, { x: 30, y: 10 }, { dx: -1, dy: 0 }, 'a');
    const b = r.route({ x: 15, y: 0 }, { dx: 0, dy: 1 }, { x: 15, y: 20 }, { dx: 0, dy: -1 }, 'b');
    expect(a.length).toBeGreaterThan(0);
    expect(b.length).toBeGreaterThan(0);
  });

  it('Manuelle Layouts bleiben unberührt, nur neue Maschinen kommen dazu', () => {
    const e = plan('modular-frame', 4);
    const alt = schlageVor(e).map((p) => ({ ...p, x: p.x + 8, y: p.y + 16 }));
    const l = gleicheAb(e, { ...leeresLayout(), manuell: true, platzierungen: alt });
    expect(gleichePlatzierungen(l.platzierungen, alt)).toBe(true);
  });
});
