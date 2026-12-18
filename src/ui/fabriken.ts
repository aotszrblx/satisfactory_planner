import { berechneUebersicht, type FabrikEingabe, type Beitrag, type Zeile } from '../calc/fabriken';
import { berechne } from '../calc/rechner';
import { RechenFehler } from '../calc/fehler';
import { item as itemNachId } from '../lib/daten';
import { SpeicherFehler } from '../storage/fehler';
import type { Plan } from '../storage/plan';
import type { FabrikAuswahl } from '../storage/fabriken';
import type { PlanSpeicher } from '../storage/speicher';
import { el, fmt } from './dom';

const itemName = (id: string) => itemNachId(id)?.name ?? id;

export interface FabrikenOptionen {
  speicher: PlanSpeicher | null;
  auswahl: FabrikAuswahl | null;
}

/**
 * Bereich „Fabriken“: Der Nutzer aktiviert mehrere gespeicherte Pläne, die Übersicht zeigt
 * je Item Produktion, Bedarf und Saldo. Die Auswahl liegt unter eigenem Schlüssel (nicht im Plan).
 */
export function baueFabriken(wurzel: HTMLElement, opt: FabrikenOptionen): { zeige(): void } {
  const meldung = el('p', { class: 'meldung', role: 'status' });
  const planListe = el('div', { class: 'fabrikliste' });
  const ergebnis = el('div', { class: 'fabrikergebnis' });
  wurzel.append(el('h2', {}, 'Fabriken'), meldung, planListe, ergebnis);

  function zeigeMeldung(text: string, fehler = false): void {
    meldung.textContent = text;
    meldung.classList.toggle('fehler', fehler);
  }

  let plaene: Plan[] = [];
  let aktiv = new Set<string>();

  function speichereAuswahl(): void {
    try {
      opt.auswahl?.setzeAktive([...aktiv]);
    } catch (e) {
      zeigeMeldung(e instanceof SpeicherFehler ? e.message : 'Die Auswahl konnte nicht gespeichert werden.', true);
    }
  }

  function zeige(): void {
    zeigeMeldung('');
    if (!opt.speicher || !opt.auswahl) {
      planListe.replaceChildren(el('p', {}, 'Ohne Browser-Speicher gibt es keine gespeicherten Pläne, die Übersicht ist nicht verfügbar.'));
      ergebnis.replaceChildren();
      return;
    }
    try {
      plaene = opt.speicher.liste().plaene;
      // Gelöschte Pläne fallen aus der Auswahl
      const vorhanden = new Set(plaene.map((p) => p.id));
      aktiv = new Set(opt.auswahl.aktive().filter((id) => vorhanden.has(id)));
    } catch (e) {
      zeigeMeldung(e instanceof SpeicherFehler ? e.message : 'Die Pläne konnten nicht gelesen werden.', true);
      return;
    }
    baueListe();
    baueErgebnis();
  }

  function baueListe(): void {
    if (plaene.length === 0) {
      planListe.replaceChildren(el('p', {}, 'Es gibt noch keine gespeicherten Pläne.'));
      return;
    }
    planListe.replaceChildren(
      el('p', {}, 'Aktive Fabriken (jeder gespeicherte Plan ist eine Fabrik):'),
      ...plaene.map((p) => {
        const box = el('input', { type: 'checkbox', checked: aktiv.has(p.id) });
        box.addEventListener('change', () => {
          if (box.checked) aktiv.add(p.id);
          else aktiv.delete(p.id);
          speichereAuswahl();
          baueErgebnis();
        });
        return el('label', { class: 'fabrikzeile' }, box, ` ${p.name} `, el('span', { class: 'fabrikziel' }, `(${itemName(p.daten.zielItem)}, ${fmt(p.daten.rate)}/min)`));
      }),
    );
  }

  const beitraege = (liste: Beitrag[]) => (liste.length ? liste.map((b) => `${b.fabrik} (${fmt(b.rate)})`).join(', ') : '–');
  const mengen = (liste: { item: string; rate: number }[]) => liste.map((m) => `${itemName(m.item)} ${fmt(m.rate)}`).join(', ') || '–';

  function tabelle(kopf: string[], zeilen: (string | { text: string; klasse: string })[][]): HTMLElement {
    return el('table', {},
      el('thead', {}, el('tr', {}, ...kopf.map((t) => el('th', {}, t)))),
      el('tbody', {}, ...zeilen.map((z) => el('tr', {}, ...z.map((t) => (typeof t === 'string' ? el('td', {}, t) : el('td', { class: t.klasse }, t.text)))))),
    );
  }

  function saldoZelle(z: Zeile): { text: string; klasse: string } {
    const vorzeichen = z.status === 'ueberschuss' ? '+' : z.status === 'defizit' ? '−' : '';
    return { text: `${vorzeichen}${fmt(Math.abs(z.saldo))}`, klasse: `saldo ${z.status}` };
  }

  function baueErgebnis(): void {
    const eingabe: FabrikEingabe[] = [];
    const fehler: string[] = [];
    for (const p of plaene.filter((x) => aktiv.has(x.id))) {
      try {
        eingabe.push({ id: p.id, name: p.name, ergebnis: berechne(p.daten) });
      } catch (e) {
        fehler.push(`${p.name}: ${e instanceof RechenFehler ? e.message : 'Fehler bei der Berechnung.'}`);
      }
    }
    if (aktiv.size === 0) {
      ergebnis.replaceChildren(el('p', {}, 'Keine Fabrik aktiv. Wähle oben mindestens einen Plan aus.'));
      return;
    }
    const u = berechneUebersicht(eingabe);
    const teile: Node[] = [];
    if (fehler.length) {
      teile.push(el('div', { class: 'fehler', role: 'alert' }, el('p', {}, 'Diese Fabriken lassen sich nicht berechnen und fehlen in der Übersicht:'), el('ul', {}, ...fehler.map((t) => el('li', {}, t)))));
    }
    if (u.hinweise.length) {
      teile.push(el('div', { class: 'hinweise', role: 'alert' }, el('h3', {}, 'Defizite'), el('ul', {}, ...u.hinweise.map((t) => el('li', {}, t)))));
    }
    teile.push(
      el('h3', {}, 'Fabriken'),
      tabelle(
        ['Fabrik', 'Ausgänge (pro Minute)', 'Eingänge (pro Minute)', 'Strom (MW)'],
        u.fabriken.map((f) => [
          f.name,
          mengen(f.ausgaenge),
          f.eingaenge.map((m) => `${itemName(m.item)} ${fmt(m.rate)}${m.extern ? ' (extern)' : ''}`).join(', ') || '–',
          fmt(f.stromMW),
        ]),
      ),
      el('p', { class: 'gesamtstrom' }, `Gesamtstrom aller aktiven Fabriken: ${fmt(u.gesamtstromMW)} MW`, u.shards > 0 ? `, ${u.shards} Power-Shards` : ''),
      el('h3', {}, 'Items'),
      u.items.length
        ? tabelle(['Item', 'Produktion', 'Bedarf', 'Saldo', 'Liefert', 'Braucht'], u.items.map((z) => [itemName(z.item), fmt(z.produktion), fmt(z.bedarf), saldoZelle(z), beitraege(z.lieferanten), beitraege(z.verbraucher)]))
        : el('p', {}, 'Keine Items.'),
      el('h3', {}, 'Rohstoffe'),
      u.rohstoffe.length
        ? tabelle(['Rohstoff', 'Förderung', 'Bedarf', 'Saldo', 'Liefert', 'Braucht'], u.rohstoffe.map((z) => [itemName(z.item), fmt(z.produktion), fmt(z.bedarf), saldoZelle(z), beitraege(z.lieferanten), beitraege(z.verbraucher)]))
        : el('p', {}, 'Keine Rohstoffe.'),
    );
    ergebnis.replaceChildren(...teile);
  }

  return { zeige };
}
