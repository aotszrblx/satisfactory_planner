// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { planZuHash } from '../storage/austausch';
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
let antworten: { frage: (string | null)[]; ja: boolean };
let downloads: { name: string; inhalt: string }[];

const dialoge: Dialoge = {
  frage: () => antworten.frage.shift() ?? null,
  bestaetige: () => antworten.ja,
};

function start(s: KeyValueStore = store) {
  document.body.innerHTML = '';
  wurzel = document.createElement('div');
  document.body.append(wurzel);
  starteApp(wurzel, { store: s, dialoge, download: (name, inhalt) => downloads.push({ name, inhalt }) });
}

const knopf = (text: string) => [...wurzel.querySelectorAll('button')].find((b) => b.textContent === text)!;
const klick = async (text: string) => {
  knopf(text).click();
  await vi.advanceTimersByTimeAsync(0);
};
const auswahl = () => wurzel.querySelector<HTMLSelectElement>('#plan')!;
const planNamen = () => [...auswahl().options].map((o) => o.textContent);
const setzeRate = (wert: string) => {
  const r = wurzel.querySelector<HTMLInputElement>('#rate')!;
  r.value = wert;
  r.dispatchEvent(new Event('input'));
};

beforeEach(() => {
  vi.useFakeTimers();
  store = new MemStore();
  antworten = { frage: [], ja: true };
  downloads = [];
  history.replaceState(null, '', '/');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Planverwaltung', () => {
  it('legt beim ersten Start „Plan 1“ an', () => {
    start();
    expect(planNamen()).toEqual(['Plan 1']);
    expect(store.plaene()).toHaveLength(1);
  });

  it('speichert Änderungen automatisch nach ca. 500 ms, nicht früher', async () => {
    start();
    setzeRate('45');
    expect(store.plaene()[0].daten.rate).toBe(60);
    await vi.advanceTimersByTimeAsync(300);
    expect(store.plaene()[0].daten.rate).toBe(60);
    await vi.advanceTimersByTimeAsync(300);
    expect(store.plaene()[0].daten.rate).toBe(45);
    expect(wurzel.querySelector('.speicherstatus')!.textContent).toBe('Gespeichert');
  });

  it('merkt sich den Plan über einen Neustart', async () => {
    start();
    setzeRate('45');
    await vi.advanceTimersByTimeAsync(600);
    start();
    expect(wurzel.querySelector<HTMLInputElement>('#rate')!.value).toBe('45');
  });

  it('ungültige Rate wird nicht gespeichert', async () => {
    start();
    setzeRate('');
    await vi.advanceTimersByTimeAsync(600);
    expect(store.plaene()[0].daten.rate).toBe(60);
    expect(wurzel.querySelector('.speicherstatus')!.textContent).toMatch(/ungültige Rate/);
  });

  it('Neu, Umbenennen, Duplizieren, Löschen', async () => {
    start();
    antworten.frage = ['Eisen'];
    await klick('Neu');
    expect(planNamen()).toEqual(['Eisen', 'Plan 1']);
    antworten.frage = ['Eisen pur'];
    await klick('Umbenennen');
    expect(planNamen()).toEqual(['Eisen pur', 'Plan 1']);
    await klick('Duplizieren');
    expect(planNamen()).toEqual(['Eisen pur', 'Eisen pur (Kopie)', 'Plan 1']);
    antworten.ja = false;
    await klick('Löschen');
    expect(store.plaene()).toHaveLength(3); // Rückfrage verneint
    antworten.ja = true;
    await klick('Löschen');
    expect(planNamen()).toEqual(['Eisen pur', 'Plan 1']);
  });

  it('Abbruch im Namensdialog ändert nichts', async () => {
    start();
    antworten.frage = [null];
    await klick('Neu');
    expect(planNamen()).toEqual(['Plan 1']);
  });

  it('der letzte Plan lässt sich löschen, es entsteht ein neuer leerer', async () => {
    start();
    await klick('Löschen');
    expect(planNamen()).toEqual(['Plan 1']);
    expect(store.plaene()).toHaveLength(1);
  });

  it('Wechsel zwischen Plänen lädt deren Daten und sichert den alten zuerst', async () => {
    start();
    antworten.frage = ['Zweiter'];
    await klick('Neu');
    setzeRate('7');
    auswahl().selectedIndex = 0; // „Plan 1“ (alphabetisch vor „Zweiter“)
    auswahl().dispatchEvent(new Event('change'));
    expect(wurzel.querySelector<HTMLInputElement>('#rate')!.value).toBe('60');
    expect(store.plaene().find((p) => p.name === 'Zweiter').daten.rate).toBe(7);
  });

  it('Namen mit HTML werden als Text angezeigt', async () => {
    start();
    antworten.frage = ['<img src=x onerror=alert(1)>'];
    await klick('Neu');
    expect(wurzel.querySelector('img')).toBeNull();
    expect(planNamen()).toContain('<img src=x onerror=alert(1)>');
  });
});

