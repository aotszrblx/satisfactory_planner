// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KeyValueStore } from '../storage/speicher';
import { type Dialoge, starteApp } from './app';

class MemStore implements KeyValueStore {
  daten = new Map<string, string>();
  get length() {
    return this.daten.size;
  }
  key(i: number) {
    return [...this.daten.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.daten.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.daten.set(k, v);
  }
  removeItem(k: string) {
    this.daten.delete(k);
  }
  plaene() {
    return [...this.daten].filter(([k]) => k.startsWith('satplaner:plan:')).map(([, v]) => JSON.parse(v));
  }
}

let wurzel: HTMLElement;
let store: MemStore;
let ja: boolean;
let fragen: string[];

const dialoge: Dialoge = {
  frage: () => null,
  bestaetige: (t) => {
    fragen.push(t);
    return ja;
  },
};

function start() {
  document.body.innerHTML = '';
  wurzel = document.createElement('div');
  document.body.append(wurzel);
  starteApp(wurzel, { store, dialoge, download: () => {} });
}

const knopf = (text: string) => [...wurzel.querySelectorAll('button')].find((b) => b.textContent === text)!;
const oeffne = async () => {
  wurzel.querySelector<HTMLButtonElement>('#reiter-layout')!.click();
  await vi.advanceTimersByTimeAsync(0);
};
const svg = () => wurzel.querySelector<SVGSVGElement>('.layout-svg')!;
const gruppen = () => [...svg().querySelectorAll<SVGGElement>('g.maschine')];
const gruppe = (id: string) => gruppen().find((g) => g.getAttribute('data-id') === id)!;
const box = (id: string) => {
  const r = gruppe(id).querySelector('rect')!;
  return { x: Number(r.getAttribute('x')), y: Number(r.getAttribute('y')), b: Number(r.getAttribute('width')), t: Number(r.getAttribute('height')) };
};
const zoom = () => Number(/scale\(([\d.]+)\)/.exec(svg().querySelector('g')!.parentElement!.querySelector('g[transform]')!.getAttribute('transform')!)![1]);
const maus = (ziel: Element, typ: string, x: number, y: number) =>
  ziel.dispatchEvent(new MouseEvent(typ, { bubbles: true, clientX: x, clientY: y }));
/** Zieht eine Maschine um (dx, dy) Meter */
const ziehe = (id: string, dx: number, dy: number) => {
  const z = zoom();
  maus(gruppe(id).querySelector('rect')!, 'pointerdown', 100, 100);
  maus(svg(), 'pointermove', 100 + dx * z, 100 + dy * z);
  maus(svg(), 'pointerup', 100 + dx * z, 100 + dy * z);
};
const setze = (id: string, wert: string) => {
  const f = wurzel.querySelector<HTMLInputElement | HTMLSelectElement>(id)!;
  f.value = wert;
  f.dispatchEvent(new Event(f.tagName === 'SELECT' ? 'change' : 'input'));
};
const bandWahl = (tier: string) => {
  const s = wurzel.querySelector<HTMLSelectElement>('#layout-band')!;
  s.value = tier;
  s.dispatchEvent(new Event('change'));
};
const gespeichert = () => store.plaene()[0].daten.layout;

beforeEach(() => {
  vi.useFakeTimers();
  store = new MemStore();
  ja = true;
  fragen = [];
  history.replaceState(null, '', '/');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Layout-Ansicht', () => {
  it('zeigt Maschinen als Rechtecke, Fläche und Foundations', async () => {
    start();
    await oeffne();
    expect(wurzel.querySelector('.layoutansicht')!.hasAttribute('hidden')).toBe(false);
    expect(wurzel.querySelector('.rechner')!.hasAttribute('hidden')).toBe(true);
    expect(gruppen().length).toBeGreaterThan(2);
    const info = wurzel.querySelector('.layoutinfo')!.textContent!;
    expect(info).toMatch(/Fläche: .* m²/);
    expect(info).toMatch(/Foundations \(8 m\): \d+/);
    // Maschinen tragen Item- und Maschinenname als Text
    expect(svg().textContent).toContain('Iron Plate');
  });

  it('zeichnet ein Raster mit feinen und kräftigen Linien', async () => {
    start();
    await oeffne();
    expect(svg().querySelector('#raster1 path')).not.toBeNull();
    expect(svg().querySelector('#raster8 path')).not.toBeNull();
  });

  it('der erste Vorschlag wird gespeichert, ist aber noch nicht „manuell“', async () => {
    start();
    await oeffne();
    await vi.advanceTimersByTimeAsync(600);
    const l = gespeichert();
    expect(l.platzierungen.length).toBe(gruppen().length);
    expect(l.manuell).toBe(false);
  });

  it('Ziehen rastet auf ganze Meter ein, markiert das Layout als manuell und speichert', async () => {
    start();
    await oeffne();
    const id = gruppen()[0].getAttribute('data-id')!;
    const vorher = box(id);
    ziehe(id, 5, 3);
    const nachher = box(id);
    expect(nachher.x - vorher.x).toBe(5);
    expect(nachher.y - vorher.y).toBe(3);
    await vi.advanceTimersByTimeAsync(600);
    const l = gespeichert();
    expect(l.manuell).toBe(true);
    const p = l.platzierungen.find((q: { id: string }) => q.id === id);
    expect(p.x).toBe(nachher.x);
    expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true);
  });

  it('Klick ohne Bewegung ändert nichts', async () => {
    start();
    await oeffne();
    await vi.advanceTimersByTimeAsync(600);
    const id = gruppen()[0].getAttribute('data-id')!;
    ziehe(id, 0, 0);
    await vi.advanceTimersByTimeAsync(600);
    expect(gespeichert().manuell).toBe(false);
  });

  it('Drehen vertauscht Breite und Tiefe', async () => {
    start();
    await oeffne();
    const id = gruppen()[0].getAttribute('data-id')!;
    expect(knopf('Drehen (R)').disabled).toBe(true);
    maus(gruppe(id).querySelector('rect')!, 'pointerdown', 10, 10);
    maus(svg(), 'pointerup', 10, 10);
    const vorher = box(id);
    expect(knopf('Drehen (R)').disabled).toBe(false);
    knopf('Drehen (R)').click();
    const nachher = box(id);
    expect({ b: nachher.b, t: nachher.t }).toEqual({ b: vorher.t, t: vorher.b });
    await vi.advanceTimersByTimeAsync(600);
    const p = gespeichert().platzierungen.find((q: { id: string }) => q.id === id);
    expect(p.drehung).toBe(90);
    expect(gespeichert().manuell).toBe(true);
  });

  it('Taste R dreht die Auswahl, Pfeiltasten verschieben um 1 m', async () => {
    start();
    await oeffne();
    const id = gruppen()[0].getAttribute('data-id')!;
    maus(gruppe(id).querySelector('rect')!, 'pointerdown', 10, 10);
    maus(svg(), 'pointerup', 10, 10);
    const vorher = box(id);
    svg().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(box(id).x).toBe(vorher.x + 1);
    svg().dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }));
    expect(box(id).b).toBe(vorher.t);
  });

  it('Überlappung wird rot markiert und gemeldet', async () => {
    start();
    await oeffne();
    expect(svg().querySelector('.ueberlappt')).toBeNull();
    const [a, b] = gruppen().map((g) => g.getAttribute('data-id')!);
    const ba = box(a);
    const bb = box(b);
    ziehe(a, bb.x - ba.x, bb.y - ba.y);
    expect(gruppe(a).classList.contains('ueberlappt')).toBe(true);
    expect(gruppe(b).classList.contains('ueberlappt')).toBe(true);
    expect(wurzel.querySelector('.layouthinweise')!.textContent).toMatch(/überlappen/);
  });

  it('„Vorschlag neu berechnen“ fragt bei manuellen Änderungen nach', async () => {
    start();
    await oeffne();
    const id = gruppen()[0].getAttribute('data-id')!;
    const vorher = box(id);
    ziehe(id, 7, 0);
    ja = false;
    knopf('Vorschlag neu berechnen').click();
    expect(fragen).toHaveLength(1);
    expect(box(id).x).toBe(vorher.x + 7);
    ja = true;
    knopf('Vorschlag neu berechnen').click();
    expect(fragen).toHaveLength(2);
    expect(box(id)).toEqual(vorher);
    await vi.advanceTimersByTimeAsync(600);
    expect(gespeichert().manuell).toBe(false);
  });

  it('ohne manuelle Änderung fragt „neu berechnen“ nicht nach', async () => {
    start();
    await oeffne();
    knopf('Vorschlag neu berechnen').click();
    expect(fragen).toHaveLength(0);
  });

  it('Layout überlebt einen Neustart', async () => {
    start();
    await oeffne();
    const id = gruppen()[0].getAttribute('data-id')!;
    const vorher = box(id);
    ziehe(id, 6, 2);
    await vi.advanceTimersByTimeAsync(600);
    start();
    await oeffne();
    expect(box(id).x).toBe(vorher.x + 6);
    expect(box(id).y).toBe(vorher.y + 2);
  });

  it('Planänderung: verschobene Maschinen bleiben, neue kommen dazu', async () => {
    start();
    await oeffne();
    const id = gruppen()[0].getAttribute('data-id')!;
    const vorher = box(id);
    const anzahlVorher = gruppen().length;
    ziehe(id, 0, 100);
    wurzel.querySelector<HTMLButtonElement>('#reiter-rechner')!.click();
    const r = wurzel.querySelector<HTMLInputElement>('#rate')!;
    r.value = '600';
    r.dispatchEvent(new Event('input'));
    await oeffne();
    expect(gruppen().length).toBeGreaterThan(anzahlVorher);
    expect(box(id).x).toBe(vorher.x);
    expect(box(id).y).toBe(vorher.y + 100);
    expect(svg().querySelector('.ueberlappt')).toBeNull();
  });

  it('Bandwarnung: Mk.1 reicht für 90/min nicht, Mk.2 schon', async () => {
    start();
    await oeffne();
    const hinweise = () => wurzel.querySelector('.layouthinweise')!.textContent!;
    expect(hinweise()).toMatch(/Bandkapazität überschritten/);
    expect(svg().querySelector('.band.ueberlastet')).not.toBeNull();
    bandWahl('2');
    expect(hinweise()).not.toMatch(/Bandkapazität überschritten/);
    expect(svg().querySelector('.band.ueberlastet')).toBeNull();
    await vi.advanceTimersByTimeAsync(600);
    expect(gespeichert().bandTier).toBe(2);
    expect(gespeichert().manuell).toBe(false);
  });

  it('Bänder sind mit Item und Rate beschriftet', async () => {
    start();
    await oeffne();
    const texte = [...svg().querySelectorAll('.bandtext')].map((t) => t.textContent!);
    expect(texte.some((t) => /Iron Ingot 90\/min/.test(t))).toBe(true);
  });

  it('Maximalhöhe bricht Spalten um', async () => {
    start();
    await oeffne();
    const hoch = (h: string) => {
      setze('#layout-hoehe', h);
      return Math.max(...gruppen().map((g) => box(g.getAttribute('data-id')!).y + box(g.getAttribute('data-id')!).t));
    };
    const r = wurzel.querySelector<HTMLButtonElement>('#reiter-rechner')!;
    r.click();
    const rate = wurzel.querySelector<HTMLInputElement>('#rate')!;
    rate.value = '600';
    rate.dispatchEvent(new Event('input'));
    await oeffne();
    const hoehe64 = hoch('64');
    const hoehe32 = hoch('32');
    expect(hoehe32).toBeLessThanOrEqual(hoehe64);
  });

  it('Rate 0: klare Meldung statt Absturz', async () => {
    start();
    const r = wurzel.querySelector<HTMLInputElement>('#rate')!;
    r.value = '0';
    r.dispatchEvent(new Event('input'));
    await oeffne();
    expect(gruppen()).toHaveLength(0);
    expect(wurzel.querySelector('.layoutansicht .meldung')!.textContent).toMatch(/Kein Layout möglich.*Rate/);
  });

  it('Standardmaß wird erklärt', async () => {
    start();
    await oeffne();
    // Alle Maschinen der Standardkette haben ein Maß
    expect(wurzel.querySelector('.layouthinweise .hinweis')).toBeNull();
  });
});
