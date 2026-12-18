import { berechne, rezeptKandidaten, rezeptWaehlbar, standardRezept } from '../calc/rechner';
import { RechenFehler } from '../calc/fehler';
import type { Ergebnis, Knoten } from '../calc/typen';
import { item as itemNachId, items, maschine as maschineNachId, rezept as rezeptNachId } from '../lib/daten';
import type { Rezept } from '../lib/typen';
import type { PlanDaten } from '../storage/plan';
import { el, fmt } from './dom';
import { baueEinkaufsliste } from './einkauf';

const itemName = (id: string) => itemNachId(id)?.name ?? id;
const maschinenName = (id: string) => maschineNachId(id)?.name ?? id;

/** Items, die man im Rechner als Ziel wählen kann: alles, was ein Herstellrezept hat. */
const zielItems = items
  .filter((i) => standardRezept(i.id) !== undefined)
  .sort((a, b) => a.name.localeCompare(b.name));

function rezeptText(r: Rezept): string {
  const liste = (z: Rezept['eingang']) => z.map((x) => `${fmt(x.menge)}× ${itemName(x.item)}`).join(' + ');
  return `${liste(r.eingang)} → ${liste(r.ausgang)} · ${fmt(r.dauerS)} s`;
}

export interface RechnerSteuerung {
  /** Aktueller Stand der Eingaben. Die Rate kann NaN sein, solange das Feld leer ist. */
  lese(): PlanDaten;
  /** Setzt die Eingaben von außen (z. B. beim Planwechsel). Löst `beiAenderung` nicht aus. */
  setze(daten: PlanDaten): void;
}