describe('Kaputte Daten und fehlender Speicher', () => {
  it('kaputte Pläne werden übersprungen, gemeldet und nicht gelöscht', () => {
    store.setItem('satplaner:plan:kaputt', '{kaputt');
    store.setItem('satplaner:plan:neu', JSON.stringify({ schemaVersion: 9 }));
    start();
    expect(planNamen()).toEqual(['Plan 1']);
    const text = wurzel.querySelector('.meldung')!.textContent!;
    expect(text).toMatch(/2 gespeicherte/);
    expect(text).toMatch(/neueren Version/);
    expect(store.getItem('satplaner:plan:kaputt')).toBe('{kaputt');
    expect(store.getItem('satplaner:plan:neu')).toContain('9');
  });

  it('Speicher gesperrt: klare Meldung, der Rechner läuft trotzdem', () => {
    const gesperrt: KeyValueStore = {
      length: 0,
      key: () => null,
      getItem: () => {
        throw new Error('gesperrt');
      },
      setItem: () => {
        throw new Error('gesperrt');
      },
      removeItem: () => {},
    };
    start(gesperrt);
    expect(wurzel.querySelector('.meldung')!.textContent).toMatch(/nicht (verfügbar|beschrieben)|lässt sich nicht/);
    expect(wurzel.querySelector('.rechner details')).not.toBeNull();
  });

  it('Speicher voll beim Autospeichern: Meldung, App läuft weiter', async () => {
    start();
    store.setItem = () => {
      const e = new Error('voll');
      e.name = 'QuotaExceededError';
      throw e;
    };
    setzeRate('5');
    await vi.advanceTimersByTimeAsync(600);
    expect(wurzel.querySelector('.meldung')!.textContent).toMatch(/voll/);
    expect(wurzel.querySelector('.speicherstatus')!.textContent).toBe('Nicht gespeichert');
  });
});

