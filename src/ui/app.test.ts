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
const waehleZiel = (id: string) => {
  const feld = wurzel.querySelector<HTMLInputElement>('#zielitem')!;
  feld.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  wurzel.querySelector<HTMLElement>(`#zielopt-${id}`)!.click();
};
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

  it('zeigt Maschinen und ihr Baumaterial mit Soll und Fortschritt 0', () => {
    start();
    // Standardplan: Eisenplatte 60/min = 3 Constructor + 3 Smelter
    // Constructor: 2 Reinforced Iron Plate + 8 Cable, Smelter: 5 Iron Rod + 8 Wire (je Maschine)
    expect(zeilen().map((z) => z.cells[1].textContent)).toEqual([
      'Constructor',
      'Smelter',
      'Cable',
      'Iron Rod',
      'Reinforced Iron Plate',
      'Wire',
    ]);
    expect(zaehler('Constructor').max).toBe('3');
    expect(zaehler('Cable').max).toBe('24');
    expect(zaehler('Iron Rod').max).toBe('15');
    expect(zaehler('Reinforced Iron Plate').max).toBe('6');
    expect(zaehler('Wire').max).toBe('24');
    expect(fortschrittText()).toBe('0 von 75 (0 %)');
    expect(wurzel.querySelector('.einkauf .hinweis')).toBeNull();
    const titel = [...wurzel.querySelectorAll('.einkauf h3')].map((h) => h.textContent);
    expect(titel).toEqual(['Maschinen', 'Materialien']);
  });

  it('Material lässt sich abhaken und wird im Plan gespeichert', async () => {
    start();
    aendereZaehler('Cable', '10');
    expect(fortschrittText()).toBe('10 von 75 (13 %)');
    await vi.advanceTimersByTimeAsync(600);
    expect(einkaufStand()).toEqual({ 'material:cable': 10 });
  });

  it('Zähler, „alles“ und Haken ändern den Fortschritt und werden im Plan gespeichert', async () => {
    start();
    aendereZaehler('Smelter', '2');
    expect(fortschrittText()).toBe('2 von 75 (3 %)');
    zeile('Constructor').querySelector<HTMLButtonElement>('button')!.click();
    expect(fortschrittText()).toBe('5 von 75 (7 %)');
    expect(zeile('Constructor').classList.contains('erledigt')).toBe(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(einkaufStand()).toEqual({ 'maschine:constructor': 3, 'maschine:smelter': 2 });
    const haken = zeile('Smelter').querySelector<HTMLInputElement>('input[type=checkbox]')!;
    haken.checked = true;
    haken.dispatchEvent(new Event('change'));
    expect(fortschrittText()).toBe('6 von 75 (8 %)');
    haken.checked = false;
    haken.dispatchEvent(new Event('change'));
    expect(zaehler('Smelter').value).toBe('0');
  });

  it('Eingaben über dem Soll oder unter 0 werden begrenzt', () => {
    start();
    aendereZaehler('Smelter', '99');
    expect(zaehler('Smelter').value).toBe('3');
    aendereZaehler('Smelter', '-5');
    expect(fortschrittText()).toBe('0 von 75 (0 %)');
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
    expect(fortschrittText()).toBe('2 von 25 (8 %)');
    setzeRate('60'); // der Stand ist wieder da, solange nichts geändert wurde
    expect(zaehler('Smelter').value).toBe('3');
  });

  it('Zurücksetzen fragt nach', async () => {
    start();
    aendereZaehler('Smelter', '2');
    const reset = knopf('Zurücksetzen');
    antworten.ja = false;
    reset.click();
    expect(fortschrittText()).toBe('2 von 75 (3 %)');
    antworten.ja = true;
    reset.click();
    expect(fortschrittText()).toBe('0 von 75 (0 %)');
    await vi.advanceTimersByTimeAsync(600);
    expect(einkaufStand()).toEqual({});
  });

  it('Export nimmt den Stand mit', async () => {
    start();
    aendereZaehler('Smelter', '2');
    await klick('Export');
    expect(JSON.parse(downloads[0].inhalt)).toMatchObject({ schemaVersion: 5, daten: { einkauf: { 'maschine:smelter': 2 } } });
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
    expect(fortschrittText()).toBe('0 von 150 (0 %)');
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
    const badge = taktZeile('Iron Plate').cells[7].querySelector('.badge.shards')!;
    expect(badge.textContent).toBe('1×');
    expect(badge.getAttribute('title')).toBe('Übertaktet: 1 Power-Shard(s) je Maschine, zusammen 2.');
    expect(badge.getAttribute('aria-label')).toBe('Übertaktet: 1 Power-Shard(s) je Maschine, zusammen 2.');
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
    const b2 = taktZeile('Iron Plate').cells[7].querySelector('.badge.shards')!;
    expect(b2.textContent).toBe('2×');
    expect(b2.getAttribute('title')).toMatch(/2 Power-Shard/);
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
    expect(namen).toEqual(['Constructor', 'Smelter', 'Cable', 'Iron Rod', 'Power Shard', 'Reinforced Iron Plate', 'Wire']);
    expect(namen.filter((n) => n === 'Power Shard')).toHaveLength(1);
  });

  it('Zielwechsel setzt den Takt zurück', () => {
    start();
    setzeTakt('Iron Plate', '150');
    waehleZiel('iron-rod');
    expect(taktFeld('Iron Rod').value).toBe('100');
  });
});