/** `beiAenderung` wird aufgerufen, wenn der Nutzer etwas ändert. */
export function baueRechner(
  wurzel: HTMLElement,
  beiAenderung: () => void = () => {},
  bestaetige: (text: string) => boolean = (t) => window.confirm(t),
): RechnerSteuerung {
  let ziel = 'computer';
  let rate = 10;
  let suche = '';
  let auswahl: Record<string, string> = {};
  let einkauf: Record<string, number> = {};

  // ----- Eingabe (wird nur einmal gebaut, damit Fokus beim Tippen bleibt) -----
  const sucheFeld = el('input', { type: 'search', placeholder: 'Item suchen …', id: 'suche' });
  const itemListe = el('select', { size: 8, id: 'zielitem' });
  const rateFeld = el('input', { type: 'number', min: '0', step: 'any', value: String(rate), id: 'rate' });
  const zuruecksetzen = el('button', { type: 'button' }, 'Rezeptauswahl zurücksetzen');
  const ergebnisBereich = el('div', { class: 'ergebnis' });

  function fuelleItemListe(): void {
    const q = suche.trim().toLowerCase();
    const treffer = zielItems.filter((i) => !q || i.name.toLowerCase().includes(q) || i.id.includes(q));
    itemListe.replaceChildren(
      ...treffer.map((i) => el('option', { value: i.id, selected: i.id === ziel }, i.name)),
    );
  }

  sucheFeld.addEventListener('input', () => {
    suche = sucheFeld.value;
    fuelleItemListe();
  });
  const geaendert = () => {
    zeige();
    beiAenderung();
  };
  itemListe.addEventListener('change', () => {
    ziel = itemListe.value;
    auswahl = {};
    einkauf = {};
    geaendert();
  });
  rateFeld.addEventListener('input', () => {
    rate = rateFeld.valueAsNumber;
    geaendert();
  });
  zuruecksetzen.addEventListener('click', () => {
    auswahl = {};
    geaendert();
  });

  wurzel.append(
    el('section', { class: 'eingabe' },
      el('h2', {}, 'Ziel'),
      el('label', { htmlFor: 'suche' }, 'Suche'),
      sucheFeld,
      el('label', { htmlFor: 'zielitem' }, 'Item'),
      itemListe,
      el('label', { htmlFor: 'rate' }, 'Rate pro Minute'),
      rateFeld,
      zuruecksetzen,
    ),
    ergebnisBereich,
  );
  fuelleItemListe();

  // ----- Ergebnis -----
  function zeige(): void {
    let erg: Ergebnis;
    try {
      erg = berechne({ zielItem: ziel, rate, rezeptAuswahl: auswahl });
    } catch (e) {
      const text = e instanceof RechenFehler ? e.message : 'Unerwarteter Fehler bei der Berechnung.';
      ergebnisBereich.replaceChildren(el('p', { class: 'fehler', role: 'alert' }, text));
      if (!(e instanceof RechenFehler)) console.error(e);
      return;
    }
    ergebnisBereich.replaceChildren(
      rezeptBereich(erg),
      el('section', {}, el('h2', {}, 'Ergebnisbaum'), baumKnoten(erg.baum, 0)),
      summen(erg),
      baueEinkaufsliste({
        ergebnis: erg,
        stand: einkauf,
        beiAenderung: (neu) => {
          einkauf = neu;
          beiAenderung();
        },
        bestaetige,
      }),
    );
  }

  // Rezepte je Item mit Schaltern. Pro Item ist genau ein Rezept aktiv.
  function rezeptBereich(erg: Ergebnis): HTMLElement {
    const bereich = el('section', {}, el('h2', {}, 'Rezepte'));
    const itemIds = [ziel, ...erg.positionen.map((p) => p.item).filter((id) => id !== ziel)];
    const gewaehlt = new Map(erg.positionen.map((p) => [p.item, p.rezept]));
    for (const id of itemIds) {
      const kandidaten = rezeptKandidaten(id);
      if (kandidaten.length < 2) continue;
      const aktiv = gewaehlt.get(id);
      const standard = standardRezept(id);
      const gruppe = el('fieldset', {}, el('legend', {}, itemName(id)));
      for (const r of kandidaten) {
        const istAktiv = r.id === aktiv;
        const w = istAktiv ? ({ waehlbar: true } as const) : rezeptWaehlbar(erg.eingabe, id, r.id);
        const schalter = el('input', { type: 'checkbox', checked: istAktiv });
        // das aktive Rezept lässt sich nicht abschalten, man wählt ein anderes
        schalter.disabled = istAktiv || !w.waehlbar;
        schalter.addEventListener('change', () => {
          if (r === standard) delete auswahl[id];
          else auswahl[id] = r.id;
          geaendert();
        });
        const text = `${r.name}${r.alternativ ? ' (Alternativ)' : ''}: ${rezeptText(r)}`;
        const zeile = el('label', { class: w.waehlbar ? '' : 'gesperrt' }, schalter, ' ', text);
        if (!w.waehlbar) {
          zeile.title = w.grund;
          zeile.append(el('em', {}, ' – nicht wählbar (Kreis)'));
        }
        gruppe.append(zeile);
      }
      bereich.append(gruppe);
    }
    if (bereich.children.length === 1) {
      bereich.append(el('p', {}, 'Für dieses Ziel gibt es keine Rezeptauswahl.'));
    }
    return bereich;
  }

  function baumKnoten(k: Knoten, tiefe: number): HTMLElement {
    if (k.blatt) {
      return el('div', { class: 'blatt' }, `${itemName(k.item)} · ${fmt(k.rate)}/min (Rohstoff)`);
    }
    const kopf =
      `${itemName(k.item)} · ${fmt(k.rate)}/min · ` +
      `${maschinenName(k.maschine!)} ×${fmt(k.maschinenExakt)} → ${k.maschinenAufgerundet}` +
      (k.maschinenAufgerundet !== k.maschinenExakt ? ` (letzte bei ${fmt(k.taktLetzte)} %)` : '') +
      ` · ${fmt(k.stromMW)} MW`;
    const d = el('details', { open: tiefe < 2 }, el('summary', {}, kopf));
    const rezept = rezeptNachId(k.rezept!);
    d.append(el('div', { class: 'rezept' }, `Rezept: ${rezept?.name ?? k.rezept}`));
    for (const kind of k.kinder) d.append(baumKnoten(kind, tiefe + 1));
    return d;
  }

  function tabelle(kopf: string[], zeilen: string[][]): HTMLElement {
    return el('table', {},
      el('thead', {}, el('tr', {}, ...kopf.map((t) => el('th', {}, t)))),
      el('tbody', {}, ...zeilen.map((z) => el('tr', {}, ...z.map((t) => el('td', {}, t))))),
    );
  }

  function summen(erg: Ergebnis): HTMLElement {
    const bereich = el('section', {}, el('h2', {}, 'Summen'));
    bereich.append(
      el('h3', {}, 'Rohstoffe pro Minute'),
      tabelle(['Rohstoff', 'pro Minute'], erg.rohstoffe.map((m) => [itemName(m.item), fmt(m.rate)])),
      el('h3', {}, 'Maschinen und Strom'),
      tabelle(
        ['Maschine', 'Anzahl', 'Exakt', 'Strom (MW)'],
        [
          ...erg.maschinen.map((m) => [maschinenName(m.maschine), String(m.anzahl), fmt(m.anzahlExakt), fmt(m.stromMW)]),
          ['Gesamt', String(erg.maschinen.reduce((s, m) => s + m.anzahl, 0)), '', fmt(erg.gesamtstromMW)],
        ],
      ),
      el('h3', {}, 'Nebenprodukte pro Minute (nicht verrechnet)'),
    );
    bereich.append(
      erg.nebenprodukte.length
        ? tabelle(['Item', 'pro Minute'], erg.nebenprodukte.map((m) => [itemName(m.item), fmt(m.rate)]))
        : el('p', {}, 'Keine.'),
    );
    return bereich;
  }

  zeige();

  return {
    lese: () => ({ zielItem: ziel, rate, rezeptAuswahl: { ...auswahl }, einkauf: { ...einkauf } }),
    setze(daten) {
      ziel = daten.zielItem;
      rate = daten.rate;
      auswahl = { ...daten.rezeptAuswahl };
      einkauf = { ...daten.einkauf };
      suche = '';
      sucheFeld.value = '';
      rateFeld.value = String(rate);
      fuelleItemListe();
      zeige();
    },
  };
}
