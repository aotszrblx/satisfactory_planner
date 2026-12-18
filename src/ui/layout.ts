// Layout-Ansicht: Maschinen eines Plans auf einem 1-m-Raster platzieren (SVG).
// Alle Texte aus Daten werden per textContent bzw. SVG-Textknoten gesetzt, nie als HTML.
import { berechne } from '../calc/rechner';
import { RechenFehler } from '../calc/fehler';
import type { Ergebnis } from '../calc/typen';
import { item as itemNachId, maschine as maschineNachId } from '../lib/daten';
import { gleichePlatzierungen, gleicheAb } from '../layout/abgleich';
import { BAND_TIERS, kapazitaet, verbindungen, type Verbindung } from '../layout/baender';
import { flaeche, rechteck, ueberlappungen, umschliessend } from '../layout/geometrie';
import { masseFuer, STANDARD_MASS } from '../layout/masse';
import type { Layout, Platzierung } from '../layout/typen';
import { leeresLayout } from '../layout/typen';
import { schlageVor, STANDARD_MAX_HOEHE } from '../layout/vorschlag';
import type { PlanDaten } from '../storage/plan';
import { el, fmt, sv } from './dom';

export interface LayoutOptionen {
  /** Aktuelle Plandaten (aus dem Rechner) */
  lese(): PlanDaten;
  /** Übernimmt ein geändertes Layout in den Plan (löst das Autospeichern aus) */
  speichere(layout: Layout): void;
  bestaetige(text: string): boolean;
}

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 60;

const itemName = (id: string) => itemNachId(id)?.name ?? id;
const maschinenName = (id: string) => maschineNachId(id)?.name ?? id;

/** Gleiche Maschinentypen bekommen immer dieselbe Farbe. */
function farbe(maschine: string): { fuell: string; rand: string } {
  let h = 0;
  for (let i = 0; i < maschine.length; i++) h = (h * 31 + maschine.charCodeAt(i)) % 360;
  return { fuell: `hsl(${h} 60% 82%)`, rand: `hsl(${h} 45% 30%)` };
}

function idItem(id: string): string {
  return id.slice(0, id.lastIndexOf('#'));
}