describe('Extern beziehen', () => {
  const externBox = (name: string) =>
    [...wurzel.querySelectorAll<HTMLInputElement>('.externschalter input')].find((b) => b.ariaLabel === `${name} extern beziehen`)!;
  const klickBox = (b: HTMLInputElement, an: boolean) => {
    b.checked = an;
    b.dispatchEvent(new Event('change'));
  };

  it('Schalter je Item im Baum (nicht beim Ziel und nicht bei Rohstoffen)', () => {
    start();
    expect(externBox('Iron Ingot')).toBeDefined();
    expect(externBox('Iron Plate')).toBeUndefined();
    expect(externBox('Iron Ore')).toBeUndefined();
  });

  it('extern beziehen macht das Item zum Blatt, der Unterbaum und seine Maschinen entfallen', async () => {
    start();
    klickBox(externBox('Iron Ingot'), true);
    expect(wurzel.querySelector('.blatt')!.textContent).toContain('Iron Ingot · 90/min (extern bezogen)');
    expect([...wurzel.querySelectorAll('.takt tbody tr')].map((z) => (z as HTMLTableRowElement).cells[0].textContent)).toEqual(['Iron Plate']);
    await vi.advanceTimersByTimeAsync(600);
    expect(store.plaene()[0].daten.extern).toEqual(['iron-ingot']);
    // wieder zurücknehmen
    klickBox(externBox('Iron Ingot'), false);
    expect(wurzel.querySelectorAll('.takt tbody tr')).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(600);
    expect(store.plaene()[0].daten.extern).toEqual([]);
  });

  it('Stand überlebt Neustart, Zielwechsel setzt ihn zurück', async () => {
    start();
    klickBox(externBox('Iron Ingot'), true);
    await vi.advanceTimersByTimeAsync(600);
    start();
    expect(wurzel.querySelector('.blatt .externschalter')).not.toBeNull();
    waehleZiel('iron-rod');
    expect(wurzel.querySelectorAll('.externschalter input:checked')).toHaveLength(0);
  });
});

