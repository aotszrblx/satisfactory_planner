// Layout-Ansicht: Maschinen eines Plans auf einem 1-m-Raster platzieren (SVG).
// Alle Texte aus Daten werden per textContent bzw. SVG-Textknoten gesetzt, nie als HTML.
import { berechne } from '../calc/rechner';
import { RechenFehler } from '../calc/fehler';
import type { Ergebnis } from '../calc/typen';
import { item as itemNachId, maschine as maschineNachId } from '../lib/daten';
import { gleichePlatzierungen, gleicheAb } from '../layout/abgleich';
import { BAND_TIERS, kapazitaet, verbindungen, type Verbindung } from '../layout/baender';
import { maschinenFarbe, UEBERLAPPT } from '../layout/farben';
import { itemVonId, portsAllerMaschinen } from '../layout/ports';
import { FOUNDATION, belegtePlatten, flaeche, rechteck, ueberlappungen, umschliessend } from '../layout/geometrie';
import { masseFuer, STANDARD_MASS } from '../layout/masse';
import type { Layout, Platzierung } from '../layout/typen';
import { leeresLayout } from '../layout/typen';
import { dateiBasis } from '../storage/austausch';
import { schlageVor, STANDARD_MAX_HOEHE } from '../layout/vorschlag';
import type { PlanDaten } from '../storage/plan';
import { el, fmt, sv } from './dom';

export interface LayoutOptionen {
  /** Aktuelle Plandaten (aus dem Rechner) */
  lese(): PlanDaten;
  /** Übernimmt ein geändertes Layout in den Plan (löst das Autospeichern aus) */
  speichere(layout: Layout): void;
  bestaetige(text: string): boolean;
  /** Name des aktuellen Plans (für den Dateinamen beim Bild-Export) */
  planName(): string;
  /** Speichert eine Datei (Standard: Browser-Download) */
  download?: (dateiname: string, inhalt: string, mime?: string) => void;
}

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 60;

const itemName = (id: string) => itemNachId(id)?.name ?? id;
const maschinenName = (id: string) => maschineNachId(id)?.name ?? id;

const idItem = itemVonId;

/** Kürzt Text auf höchstens `max` Zeichen (mit …). */
function kuerze(text: string, max: number): string {
  const m = Math.max(1, Math.floor(max));
  return text.length <= m ? text : m <= 1 ? '…' : `${text.slice(0, m - 1)}…`;
}

/** Ab diesem Zoom (Pixel pro Meter) werden auch die 1-m-Linien gezeichnet. */
const FEIN_AB_ZOOM = 12;
const RASTER = FOUNDATION;
/** Ab dieser Plattengröße in Pixeln zeichnen wir Schachbrett und Fugen; kleiner nur flache Tönung (gegen Moiré). */
const PLATTE_MIN_PX = 4;

type Zieh =
  | { art: 'maschine'; id: string; px: number; py: number; x0: number; y0: number; bewegt: boolean }
  | { art: 'pan'; px: number; py: number; ox0: number; oy0: number };