type Zieh =
  | { art: 'maschine'; id: string; px: number; py: number; x0: number; y0: number; bewegt: boolean }
  | { art: 'pan'; px: number; py: number; ox0: number; oy0: number };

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
  );

  const hinweise = el('div', { class: 'layouthinweise' });
  const info = el('p', { class: 'layoutinfo' });
  const svg = sv('svg', { class: 'layout-svg', tabindex: '0', role: 'img', 'aria-label': 'Layout der Fabrik auf dem Raster' });
  svg.style.touchAction = 'none';
  const hilfe = el('p', { class: 'layouthilfe' }, 'Maschinen ziehen rastet auf 1 m ein. Leeren Bereich ziehen verschiebt die Ansicht, Mausrad zoomt. Pfeiltasten verschieben die Auswahl um 1 m (mit Umschalt 8 m), R dreht.');
  wurzel.append(el('h2', {}, 'Layout'), meldung, werkzeug, svg, info, hinweise, hilfe);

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

  function aendere(neu: Layout, manuell: boolean): void {
    layout = { ...neu, manuell: manuell || neu.manuell };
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

  function zeichne(): void {
    const g = groesse();
    const sichtbar = {
      x0: Math.floor(-ox / zoom) - 1,
      y0: Math.floor(-oy / zoom) - 1,
      b: Math.ceil(g.b / zoom) + 3,
      h: Math.ceil(g.h / zoom) + 3,
    };
    const platz = layout.platzierungen;
    const kollision = ueberlappungen(platz);

    const kinder: SVGElement[] = [];
    const defs = sv(
      'defs',
      {},
      sv('pattern', { id: 'raster1', width: 1, height: 1, patternUnits: 'userSpaceOnUse' }, sv('path', { d: 'M 1 0 L 0 0 0 1', class: 'raster-fein' })),
      sv('pattern', { id: 'raster8', width: 8, height: 8, patternUnits: 'userSpaceOnUse' }, sv('path', { d: 'M 8 0 L 0 0 0 8', class: 'raster-stark' })),
    );
    kinder.push(defs);

    const welt = sv('g', { transform: `translate(${ox} ${oy}) scale(${zoom})` });
    // Raster nur über den sichtbaren Bereich, an ganzen 8-m-Schritten ausgerichtet
    const rx = Math.floor(sichtbar.x0 / 8) * 8;
    const ry = Math.floor(sichtbar.y0 / 8) * 8;
    if (zoom >= 3) welt.append(sv('rect', { x: rx, y: ry, width: sichtbar.b + 16, height: sichtbar.h + 16, fill: 'url(#raster1)', class: 'raster' }));
    welt.append(sv('rect', { x: rx, y: ry, width: sichtbar.b + 16, height: sichtbar.h + 16, fill: 'url(#raster8)', class: 'raster' }));

    // Bänder unter den Maschinen
    if (ergebnis) {
      const bandListe = verbindungen(ergebnis, platz, layout.bandTier);
      const zaehler = new Map<string, number>();
      const anzahl = new Map<string, number>();
      for (const v of bandListe) anzahl.set(v.nach, (anzahl.get(v.nach) ?? 0) + 1);
      for (const v of bandListe) {
        const k = zaehler.get(v.nach) ?? 0;
        zaehler.set(v.nach, k + 1);
        welt.append(zeichneBand(v, (k - ((anzahl.get(v.nach) ?? 1) - 1) / 2) * 2.2));
      }
    }

    for (const p of platz) {
      const r = rechteck(p);
      const f = farbe(p.maschine);
      const kollidiert = kollision.has(p.id);
      const gewaehlt = auswahl === p.id;
      const klassen = ['maschine', kollidiert ? 'ueberlappt' : '', gewaehlt ? 'gewaehlt' : ''].filter(Boolean).join(' ');
      const gruppe = sv('g', { class: klassen, 'data-id': p.id });
      const kasten = sv('rect', {
        x: r.x,
        y: r.y,
        width: r.b,
        height: r.t,
        fill: kollidiert ? '#ff9a9a' : f.fuell,
        stroke: kollidiert ? '#b00020' : f.rand,
        'stroke-width': gewaehlt ? 0.7 : 0.35,
      });
      const mass = masseFuer(p.maschine);
      gruppe.append(
        sv('title', {}, `${itemName(idItem(p.id))}: ${maschinenName(p.maschine)}, ${r.b} × ${r.t} m${mass.standard ? ' (Standardmaß)' : ''}`),
        kasten,
      );
      const zeilen = [itemName(idItem(p.id)), maschinenName(p.maschine) + (mass.standard ? ' *' : '')];
      const laengste = Math.max(...zeilen.map((z) => z.length));
      const fs = Math.max(0.8, Math.min(1.6, r.b / (laengste * 0.6)));
      zeilen.forEach((z, i) => {
        gruppe.append(
          sv(
            'text',
            { x: r.x + r.b / 2, y: r.y + r.t / 2 + (i - (zeilen.length - 1) / 2) * fs * 1.25, 'text-anchor': 'middle', 'dominant-baseline': 'middle', 'font-size': fs, class: 'maschinentext' },
            z,
          ),
        );
      });
      welt.append(gruppe);
    }
    kinder.push(welt);
    svg.replaceChildren(...kinder);
    aktualisiereInfo(kollision);
  }

  function zeichneBand(v: Verbindung, dy: number): SVGElement {
    const letzter = v.punkte[v.punkte.length - 1];
    const zy = letzter.y;
    const punkte = v.punkte.map((p) => (p.y === zy ? { x: p.x, y: p.y + dy } : p));
    const einheit = v.fluessig ? 'm³/min' : '/min';
    const text = `${itemName(v.item)} ${fmt(v.rate)}${einheit}${v.ueberlastet ? ' !' : ''}`;
    const ende = punkte[punkte.length - 1];
    return sv(
      'g',
      { class: `band${v.ueberlastet ? ' ueberlastet' : ''}${v.fluessig ? ' fluessig' : ''}`, 'data-item': v.item, 'data-nach': v.nach },
      sv('polyline', { points: punkte.map((p) => `${p.x},${p.y}`).join(' '), fill: 'none', 'stroke-width': 0.5, 'stroke-linejoin': 'round' }),
      sv('text', { x: ende.x - 0.6, y: ende.y - 0.5, 'text-anchor': 'end', 'font-size': 1.3, class: 'bandtext' }, text),
    );
  }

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
      const zu = verbindungen(ergebnis, platz, layout.bandTier).filter((v) => v.ueberlastet);
      if (zu.length > 0) {
        const liste = el('ul', {});
        for (const v of zu) {
          liste.append(
            el(
              'li',
              {},
              `${itemName(v.item)} nach ${itemName(v.nach)}: ${fmt(v.rate)}/min, ein Band Mk.${layout.bandTier} schafft ${v.kapazitaet}/min (${v.baenderNoetig} Bänder nötig).`,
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
    aendere({ ...layout, platzierungen: ersetze(p.id, { drehung: p.drehung === 0 ? 90 : 0 }) }, true);
    zeichne();
  }

  function neuBerechnen(): void {
    if (!ergebnis) return;
    if (layout.manuell && !opt.bestaetige('Der neue Vorschlag ersetzt alle Positionen, die du von Hand geändert hast. Fortfahren?')) return;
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
    const x = zieh.x0 + Math.round((m.x - zieh.px) / zoom);
    const y = zieh.y0 + Math.round((m.y - zieh.py) / zoom);
    const p = layout.platzierungen.find((q) => q.id === (zieh as Zieh & { art: 'maschine' }).id);
    if (!p || (p.x === x && p.y === y)) return;
    zieh.bewegt = true;
    // Zwischenstand nur anzeigen, gespeichert wird beim Loslassen
    layout = { ...layout, platzierungen: ersetze(p.id, { x, y }) };
    zeichne();
  });

  const loslassen = () => {
    const z = zieh;
    zieh = null;
    if (z?.art === 'maschine' && z.bewegt) aendere(layout, true);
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
    aendere({ ...layout, platzierungen: ersetze(p.id, { x: p.x + d[e.key][0], y: p.y + d[e.key][1] }) }, true);
    zeichne();
  });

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
      layout = daten.layout ?? leeresLayout();
      zeigeMeldung(e instanceof RechenFehler ? `Kein Layout möglich: ${e.message}` : 'Unerwarteter Fehler bei der Berechnung.', true);
      if (!(e instanceof RechenFehler)) console.error(e);
      svg.replaceChildren();
      hinweise.replaceChildren();
      info.textContent = '';
      return;
    }
    const gespeichert = daten.layout ?? leeresLayout();
    const abgeglichen = gleicheAb(ergebnis, gespeichert, { maxHoehe });
    layout = abgeglichen;
    if (!gleichePlatzierungen(gespeichert.platzierungen, abgeglichen.platzierungen)) opt.speichere(abgeglichen);
    if (auswahl && !layout.platzierungen.some((p) => p.id === auswahl)) auswahl = null;
    if (!behalteAnsicht || !angepasst) passeEin();
    else zeichne();
  }

  return { zeige: () => zeige(false) };
}
