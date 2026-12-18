import {
  type Eintrag,
  bereinigterStand,
  berechneEinkauf,
  fortschritt,
  hatBaukosten,
  wirksamerStand,
} from '../calc/einkauf';
import type { Ergebnis } from '../calc/typen';
import { el, fmt } from './dom';

export interface EinkaufOptionen {
  ergebnis: Ergebnis;
  /** Gespeicherter Stand (Eintrags-ID -> Anzahl) */
  stand: Record<string, number>;
  /** Wird mit dem neuen, bereinigten Stand aufgerufen, wenn der Nutzer etwas ändert */
  beiAenderung: (stand: Record<string, number>) => void;
  bestaetige: (text: string) => boolean;
}

/**
 * Bereich „Einkaufsliste“. Ändert sich ein Zähler, werden nur die betroffenen Zeilen und die
 * Fortschrittsanzeige aktualisiert (kein Neuaufbau, damit der Fokus im Zahlenfeld bleibt).
 */
export function baueEinkaufsliste(opt: EinkaufOptionen): HTMLElement {
  const eintraege = berechneEinkauf(opt.ergebnis);
  let stand = wirksamerStand(eintraege, opt.stand);

  const bereich = el('section', { class: 'einkauf' }, el('h2', {}, 'Einkaufsliste'));
  if (eintraege.length === 0) {
    bereich.append(el('p', {}, 'Für dieses Ziel müssen keine Maschinen gebaut werden.'));
    return bereich;
  }

  const balken = el('progress', { max: 1, value: 0 });
  const balkenText = el('span', { class: 'fortschritt' });
  const alleZuruecksetzen = el('button', { type: 'button' }, 'Zurücksetzen');
  const zeilenAktualisierer: (() => void)[] = [];

  function speichere(neu: Record<string, number>): void {
    stand = neu;
    opt.beiAenderung(bereinigterStand(eintraege, stand));
    aktualisiere();
  }

  function aktualisiere(): void {
    const f = fortschritt(eintraege, stand);
    balken.max = Math.max(f.soll, 1);
    balken.value = f.erledigt;
    balkenText.textContent = `${fmt(f.erledigt)} von ${fmt(f.soll)} (${fmt(Math.round(f.anteil * 100))} %)`;
    alleZuruecksetzen.disabled = f.erledigt === 0;
    for (const u of zeilenAktualisierer) u();
  }

  alleZuruecksetzen.addEventListener('click', () => {
    if (opt.bestaetige('Den Stand der Einkaufsliste wirklich auf 0 zurücksetzen?')) speichere({});
  });

  function zeile(e: Eintrag): HTMLElement {
    const feld = el('input', { type: 'number', min: '0', max: String(e.soll), step: '1', ariaLabel: `${e.name}: Anzahl` });
    const haken = el('input', { type: 'checkbox', ariaLabel: `${e.name}: alles` });
    const alles = el('button', { type: 'button' }, 'alles');
    const tr = el('tr', {},
      el('td', {}, haken),
      el('td', {}, e.name),
      el('td', {}, feld, ` / ${fmt(e.soll)}`),
      el('td', {}, alles),
    );
    const setze = (n: number) => speichere({ ...stand, [e.id]: Math.min(Math.max(Math.floor(n) || 0, 0), e.soll) });
    feld.addEventListener('input', () => {
      if (feld.value !== '') setze(feld.valueAsNumber);
    });
    feld.addEventListener('change', () => feld.value === '' && setze(0));
    haken.addEventListener('change', () => setze(haken.checked ? e.soll : 0));
    alles.addEventListener('click', () => setze(e.soll));
    zeilenAktualisierer.push(() => {
      const n = stand[e.id];
      if (document.activeElement !== feld) feld.value = String(n);
      haken.checked = n >= e.soll;
      alles.disabled = n >= e.soll;
      tr.classList.toggle('erledigt', n >= e.soll);
    });
    return tr;
  }

  const gruppen: [string, Eintrag[]][] = [
    ['Maschinen', eintraege.filter((e) => e.kategorie === 'maschinen')],
    ['Materialien', eintraege.filter((e) => e.kategorie === 'materialien')],
  ];

  bereich.append(el('p', {}, balken, ' ', balkenText, ' ', alleZuruecksetzen));
  if (!hatBaukosten()) {
    bereich.append(
      el('p', { class: 'hinweis' }, 'In den Daten sind keine Baukosten enthalten. Die Liste zeigt deshalb nur die Maschinen (und Power-Shards für übertaktete Maschinen), kein weiteres Baumaterial.'),
    );
  }
  for (const [titel, liste] of gruppen) {
    if (liste.length === 0) continue;
    bereich.append(
      el('h3', {}, titel),
      el('table', { class: 'einkaufstabelle' }, el('tbody', {}, ...liste.map(zeile))),
    );
  }
  aktualisiere();
  return bereich;
}
