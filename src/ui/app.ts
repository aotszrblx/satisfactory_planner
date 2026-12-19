// Verbindet Rechner, Planspeicher, Export/Import und Links zur Anwendung.
// Alle Texte aus Plänen (Namen, IDs) werden nur per textContent gesetzt, nie als HTML.
import { item as itemNachId } from '../lib/daten';
import {
  entwurfAusHash,
  exportiere,
  istPlanHash,
  liesEntwurfAusText,
  planZuHash,
} from '../storage/austausch';
import { SpeicherFehler } from '../storage/fehler';
import { type Entwurf, MAX_GROESSE, type Plan, neueStandardDaten } from '../storage/plan';
import { type KeyValueStore, type PlanSpeicher, erstellePlanSpeicher } from '../storage/speicher';
import { erstelleFabrikAuswahl, type FabrikAuswahl } from '../storage/fabriken';
import { baueFabriken } from './fabriken';
import { baueLayout } from './layout';
import { el } from './dom';
import { baueRechner } from './rechner';

export interface Dialoge {
  /** Fragt nach einem Text, `null` bei Abbruch */
  frage(text: string, standard: string): string | null;
  bestaetige(text: string): boolean;
}

export interface AppOptionen {
  /** Ersatz für localStorage (Tests) */
  store?: KeyValueStore;
  dialoge?: Dialoge;
  /** Wartezeit bis zum automatischen Speichern in ms */
  verzoegerung?: number;
  /** Lädt eine Datei herunter */
  download?: (dateiname: string, inhalt: string, mime?: string) => void;
  /** Container (z. B. Kopfleiste), in den die Tab-Navigation gesetzt wird; sonst steht sie im Inhalt */
  reiterZiel?: HTMLElement;
  /** Container (z. B. Kopfleiste), in den die Planleiste mit dem ...-Menü gesetzt wird; sonst steht sie im Inhalt */
  planZiel?: HTMLElement;
}

const browserDialoge: Dialoge = {
  frage: (text, standard) => window.prompt(text, standard),
  bestaetige: (text) => window.confirm(text),
};

function browserDownload(dateiname: string, inhalt: string, mime = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([inhalt], { type: mime }));
  const a = el('a', { href: url, download: dateiname });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function fehlerText(e: unknown): string {
  if (e instanceof SpeicherFehler) return e.message;
  console.error(e);
  return 'Unerwarteter Fehler.';
}