describe('Fabriken', () => {
  const zurAnsicht = async (id: 'reiter-rechner' | 'reiter-fabriken') => {
    wurzel.querySelector<HTMLButtonElement>('#' + id)!.click();
    await vi.advanceTimersByTimeAsync(0);
  };
  const anAus = (name: string, an: boolean) => {
    const zeile = [...wurzel.querySelectorAll('.fabrikzeile')].find((z) => z.textContent!.includes(name))!;
    const box = zeile.querySelector('input')!;
    box.checked = an;
    box.dispatchEvent(new Event('change'));
  };
  const tabelle = (titel: string) => {
    const h = [...wurzel.querySelectorAll('.fabrikergebnis h3')].find((x) => x.textContent === titel)!;
    return h.nextElementSibling as HTMLTableElement;
  };
  const zeileVon = (t: HTMLTableElement, item: string) => [...t.querySelectorAll('tbody tr')].find((z) => (z as HTMLTableRowElement).cells[0].textContent === item) as HTMLTableRowElement;

  /** Zwei Pläne: A = 60 Platten/min, B = 20 Verstärkte Platten/min mit extern bezogenen Platten */
  async function zweiPlaene() {
    start();
    antworten.frage = ['B'];
    await klick('Neu'); // B ist jetzt aktuell
    waehleZiel('reinforced-iron-plate');
    setzeRate('20');
    const box = [...wurzel.querySelectorAll<HTMLInputElement>('.externschalter input')].find((b) => b.ariaLabel === 'Iron Plate extern beziehen')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await vi.advanceTimersByTimeAsync(600);
  }

  it('Reiter wechseln zwischen Rechner und Übersicht', async () => {
    start();
    await zurAnsicht('reiter-fabriken');
    expect(wurzel.querySelector('.rechner')!.hasAttribute('hidden')).toBe(true);
    expect(wurzel.querySelector('.fabriken')!.hasAttribute('hidden')).toBe(false);
    expect(wurzel.querySelector('.planleiste')!.hasAttribute('hidden')).toBe(true);
    await zurAnsicht('reiter-rechner');
    expect(wurzel.querySelector('.rechner')!.hasAttribute('hidden')).toBe(false);
    expect(wurzel.querySelector('.planleiste')!.hasAttribute('hidden')).toBe(false);
  });

  it('listet die Pläne, zunächst ist keine Fabrik aktiv', async () => {
    await zweiPlaene();
    await zurAnsicht('reiter-fabriken');
    expect(wurzel.querySelectorAll('.fabrikzeile')).toHaveLength(2);
    expect(wurzel.querySelector('.fabrikergebnis')!.textContent).toContain('Keine Fabrik aktiv');
  });

  it('Defizit rot, Überschuss grün, Hinweis, Rohstoffe getrennt, Gesamtstrom', async () => {
    await zweiPlaene();
    await zurAnsicht('reiter-fabriken');
    anAus('B', true);
    // nur B aktiv: niemand liefert Platten
    expect(wurzel.querySelector('.hinweise')!.textContent).toContain('Keine aktive Fabrik liefert Iron Plate. B braucht es.');
    anAus('Plan 1', true); // Plan 1 = Eisenplatte 60/min
    const z = zeileVon(tabelle('Items'), 'Iron Plate');
    expect(z.cells[3].textContent).toBe('−60'); // 60 geliefert, 120 gebraucht
    expect(z.cells[3].classList.contains('defizit')).toBe(true);
    expect(z.cells[4].textContent).toBe('Plan 1 (60)');
    expect(z.cells[5].textContent).toBe('B (120)');
    expect(wurzel.querySelector('.hinweise')!.textContent).toContain('es fehlen 60');
    const verstaerkt = zeileVon(tabelle('Items'), 'Reinforced Iron Plate');
    expect(verstaerkt.cells[3].textContent).toBe('+20');
    expect(verstaerkt.cells[3].classList.contains('ueberschuss')).toBe(true);
    expect(zeileVon(tabelle('Rohstoffe'), 'Iron Ore')).toBeDefined();
    expect(wurzel.querySelector('.gesamtstrom')!.textContent).toMatch(/Gesamtstrom aller aktiven Fabriken: [\d,]+ MW/);
  });

  it('die Auswahl wird unter eigenem Schlüssel gespeichert und überlebt den Neustart', async () => {
    await zweiPlaene();
    await zurAnsicht('reiter-fabriken');
    anAus('B', true);
    expect(JSON.parse(store.getItem('satplaner:fabriken')!).aktiv).toHaveLength(1);
    expect(store.plaene().every((p) => !('aktiv' in p))).toBe(true); // nicht im Plan
    start();
    await zurAnsicht('reiter-fabriken');
    const box = [...wurzel.querySelectorAll('.fabrikzeile')].find((z) => z.textContent!.includes('B'))!.querySelector('input')!;
    expect(box.checked).toBe(true);
  });

  it('gelöschte Pläne fallen aus der Auswahl', async () => {
    await zweiPlaene();
    await zurAnsicht('reiter-fabriken');
    anAus('B', true);
    await zurAnsicht('reiter-rechner');
    await klick('Löschen'); // B ist der aktuelle Plan
    await zurAnsicht('reiter-fabriken');
    expect(wurzel.querySelectorAll('.fabrikzeile')).toHaveLength(1);
    expect(wurzel.querySelector('.fabrikergebnis')!.textContent).toContain('Keine Fabrik aktiv');
  });

  it('offene Änderungen sind in der Übersicht schon sichtbar', async () => {
    start();
    setzeRate('90'); // noch nicht per Timer gespeichert
    await zurAnsicht('reiter-fabriken');
    anAus('Plan 1', true);
    expect(zeileVon(tabelle('Items'), 'Iron Plate').cells[1].textContent).toBe('90');
  });

  it('ein nicht berechenbarer Plan wird gemeldet und lässt die anderen stehen', async () => {
    start();
    store.setItem('satplaner:plan:kaputtitem', JSON.stringify({
      schemaVersion: 5, id: 'kaputtitem', name: 'Unbekannt', erstellt: 1, geändert: 2,
      daten: { zielItem: 'gibt-es-nicht', rate: 1, rezeptAuswahl: {} },
    }));
    await zurAnsicht('reiter-fabriken');
    anAus('Unbekannt', true);
    anAus('Plan 1', true);
    expect(wurzel.querySelector('.fabrikergebnis .fehler')!.textContent).toContain('Unbekannt: Unbekanntes Item');
    expect(zeileVon(tabelle('Items'), 'Iron Plate')).toBeDefined();
  });

  it('ohne Speicher: Hinweis statt Absturz', () => {
    const gesperrt: KeyValueStore = {
      length: 0, key: () => null, removeItem: () => {},
      getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); },
    };
    start(gesperrt);
    wurzel.querySelector<HTMLButtonElement>('#reiter-fabriken')!.click();
    expect(wurzel.querySelector('.fabriken')!.textContent).toMatch(/Browser-Speicher/);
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

describe('Top-Bar und ...-Menü', () => {
  const menuKnopf = () => wurzel.querySelector<HTMLButtonElement>('button[aria-label="Weitere Aktionen"]')!;
  const menue = () => wurzel.querySelector<HTMLElement>('[role=menu]')!;

  it('Menüknopf hat die ARIA-Attribute, das Menü ist zu Beginn zu', () => {
    start();
    expect(menuKnopf().getAttribute('aria-haspopup')).toBe('menu');
    expect(menuKnopf().getAttribute('aria-expanded')).toBe('false');
    expect(menue().hidden).toBe(true);
  });

  it('öffnet per Klick und enthält alle Aktionen als menuitem', () => {
    start();
    menuKnopf().click();
    expect(menue().hidden).toBe(false);
    expect(menuKnopf().getAttribute('aria-expanded')).toBe('true');
    const namen = [...menue().querySelectorAll('button[role=menuitem]')].map((b) => b.textContent);
    expect(namen).toEqual(['Umbenennen', 'Duplizieren', 'Löschen', 'Export', 'Import', 'Link kopieren']);
  });

  it('schließt per Escape und setzt den Fokus auf den Knopf', () => {
    start();
    menuKnopf().click();
    menue().querySelector('button')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(menue().hidden).toBe(true);
    expect(menuKnopf().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menuKnopf());
  });

  it('schließt bei Klick daneben, aber nicht bei Klick im Menü', () => {
    start();
    menuKnopf().click();
    menue().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(menue().hidden).toBe(false);
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(menue().hidden).toBe(true);
  });

  it('schließt nach Auswahl einer Aktion', async () => {
    start();
    menuKnopf().click();
    await klick('Duplizieren');
    expect(menue().hidden).toBe(true);
    expect(planNamen()).toHaveLength(2);
  });

  it('Pfeiltasten wandern durch die Einträge', () => {
    start();
    menuKnopf().click();
    const punkte = [...menue().querySelectorAll('button')];
    expect(document.activeElement).toBe(punkte[0]);
    punkte[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(punkte[1]);
    punkte[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(document.activeElement).toBe(punkte[0]);
  });

  describe('Tastatur im ...-Menü', () => {
    const taste = (ziel: Element, key: string) => {
      const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      ziel.dispatchEvent(e);
      return e;
    };
    const punkte = () => [...menue().querySelectorAll<HTMLButtonElement>('button[role=menuitem]')];

    it('Öffnen setzt den Fokus auf den ersten Punkt', () => {
      start();
      menuKnopf().click();
      expect(document.activeElement).toBe(punkte()[0]);
    });

    it('Home und End springen auf ersten und letzten Punkt', () => {
      start();
      menuKnopf().click();
      const p = punkte();
      const end = taste(p[0], 'End');
      expect(end.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(p[p.length - 1]);
      p[2].focus();
      const home = taste(p[2], 'Home');
      expect(home.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(p[0]);
    });

    it('zyklisch: ArrowUp vom ersten springt auf den letzten, ArrowDown vom letzten auf den ersten', () => {
      start();
      menuKnopf().click();
      const p = punkte();
      taste(p[0], 'ArrowUp');
      expect(document.activeElement).toBe(p[p.length - 1]);
      taste(p[p.length - 1], 'ArrowDown');
      expect(document.activeElement).toBe(p[0]);
    });

    it('Escape schließt, gibt den Fokus an den Knopf und setzt aria-expanded=false', () => {
      start();
      menuKnopf().click();
      taste(document.activeElement!, 'Escape');
      expect(menue().hidden).toBe(true);
      expect(menuKnopf().getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(menuKnopf());
    });

    it('Klick auf einen Punkt führt die Aktion aus (Tastatur-Enter löst im Browser genau diesen Klick aus)', async () => {
      start();
      menuKnopf().click();
      punkte().find((b) => b.textContent === 'Duplizieren')!.focus();
      await klick('Duplizieren');
      expect(planNamen()).toHaveLength(2);
      expect(menue().hidden).toBe(true);
    });

    it('Tab schließt das Menü', () => {
      start();
      menuKnopf().click();
      taste(punkte()[0], 'Tab');
      expect(menue().hidden).toBe(true);
    });
  });
});