function bildDownload(dateiname: string, inhalt: string, mime = 'image/svg+xml'): void {
  const url = URL.createObjectURL(new Blob([inhalt], { type: mime }));
  const a = el('a', { href: url, download: dateiname });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function baueLayout(wurzel: HTMLElement, opt: LayoutOptionen): { zeige(): void } {
  const meldung = el('p', { class: 'meldung', role: 'status' });

  // ----- Werkzeugleiste -----
  const bandWahl = el('select', { id: 'layout-band', ariaLabel: 'Band' });
  for (const t of BAND_TIERS) bandWahl.append(el('option', { value: String(t) }, `Mk.${t} (${kapazitaet(t)}/min)`));
  const hoehenFeld = el('input', { type: 'number', id: 'layout-hoehe', min: '8', step: '8', value: String(STANDARD_MAX_HOEHE) });
  const knopf = (text: string, aktion: () => void, titel?: string) => {
    const b = el('button', { type: 'button' }, text);
    if (titel) b.title = titel;
    b.addEventListener('click', aktion);
    return b;
  };
  const drehKnopf = knopf('Drehen (R)', () => drehe(), 'Ausgewählte Maschine um 90 Grad drehen');
  const neuKnopf = knopf('Vorschlag neu berechnen', () => neuBerechnen());
  const zurueckKnopf = knopf('Rückgängig', () => rueckgaengig(), 'Rückgängig (Strg+Z)');
  const wiederKnopf = knopf('Wiederherstellen', () => wiederherstellen(), 'Wiederherstellen (Strg+Umschalt+Z)');
  const bildKnopf = knopf('Als Bild speichern', () => speichereBild(), 'Aktuelle Ansicht als SVG-Datei herunterladen');
  bildKnopf.disabled = true;
  zurueckKnopf.disabled = true;
  wiederKnopf.disabled = true;
  const werkzeug = el(
    'div',
    { class: 'layoutleiste' },
    el('label', {}, 'Band ', bandWahl),
    el('label', {}, 'Maximalhöhe (m) ', hoehenFeld),
    knopf('+', () => zoomeMitte(1.25), 'Vergrößern'),
    knopf('−', () => zoomeMitte(0.8), 'Verkleinern'),
    knopf('Einpassen', () => passeEin()),
    drehKnopf,
    neuKnopf,
    zurueckKnopf,
    wiederKnopf,
    bildKnopf,
  );

  const hinweise = el('div', { class: 'layouthinweise' });
  const info = el('p', { class: 'layoutinfo' });
  const svg = sv('svg', { class: 'layout-svg', tabindex: '0', role: 'img', 'aria-label': 'Layout der Fabrik auf dem Raster' });
  svg.style.touchAction = 'none';
  const hilfe = el('p', { class: 'layouthilfe' }, 'Maschinen ziehen rastet auf 8 m ein, mit gedrückter Umschalttaste auf 1 m. Leeren Bereich ziehen verschiebt die Ansicht, Mausrad zoomt. Pfeiltasten verschieben die Auswahl um 1 m (mit Umschalt 8 m), R dreht. Strg+Z macht den letzten Schritt rückgängig, Strg+Umschalt+Z oder Strg+Y stellt ihn wieder her.');
  const legendeListe = el('ul', { class: 'legendeliste' });
  const legende = el('details', { class: 'layoutlegende' }, el('summary', {}, 'Legende'), legendeListe);
  legende.hidden = true;
  wurzel.append(el('h2', {}, 'Layout'), meldung, werkzeug, svg, legende, info, hinweise, hilfe);

  // ----- Zustand -----
  let ergebnis: Ergebnis | null = null;
  let layout: Layout = leeresLayout();
  let auswahl: string | null = null;
  let zoom = 4; // Pixel pro Meter
  let ox = 20;
  let oy = 20;
  let angepasst = false;
  let zieh: Zieh | null = null;
  let maxHoehe = STANDARD_MAX_HOEHE;

  const groesse = () => {
    const r = svg.getBoundingClientRect();
    return { b: r.width || 800, h: r.height || 500 };
  };

  function zeigeMeldung(text: string, fehler = false): void {
    meldung.textContent = text;
    meldung.classList.toggle('fehler', fehler);
  }

  // Verlauf nur im Speicher: Schnappschüsse von Platzierungen und manuell-Flag vor einer Änderung
  interface Stand {
    platzierungen: Platzierung[];
    manuell: boolean;
  }
  let ziehVorher: Stand | null = null;
  const MAX_SCHRITTE = 20;
  let zurueck: Stand[] = [];
  let vor: Stand[] = [];
  /** Layout, wie es zuletzt von hier in den Plan ging bzw. geladen wurde (erkennt Planwechsel) */
  let bekannt: Layout | null = null;
  const stand = (): Stand => ({ platzierungen: layout.platzierungen.map((p) => ({ ...p })), manuell: layout.manuell });

  function merkeSchritt(vorher: Stand = stand()): void {
    zurueck.push(vorher);
    if (zurueck.length > MAX_SCHRITTE) zurueck.shift();
    vor = [];
  }

  function springe(von: Stand[], nach: Stand[]): void {
    const s = von.pop();
    if (!s) return;
    nach.push(stand());
    if (nach.length > MAX_SCHRITTE) nach.shift();
    aendere({ ...layout, platzierungen: s.platzierungen, manuell: s.manuell }, false);
    if (auswahl && !layout.platzierungen.some((p) => p.id === auswahl)) auswahl = null;
    zeichne();
  }
  function rueckgaengig(): void {
    if (zieh) return;
    springe(zurueck, vor);
  }
  function wiederherstellen(): void {
    if (zieh) return;
    springe(vor, zurueck);
  }

  function aendere(neu: Layout, manuell: boolean): void {
    layout = { ...neu, manuell: manuell || neu.manuell };
    bekannt = layout;
    opt.speichere(layout);
  }

  // ----- Ansicht -----
  function passeEin(): void {
    const u = umschliessend(layout.platzierungen);
    const g = groesse();
    if (!u) {
      zoom = 4;
      ox = 20;
      oy = 20;
    } else {
      const rand = 8;
      const links = u.x - 22; // Platz für Zufuhrlinien von außen samt Beschriftung
      const breite = u.b + 22 + rand;
      const hoehe = u.t + rand;
      zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min(g.b / breite, g.h / hoehe)));
      ox = -links * zoom + (g.b - breite * zoom) / 2 + 0;
      oy = -(u.y - rand / 2) * zoom + (g.h - hoehe * zoom) / 2;
    }
    angepasst = true;
    zeichne();
  }

  function zoomeUm(faktor: number, px: number, py: number): void {
    const neu = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * faktor));
    const f = neu / zoom;
    ox = px - (px - ox) * f;
    oy = py - (py - oy) * f;
    zoom = neu;
    zeichne();
  }

  function zoomeMitte(faktor: number): void {
    const g = groesse();
    zoomeUm(faktor, g.b / 2, g.h / 2);
  }

  // Wege zu suchen kostet Zeit: Ergebnis merken, solange Plan, Platzierungen und Band gleich sind.
  // Beim Ziehen gibt es nur schnelle Z-Wege, nach dem Loslassen die vollständige Suche.
  let baenderMerk: { schluessel: string; liste: Verbindung[] } | null = null;
  function baender(): Verbindung[] {
    if (!ergebnis) return [];
    const schnell = zieh?.art === 'maschine' && zieh.bewegt;
    const schluessel = `${schnell}|${layout.bandTier}|${ergebnis.positionen.map((q) => `${q.item}:${q.rezept}:${q.rate}`).join(',')}|${layout.platzierungen.map((q) => `${q.id}:${q.maschine}:${q.x}:${q.y}:${q.drehung}`).join(',')}`;
    if (baenderMerk?.schluessel !== schluessel) {
      baenderMerk = { schluessel, liste: verbindungen(ergebnis, layout.platzierungen, layout.bandTier, { schnell }) };
    }
    return baenderMerk.liste;
  }

  function zeichne(): void {
    const g = groesse();
    const pad = Math.ceil(200 / zoom); // Reserve rundum, falls die Fläche beim Zeichnen noch nicht fertig bemessen war
    const sichtbar = {
      x0: Math.floor(-ox / zoom) - 1 - pad,
      y0: Math.floor(-oy / zoom) - 1 - pad,
      b: Math.ceil(g.b / zoom) + 3 + 2 * pad,
      h: Math.ceil(g.h / zoom) + 3 + 2 * pad,
    };
    const platz = layout.platzierungen;
    const kollision = ueberlappungen(platz);

    const kinder: SVGElement[] = [];
    const welt = sv('g', { transform: `translate(${ox} ${oy}) scale(${zoom})` });
    // Raster als Linien über den sichtbaren Bereich, immer 8-m-Schritte; 1-m-Linien nur bei starkem Zoom
    const linien = (schritt: number, ueberspringe8: boolean): string => {
      const d: string[] = [];
      const x1 = sichtbar.x0 + sichtbar.b, y1 = sichtbar.y0 + sichtbar.h;
      for (let x = Math.floor(sichtbar.x0 / schritt) * schritt; x <= x1; x += schritt) if (!(ueberspringe8 && x % RASTER === 0)) d.push(`M${x} ${sichtbar.y0}V${y1}`);
      for (let y = Math.floor(sichtbar.y0 / schritt) * schritt; y <= y1; y += schritt) if (!(ueberspringe8 && y % RASTER === 0)) d.push(`M${sichtbar.x0} ${y}H${x1}`);
      return d.join('');
    };
    if (zoom >= FEIN_AB_ZOOM) welt.append(sv('path', { d: linien(1, true), class: 'raster-fein' }));
    // Bodenplatten: ein Pattern (16 × 16 m = 2 × 2 Platten, Schachbrett) und ein einziges Rechteck über den sichtbaren Bereich
    const plattenGross = zoom * RASTER >= PLATTE_MIN_PX;
    if (plattenGross) {
      const d2 = RASTER * 2;
      const muster = sv('pattern', { id: 'bodenplatten', patternUnits: 'userSpaceOnUse', x: '0', y: '0', width: String(d2), height: String(d2) });
      muster.append(
        sv('rect', { x: '0', y: '0', width: String(d2), height: String(d2), class: 'platte-a' }),
        sv('rect', { x: '0', y: '0', width: String(RASTER), height: String(RASTER), class: 'platte-b' }),
        sv('rect', { x: String(RASTER), y: String(RASTER), width: String(RASTER), height: String(RASTER), class: 'platte-b' }),
      );
      welt.append(sv('defs', {}));
      welt.lastElementChild!.append(muster);
    }
    welt.append(sv('rect', {
      x: String(sichtbar.x0), y: String(sichtbar.y0), width: String(sichtbar.b), height: String(sichtbar.h),
      class: plattenGross ? 'bodenplatten' : 'bodenplatten bodenplatten-flach',
      ...(plattenGross ? { fill: 'url(#bodenplatten)' } : {}),
    }));
    // Belegte Platten (von mindestens einer Maschine überdeckt) etwas heller
    for (const schluessel of belegtePlatten(platz)) {
      const [px, py] = schluessel.split(',').map(Number);
      welt.append(sv('rect', { x: String(px * RASTER), y: String(py * RASTER), width: String(RASTER), height: String(RASTER), class: 'platte-belegt' }));
    }
    if (plattenGross) welt.append(sv('path', { d: linien(RASTER, false), class: 'raster-stark' }));

    welt.append(...zeichneInhalt(platz, kollision, auswahl));
    kinder.push(welt);
    svg.replaceChildren(...kinder);
    aktualisiereInfo(kollision);
    aktualisiereLegende(kollision);
  }

  /** Bänder, Maschinen, Ports und Etiketten (ohne Raster); gemeinsam für Live-Ansicht und Bild-Export. */
  function zeichneInhalt(platz: Platzierung[], kollision: Set<string>, gewaehlteId: string | null): SVGElement[] {
    const aus: SVGElement[] = [];
    // Bänder unter den Maschinen, Etiketten über allem
    const etiketten: SVGElement[] = [];
    if (ergebnis) {
      for (const v of baender()) {
        const [band, etikett] = zeichneBand(v);
        aus.push(band);
        etiketten.push(etikett);
      }
    }
    const ports = ergebnis ? portsAllerMaschinen(ergebnis.positionen, platz) : new Map();

    for (const p of platz) {
      const r = rechteck(p);
      const kollidiert = kollision.has(p.id);
      const f = kollidiert ? UEBERLAPPT : maschinenFarbe(p.maschine);
      const gewaehlt = gewaehlteId === p.id;
      const klassen = ['maschine', kollidiert ? 'ueberlappt' : '', gewaehlt ? 'gewaehlt' : ''].filter(Boolean).join(' ');
      const gruppe = sv('g', { class: klassen, 'data-id': p.id });
      const kasten = sv('rect', {
        x: r.x,
        y: r.y,
        width: r.b,
        height: r.t,
        rx: 0.6,
        fill: f.fuell,
        stroke: gewaehlt ? '#ffffff' : f.rand,
        'stroke-width': gewaehlt ? 0.7 : 0.35,
      });
      const mass = masseFuer(p.maschine);
      const voll = [itemName(idItem(p.id)), maschinenName(p.maschine) + (mass.standard ? ' *' : '')];
      gruppe.append(sv('title', {}, `${voll[0]}: ${maschinenName(p.maschine)}, ${r.b} × ${r.t} m${mass.standard ? ' (Standardmaß)' : ''}`), kasten);
      // Schrift passt in die Maschine: Größe nach Breite und Höhe, sonst gekürzt
      const innen = Math.max(1, r.b - 3); // Platz für die Ports an den Kanten
      const laengste = Math.max(...voll.map((z) => z.length));
      const fs = Math.max(0.9, Math.min(1.6, innen / (laengste * 0.62), r.t / 4));
      const maxZeichen = innen / (fs * 0.62);
      voll.forEach((z, i) => {
        const t = sv(
          'text',
          { x: r.x + r.b / 2, y: r.y + r.t / 2 + (i - (voll.length - 1) / 2) * fs * 1.25, 'text-anchor': 'middle', 'dominant-baseline': 'middle', 'font-size': fs, class: 'maschinentext' },
          kuerze(z, maxZeichen),
        );
        gruppe.append(t);
      });
      aus.push(gruppe);
      const mp = ports.get(p.id);
      if (mp) {
        for (const e of mp.eingaenge) {
          aus.push(sv('circle', { cx: e.x, cy: e.y, r: 0.9, class: 'port port-ein' }, sv('title', {}, `Eingang: ${itemName(e.item)}`)));
        }
        const a = mp.ausgang;
        aus.push(sv('rect', { x: a.x - 0.9, y: a.y - 0.9, width: 1.8, height: 1.8, class: 'port port-aus' }, sv('title', {}, `Ausgang: ${itemName(a.item)}`)));
      }
    }
    for (const e of etiketten) aus.push(e);
    return aus;
  }

  /** Einträge der Legende (Symbol 20 × 14 in eigener Einheit, Text); gemeinsam für Live-Legende und Bild-Export. */
  function legendenEintraege(kollision: Set<string>): { symbol: SVGSVGElement; text: string }[] {
    const zeichen = (...kinder: SVGElement[]) => {
      const k = sv('svg', { class: 'legende-zeichen', viewBox: '0 0 20 14', width: 20, height: 14, 'aria-hidden': 'true' });
      k.append(...kinder);
      return k;
    };
    const feld = (f: { fuell: string; rand: string }) =>
      zeichen(sv('rect', { x: 1, y: 1, width: 18, height: 12, rx: 2, fill: f.fuell, stroke: f.rand, 'stroke-width': 1.5 }));
    const band = (klasse: string) =>
      zeichen(sv('g', { class: klasse }, sv('polyline', { points: '1,7 19,7', fill: 'none', 'stroke-width': 3 })));
    const eintrag = (symbol: SVGSVGElement, text: string) => ({ symbol, text });

    const zeilen: { symbol: SVGSVGElement; text: string }[] = [];
    const typen = [...new Set(layout.platzierungen.map((p) => p.maschine))];
    for (const t of typen) zeilen.push(eintrag(feld(maschinenFarbe(t)), maschinenName(t)));
    if (kollision.size > 0) zeilen.push(eintrag(feld(UEBERLAPPT), 'Überlappt'));
    if (ergebnis && typen.length > 0) {
      zeilen.push(eintrag(zeichen(sv('circle', { cx: 10, cy: 7, r: 5, class: 'port port-ein' })), 'Eingang'));
      zeilen.push(eintrag(zeichen(sv('rect', { x: 5, y: 2, width: 10, height: 10, class: 'port port-aus' })), 'Ausgang'));
      const bs = baender();
      if (bs.length > 0) zeilen.push(eintrag(band('band'), 'Band'));
      if (bs.some((v) => v.fluessig)) zeilen.push(eintrag(band('band fluessig'), 'Flüssigkeit (Rohr)'));
      if (bs.some((v) => v.ueberlastet)) zeilen.push(eintrag(band('band ueberlastet'), `Überlast: rot = schneller als Band Mk.${layout.bandTier}`));
    }
    return zeilen;
  }

  /** Legende unter dem Canvas: nur genutzte Typen; das <details> bleibt bestehen, nur die Liste wird ersetzt. */
  function aktualisiereLegende(kollision: Set<string>): void {
    const zeilen = legendenEintraege(kollision).map((e) => el('li', {}, e.symbol, el('span', {}, e.text)));
    legendeListe.replaceChildren(...zeilen);
    legende.hidden = zeilen.length === 0;
  }

  // ----- Bild-Export -----
  /** Farben und Klassen aus style.css, damit die Datei ohne Stylesheet gleich aussieht. */
  const EXPORT_STIL = [
    'text { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }',
    '.maschinentext { fill: #ffffff; paint-order: stroke; stroke: rgba(0, 0, 0, 0.4); stroke-width: 0.25; }',
    '.bandtext { paint-order: stroke; fill: #f1f3f6; stroke: #0f1217; stroke-width: 0.3; }',
    '.port { stroke: #0f1217; stroke-width: 0.25; }',
    '.port-ein { fill: #7fd0ff; }',
    '.port-aus { fill: #f59e0b; }',
    '.band polyline { stroke: #8fb8d6; stroke-linecap: round; }',
    '.band.fluessig polyline { stroke: #4fc3f7; stroke-dasharray: 1.2 0.8; }',
    '.band.ueberlastet polyline { stroke: #ff6b6b; }',
    '.etikett-hg { fill: #151a21; stroke: #4a5463; stroke-width: 0.12; }',
    '.bandetikett.ueberlastet .etikett-hg { stroke: #ff6b6b; }',
    '.bandetikett .warn-hg { fill: #3a1519; stroke: #ff6b6b; }',
    '.bandtext.warnzeichen { fill: #ff6b6b; font-weight: 700; }',
    '.legendentext { fill: #e8eaee; }',
  ].join('\n');
  const EXPORT_HINTERGRUND = '#14171c';

  /** Baut aus dem aktuellen Layout ein eigenständiges SVG-Dokument (ohne Zoom, Raster und Auswahl). */
  function baueExportSvg(): SVGSVGElement | null {
    const platz = layout.platzierungen;
    const u = umschliessend(platz);
    if (!ergebnis || !u) return null;
    const kollision = ueberlappungen(platz);
    const rand = 8;
    const x0 = u.x - 22; // Platz für Zufuhrlinien von außen samt Beschriftung
    const y0 = u.y - rand / 2;
    const zeichnungB = u.b + 22 + rand;
    const zeichnungH = u.t + rand;

    // Legende unter der Zeichnung, Maße in Metern (Symbol 2,2 × 1,54 m)
    const eintraege = legendenEintraege(kollision);
    const zeile = 2;
    const fs = 1.3;
    const symbolB = 2.2;
    const symbolH = 1.54;
    const legendeY = y0 + zeichnungH + 1;
    const textB = Math.max(0, ...eintraege.map((e) => e.text.length)) * fs * 0.6;
    const breite = Math.max(zeichnungB, 1 + symbolB + 0.8 + textB + 1);
    const hoehe = zeichnungH + 1 + (eintraege.length > 0 ? eintraege.length * zeile + 1 : 0);

    const px = 10; // Pixel pro Meter in width/height
    const wurzelSvg = sv('svg', {
      viewBox: `${x0} ${y0} ${breite} ${hoehe}`,
      width: Math.round(breite * px),
      height: Math.round(hoehe * px),
    });
    wurzelSvg.append(
      sv('style', {}, EXPORT_STIL),
      sv('rect', { x: x0, y: y0, width: breite, height: hoehe, fill: EXPORT_HINTERGRUND }),
      ...zeichneInhalt(platz, kollision, null),
    );
    eintraege.forEach((e, i) => {
      const y = legendeY + i * zeile;
      e.symbol.setAttribute('x', String(x0 + 1));
      e.symbol.setAttribute('y', String(y + (zeile - symbolH) / 2));
      e.symbol.setAttribute('width', String(symbolB));
      e.symbol.setAttribute('height', String(symbolH));
      e.symbol.removeAttribute('aria-hidden');
      wurzelSvg.append(
        e.symbol,
        sv('text', { x: x0 + 1 + symbolB + 0.8, y: y + zeile / 2, 'dominant-baseline': 'middle', 'font-size': fs, class: 'legendentext' }, e.text),
      );
    });
    return wurzelSvg;
  }

  function speichereBild(): void {
    const doc = baueExportSvg();
    if (!doc) {
      zeigeMeldung('Kein Layout zum Speichern vorhanden.', true);
      return;
    }
    const inhalt = `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(doc)}\n`;
    const dateiname = `${dateiBasis(opt.planName(), 'layout')}.layout.svg`;
    const speichern = opt.download ?? bildDownload;
    speichern(dateiname, inhalt, 'image/svg+xml');
    zeigeMeldung(`Gespeichert als ${dateiname}.`);
  }

  /** Band als Linie samt Etikett (Rate, bei Überlast mit "!"-Marke); das Etikett wird später obenauf gelegt. */
  function zeichneBand(v: Verbindung): [SVGElement, SVGElement] {
    const einheit = v.fluessig ? 'm³/min' : '/min';
    const klasse = `band${v.ueberlastet ? ' ueberlastet' : ''}${v.fluessig ? ' fluessig' : ''}`;
    const titel = `${itemName(v.item)}: ${fmt(v.rate)}${einheit}${v.ueberlastet ? `, schneller als Band Mk.${layout.bandTier} (${fmt(v.kapazitaet ?? 0)}/min)` : ''}`;
    const linie = sv(
      'g',
      { class: klasse, 'data-item': v.item, 'data-nach': v.nach, 'data-von-id': v.vonId ?? '', 'data-nach-id': v.nachId },
      sv('title', {}, titel),
      sv('polyline', { points: v.punkte.map((p) => `${p.x},${p.y}`).join(' '), fill: 'none', 'stroke-width': v.ueberlastet ? 0.9 : 0.5, 'stroke-linejoin': 'round' }),
    );
    if (v.einspeisung) {
      linie.append(sv('text', { x: v.einspeisung.x - 0.8, y: v.einspeisung.y, 'text-anchor': 'end', 'dominant-baseline': 'middle', 'font-size': 1.3, class: 'bandtext' }, itemName(v.item)));
    }
    const text = `${fmt(v.rate)}${einheit}`;
    const fs = 1.2;
    const b = text.length * fs * 0.6 + 0.8;
    const h = fs + 0.6;
    const etikett = sv(
      'g',
      { class: `bandetikett${v.ueberlastet ? ' ueberlastet' : ''}`, 'data-item': v.item, 'data-nach': v.nach },
      sv('title', {}, titel),
      sv('rect', { x: v.etikett.x - b / 2, y: v.etikett.y - h / 2, width: b, height: h, rx: 0.4, class: 'etikett-hg' }),
      sv('text', { x: v.etikett.x, y: v.etikett.y, 'text-anchor': 'middle', 'dominant-baseline': 'middle', 'font-size': fs, class: 'bandtext' }, text),
    );
    if (v.ueberlastet) {
      const w = h;
      etikett.append(
        sv('rect', { x: v.etikett.x - b / 2 - w - 0.2, y: v.etikett.y - h / 2, width: w, height: h, rx: 0.4, class: 'etikett-hg warn-hg' }),
        sv('text', { x: v.etikett.x - b / 2 - w / 2 - 0.2, y: v.etikett.y, 'text-anchor': 'middle', 'dominant-baseline': 'middle', 'font-size': fs, class: 'bandtext warnzeichen' }, '!'),
      );
    }
    return [linie, etikett];
  }

  const nameMitNr = (id: string) => `${itemName(idItem(id))} #${Number(id.slice(id.lastIndexOf('#') + 1)) + 1}`;

  function aktualisiereInfo(kollision: Set<string>): void {
    const platz = layout.platzierungen;
    const fl = flaeche(platz);
    const teile: string[] = [];
    if (platz.length === 0) teile.push('Keine Maschinen im Plan.');
    else {
      teile.push(`Fläche: ${fmt(fl.breite)} × ${fmt(fl.hoehe)} m = ${fmt(fl.gesamt)} m²`);
      teile.push(`Maschinen: ${fmt(fl.maschinen)} m²`);
      teile.push(`Foundations (8 m): ${fmt(fl.foundations)} (${fl.foundationsX} × ${fl.foundationsY})`);
    }
    info.textContent = teile.join(' · ');

    const zeilen: HTMLElement[] = [];
    if (kollision.size > 0) {
      zeilen.push(el('p', { class: 'fehler', role: 'alert' }, `${kollision.size} Maschine(n) überlappen und sind rot markiert.`));
    }
    const standard = [...new Set(platz.filter((p) => masseFuer(p.maschine).standard).map((p) => p.maschine))];
    if (standard.length > 0) {
      zeilen.push(
        el(
          'p',
          { class: 'hinweis' },
          `Für ${standard.map(maschinenName).join(', ')} ist kein Maß hinterlegt, es gilt das Standardmaß ${STANDARD_MASS.breite} × ${STANDARD_MASS.tiefe} m (mit * markiert).`,
        ),
      );
    }
    if (ergebnis) {
      const zu = baender().filter((v) => v.ueberlastet);
      if (zu.length > 0) {
        const liste = el('ul', {});
        for (const v of zu) {
          liste.append(
            el(
              'li',
              {},
              `${itemName(v.item)} von ${v.vonId ? nameMitNr(v.vonId) : 'außen'} nach ${nameMitNr(v.nachId)}: ${fmt(v.rate)}/min, ein Band Mk.${layout.bandTier} schafft ${v.kapazitaet}/min (${v.baenderNoetig} Bänder nötig).`,
            ),
          );
        }
        // Eingeklappt, damit bei vielen Warnungen die Zeichnung sichtbar bleibt
        zeilen.push(
          el(
            'details',
            { class: 'fehler bandwarnung', role: 'alert' },
            el('summary', {}, `Bandkapazität überschritten: ${zu.length} Verbindung(en) schneller als Mk.${layout.bandTier}`),
            liste,
          ),
        );
      }
    }
    hinweise.replaceChildren(...zeilen);
    drehKnopf.disabled = auswahl === null;
    bildKnopf.disabled = !ergebnis || platz.length === 0;
    zurueckKnopf.disabled = zurueck.length === 0;
    wiederKnopf.disabled = vor.length === 0;
    bandWahl.value = String(layout.bandTier);
  }

  // ----- Bearbeiten -----
  function ersetze(id: string, neu: Partial<Platzierung>): Platzierung[] {
    return layout.platzierungen.map((p) => (p.id === id ? { ...p, ...neu } : p));
  }

  function drehe(): void {
    if (!auswahl) return;
    const p = layout.platzierungen.find((q) => q.id === auswahl);
    if (!p) return;
    merkeSchritt();
    aendere({ ...layout, platzierungen: ersetze(p.id, { drehung: p.drehung === 0 ? 90 : 0 }) }, true);
    zeichne();
  }

  function neuBerechnen(): void {
    if (!ergebnis) return;
    if (layout.manuell && !opt.bestaetige('Der neue Vorschlag ersetzt alle Positionen, die du von Hand geändert hast. Fortfahren?')) return;
    merkeSchritt();
    aendere({ ...layout, manuell: false, platzierungen: schlageVor(ergebnis, { maxHoehe }) }, false);
    auswahl = null;
    passeEin();
  }

  const punkt = (e: MouseEvent) => {
    const r = svg.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  svg.addEventListener('pointerdown', (e) => {
    const ziel = e.target instanceof Element ? e.target.closest('[data-id]') : null;
    const m = punkt(e);
    const id = ziel?.getAttribute('data-id') ?? null;
    const p = id ? layout.platzierungen.find((q) => q.id === id) : undefined;
    if (p) {
      auswahl = p.id;
      zieh = { art: 'maschine', id: p.id, px: m.x, py: m.y, x0: p.x, y0: p.y, bewegt: false };
    } else {
      auswahl = null;
      zieh = { art: 'pan', px: m.x, py: m.y, ox0: ox, oy0: oy };
    }
    try {
      const pid = (e as PointerEvent).pointerId;
      if (pid !== undefined) svg.setPointerCapture?.(pid);
    } catch {
      // Capture ist nur eine Hilfe
    }
    svg.focus?.();
    zeichne();
  });

  svg.addEventListener('pointermove', (e) => {
    if (!zieh) return;
    const m = punkt(e);
    if (zieh.art === 'pan') {
      ox = zieh.ox0 + (m.x - zieh.px);
      oy = zieh.oy0 + (m.y - zieh.py);
      zeichne();
      return;
    }
    // Kleine Wackler zählen nicht als Ziehen (sonst würde ein Klick eine Maschine aufs Raster rücken)
    if (!zieh.bewegt && Math.hypot(m.x - zieh.px, m.y - zieh.py) < 3) return;
    // Standard: auf 8 m einrasten, mit Umschalt 1 m fein
    const fein = e.shiftKey;
    const x = fein ? zieh.x0 + Math.round((m.x - zieh.px) / zoom) : Math.round((zieh.x0 + (m.x - zieh.px) / zoom) / RASTER) * RASTER;
    const y = fein ? zieh.y0 + Math.round((m.y - zieh.py) / zoom) : Math.round((zieh.y0 + (m.y - zieh.py) / zoom) / RASTER) * RASTER;
    const p = layout.platzierungen.find((q) => q.id === (zieh as Zieh & { art: 'maschine' }).id);
    if (!p || (p.x === x && p.y === y)) return;
    if (!zieh.bewegt) ziehVorher = stand(); // Zustand vor dem Ziehen, ein Schritt pro Zug
    zieh.bewegt = true;
    // Zwischenstand nur anzeigen, gespeichert wird beim Loslassen
    layout = { ...layout, platzierungen: ersetze(p.id, { x, y }) };
    zeichne();
  });

  const loslassen = () => {
    const z = zieh;
    zieh = null;
    if (z?.art === 'maschine' && z.bewegt) {
      if (ziehVorher) merkeSchritt(ziehVorher);
      ziehVorher = null;
      aendere(layout, true);
      zeichne(); // jetzt mit vollständig gesuchten Wegen
    }
  };
  svg.addEventListener('pointerup', loslassen);
  svg.addEventListener('pointercancel', loslassen);

  svg.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const m = punkt(e);
      zoomeUm(e.deltaY < 0 ? 1.15 : 1 / 1.15, m.x, m.y);
    },
    { passive: false },
  );

  svg.addEventListener('keydown', (e) => {
    if (e.key === 'r' || e.key === 'R') {
      drehe();
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape') {
      auswahl = null;
      zeichne();
      return;
    }
    const schritt = e.shiftKey ? 8 : 1;
    const d: Record<string, [number, number]> = { ArrowLeft: [-schritt, 0], ArrowRight: [schritt, 0], ArrowUp: [0, -schritt], ArrowDown: [0, schritt] };
    if (!Object.hasOwn(d, e.key) || !auswahl) return;
    const p = layout.platzierungen.find((q) => q.id === auswahl);
    if (!p) return;
    e.preventDefault();
    merkeSchritt();
    aendere({ ...layout, platzierungen: ersetze(p.id, { x: p.x + d[e.key][0], y: p.y + d[e.key][1] }) }, true);
    zeichne();
  });

  // Strg+Z / Strg+Umschalt+Z / Strg+Y, nur bei sichtbarem Layout-Reiter und nicht in Eingabefeldern
  const tastenfilter = (e: KeyboardEvent) => {
    if (wurzel.hidden || !wurzel.isConnected) return;
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const t = e.target instanceof Element ? e.target.closest('input, select, textarea') : null;
    if (t) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) rueckgaengig();
    else if ((k === 'z' && e.shiftKey) || k === 'y') wiederherstellen();
    else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', tastenfilter);

  bandWahl.addEventListener('change', () => {
    const t = Number(bandWahl.value);
    if (!Number.isInteger(t) || t < 1 || t > 6) return;
    aendere({ ...layout, bandTier: t }, false);
    zeichne();
  });

  hoehenFeld.addEventListener('change', () => {
    const h = Number(hoehenFeld.value);
    maxHoehe = Number.isFinite(h) && h >= 8 ? Math.min(Math.round(h), 5000) : STANDARD_MAX_HOEHE;
    hoehenFeld.value = String(maxHoehe);
    zeige(true);
  });

  /** Berechnet den Plan neu, gleicht das Layout ab und zeichnet. */
  function zeige(behalteAnsicht = false): void {
    const daten = opt.lese();
    zeigeMeldung('');
    try {
      ergebnis = berechne({
        zielItem: daten.zielItem,
        rate: daten.rate,
        rezeptAuswahl: daten.rezeptAuswahl,
        takt: daten.takt,
        gleichmaessig: daten.gleichmaessig,
        extern: daten.extern,
      });
    } catch (e) {
      ergebnis = null;
      zurueck = [];
      vor = [];
      bekannt = null;
      layout = daten.layout ?? leeresLayout();
      zeigeMeldung(e instanceof RechenFehler ? `Kein Layout möglich: ${e.message}` : 'Unerwarteter Fehler bei der Berechnung.', true);
      if (!(e instanceof RechenFehler)) console.error(e);
      svg.replaceChildren();
      bildKnopf.disabled = true;
      hinweise.replaceChildren();
      legendeListe.replaceChildren();
      legende.hidden = true;
      info.textContent = '';
      return;
    }
    const gespeichert = daten.layout ?? leeresLayout();
    const abgeglichen = gleicheAb(ergebnis, gespeichert, { maxHoehe });
    // Verlauf nur behalten, wenn es derselbe Plan ist (Layout stimmt mit dem zuletzt bekannten überein)
    // und die Maschinen sich durch den Abgleich nicht ändern
    const gleichePlan = bekannt !== null && bekannt.manuell === gespeichert.manuell && gleichePlatzierungen(bekannt.platzierungen, gespeichert.platzierungen);
    const ids = (l: Platzierung[]) => l.map((p) => p.id).sort().join('|');
    if (!gleichePlan || ids(gespeichert.platzierungen) !== ids(abgeglichen.platzierungen)) {
      zurueck = [];
      vor = [];
    }
    bekannt = abgeglichen;
    layout = abgeglichen;
    if (!gleichePlatzierungen(gespeichert.platzierungen, abgeglichen.platzierungen)) opt.speichere(abgeglichen);
    if (auswahl && !layout.platzierungen.some((p) => p.id === auswahl)) auswahl = null;
    if (!behalteAnsicht || !angepasst) passeEin();
    else zeichne();
  }

  return { zeige: () => zeige(false) };
}