describe('Einkaufsliste', () => {
  const zeilen = () => [...wurzel.querySelectorAll<HTMLTableRowElement>('.einkaufstabelle tr')];
  const zeile = (name: string) => zeilen().find((z) => z.cells[1].textContent === name)!;
  const zaehler = (name: string) => zeile(name).querySelector<HTMLInputElement>('input[type=number]')!;
  const fortschrittText = () => wurzel.querySelector('.fortschritt')!.textContent;
  const einkaufStand = () => store.plaene()[0].daten.einkauf;
  const aendereZaehler = (name: string, wert: string) => {
    const f = zaehler(name);
    f.value = wert;
    f.dispatchEvent(new Event('input'));
  };

  it('zeigt Maschinen mit Soll und Fortschritt 0', () => {
    start();
    // Standardplan: Eisenplatte 60/min = 3 Constructor + 3 Smelter
    expect(zeilen().map((z) => z.cells[1].textContent)).toEqual(['Constructor', 'Smelter']);
    expect(zaehler('Constructor').max).toBe('3');
    expect(fortschrittText()).toBe('0 von 6 (0 %)');
    expect(wurzel.querySelector('.einkauf .hinweis')!.textContent).toMatch(/keine Baukosten/);
  });

  it('Zähler, „alles“ und Haken ändern den Fortschritt und werden im Plan gespeichert', async () => {
    start();
    aendereZaehler('Smelter', '2');
    expect(fortschrittText()).toBe('2 von 6 (33 %)');
    zeile('Constructor').querySelector<HTMLButtonElement>('button')!.click();
    expect(fortschrittText()).toBe('5 von 6 (83 %)');
    expect(zeile('Constructor').classList.contains('erledigt')).toBe(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(einkaufStand()).toEqual({ 'maschine:constructor': 3, 'maschine:smelter': 2 });
    const haken = zeile('Smelter').querySelector<HTMLInputElement>('input[type=checkbox]')!;
    haken.checked = true;
    haken.dispatchEvent(new Event('change'));
    expect(fortschrittText()).toBe('6 von 6 (100 %)');
    haken.checked = false;
    haken.dispatchEvent(new Event('change'));
    expect(zaehler('Smelter').value).toBe('0');
  });

  it('Eingaben über dem Soll oder unter 0 werden begrenzt', () => {
    start();
    aendereZaehler('Smelter', '99');
    expect(zaehler('Smelter').value).toBe('3');
    aendereZaehler('Smelter', '-5');
    expect(fortschrittText()).toBe('0 von 6 (0 %)');
  });

  it('der Stand überlebt Neustart und Planwechsel', async () => {
    start();
    aendereZaehler('Smelter', '2');
    await vi.advanceTimersByTimeAsync(600);
    start();
    expect(zaehler('Smelter').value).toBe('2');
  });

  it('sinkt das Soll, wird der Stand begrenzt; Einträge, die es nicht mehr gibt, verschwinden', async () => {
    start();
    aendereZaehler('Smelter', '3');
    aendereZaehler('Constructor', '3');
    setzeRate('20'); // je 1 Maschine
    expect(zaehler('Smelter').value).toBe('1');
    expect(fortschrittText()).toBe('2 von 2 (100 %)');
    setzeRate('60'); // der Stand ist wieder da, solange nichts geändert wurde
    expect(zaehler('Smelter').value).toBe('3');
  });

  it('Zurücksetzen fragt nach', async () => {
    start();
    aendereZaehler('Smelter', '2');
    const reset = knopf('Zurücksetzen');
    antworten.ja = false;
    reset.click();
    expect(fortschrittText()).toBe('2 von 6 (33 %)');
    antworten.ja = true;
    reset.click();
    expect(fortschrittText()).toBe('0 von 6 (0 %)');
    await vi.advanceTimersByTimeAsync(600);
    expect(einkaufStand()).toEqual({});
  });

  it('Export nimmt den Stand mit', async () => {
    start();
    aendereZaehler('Smelter', '2');
    await klick('Export');
    expect(JSON.parse(downloads[0].inhalt)).toMatchObject({ schemaVersion: 3, daten: { einkauf: { 'maschine:smelter': 2 } } });
  });

  it('Import einer alten Datei (Version 1) lädt mit leerem Stand', async () => {
    start();
    const v1 = {
      schemaVersion: 1, id: 'alt', name: 'Alt', erstellt: 1, geändert: 2,
      daten: { zielItem: 'iron-plate', rate: 120, rezeptAuswahl: {} },
    };
    const datei = new File([JSON.stringify(v1)], 'alt.json', { type: 'application/json' });
    const feld = wurzel.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(feld, 'files', { value: [datei], configurable: true });
    feld.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(planNamen()).toContain('Alt'));
    expect(zaehler('Smelter').max).toBe('6');
    expect(fortschrittText()).toBe('0 von 12 (0 %)');
  });
});

