// Rechtwinklige Wege für Förderbänder. Reine Funktionen, deterministisch.
//
// A* auf dem 1-m-Raster mit Kurvenstrafe. Maschinenflächen (samt Rand) sind gesperrt, Bänder
// halten also 1 m Abstand. Schon belegte Rasterpunkte kosten extra, dadurch laufen parallele
// Bänder in derselben Gasse versetzt statt übereinander. Ist der Plan sehr groß oder gibt es
// keinen Weg, folgt ein einfacher Z-Weg (waagrecht, senkrecht, waagrecht).
import type { Rechteck } from './geometrie';

export interface Punkt {
  x: number;
  y: number;
}
export interface Richtung {
  dx: number;
  dy: number;
}

const KURVE = 6;
const BELEGT = 3;
/** Kosten je Schritt auf dem Stamm der eigenen Gruppe */
const STAMM = 0.2;
const KREUZUNG = 8;
/** Suchschritte je Weg; danach Z-Weg */
const WEG_BUDGET = 6_000;
/** Gewichtete Suche: leicht übertriebene Zielschätzung, deutlich weniger Suchschritte, Wege nur wenig länger */
const GEWICHT = 2;
const MAX_ZUSTAENDE = 3_000_000;
const RICHTUNGEN: Richtung[] = [
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: -1 },
];

export interface RouterOptionen {
  /** Rasterpunkte, die schon ein Band trägt (Schlüssel "x,y"); wird beim Routen ergänzt */
  belegt?: Set<string>;
  /** Gemeinsames Budget an Suchschritten; bei 0 wird nur noch der Z-Weg genommen */
  budget?: { rest: number };
}

export const schluessel = (x: number, y: number) => `${x},${y}`;

/** Entfernt doppelte und auf einer Geraden liegende Zwischenpunkte. */
export function vereinfache(punkte: Punkt[]): Punkt[] {
  const aus: Punkt[] = [];
  for (const p of punkte) {
    const l = aus[aus.length - 1];
    if (l && l.x === p.x && l.y === p.y) continue;
    aus.push({ x: p.x, y: p.y });
    while (aus.length >= 3) {
      const a = aus[aus.length - 3], b = aus[aus.length - 2], c = aus[aus.length - 1];
      if ((a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y)) aus.splice(aus.length - 2, 1);
      else break;
    }
  }
  return aus;
}

/** Einfacher Z-Weg zwischen den beiden Punkten vor den Ports. */
function zWeg(von: Punkt, s: Punkt, g: Punkt, nach: Punkt): Punkt[] {
  const mx = Math.round((s.x + g.x) / 2);
  return vereinfache([von, s, { x: mx, y: s.y }, { x: mx, y: g.y }, g, nach]);
}

/** Liegt die achsparallele Strecke a-b auf einer Maschine (Berühren der Kante zählt mit)? */
function trifft(a: Punkt, b: Punkt, hindernisse: Rechteck[]): boolean {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  return hindernisse.some((r) => x0 <= r.x + r.b && r.x <= x1 && y0 <= r.y + r.t && r.y <= y1);
}

const laenge = (w: Punkt[]) => w.reduce((s, p, i) => (i ? s + Math.abs(p.x - w[i - 1].x) + Math.abs(p.y - w[i - 1].y) : 0), 0);

export interface Router {
  /** Weg von `von` (Port oder Einspeisepunkt) zu `nach` (Eingangs-Port); Start und Ende sind die Ports selbst. */
  route(von: Punkt, vonAus: Richtung, nach: Punkt, nachAus: Richtung, gruppe?: string): Punkt[];
  /** (Router mit gleicher Gruppe teilen sich einen Stamm: Wege einer Gruppe sind für spätere Wege derselben Gruppe fast kostenlos) */
}

/**
 * Router für feste Hindernisse. `bereich` muss alle Start- und Zielpunkte enthalten
 * (Maschinen, Einspeisepunkte); ringsum kommt noch Spielraum dazu.
 */
