// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import css from '../style.css?raw';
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
const maus = (ziel: Element, typ: string, x: number, y: number, shiftKey = false) =>
  ziel.dispatchEvent(new MouseEvent(typ, { bubbles: true, clientX: x, clientY: y, shiftKey }));
/** Zieht eine Maschine um (dx, dy) Meter; mit `fein` (Umschalt) auf 1 m genau */
const ziehe = (id: string, dx: number, dy: number, fein = false) => {
  const z = zoom();
  maus(gruppe(id).querySelector('rect')!, 'pointerdown', 100, 100);
  maus(svg(), 'pointermove', 100 + dx * z, 100 + dy * z, fein);
  maus(svg(), 'pointerup', 100 + dx * z, 100 + dy * z, fein);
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
const klickMenue = async (text: string) => {
  [...wurzel.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((b) => b.textContent === text)!.click();
  await vi.advanceTimersByTimeAsync(0);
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

  it('zeichnet Bodenplatten-Kacheln, Fugen und feine Linien erst bei Zoom', async () => {
    start();
    await oeffne();
    // Ein Pattern und ein einziges Rechteck, nicht eines je Platte
    expect(svg().querySelectorAll('pattern#bodenplatten').length).toBe(1);
    expect(svg().querySelectorAll('rect.bodenplatten').length).toBe(1);
    expect(svg().querySelector('rect.bodenplatten')!.getAttribute('fill')).toBe('url(#bodenplatten)');
    // Wirksame Füllung: CSS schlägt das fill-Attribut, also darf keine CSS-Regel auf die Muster-Variante eine Füllung setzen
    const el = svg().querySelector('rect.bodenplatten')!;
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/(^|[^\w-])fill\s*:/.test(m[2])) continue;
      for (const sel of m[1].split(',').map((s: string) => s.trim())) {
        if (/^[.#\w\-\s>:]+$/.test(sel)) expect(el.matches(sel), `CSS-Regel "${sel}" überschreibt die Muster-Füllung`).toBe(false);
      }
    }
    expect(svg().querySelector('.raster-stark')).not.toBeNull();
    // Belegte Platten sind markiert
    expect(svg().querySelectorAll('.platte-belegt').length).toBeGreaterThan(0);
    // 1-m-Linien erst bei starkem Zoom
    expect(svg().querySelector('.raster-fein')).toBeNull();
    for (let i = 0; i < 12 && !svg().querySelector('.raster-fein'); i++) knopf('+').click();
    expect(svg().querySelector('.raster-fein')).not.toBeNull();
  });

  it('der erste Vorschlag wird gespeichert, ist aber noch nicht „manuell“', async () => {
    start();
    await oeffne();
    await vi.advanceTimersByTimeAsync(600);
    const l = gespeichert();
    expect(l.platzierungen.length).toBe(gruppen().length);
    expect(l.manuell).toBe(false);
  });

  it('Ziehen rastet auf 8 m ein (Umschalt: 1 m), markiert das Layout als manuell und speichert', async () => {
    start();
    await oeffne();
    const id = gruppen()[0].getAttribute('data-id')!;
    const vorher = box(id);
    ziehe(id, 11, 16);
    const nachher = box(id);
    expect(nachher.x - vorher.x).toBe(8); // 11 m -> nächstes 8-m-Raster
    expect(nachher.y - vorher.y).toBe(16);
    expect(nachher.x % 8).toBe(0);
    ziehe(id, 5, 3, true);
    expect(box(id).x - nachher.x).toBe(5);
    expect(box(id).y - nachher.y).toBe(3);
    await vi.advanceTimersByTimeAsync(600);
    const l = gespeichert();
    expect(l.manuell).toBe(true);
    const p = l.platzierungen.find((q: { id: string }) => q.id === id);
    expect(p.x).toBe(box(id).x);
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
    ziehe(id, 8, 0);
    ja = false;
    knopf('Vorschlag neu berechnen').click();
    expect(fragen).toHaveLength(1);
    expect(box(id).x).toBe(vorher.x + 8);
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
    ziehe(id, 8, 16);
    ziehe(id, 6, 2, true);
    await vi.advanceTimersByTimeAsync(600);
    start();
    await oeffne();
    expect(box(id).x).toBe(vorher.x + 14);
    expect(box(id).y).toBe(vorher.y + 18);
  });

  it('Planänderung: verschobene Maschinen bleiben, neue kommen dazu', async () => {
    start();
    await oeffne();
    const id = gruppen()[0].getAttribute('data-id')!;
    const vorher = box(id);
    const anzahlVorher = gruppen().length;
    ziehe(id, 0, 96);
    wurzel.querySelector<HTMLButtonElement>('#reiter-rechner')!.click();
    const r = wurzel.querySelector<HTMLInputElement>('#rate')!;
    r.value = '600';
    r.dispatchEvent(new Event('input'));
    await oeffne();
    expect(gruppen().length).toBeGreaterThan(anzahlVorher);
    expect(box(id).x).toBe(vorher.x);
    expect(box(id).y).toBe(vorher.y + 96);
    expect(svg().querySelector('.ueberlappt')).toBeNull();
  });

  /** Plan mit übertakteten Maschinen: Eisenplatte 100/min bei 250 % Takt, ein Band je Maschine > 60/min. */
  const ueberlastPlan = () => {
    setze('#rate', '100');
    setze('input[aria-label="Takt Iron Ingot in Prozent"]', '250');
    setze('input[aria-label="Takt Iron Plate in Prozent"]', '250');
  };

  it('Bandwarnung: Mk.1 reicht nicht, Mk.2 schon; Markierung direkt am Band', async () => {
    start();
    ueberlastPlan();
    await oeffne();
    const hinweise = () => wurzel.querySelector('.layouthinweise')!.textContent!;
    expect(hinweise()).toMatch(/Bandkapazität überschritten/);
    expect(svg().querySelector('.band.ueberlastet')).not.toBeNull();
    // "!"-Etikett mit Hintergrund am Band, kein loser Text
    const etikett = svg().querySelector('.bandetikett.ueberlastet')!;
    expect(etikett.querySelector('.warnzeichen')!.textContent).toBe('!');
    expect(etikett.querySelectorAll('rect.etikett-hg').length).toBe(2);
    // Zeichnung und Warnliste zählen gleich
    const n = svg().querySelectorAll('.band.ueberlastet').length;
    expect(wurzel.querySelectorAll('.bandwarnung li')).toHaveLength(n);
    expect(Number(Number(svg().querySelector('.band.ueberlastet polyline')!.getAttribute('stroke-width')))).toBeGreaterThan(0.5);
    bandWahl('2');
    expect(hinweise()).not.toMatch(/Bandkapazität überschritten/);
    expect(svg().querySelector('.band.ueberlastet')).toBeNull();
    await vi.advanceTimersByTimeAsync(600);
    expect(gespeichert().bandTier).toBe(2);
    expect(gespeichert().manuell).toBe(false);
  });

  it('Bänder tragen die Rate als Etikett, das Item steht im Tooltip', async () => {
    start();
    await oeffne();
    const etiketten = [...svg().querySelectorAll('.bandetikett')];
    expect(etiketten.length).toBeGreaterThan(2);
    expect(etiketten.some((e) => /^\d+(,\d+)?\/min$/.test(e.querySelector('.bandtext')!.textContent!))).toBe(true);
    expect(etiketten.some((e) => /Iron Ingot: \d/.test(e.querySelector('title')!.textContent!))).toBe(true);
    // Zufuhr von außen: Item-Name am Einspeisepunkt
    expect(svg().textContent).toContain('Iron Ore');
  });

  it('Maschinen sind nach Typ eingefärbt und tragen Ports', async () => {
    start();
    await oeffne();
    const fuellung = (id: string) => gruppe(id).querySelector('rect')!.getAttribute('fill')!;
    for (const g of gruppen()) expect(fuellung(g.getAttribute('data-id')!)).toMatch(/^#[0-9a-f]{6}$/);
    expect(svg().querySelectorAll('.port-ein').length).toBeGreaterThan(0);
    expect(svg().querySelectorAll('.port-aus')).toHaveLength(gruppen().length);
  });

  it('alter Plan im Format von main (manuell, 1-m-Positionen) lädt unverändert', async () => {
    start();
    await oeffne();
    await vi.advanceTimersByTimeAsync(600);
    const roh = [...store.daten].find(([k]) => k.startsWith('satplaner:plan:'))!;
    const plan = JSON.parse(roh[1]);
    const alt = {
      bandTier: 2,
      manuell: true,
      platzierungen: plan.daten.layout.platzierungen.map((q: { id: string }, i: number) => ({ ...q, x: 3 + i * 13, y: 5 + i * 7, drehung: i % 2 ? 90 : 0 })),
    };
    plan.daten.layout = alt;
    store.setItem(roh[0], JSON.stringify(plan));
    start();
    await oeffne();
    for (const q of alt.platzierungen) {
      const b = box(q.id);
      expect([b.x, b.y]).toEqual([q.x, q.y]);
    }
    await vi.advanceTimersByTimeAsync(600);
    expect(gespeichert()).toEqual(alt);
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

  describe('Legende', () => {
    const legende = () => wurzel.querySelector<HTMLDetailsElement>('details.layoutlegende')!;
    const eintraege = () => [...legende().querySelectorAll('li')].map((l) => l.textContent!);

    it('ist ein <details> mit Summary, zeigt nur platzierte Typen und die Port-Symbole', async () => {
      start();
      await oeffne();
      expect(legende().tagName).toBe('DETAILS');
      expect(legende().querySelector('summary')!.textContent).toBe('Legende');
      expect(legende().hidden).toBe(false);
      const e = eintraege();
      expect(e).toContain('Constructor');
      expect(e).toContain('Smelter');
      expect(e).not.toContain('Manufacturer');
      expect(e).not.toContain('Überlappt');
      expect(e).toContain('Eingang');
      expect(e).toContain('Ausgang');
      expect(legende().querySelector('.port-ein')).not.toBeNull();
      expect(legende().querySelector('.port-aus')).not.toBeNull();
      expect(svg().nextElementSibling).toBe(legende());
    });

    it('Überlast-Eintrag nur bei überlastetem Band', async () => {
      start();
      await oeffne();
      expect(eintraege().some((t) => /Überlast/.test(t))).toBe(false);
      setze('#rate', '100');
      setze('input[aria-label="Takt Iron Ingot in Prozent"]', '250');
      setze('input[aria-label="Takt Iron Plate in Prozent"]', '250');
      await oeffne();
      expect(eintraege()).toContain('Überlast: rot = schneller als Band Mk.1');
      expect(legende().querySelector('.band.ueberlastet')).not.toBeNull();
      bandWahl('2');
      expect(eintraege().some((t) => /Überlast/.test(t))).toBe(false);
    });

    it('Eintrag „Überlappt“ bei Kollision', async () => {
      start();
      await oeffne();
      const [a, b] = gruppen().map((g) => g.getAttribute('data-id')!);
      ziehe(a, box(b).x - box(a).x, box(b).y - box(a).y);
      expect(eintraege()).toContain('Überlappt');
    });

    it('Offen-Zustand bleibt nach Zoom und Neuzeichnen', async () => {
      start();
      await oeffne();
      const vorher = legende();
      expect(vorher.open).toBe(false);
      vorher.open = true;
      knopf('+').click();
      knopf('Einpassen').click();
      expect(legende()).toBe(vorher);
      expect(legende().open).toBe(true);
    });

    it('bei Rechenfehler versteckt', async () => {
      start();
      setze('#rate', '0');
      await oeffne();
      expect(legende().hidden).toBe(true);
      expect(legende().querySelectorAll('li')).toHaveLength(0);
    });
  });
  describe('Rückgängig', () => {
    const taste = (key: string, opt: KeyboardEventInit = {}, ziel: Element = svg()) =>
      ziel.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opt }));
    const waehle = (id: string) => {
      maus(gruppe(id).querySelector('rect')!, 'pointerdown', 10, 10);
      maus(svg(), 'pointerup', 10, 10);
    };

    it('Verschieben: Strg+Z stellt die alte Position her, Strg+Y und Strg+Umschalt+Z die neue', async () => {
      start();
      await oeffne();
      const id = gruppen()[0].getAttribute('data-id')!;
      const alt = box(id);
      ziehe(id, 8, 16);
      const neu = box(id);
      expect(neu).not.toEqual(alt);
      taste('z', { ctrlKey: true });
      expect(box(id)).toEqual(alt);
      await vi.advanceTimersByTimeAsync(600);
      const p = () => gespeichert().platzierungen.find((q: { id: string }) => q.id === id);
      expect(p().x).toBe(alt.x);
      taste('y', { ctrlKey: true });
      expect(box(id)).toEqual(neu);
      taste('z', { ctrlKey: true });
      taste('Z', { ctrlKey: true, shiftKey: true });
      expect(box(id)).toEqual(neu);
      await vi.advanceTimersByTimeAsync(600);
      expect(p().x).toBe(neu.x);
    });

    it('Auto-Layout: Strg+Z bringt die manuelle Position und das manuell-Flag zurück', async () => {
      start();
      await oeffne();
      const id = gruppen()[0].getAttribute('data-id')!;
      const vorschlag = box(id);
      ziehe(id, 8, 0);
      const manuell = box(id);
      knopf('Vorschlag neu berechnen').click();
      expect(box(id)).toEqual(vorschlag);
      taste('z', { ctrlKey: true });
      expect(box(id)).toEqual(manuell);
      await vi.advanceTimersByTimeAsync(600);
      expect(gespeichert().manuell).toBe(true);
    });

    it('Drehen lässt sich zurücknehmen', async () => {
      start();
      await oeffne();
      const id = gruppen()[0].getAttribute('data-id')!;
      waehle(id);
      const vorher = box(id);
      knopf('Drehen (R)').click();
      expect(box(id).b).toBe(vorher.t);
      taste('z', { metaKey: true });
      expect(box(id)).toEqual(vorher);
      expect(gruppe(id).classList.contains('gewaehlt')).toBe(true);
    });

    it('Knöpfe sind anfangs gesperrt und nach einer Änderung aktiv', async () => {
      start();
      await oeffne();
      expect(knopf('Rückgängig').disabled).toBe(true);
      expect(knopf('Wiederherstellen').disabled).toBe(true);
      ziehe(gruppen()[0].getAttribute('data-id')!, 8, 0);
      expect(knopf('Rückgängig').disabled).toBe(false);
      knopf('Rückgängig').click();
      expect(knopf('Rückgängig').disabled).toBe(true);
      expect(knopf('Wiederherstellen').disabled).toBe(false);
    });

    it('Strg+Z im Maximalhöhe-Feld lässt das Layout in Ruhe', async () => {
      start();
      await oeffne();
      const id = gruppen()[0].getAttribute('data-id')!;
      ziehe(id, 8, 0);
      const neu = box(id);
      const feld = wurzel.querySelector<HTMLInputElement>('#layout-hoehe')!;
      taste('z', { ctrlKey: true }, feld);
      expect(box(id)).toEqual(neu);
    });

    it('nur 20 Schritte lassen sich zurücknehmen', async () => {
      start();
      await oeffne();
      const id = gruppen()[0].getAttribute('data-id')!;
      waehle(id);
      const start0 = box(id);
      for (let i = 0; i < 25; i++) taste('ArrowRight');
      expect(box(id).x).toBe(start0.x + 25);
      for (let i = 0; i < 30; i++) taste('z', { ctrlKey: true });
      expect(box(id).x).toBe(start0.x + 5);
    });

    it('Zurück in den Reiter mit gleichem Plan behält den Verlauf', async () => {
      start();
      await oeffne();
      ziehe(gruppen()[0].getAttribute('data-id')!, 8, 0);
      expect(knopf('Rückgängig').disabled).toBe(false);
      // Reiter wechseln und zurück mit gleichem Plan: Verlauf bleibt
      wurzel.querySelector<HTMLButtonElement>('#reiter-rechner')?.click();
      await oeffne();
      expect(knopf('Rückgängig').disabled).toBe(false);
    });
  });

  describe('Bild-Export', () => {
    let dateien: { name: string; inhalt: string; mime?: string }[];
    let planFrage: string | null;
    const startMitDownload = () => {
      document.body.innerHTML = '';
      wurzel = document.createElement('div');
      document.body.append(wurzel);
      dateien = [];
      starteApp(wurzel, {
        store,
        dialoge: { frage: () => planFrage, bestaetige: () => true },
        download: (name, inhalt, mime) => dateien.push({ name, inhalt, mime }),
      });
    };
    const speichereBild = () => knopf('Als Bild speichern').click();
    const exportiert = () => {
      speichereBild();
      expect(dateien).toHaveLength(1);
      return dateien[dateien.length - 1];
    };
    const parse = (inhalt: string) => new DOMParser().parseFromString(inhalt, 'image/svg+xml');

    beforeEach(() => {
      planFrage = null;
    });

    it('lädt ein gültiges, eigenständiges SVG herunter', async () => {
      startMitDownload();
      await oeffne();
      const d = exportiert();
      expect(d.name).toBe('Plan-1.layout.svg');
      expect(d.mime).toBe('image/svg+xml');
      const doc = parse(d.inhalt);
      expect(doc.querySelector('parsererror')).toBeNull();
      const w = doc.documentElement;
      expect(w.tagName).toBe('svg');
      expect(w.getAttribute('xmlns')).toBe('http://www.w3.org/2000/svg');
      expect(w.getAttribute('viewBox')).toMatch(/^-?[\d.]+ -?[\d.]+ [\d.]+ [\d.]+$/);
      expect(Number(w.getAttribute('width'))).toBeGreaterThan(0);
      expect(Number(w.getAttribute('height'))).toBeGreaterThan(0);
      expect(w.querySelector('style')!.textContent).toContain('.band polyline');
      expect(w.querySelector('style')!.textContent).not.toContain('var(');
      expect(w.querySelectorAll('g.maschine rect')).toHaveLength(gruppen().length);
      expect(w.querySelectorAll('polyline').length).toBeGreaterThan(0);
      expect(w.querySelector('.port-ein')).not.toBeNull();
      expect(w.querySelector('.legendentext')).not.toBeNull();
      const legendeTexte = [...w.querySelectorAll('.legendentext')].map((t) => t.textContent);
      expect(legendeTexte).toContain('Constructor');
      expect(legendeTexte).toContain('Eingang');
      expect(legendeTexte).toContain('Band');
      expect(w.querySelector('g[transform]')).toBeNull();
      expect(w.querySelector('.raster-stark')).toBeNull();
      expect(w.querySelector('rect')!.getAttribute('fill')).toBe('#14171c');
    });

    it('enthält keine Auswahlmarkierung, auch bei ausgewählter Maschine', async () => {
      startMitDownload();
      await oeffne();
      const id = gruppen()[0].getAttribute('data-id')!;
      maus(gruppe(id).querySelector('rect')!, 'pointerdown', 10, 10);
      maus(svg(), 'pointerup', 10, 10);
      expect(gruppe(id).classList.contains('gewaehlt')).toBe(true);
      const doc = parse(exportiert().inhalt);
      expect(doc.querySelector('.gewaehlt')).toBeNull();
      expect(doc.querySelector('[stroke="#ffffff"]')).toBeNull();
    });

    it('Zoom und Verschieben ändern den Inhalt nicht', async () => {
      startMitDownload();
      await oeffne();
      const vorher = exportiert().inhalt;
      knopf('+').click();
      knopf('+').click();
      maus(svg(), 'pointerdown', 50, 50);
      maus(svg(), 'pointermove', 90, 70);
      maus(svg(), 'pointerup', 90, 70);
      speichereBild();
      expect(dateien[1].inhalt).toBe(vorher);
    });

    it('Dateiname wird aus dem Plannamen bereinigt', async () => {
      planFrage = '  Größe & "Eisen"/<x>  ';
      startMitDownload();
      await oeffne();
      wurzel.querySelector<HTMLButtonElement>('button[aria-haspopup]')?.click();
      await klickMenue('Umbenennen');
      await oeffne();
      const d = exportiert();
      expect(d.name).toMatch(/^[A-Za-z0-9_-]+\.layout\.svg$/);
      expect(d.name).not.toMatch(/^-|-\./);
      expect(d.name).toContain('Eisen');
    });

    it('ohne Ergebnis: Knopf deaktiviert, kein Download', async () => {
      startMitDownload();
      const r = wurzel.querySelector<HTMLInputElement>('#rate')!;
      r.value = '0';
      r.dispatchEvent(new Event('input'));
      await oeffne();
      expect(knopf('Als Bild speichern').disabled).toBe(true);
      speichereBild();
      expect(dateien).toHaveLength(0);
    });
  });

});