describe('Takt', () => {
  const taktZeile = (item: string) =>
    [...wurzel.querySelectorAll<HTMLTableRowElement>('.takt tbody tr')].find((z) => z.cells[0].textContent === item)!;
  const taktFeld = (item: string) => taktZeile(item).querySelector<HTMLInputElement>('input[type=number]')!;
  const schieber = (item: string) => taktZeile(item).querySelector<HTMLInputElement>('input[type=range]')!;
  const setzeTakt = (item: string, wert: string) => {
    const f = taktFeld(item);
    f.value = wert;
    f.dispatchEvent(new Event('input'));
  };
  const summenZeile = (name: string) =>
    [...wurzel.querySelectorAll<HTMLTableRowElement>('table tr')].find((z) => z.cells[0]?.textContent === name)!;

  it('zeigt je Item eine Zeile mit 100 % und ohne Warnung', () => {
    start();
    expect([...wurzel.querySelectorAll('.takt tbody tr')].map((z) => (z as HTMLTableRowElement).cells[0].textContent)).toEqual(['Iron Plate', 'Iron Ingot']);
    expect(taktFeld('Iron Plate').value).toBe('100');
    expect(schieber('Iron Plate').value).toBe('100');
    expect(taktZeile('Iron Plate').cells[7].textContent).toBe('');
  });

  it('Übertakten zeigt Warnung mit Shard-Zahl, Strom und Shards in den Summen', () => {
    start();
    setzeTakt('Iron Plate', '150');
    // 60/min bei 30/min je Constructor -> 2 Maschinen mit je 1 Shard
    expect(taktZeile('Iron Plate').cells[7].textContent).toBe('Übertaktet: 1 Power-Shard(s) je Maschine, zusammen 2.');
    expect(taktZeile('Iron Plate').cells[2].textContent).toBe('2 → 2');
    expect(summenZeile('Gesamt').cells[4].textContent).toBe('2');
    expect(summenZeile('Constructor').cells[3].textContent).toBe('13,67'); // 2 × 4 MW × 1,7091
  });

  it('Eingabefeld bleibt beim Tippen dasselbe Element (Fokus bleibt)', () => {
    start();
    const vorher = taktFeld('Iron Plate');
    setzeTakt('Iron Plate', '120');
    setzeTakt('Iron Plate', '125');
    expect(taktFeld('Iron Plate')).toBe(vorher);
  });

  it('Schieber und Feld sind verbunden', () => {
    start();
    const s = schieber('Iron Plate');
    s.value = '200';
    s.dispatchEvent(new Event('input'));
    expect(taktFeld('Iron Plate').value).toBe('200');
    expect(taktZeile('Iron Plate').cells[7].textContent).toMatch(/2 Power-Shard/);
  });

  it('ungültige Werte werden nicht übernommen und erklärt', () => {
    start();
    setzeTakt('Iron Plate', '300');
    expect(taktFeld('Iron Plate').getAttribute('aria-invalid')).toBe('true');
    expect(taktZeile('Iron Plate').cells[7].textContent).toMatch(/zwischen 1 und 250/);
    expect(summenZeile('Gesamt').cells[4].textContent).toBe('0');
    taktFeld('Iron Plate').dispatchEvent(new Event('change')); // Verlassen des Felds stellt den alten Wert her
    expect(taktFeld('Iron Plate').value).toBe('100');
    expect(taktFeld('Iron Plate').hasAttribute('aria-invalid')).toBe(false);
  });

  it('„Volle Maschinen“ setzt den kleinsten Takt für die aufgerundete Anzahl', () => {
    start();
    setzeRate('50'); // 2,5 Constructor -> 3 Maschinen
    expect(taktZeile('Iron Plate').cells[2].textContent).toMatch(/2,5 → 3 \(letzte bei 50 %\)/);
    taktZeile('Iron Plate').querySelector('button')!.click();
    expect(taktFeld('Iron Plate').value).toBe('83,3333'.replace(',', '.'));
    expect(taktZeile('Iron Plate').cells[2].textContent).toBe('3 → 3');
  });

  it('gleichmäßig verteilen: alle Maschinen laufen gleich', () => {
    start();
    setzeRate('50');
    const box = wurzel.querySelector<HTMLInputElement>('#gleichmaessig')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(taktZeile('Iron Plate').cells[2].textContent).toBe('2,5 → 3');
  });

  it('Takt wird im Plan gespeichert, überlebt den Neustart und steckt im Export', async () => {
    start();
    setzeTakt('Iron Plate', '150');
    await vi.advanceTimersByTimeAsync(600);
    expect(store.plaene()[0].daten.takt).toEqual({ 'iron-plate': 150 });
    await klick('Export');
    expect(JSON.parse(downloads[0].inhalt).daten.takt).toEqual({ 'iron-plate': 150 });
    start();
    expect(taktFeld('Iron Plate').value).toBe('150');
  });

  it('Power-Shards erscheinen in der Einkaufsliste', () => {
    start();
    setzeTakt('Iron Plate', '200');
    const namen = [...wurzel.querySelectorAll<HTMLTableRowElement>('.einkaufstabelle tr')].map((z) => z.cells[1].textContent);
    expect(namen).toEqual(['Constructor', 'Smelter', 'Power Shard']);
  });

  it('Zielwechsel setzt den Takt zurück', () => {
    start();
    setzeTakt('Iron Plate', '150');
    const liste = wurzel.querySelector<HTMLSelectElement>('#zielitem')!;
    liste.value = 'iron-rod';
    liste.dispatchEvent(new Event('change'));
    expect(taktFeld('Iron Rod').value).toBe('100');
  });
});