export function starteApp(wurzel: HTMLElement, optionen: AppOptionen = {}): void {
  const dialoge = optionen.dialoge ?? browserDialoge;
  const download = optionen.download ?? browserDownload;
  const verzoegerung = optionen.verzoegerung ?? 500;

  // ----- Grundgerüst -----
  const meldung = el('p', { class: 'meldung', role: 'status' });
  const planAuswahl = el('select', { id: 'plan', ariaLabel: 'Plan' });
  const knopf = (text: string, aktion: () => void | Promise<void>) => {
    const b = el('button', { type: 'button' }, text);
    b.addEventListener('click', () => {
      void (async () => {
        try {
          await aktion();
        } catch (e) {
          zeigeMeldung(fehlerText(e), true);
        }
      })();
    });
    return b;
  };
  const dateiFeld = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
  const status = el('span', { class: 'speicherstatus', role: 'status' });
  const linkFeld = el('input', { type: 'text', readOnly: true, class: 'linkfeld', ariaLabel: 'Link zum Plan' });
  linkFeld.hidden = true;
  const vorschau = el('section', { class: 'vorschau' });
  vorschau.hidden = true;

  // ... -Menü: Umbenennen, Duplizieren, Löschen, Export, Import, Link kopieren
  const menuKnopf = el('button', { type: 'button', id: 'menuknopf', class: 'menuknopf' }, '…');
  menuKnopf.setAttribute('aria-haspopup', 'menu');
  menuKnopf.setAttribute('aria-expanded', 'false');
  menuKnopf.setAttribute('aria-label', 'Weitere Aktionen');
  menuKnopf.setAttribute('aria-controls', 'planmenue');
  const menue = el('div', { class: 'menue', id: 'planmenue' });
  menue.setAttribute('role', 'menu');
  menue.setAttribute('aria-label', 'Weitere Aktionen');
  menue.hidden = true;
  const menuePunkt = (text: string, aktion: () => void | Promise<void>) => {
    const b = knopf(text, async () => {
      schliesseMenue(true);
      await aktion();
    });
    b.setAttribute('role', 'menuitem');
    return b;
  };
  menue.append(
    menuePunkt('Umbenennen', () => umbenennen()),
    menuePunkt('Duplizieren', () => duplizieren()),
    menuePunkt('Löschen', () => loeschen()),
    menuePunkt('Export', () => exportDatei()),
    menuePunkt('Import', () => dateiFeld.click()),
    menuePunkt('Link kopieren', () => linkKopieren()),
  );
  const menuePunkte = () => [...menue.querySelectorAll<HTMLButtonElement>('button')];

  function schliesseMenue(fokus = false): void {
    const warOffen = !menue.hidden;
    menue.hidden = true;
    menuKnopf.setAttribute('aria-expanded', 'false');
    if (fokus && warOffen) menuKnopf.focus();
  }
  function oeffneMenue(): void {
    menue.hidden = false;
    menuKnopf.setAttribute('aria-expanded', 'true');
    menuePunkte()[0]?.focus();
  }
  menuKnopf.addEventListener('click', () => (menue.hidden ? oeffneMenue() : schliesseMenue(true)));
  menue.addEventListener('keydown', (e) => {
    const punkte = menuePunkte();
    const i = punkte.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      punkte[(i + 1) % punkte.length].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      punkte[(i - 1 + punkte.length) % punkte.length].focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      punkte[0].focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      punkte[punkte.length - 1].focus();
    } else if (e.key === 'Tab') {
      schliesseMenue();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menue.hidden) {
      e.preventDefault();
      schliesseMenue(true);
    }
  });
  document.addEventListener('click', (e) => {
    if (!menue.hidden && !menue.contains(e.target as Node) && e.target !== menuKnopf) schliesseMenue();
  });

  const planleiste = el('section', { class: 'planleiste' },
    planAuswahl,
    knopf('Neu', () => neuerPlan()),
    status,
    el('div', { class: 'menuwrap' }, menuKnopf, menue),
    dateiFeld,
  );

  const rechnerWurzel = el('main', { class: 'rechner' });
  const fabrikWurzel = el('section', { class: 'fabriken' });
  fabrikWurzel.hidden = true;
  const reiterRechner = el('button', { type: 'button', id: 'reiter-rechner' }, 'Rechner');
  const layoutWurzel = el('section', { class: 'layoutansicht' });
  layoutWurzel.hidden = true;
  const reiterLayout = el('button', { type: 'button', id: 'reiter-layout' }, 'Layout');
  const reiterFabriken = el('button', { type: 'button', id: 'reiter-fabriken' }, 'Fabriken');
  const reiter = el('nav', { class: 'reiter', ariaLabel: 'Ansicht' }, reiterRechner, reiterLayout, reiterFabriken);
  const inhaltTeile = [meldung, linkFeld, vorschau, rechnerWurzel, layoutWurzel, fabrikWurzel];
  const kopfTeile: HTMLElement[] = [];
  if (optionen.reiterZiel) optionen.reiterZiel.append(reiter);
  else kopfTeile.push(reiter);
  if (optionen.planZiel) optionen.planZiel.append(planleiste);
  else kopfTeile.push(planleiste);
  wurzel.append(...kopfTeile, ...inhaltTeile);

  const rechner = baueRechner(rechnerWurzel, () => geaendert(), dialoge.bestaetige);

  function zeigeMeldung(text: string, fehler = false): void {
    meldung.textContent = text;
    meldung.classList.toggle('fehler', fehler);
  }

  // ----- Speicher -----
  let speicher: PlanSpeicher | null = null;
  try {
    speicher = erstellePlanSpeicher({ store: optionen.store });
  } catch (e) {
    zeigeMeldung(fehlerText(e), true);
    planleiste.hidden = true;
  }

  let fabrikAuswahl: FabrikAuswahl | null = null;
  try {
    fabrikAuswahl = speicher ? erstelleFabrikAuswahl(optionen.store ?? undefined) : null;
  } catch {
    fabrikAuswahl = null;
  }
  const fabrikenAnsicht = baueFabriken(fabrikWurzel, { speicher, auswahl: fabrikAuswahl });

  const layoutAnsicht = baueLayout(layoutWurzel, {
    lese: () => rechner.lese(),
    speichere: (l) => rechner.setzeLayout(l),
    bestaetige: dialoge.bestaetige,
    planName: () => aktuell?.name ?? '',
    download,
  });

  let aktuell: Plan | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ungespeichert = false;

  function geaendert(): void {
    if (!speicher || !aktuell) return;
    ungespeichert = true;
    status.textContent = 'Ungespeichert …';
    clearTimeout(timer);
    timer = setTimeout(sichere, verzoegerung);
  }

  /** Schreibt ausstehende Änderungen sofort. Gibt false zurück, wenn es nicht ging. */
  function sichere(): boolean {
    clearTimeout(timer);
    if (!ungespeichert || !speicher || !aktuell) return true;
    const daten = rechner.lese();
    if (!Number.isFinite(daten.rate) || daten.rate < 0) {
      status.textContent = 'Nicht gespeichert: ungültige Rate';
      return false;
    }
    try {
      aktuell = speicher.speichern(aktuell.id, daten);
      ungespeichert = false;
      status.textContent = 'Gespeichert';
      return true;
    } catch (e) {
      status.textContent = 'Nicht gespeichert';
      zeigeMeldung(fehlerText(e), true);
      return false;
    }
  }

  function fuelleAuswahl(plaene: Plan[], wahl: string): void {
    planAuswahl.replaceChildren(
      ...plaene.map((p) => {
        const o = el('option', { value: p.id }, p.name);
        o.selected = p.id === wahl;
        return o;
      }),
    );
  }

  /** Liest die Pläne neu und zeigt Hinweise zu übersprungenen Einträgen. */
  function ladeListe(wahl: string | null): Plan[] {
    const l = speicher!.liste();
    if (l.probleme.length > 0) {
      const namen = l.probleme.map((p) => `${p.schluessel}: ${p.grund}`).join(' | ');
      zeigeMeldung(
        `${l.probleme.length} gespeicherte(r) Plan/Pläne konnte(n) nicht gelesen werden und wurde(n) übersprungen. ` +
          `Die Rohdaten bleiben im Browser erhalten. ${namen}`,
        true,
      );
    }
    fuelleAuswahl(l.plaene, wahl ?? '');
    return l.plaene;
  }

  function wechsle(plan: Plan): void {
    aktuell = plan;
    ungespeichert = false;
    status.textContent = '';
    planAuswahl.value = plan.id;
    rechner.setze(plan.daten);
    try {
      speicher!.setzeAktuell(plan.id);
    } catch (e) {
      zeigeMeldung(fehlerText(e), true);
    }
  }

  function starte(): void {
    let plaene = ladeListe(speicher!.aktuelleId());
    if (plaene.length === 0) {
      const p = speicher!.anlegen('Plan 1');
      plaene = ladeListe(p.id);
    }
    const id = speicher!.aktuelleId();
    wechsle(plaene.find((p) => p.id === id) ?? plaene[0]);
  }

  // ----- Aktionen -----
  function neuerPlan(): void {
    const name = dialoge.frage('Name des neuen Plans:', 'Neuer Plan');
    if (name === null) return;
    sichere();
    const p = speicher!.anlegen(name, neueStandardDaten());
    ladeListe(p.id);
    wechsle(p);
  }

  function umbenennen(): void {
    if (!aktuell) return;
    const name = dialoge.frage('Neuer Name:', aktuell.name);
    if (name === null) return;
    sichere();
    aktuell = speicher!.umbenennen(aktuell.id, name);
    ladeListe(aktuell.id);
  }

  function duplizieren(): void {
    if (!aktuell) return;
    sichere();
    const kopie = speicher!.duplizieren(aktuell.id);
    ladeListe(kopie.id);
    wechsle(kopie);
  }

  function loeschen(): void {
    if (!aktuell) return;
    if (!dialoge.bestaetige(`Plan „${aktuell.name}“ wirklich löschen? Das lässt sich nicht rückgängig machen.`)) return;
    speicher!.loeschen(aktuell.id);
    ungespeichert = false;
    clearTimeout(timer);
    aktuell = null;
    let plaene = ladeListe(null);
    if (plaene.length === 0) {
      const p = speicher!.anlegen('Plan 1');
      plaene = ladeListe(p.id);
    }
    wechsle(plaene[0]);
  }

  function exportDatei(): void {
    if (!aktuell || !sichere()) return;
    const plan = speicher!.laden(aktuell.id);
    const { dateiname, inhalt } = exportiere(plan);
    download(dateiname, inhalt);
    zeigeMeldung(`Exportiert als ${dateiname}.`);
  }

  async function importDatei(): Promise<void> {
    const datei = dateiFeld.files?.[0];
    dateiFeld.value = '';
    if (!datei) return;
    if (datei.size > MAX_GROESSE) {
      throw new SpeicherFehler('zu-gross', 'Die Datei ist größer als 1 MB und wird nicht gelesen.');
    }
    const entwurf = liesEntwurfAusText(await datei.text());
    sichere();
    const p = speicher!.importieren(entwurf);
    ladeListe(p.id);
    wechsle(p);
    zeigeMeldung(`Importiert als „${p.name}“.`);
  }
  dateiFeld.addEventListener('change', () => {
    void importDatei().catch((e) => zeigeMeldung(fehlerText(e), true));
  });

  async function linkKopieren(): Promise<void> {
    if (!aktuell || !sichere()) return;
    const hash = await planZuHash({ name: aktuell.name, daten: aktuell.daten });
    const url = `${location.origin}${location.pathname}${location.search}#${hash}`;
    linkFeld.value = url;
    try {
      await navigator.clipboard.writeText(url);
      linkFeld.hidden = true;
      zeigeMeldung(`Link in die Zwischenablage kopiert (${url.length} Zeichen).`);
    } catch {
      linkFeld.hidden = false;
      linkFeld.select();
      zeigeMeldung('Kopieren nicht möglich. Der Link steht im Feld und kann von dort kopiert werden.');
    }
  }

  // ----- Link öffnen: Vorschau, nie automatisch speichern -----
  function zeigeVorschau(entwurf: Entwurf): void {
    const ziel = itemNachId(entwurf.daten.zielItem)?.name ?? entwurf.daten.zielItem;
    const anzahl = Object.keys(entwurf.daten.rezeptAuswahl).length;
    const speichern = knopf('Als neuen Plan speichern', () => {
      if (!speicher) throw new SpeicherFehler('nicht-verfuegbar', 'Ohne Browser-Speicher lässt sich der Plan nicht speichern.');
      sichere();
      const p = speicher.importieren(entwurf);
      schliesseVorschau();
      ladeListe(p.id);
      wechsle(p);
      zeigeMeldung(`Gespeichert als „${p.name}“.`);
    });
    speichern.disabled = !speicher;
    vorschau.replaceChildren(
      el('h2', {}, 'Geteilter Plan'),
      el('p', {}, `Name: ${entwurf.name}`),
      el('p', {}, `Ziel: ${ziel}, ${entwurf.daten.rate} pro Minute, ${anzahl} gewählte(s) Rezept(e).`),
      el('p', {}, 'Der Plan ist noch nicht gespeichert.'),
      speichern,
      knopf('Verwerfen', schliesseVorschau),
    );
    vorschau.hidden = false;
  }

  function schliesseVorschau(): void {
    vorschau.hidden = true;
    vorschau.replaceChildren();
    if (istPlanHash(location.hash)) {
      history.replaceState(null, '', location.pathname + location.search);
    }
  }

  async function pruefeHash(): Promise<void> {
    if (!istPlanHash(location.hash)) return;
    try {
      zeigeVorschau(await entwurfAusHash(location.hash));
    } catch (e) {
      zeigeMeldung(`Der Link konnte nicht geöffnet werden. ${fehlerText(e)}`, true);
    }
  }

  // ----- Ansichten -----
  type Ansicht = 'rechner' | 'layout' | 'fabriken';
  function zeigeAnsicht(ansicht: Ansicht): void {
    // Vor dem Wechsel offene Änderungen schreiben, die Übersicht liest aus dem Speicher
    if (ansicht === 'fabriken') sichere();
    planleiste.hidden = ansicht === 'fabriken' || !speicher;
    schliesseMenue();
    rechnerWurzel.hidden = ansicht !== 'rechner';
    layoutWurzel.hidden = ansicht !== 'layout';
    fabrikWurzel.hidden = ansicht !== 'fabriken';
    reiterRechner.setAttribute('aria-pressed', String(ansicht === 'rechner'));
    reiterLayout.setAttribute('aria-pressed', String(ansicht === 'layout'));
    reiterFabriken.setAttribute('aria-pressed', String(ansicht === 'fabriken'));
    if (ansicht === 'layout') layoutAnsicht.zeige();
    if (ansicht === 'fabriken') fabrikenAnsicht.zeige();
  }
  reiterRechner.addEventListener('click', () => zeigeAnsicht('rechner'));
  reiterLayout.addEventListener('click', () => zeigeAnsicht('layout'));
  reiterFabriken.addEventListener('click', () => zeigeAnsicht('fabriken'));
  zeigeAnsicht('rechner');

  // ----- Verdrahtung -----
  planAuswahl.addEventListener('change', () => {
    if (!speicher) return;
    sichere();
    try {
      wechsle(speicher.laden(planAuswahl.value));
    } catch (e) {
      zeigeMeldung(fehlerText(e), true);
      if (aktuell) planAuswahl.value = aktuell.id;
    }
  });
  window.addEventListener('hashchange', () => void pruefeHash());
  window.addEventListener('pagehide', () => void sichere());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') sichere();
  });

  if (speicher) {
    try {
      starte();
    } catch (e) {
      zeigeMeldung(fehlerText(e), true);
      planleiste.hidden = true;
      speicher = null;
    }
  }
  void pruefeHash();
}
