// Kleine Hilfen zum Bauen von DOM-Elementen. Texte werden immer als Text gesetzt, nie als HTML.

type Kind = string | Node;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  eigenschaften: Partial<Omit<HTMLElementTagNameMap[K], 'style'>> & { class?: string } = {},
  ...kinder: Kind[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  const { class: klasse, ...rest } = eigenschaften;
  if (klasse) e.className = klasse;
  Object.assign(e, rest);
  e.append(...kinder);
  return e;
}

const zahl = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });

/** Zahl auf höchstens zwei Nachkommastellen, deutsches Format. */
export function fmt(n: number): string {
  return zahl.format(Math.round(n * 1e6) / 1e6);
}

const SVG = 'http://www.w3.org/2000/svg';

/** SVG-Element mit Attributen (alles als Text gesetzt) und Kindern. */
export function sv<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attribute: Record<string, string | number> = {},
  ...kinder: (string | Node)[]
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attribute)) e.setAttribute(k, String(v));
  e.append(...kinder);
  return e;
}
