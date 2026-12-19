// Messgrößen für die Übersichtlichkeit eines Layouts. Reine Funktion, nur lesend.
import type { Verbindung } from './baender';

export interface Qualitaet {
  /** Punkte, an denen sich Bänder verschiedener Quellen rechtwinklig kreuzen */
  kreuzungen: number;
  /** Summe aller Bandlängen in m */
  laenge: number;
  /** Summe aller Knickpunkte */
  kurven: number;
  /** Senkrechte Bandabschnitte je 8-m-Streifen in x (Schlüssel = linke Kante), Anzahl */
  proGasse: Map<number, number>;
  /** größter Wert aus `proGasse` */
  maxProGasse: number;
}

/** Quelle und Item eines Bandes: Bänder derselben Gruppe dürfen einen Stamm teilen und kreuzen sich nicht. */
const gruppeVon = (v: Pick<Verbindung, 'vonId' | 'item' | 'nachId'>) => `${v.vonId ?? 'extern:' + v.nachId}|${v.item}`;

/** Misst auf Rasterpunkten: gemeinsam genutzte Wege einer Gruppe zählen nur einmal. */
export function bewerteLayout(baender: Pick<Verbindung, 'punkte' | 'vonId' | 'item' | 'nachId'>[]): Qualitaet {
  // je Rasterpunkt: Gruppen mit waagrechtem bzw. senkrechtem Band; je Gruppe die benutzten Einheitsstrecken
  const waagr = new Map<string, Set<string>>();
  const senkr = new Map<string, Set<string>>();
  const einheiten = new Set<string>();
  const proGasse = new Map<number, Set<string>>();
  const merke = (m: Map<string, Set<string>>, k: string, g: string) => {
    const l = m.get(k);
    if (l) l.add(g);
    else m.set(k, new Set([g]));
  };
  for (const v of baender) {
    const g = gruppeVon(v);
    for (let i = 0; i + 1 < v.punkte.length; i++) {
      const a = v.punkte[i], b = v.punkte[i + 1];
      const sx = Math.sign(b.x - a.x), sy = Math.sign(b.y - a.y);
      if (sx === 0 && sy === 0) continue;
      for (let x = a.x, y = a.y; x !== b.x || y !== b.y; x += sx, y += sy) {
        merke(sx !== 0 ? waagr : senkr, `${x},${y}`, g);
        merke(sx !== 0 ? waagr : senkr, `${x + sx},${y + sy}`, g);
        const kante = `${g}|${Math.min(x, x + sx)},${Math.min(y, y + sy)}|${sx !== 0 ? 'h' : 'v'}`;
        if (!einheiten.has(kante) && sx === 0) {
          const streifen = Math.floor(x / 8) * 8;
          const l = proGasse.get(streifen);
          if (l) l.add(g);
          else proGasse.set(streifen, new Set([g]));
        }
        einheiten.add(kante);
      }
    }
  }
  let kreuzungen = 0;
  for (const [k, hg] of waagr) {
    const vg = senkr.get(k);
    if (!vg) continue;
    for (const a of hg) for (const b of vg) if (a !== b) kreuzungen++;
  }
  const kurven = baender.reduce((n, v) => n + Math.max(0, v.punkte.length - 2), 0);
  const pg = new Map([...proGasse].map(([k, l]) => [k, l.size] as [number, number]));
  return { kreuzungen, laenge: einheiten.size, kurven, proGasse: pg, maxProGasse: Math.max(0, ...pg.values()) };
}
