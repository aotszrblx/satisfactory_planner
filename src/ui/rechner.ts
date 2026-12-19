import { berechne, rezeptKandidaten, rezeptWaehlbar, standardRezept } from '../calc/rechner';
import { TAKT_MAX, TAKT_MIN, kleinsterTakt, shardsFuerTakt, taktGueltig } from '../calc/takt';
import { RechenFehler } from '../calc/fehler';
import type { Ergebnis, Knoten, Position } from '../calc/typen';
import { item as itemNachId, items, maschine as maschineNachId, rezept as rezeptNachId } from '../lib/daten';
import type { Rezept } from '../lib/typen';
import { type Layout, leeresLayout } from '../layout/typen';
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
  /** Übernimmt ein geändertes Layout (aus der Layout-Ansicht) und meldet die Änderung (Autospeichern). */
  setzeLayout(layout: Layout): void;
}

/** `beiAenderung` wird aufgerufen, wenn der Nutzer etwas ändert. */
export function baueRechner(
  wurzel: HTMLElement,
  beiAenderung: () => void = () => {},
  bestaetige: (text: string) => boolean = (t) => window.confirm(t),
): RechnerSteuerung {
  let ziel = 'computer';
  let rate = 10;
  let auswahl: Record<string, string> = {};
  let einkauf: Record<string, number> = {};
  let takt: Record<string, number> = {};
  let gleichmaessig = false;
  let extern: string[] = [];
  let layout: Layout = leeresLayout();

  // ----- Eingabe (wird nur einmal gebaut, damit Fokus beim Tippen bleibt) -----
  const comboFeld = el('input', { type: 'text', id: 'zielitem', class: 'combofeld', placeholder: 'Item suchen …', autocomplete: 'off', spellcheck: false });
  comboFeld.setAttribute('role', 'combobox');
  comboFeld.setAttribute('aria-autocomplete', 'list');
  comboFeld.setAttribute('aria-expanded', 'false');
  comboFeld.setAttribute('aria-controls', 'zielitem-liste');
  const comboListe = el('ul', { id: 'zielitem-liste', class: 'comboliste' });
  comboListe.setAttribute('role', 'listbox');
  comboListe.setAttribute('aria-label', 'Items');
  comboListe.hidden = true;
  const combo = el('div', { class: 'combo' }, comboFeld, comboListe);
  const rateFeld = el('input', { type: 'number', min: '0', step: 'any', value: String(rate), id: 'rate' });
  const zuruecksetzen = el('button', { type: 'button' }, 'Rezeptauswahl zurücksetzen');
  const ergebnisBereich = el('div', { class: 'ergebnis' });

  // ----- Combobox für das Ziel-Item -----
  let comboOffen = false;
  let comboTreffer: typeof zielItems = [];
  let comboAktiv = 0;

  const zielName = () => zielItems.find((i) => i.id === ziel)?.name ?? itemName(ziel);

  function zeichneCombo(): void {
    comboListe.replaceChildren(
      ...comboTreffer.map((i, n) => {
        const o = el('li', { id: `zielopt-${i.id}`, class: 'comboeintrag' }, i.name);
        o.setAttribute('role', 'option');
        o.setAttribute('aria-selected', String(i.id === ziel));
        o.classList.toggle('aktiv', n === comboAktiv);
        o.addEventListener('mousedown', (e) => e.preventDefault()); // Fokus bleibt im Feld
        o.addEventListener('click', () => waehleZiel(i.id));
        return o;
      }),
    );
    const aktiv = comboTreffer[comboAktiv];
    if (aktiv) comboFeld.setAttribute('aria-activedescendant', `zielopt-${aktiv.id}`);
    else comboFeld.removeAttribute('aria-activedescendant');
    comboListe.children[comboAktiv]?.scrollIntoView?.({ block: 'nearest' });
  }

  function filtereCombo(anfrage: string): void {
    const q = anfrage.trim().toLowerCase();
    comboTreffer = zielItems.filter((i) => !q || i.name.toLowerCase().includes(q) || i.id.includes(q));
    comboAktiv = 0;
    if (!q) comboAktiv = Math.max(0, comboTreffer.findIndex((i) => i.id === ziel));
    zeichneCombo();
  }

  function oeffneCombo(anfrage = ''): void {
    comboOffen = true;
    comboListe.hidden = false;
    comboFeld.setAttribute('aria-expanded', 'true');
    filtereCombo(anfrage);
  }

  function schliesseCombo(): void {
    comboOffen = false;
    comboListe.hidden = true;
    comboFeld.setAttribute('aria-expanded', 'false');
    comboFeld.removeAttribute('aria-activedescendant');
    comboFeld.value = zielName();
  }

  function waehleZiel(id: string): void {
    const geaendertZiel = id !== ziel;
    if (geaendertZiel) {
      ziel = id;
      auswahl = {};
      einkauf = {};
      takt = {};
      extern = [];
      layout = { ...leeresLayout(), bandTier: layout.bandTier };
    }
    schliesseCombo();
    if (geaendertZiel) geaendert();
  }

  comboFeld.addEventListener('focus', () => comboFeld.select());
  comboFeld.addEventListener('click', () => {
    if (!comboOffen) oeffneCombo();
  });
  comboFeld.addEventListener('input', () => oeffneCombo(comboFeld.value));
  comboFeld.addEventListener('blur', () => {
    if (comboOffen) schliesseCombo();
  });
  comboFeld.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!comboOffen) {
        oeffneCombo();
        return;
      }
      const n = comboTreffer.length;
      if (n === 0) return;
      comboAktiv = (comboAktiv + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      zeichneCombo();
    } else if (e.key === 'Enter') {
      if (comboOffen) {
        e.preventDefault();
        const t = comboTreffer[comboAktiv];
        if (t) waehleZiel(t.id);
      }
    } else if (e.key === 'Escape') {
      if (comboOffen) {
        e.preventDefault();
        schliesseCombo();
      }
    }
  });
  document.addEventListener('click', (e) => {
    if (comboOffen && !combo.contains(e.target as Node)) schliesseCombo();
  });

  const geaendert = () => {
    zeige();
    beiAenderung();
  };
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
      el('label', { htmlFor: 'zielitem' }, 'Item'),
      combo,
      el('label', { htmlFor: 'rate' }, 'Rate pro Minute'),
      rateFeld,
      zuruecksetzen,
    ),
    ergebnisBereich,
  );
  comboFeld.value = zielName();

  // ----- Ergebnis -----
  const rechne = (): Ergebnis =>
    berechne({ zielItem: ziel, rate, rezeptAuswahl: auswahl, takt, gleichmaessig, extern });

  let taktZeilen = new Map<string, TaktZeile>();
  let sektionen: { takt: HTMLElement; baum: HTMLElement; summen: HTMLElement; einkauf: HTMLElement } | null = null;

  function zeigeFehler(e: unknown): void {
    const text = e instanceof RechenFehler ? e.message : 'Unerwarteter Fehler bei der Berechnung.';
    ergebnisBereich.replaceChildren(el('p', { class: 'fehler', role: 'alert' }, text));
    if (!(e instanceof RechenFehler)) console.error(e);
    sektionen = null;
    taktZeilen = new Map();
  }

  function einkaufsBereich(erg: Ergebnis): HTMLElement {
    return baueEinkaufsliste({
      ergebnis: erg,
      stand: einkauf,
      beiAenderung: (neu) => {
        einkauf = neu;
        beiAenderung();
      },
      bestaetige,
    });
  }

  function zeige(): void {
    let erg: Ergebnis;
    try {
      erg = rechne();
    } catch (e) {
      zeigeFehler(e);
      return;
    }
    const taktTeil = baueTaktBereich(erg);
    taktZeilen = taktTeil.zeilen;
    sektionen = {
      takt: taktTeil.element,
      baum: el('section', {}, el('h2', {}, 'Ergebnisbaum'), baumKnoten(erg.baum, 0)),
      summen: summen(erg),
      einkauf: einkaufsBereich(erg),
    };
    ergebnisBereich.replaceChildren(rezeptBereich(erg), sektionen.takt, sektionen.baum, sektionen.summen, sektionen.einkauf);
  }

  /**
   * Nach einer Taktänderung: Eingabefelder der Takt-Tabelle bleiben stehen (Fokus, Schieber),
   * alles andere wird neu berechnet und ersetzt.
   */
  function zeigeTakt(): void {
    let erg: Ergebnis;
    try {
      erg = rechne();
    } catch (e) {
      zeigeFehler(e);
      return;
    }
    const gleich =
      sektionen !== null &&
      erg.positionen.length === taktZeilen.size &&
      erg.positionen.every((p) => taktZeilen.has(p.item));
    if (!gleich || !sektionen) {
      zeige();
      return;
    }
    for (const p of erg.positionen) taktZeilen.get(p.item)!.aktualisiere(p);
    const neu = { baum: el('section', {}, el('h2', {}, 'Ergebnisbaum'), baumKnoten(erg.baum, 0)), summen: summen(erg), einkauf: einkaufsBereich(erg) };
    sektionen.baum.replaceWith(neu.baum);
    sektionen.summen.replaceWith(neu.summen);
    sektionen.einkauf.replaceWith(neu.einkauf);
    sektionen = { ...sektionen, ...neu };
  }

  function setzeTakt(item: string, wert: number): void {
    if (Math.abs(wert - 100) < 1e-9) delete takt[item];
    else takt[item] = wert;
    zeigeTakt();
    beiAenderung();
  }

  function shardBadge(text: string, erklaerung: string): HTMLElement {
    const b = el('span', { class: 'badge shards', title: erklaerung }, text);
    b.setAttribute('aria-label', erklaerung);
    return b;
  }

  interface TaktZeile {
    aktualisiere(p: Position): void;
  }

  function baueTaktBereich(erg: Ergebnis): { element: HTMLElement; zeilen: Map<string, TaktZeile> } {
    const zeilen = new Map<string, TaktZeile>();
    const gleichBox = el('input', { type: 'checkbox', checked: gleichmaessig, id: 'gleichmaessig' });
    gleichBox.addEventListener('change', () => {
      gleichmaessig = gleichBox.checked;
      zeigeTakt();
      beiAenderung();
    });
    const koerper = el('tbody');
    for (const p of erg.positionen) {
      const feld = el('input', { type: 'number', min: String(TAKT_MIN), max: String(TAKT_MAX), step: 'any', class: 'taktfeld', ariaLabel: `Takt ${itemName(p.item)} in Prozent` });
      const schieber = el('input', { type: 'range', min: String(TAKT_MIN), max: String(TAKT_MAX), step: '1', ariaLabel: `Takt ${itemName(p.item)}` });
      const knopf = el('button', { type: 'button' }, 'Volle Maschinen');
      knopf.title = 'Kleinster Takt, bei dem die aufgerundete Maschinenanzahl noch genügt';
      const anzahl = el('td', { class: 'zahl' });
      const warnung = el('td', { class: 'warnung' });
      const strom = el('td', { class: 'zahl' });
      let aktuell: Position = p;

      feld.addEventListener('input', () => {
        const v = feld.valueAsNumber;
        if (taktGueltig(v)) {
          feld.removeAttribute('aria-invalid');
          setzeTakt(p.item, v);
        } else {
          feld.setAttribute('aria-invalid', 'true');
          warnung.replaceChildren(`Der Takt muss zwischen ${TAKT_MIN} und ${TAKT_MAX} % liegen.`);
        }
      });
      feld.addEventListener('change', () => {
        feld.removeAttribute('aria-invalid');
        feld.value = String(takt[p.item] ?? 100);
        zeilen.get(p.item)!.aktualisiere(aktuell);
      });
      schieber.addEventListener('input', () => setzeTakt(p.item, Number(schieber.value)));
      knopf.addEventListener('click', () =>
        setzeTakt(p.item, kleinsterTakt(aktuell.rate, aktuell.proMaschine, aktuell.maschinenAufgerundet)),
      );

      const zeile: TaktZeile = {
        aktualisiere(q) {
          aktuell = q;
          const eingestellt = takt[q.item] ?? 100;
          if (document.activeElement !== feld) feld.value = String(Math.round(eingestellt * 1e4) / 1e4);
          if (document.activeElement !== schieber) schieber.value = String(eingestellt);
          feld.disabled = schieber.disabled = !q.uebertaktbar;
          knopf.disabled = !q.uebertaktbar || gleichmaessig;
          anzahl.textContent =
            `${fmt(q.maschinenExakt)} → ${q.maschinenAufgerundet}` +
            (q.taktLetzte !== q.takt ? ` (letzte bei ${fmt(q.taktLetzte)} %)` : '');
          strom.textContent = `${fmt(q.stromMW)} MW`;
          if (!q.uebertaktbar) {
            warnung.replaceChildren('Kein einstellbarer Takt, läuft mit 100 %.');
          } else if (q.takt > 100) {
            const n = shardsFuerTakt(q.takt);
            warnung.replaceChildren(shardBadge(`${n}×`, `Übertaktet: ${n} Power-Shard(s) je Maschine, zusammen ${q.shards}.`));
          } else if (q.shards > 0) {
            warnung.replaceChildren(shardBadge(`${q.shards}×`, `Power-Shards nötig: ${q.shards}.`));
          } else {
            warnung.replaceChildren();
          }
          warnung.classList.toggle('ueber', q.shards > 0);
        },
      };
      zeilen.set(p.item, zeile);
      koerper.append(
        el('tr', {}, el('td', {}, itemName(p.item)), el('td', {}, maschinenName(p.maschine)), anzahl,
          el('td', {}, el('span', { class: 'prozent' }, feld, ' %')), el('td', {}, schieber), el('td', {}, knopf), strom, warnung),
      );
      zeile.aktualisiere(p);
    }
    const element = el('section', { class: 'takt' },
      el('h2', {}, 'Takt'),
      el('p', {}, 'Der Takt gilt für alle Maschinen, die das Item herstellen. Über 100 % brauchen Power-Shards (bis 150 %: 1, bis 200 %: 2, bis 250 %: 3 je Maschine).'),
      el('label', {}, gleichBox, ' gleichmäßig verteilen (alle Maschinen eines Items gleich getaktet)'),
      el('table', {},
        el('thead', {}, el('tr', {}, ...['Item', 'Maschine', 'Anzahl', 'Takt', 'Regler', 'Aktion', 'Strom', 'Hinweis'].map((t) => el('th', {}, t)))),
        koerper),
    );
    return { element, zeilen };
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
        const text = `${r.name}: ${rezeptText(r)}`;
        const zeile = el('label', { class: w.waehlbar ? '' : 'gesperrt' }, schalter, ' ');
        if (r.alternativ) {
          const alt = el('span', { class: 'badge alt', title: 'Alternativrezept' }, 'Alt');
          zeile.append(alt, ' ');
        }
        zeile.append(text);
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

  /** Schalter „extern beziehen“ für ein Item im Baum. Gilt für alle Vorkommen des Items. */
  function externSchalter(k: Knoten): HTMLElement {
    const box = el('input', { type: 'checkbox', checked: k.extern, ariaLabel: `${itemName(k.item)} extern beziehen` });
    box.addEventListener('change', () => {
      extern = box.checked ? [...new Set([...extern, k.item])] : extern.filter((id) => id !== k.item);
      geaendert();
    });
    return el('label', { class: 'externschalter' }, box, ' extern beziehen');
  }

  function baumKnoten(k: Knoten, tiefe: number): HTMLElement {
    if (k.blatt) {
      // Rohstoffe haben keinen Schalter, extern bezogene Items lassen sich wieder zurücknehmen
      return el('div', { class: 'blatt' },
        `${itemName(k.item)} · ${fmt(k.rate)}/min (${k.extern ? 'extern bezogen' : 'Rohstoff'}) `,
        ...(k.extern ? [externSchalter(k)] : []),
      );
    }
    const kopf =
      `${itemName(k.item)} · ${fmt(k.rate)}/min · ` +
      `${maschinenName(k.maschine!)} ×${fmt(k.maschinenExakt)} → ${k.maschinenAufgerundet}` +
      (k.takt !== 100 ? ` bei ${fmt(k.takt)} %` : '') +
      (k.taktLetzte !== k.takt ? ` (letzte bei ${fmt(k.taktLetzte)} %)` : '') +
      (k.shards > 0 ? ` · ${k.shards} Power-Shard(s)` : '') +
      ` · ${fmt(k.stromMW)} MW`;
    const d = el('details', { open: tiefe < 2 }, el('summary', {}, kopf));
    const rezept = rezeptNachId(k.rezept!);
    d.append(el('div', { class: 'rezept' }, `Rezept: ${rezept?.name ?? k.rezept}`, ...(tiefe > 0 ? [' · ', externSchalter(k)] : [])));
    for (const kind of k.kinder) d.append(baumKnoten(kind, tiefe + 1));
    return d;
  }

  function tabelle(kopf: string[], zeilen: string[][]): HTMLElement {
    return el('table', {},
      el('thead', {}, el('tr', {}, ...kopf.map((t) => el('th', {}, t)))),
      el('tbody', {}, ...zeilen.map((z) => el('tr', {}, ...z.map((t, n) => el('td', n > 0 ? { class: 'zahl' } : {}, t))))),
    );
  }

  function summen(erg: Ergebnis): HTMLElement {
    const bereich = el('section', {}, el('h2', {}, 'Summen'));
    bereich.append(
      el('h3', {}, 'Rohstoffe pro Minute'),
      tabelle(['Rohstoff', 'pro Minute'], erg.rohstoffe.map((m) => [itemName(m.item), fmt(m.rate)])),
      el('h3', {}, 'Maschinen und Strom'),
      tabelle(
        ['Maschine', 'Anzahl', 'Exakt', 'Strom (MW)', 'Power-Shards'],
        [
          ...erg.maschinen.map((m) => [maschinenName(m.maschine), String(m.anzahl), fmt(m.anzahlExakt), fmt(m.stromMW), String(m.shards)]),
          ['Gesamt', String(erg.maschinen.reduce((s, m) => s + m.anzahl, 0)), '', fmt(erg.gesamtstromMW), String(erg.shards)],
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
    lese: () => ({ zielItem: ziel, rate, rezeptAuswahl: { ...auswahl }, einkauf: { ...einkauf }, takt: { ...takt }, gleichmaessig, extern: [...extern], layout: { ...layout, platzierungen: layout.platzierungen.map((p) => ({ ...p })) } }),
    setze(daten) {
      ziel = daten.zielItem;
      rate = daten.rate;
      auswahl = { ...daten.rezeptAuswahl };
      einkauf = { ...daten.einkauf };
      takt = { ...daten.takt };
      gleichmaessig = daten.gleichmaessig === true;
      extern = [...(daten.extern ?? [])];
      layout = daten.layout ? { ...daten.layout, platzierungen: daten.layout.platzierungen.map((p) => ({ ...p })) } : leeresLayout();
      rateFeld.value = String(rate);
      schliesseCombo();
      zeige();
    },
    setzeLayout(neu) {
      layout = { ...neu, platzierungen: neu.platzierungen.map((p) => ({ ...p })) };
      beiAenderung();
    },
  };
}