describe('Export', () => {
  it('lädt den aktuellen Plan inklusive offener Änderungen herunter', async () => {
    start();
    setzeRate('12');
    await klick('Export');
    expect(downloads).toHaveLength(1);
    expect(downloads[0].name).toBe('Plan-1.plan.json');
    expect(JSON.parse(downloads[0].inhalt).daten.rate).toBe(12);
  });
});

describe('Link', () => {
  it('zeigt eine Vorschau und speichert erst auf Knopfdruck', async () => {
    vi.useRealTimers(); // CompressionStream braucht echte Zeit
    start();
    const hash = await planZuHash({
      name: 'Geteilt',
      daten: { zielItem: 'computer', rate: 3, rezeptAuswahl: { screw: 'screw-cast' } },
    });
    location.hash = '#' + hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await vi.waitFor(() => expect(wurzel.querySelector('.vorschau')!.hasAttribute('hidden')).toBe(false));
    const v = wurzel.querySelector('.vorschau')!.textContent!;
    expect(v).toContain('Geteilt');
    expect(v).toContain('Computer');
    expect(planNamen()).toEqual(['Plan 1']); // noch nichts gespeichert
    expect(store.plaene()).toHaveLength(1);
    knopf('Als neuen Plan speichern').click();
    expect(planNamen()).toEqual(['Geteilt', 'Plan 1']);
    expect(wurzel.querySelector<HTMLInputElement>('#rate')!.value).toBe('3');
    expect(location.hash).toBe('');
    expect(wurzel.querySelector('.vorschau')!.hasAttribute('hidden')).toBe(true);
  });

  it('beschädigter Link zeigt eine Meldung und speichert nichts', async () => {
    vi.useRealTimers();
    start();
    location.hash = '#plan=zKAPUTT';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await vi.waitFor(() => expect(wurzel.querySelector('.meldung')!.textContent).toMatch(/Link konnte nicht/));
    expect(store.plaene()).toHaveLength(1);
  });
});