export function erstelleRouter(hindernisse: Rechteck[], bereich: Rechteck, opt: RouterOptionen = {}): Router {
  const rand = 6;
  const x0 = Math.floor(bereich.x) - rand;
  const y0 = Math.floor(bereich.y) - rand;
  const W = Math.ceil(bereich.b) + 2 * rand + 1;
  const H = Math.ceil(bereich.t) + 2 * rand + 1;
  const passt = W * H * 4 <= MAX_ZUSTAENDE;
  const belegt = opt.belegt ?? new Set<string>();
  // Richtung der belegten Rasterpunkte: Kreuzen kostet anders als Mitlaufen
  const waagr = new Set<string>();
  const senkr = new Set<string>();
  const stamm = new Map<string, Set<string>>();
  let eigen: Set<string> | null = null;
  let gesperrt: Uint8Array | null = null;
  if (passt) {
    gesperrt = new Uint8Array(W * H);
    for (const r of hindernisse) {
      for (let y = Math.max(r.y, y0); y <= Math.min(r.y + r.t, y0 + H - 1); y++) {
        for (let x = Math.max(r.x, x0); x <= Math.min(r.x + r.b, x0 + W - 1); x++) gesperrt[(y - y0) * W + (x - x0)] = 1;
      }
    }
  }

  /** A* in einem Fenster (Rechteck um Start und Ziel plus `spielraum`); `null` = Fenster ist ganzer Bereich. */
  let schritte = 0; // Schritte des laufenden Wegs, über beide Fenster

  function sucheAStern(s: Punkt, sDir: Richtung, g: Punkt, spielraum: number | null): Punkt[] | null {
    if (!gesperrt) return null;
    const inBereich = (p: Punkt) => p.x >= x0 && p.x < x0 + W && p.y >= y0 && p.y < y0 + H;
    if (!inBereich(s) || !inBereich(g) || gesperrt[(s.y - y0) * W + (s.x - x0)] || gesperrt[(g.y - y0) * W + (g.x - x0)]) return null;
    const fx0 = spielraum === null ? x0 : Math.max(x0, Math.min(s.x, g.x) - spielraum);
    const fy0 = spielraum === null ? y0 : Math.max(y0, Math.min(s.y, g.y) - spielraum);
    const fx1 = spielraum === null ? x0 + W - 1 : Math.min(x0 + W - 1, Math.max(s.x, g.x) + spielraum);
    const fy1 = spielraum === null ? y0 + H - 1 : Math.min(y0 + H - 1, Math.max(s.y, g.y) + spielraum);
    const FW = fx1 - fx0 + 1;
    const FH = fy1 - fy0 + 1;
    const drin = (p: Punkt) => p.x >= fx0 && p.x <= fx1 && p.y >= fy0 && p.y <= fy1;
    const n = FW * FH * 4;
    const kosten = new Float64Array(n).fill(Infinity);
    const vorgaenger = new Int32Array(n).fill(-1);
    const dirIdx = Math.max(0, RICHTUNGEN.findIndex((r) => r.dx === sDir.dx && r.dy === sDir.dy));
    const zustand = (x: number, y: number, d: number) => ((y - fy0) * FW + (x - fx0)) * 4 + d;
    // Mindestkosten bis zum Ziel: Weglänge plus eine Kurve, wenn beide Achsen abweichen
    const h = (x: number, y: number) => {
      const ax = Math.abs(x - g.x), ay = Math.abs(y - g.y);
      return ax + ay + (ax > 0 && ay > 0 ? KURVE : 0);
    };

    // Binärer Heap aus (f, laufende Nummer, Zustand)
    const fs: number[] = [], seqs: number[] = [], zs: number[] = [];
    let seq = 0;
    // bei gleichem f gewinnt der zuletzt eingefügte Eintrag (geht tiefer, weniger Suchschritte)
    const kleiner = (i: number, j: number) => fs[i] < fs[j] || (fs[i] === fs[j] && seqs[i] > seqs[j]);
    const tausche = (i: number, j: number) => {
      [fs[i], fs[j]] = [fs[j], fs[i]];
      [seqs[i], seqs[j]] = [seqs[j], seqs[i]];
      [zs[i], zs[j]] = [zs[j], zs[i]];
    };
    const schiebe = (f: number, z: number) => {
      fs.push(f); seqs.push(seq++); zs.push(z);
      let i = fs.length - 1;
      while (i > 0) {
        const e = (i - 1) >> 1;
        if (!kleiner(i, e)) break;
        tausche(i, e);
        i = e;
      }
    };
    const hole = (): number => {
      const z = zs[0];
      const l = fs.length - 1;
      tausche(0, l);
      fs.pop(); seqs.pop(); zs.pop();
      let i = 0;
      for (;;) {
        const a = 2 * i + 1, b = a + 1;
        let m = i;
        if (a < fs.length && kleiner(a, m)) m = a;
        if (b < fs.length && kleiner(b, m)) m = b;
        if (m === i) break;
        tausche(i, m);
        i = m;
      }
      return z;
    };

    const start = zustand(s.x, s.y, dirIdx);
    kosten[start] = 0;
    schiebe(GEWICHT * h(s.x, s.y), start);
    while (fs.length > 0) {
      const f = fs[0];
      const z = hole();
      const zx = (z >> 2) % FW + fx0, zy = Math.floor((z >> 2) / FW) + fy0;
      if (f > kosten[z] + GEWICHT * h(zx, zy) + 1e-9) continue; // veralteter Eintrag
      if (opt.budget && --opt.budget.rest < 0) return null;
      if (++schritte > WEG_BUDGET) return null;
      const d = z & 3;
      const zelle = z >> 2;
      const x = (zelle % FW) + fx0;
      const y = Math.floor(zelle / FW) + fy0;
      if (x === g.x && y === g.y) {
        const weg: Punkt[] = [];
        for (let c = z; c !== -1; c = vorgaenger[c]) weg.push({ x: ((c >> 2) % FW) + fx0, y: Math.floor((c >> 2) / FW) + fy0 });
        return weg.reverse();
      }
      for (let nd = 0; nd < 4; nd++) {
        if (nd === ((d + 2) & 3)) continue; // keine Kehrtwende
        const nx = x + RICHTUNGEN[nd].dx;
        const ny = y + RICHTUNGEN[nd].dy;
        if (!drin({ x: nx, y: ny }) || gesperrt[(ny - y0) * W + (nx - x0)]) continue;
        const nz = zustand(nx, ny, nd);
        const sk = schluessel(nx, ny);
        const quer = nd & 1 ? waagr : senkr; // Band, das hier quer läuft
        const laengs = nd & 1 ? senkr : waagr;
        const k = eigen?.has(sk)
          ? kosten[z] + STAMM + (nd !== d ? KURVE : 0)
          : kosten[z] + 1 + (nd !== d ? KURVE : 0) + (quer.has(sk) ? KREUZUNG : 0) + (laengs.has(sk) || (belegt.has(sk) && !quer.has(sk)) ? BELEGT : 0);
        if (k < kosten[nz]) {
          kosten[nz] = k;
          vorgaenger[nz] = z;
          schiebe(k + GEWICHT * h(nx, ny), nz);
        }
      }
    }
    return null;
  }

  /**
   * Ersatzweg ohne Suche, wenn A* nicht ans Ziel kommt (sehr lange Wege, große Pläne):
   * vom Start in die nächste freie Gasse, über die Ober- oder Unterkante des Layouts, in der
   * Gasse vor dem Ziel hinunter bzw. hinauf. Bleibt nichts Freies, folgt der einfache Z-Weg.
   */
  function ausweichWeg(von: Punkt, s: Punkt, g: Punkt, nach: Punkt): Punkt[] {
    const direkt = zWeg(von, s, g, nach);
    const frei = (w: Punkt[]) => w.slice(1).every((p, i) => !trifft(w[i], p, hindernisse.filter((r) => !(r.x <= von.x && von.x <= r.x + r.b && r.y <= von.y && von.y <= r.y + r.t) && !(r.x <= nach.x && nach.x <= r.x + r.b && r.y <= nach.y && nach.y <= r.y + r.t))));
    if (frei(direkt)) return direkt;
    const fremd = hindernisse.filter((r) => !(r.x <= von.x && von.x <= r.x + r.b && r.y <= von.y && von.y <= r.y + r.t) && !(r.x <= nach.x && nach.x <= r.x + r.b && r.y <= nach.y && nach.y <= r.y + r.t));
    const oben = bereich.y - 2;
    const unten = bereich.y + bereich.t + 2;
    const kandidaten: Punkt[][] = [];
    // freie senkrechte Gassen nahe Start und Ziel (erste, die bis zur Randbahn frei ist)
    for (const ebene of [-1, 1]) {
      let best: Punkt[] | null = null;
      for (let k = 0; k < 6; k++) {
        const y = ebene < 0 ? oben - k : unten + k;
        const gasse = (x: number, ab: number): number | null => {
          for (let d = 0; d <= 24; d++) {
            for (const xx of d === 0 ? [x] : [x + d, x - d]) {
              if (!trifft({ x: xx, y: ab }, { x: xx, y }, fremd)) return xx;
            }
          }
          return null;
        };
        const x1 = gasse(s.x, s.y);
        const x2 = gasse(g.x, g.y);
        if (x1 === null || x2 === null) continue;
        const w = vereinfache([von, s, { x: x1, y: s.y }, { x: x1, y }, { x: x2, y }, { x: x2, y: g.y }, g, nach]);
        if (!frei(w)) continue;
        const frisch = w.filter((p) => belegt.has(schluessel(p.x, p.y))).length;
        if (!best || (frisch === 0 && laenge(w) < laenge(best))) best = w;
        if (frisch === 0) break;
      }
      if (best) kandidaten.push(best);
    }
    kandidaten.sort((a, b) => laenge(a) - laenge(b));
    return kandidaten[0] ?? direkt;
  }

  return {
    route(von, vonAus, nach, nachAus, gruppe) {
      if (gruppe !== undefined) {
        eigen = stamm.get(gruppe) ?? new Set<string>();
        stamm.set(gruppe, eigen);
      } else eigen = null;
      const s = { x: von.x + vonAus.dx, y: von.y + vonAus.dy };
      const g = { x: nach.x + nachAus.dx, y: nach.y + nachAus.dy };
      schritte = 0;
      const frei = () => (opt.budget?.rest ?? 1) > 0;
      const innen = frei() ? sucheAStern(s, vonAus, g, 12) : null;
      const punkte = innen ? vereinfache([von, ...innen, nach]) : ausweichWeg(von, s, g, nach);
      for (let i = 0; i + 1 < punkte.length; i++) {
        const a = punkte[i], b = punkte[i + 1];
        const sx = Math.sign(b.x - a.x), sy = Math.sign(b.y - a.y);
        for (let x = a.x, y = a.y; ; x += sx, y += sy) {
          belegt.add(schluessel(x, y));
          eigen?.add(schluessel(x, y));
          (sx !== 0 ? waagr : senkr).add(schluessel(x, y));
          if (x === b.x && y === b.y) break;
        }
      }
      return punkte;
    },
  };
}

/** Einmaliger Weg zwischen zwei Ports (Hilfsfunktion für Tests und einfache Fälle). */
export function route(von: Punkt, vonAus: Richtung, nach: Punkt, nachAus: Richtung, hindernisse: Rechteck[], opt: RouterOptionen = {}): Punkt[] {
  const xs = [von.x, nach.x, ...hindernisse.flatMap((r) => [r.x, r.x + r.b])];
  const ys = [von.y, nach.y, ...hindernisse.flatMap((r) => [r.y, r.y + r.t])];
  const x = Math.min(...xs), y = Math.min(...ys);
  return erstelleRouter(hindernisse, { x, y, b: Math.max(...xs) - x, t: Math.max(...ys) - y }, opt).route(von, vonAus, nach, nachAus);
}

/** Mitte des längsten Abschnitts: dort sitzt das Etikett. */
export function etikettPunkt(punkte: Punkt[]): Punkt {
  let best = -1;
  let p: Punkt = punkte[0] ?? { x: 0, y: 0 };
  for (let i = 0; i + 1 < punkte.length; i++) {
    const a = punkte[i], b = punkte[i + 1];
    const l = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (l > best) {
      best = l;
      p = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
  }
  return p;
}
