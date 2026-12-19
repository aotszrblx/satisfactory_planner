// Export, Import und Teilen per Link. Kein DOM; der Download selbst passiert in der Oberfläche.
//
// Datei: der Plan als JSON (gleiches Format wie im Speicher).
// Link:  #plan=<Kennung><base64url>. Kennung "z" = mit deflate-raw komprimiert, "r" = unkomprimiert
//        (Ersatz für Browser ohne CompressionStream). Inhalt: { schemaVersion, name, daten }.
// Alles Eingehende geht durch dieselbe Prüfung (plan.ts) und wird nie ausgeführt oder als HTML gesetzt.
import { SpeicherFehler } from './fehler';
import { type Entwurf, type Plan, MAX_GROESSE, SCHEMA_VERSION, liesEntwurf } from './plan';

const LINK_PRAEFIX = 'plan=';

// ---------- Datei ----------

/** Macht aus einem Namen einen Dateinamen-Anfang: nur A-Za-z0-9_-, Rand-Striche weg, sonst `fallback`. */
export function dateiBasis(name: string, fallback: string): string {
  return (
    name
      .normalize('NFKD')
      .replace(/[^A-Za-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50) || fallback
  );
}

/** Dateiname und Inhalt für den Download eines Plans. */
export function exportiere(plan: Plan): { dateiname: string; inhalt: string } {
  const basis = dateiBasis(plan.name, 'plan');
  return { dateiname: `${basis}.plan.json`, inhalt: JSON.stringify(plan, null, 2) };
}

function bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** Prüft Größe und Inhalt einer Importdatei. Wirft SpeicherFehler. */
export function liesEntwurfAusText(text: string): Entwurf {
  if (bytes(text) > MAX_GROESSE) {
    throw new SpeicherFehler('zu-gross', 'Die Datei ist größer als 1 MB und wird nicht gelesen.');
  }
  let roh: unknown;
  try {
    roh = JSON.parse(text);
  } catch {
    throw new SpeicherFehler('ungueltig', 'Die Datei ist keine gültige JSON-Datei.');
  }
  return liesEntwurf(roh);
}

// ---------- Link ----------

function nachBase64url(daten: Uint8Array): string {
  let s = '';
  for (let i = 0; i < daten.length; i += 0x8000) {
    s += String.fromCharCode(...daten.subarray(i, i + 0x8000));
  }
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function vonBase64url(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new SpeicherFehler('ungueltig', 'Der Link ist beschädigt.');
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  let binaer: string;
  try {
    binaer = atob(b64);
  } catch {
    throw new SpeicherFehler('ungueltig', 'Der Link ist beschädigt.');
  }
  return Uint8Array.from(binaer, (c) => c.charCodeAt(0));
}

const hatKompression = () => typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

function alsStrom(daten: Uint8Array): ReadableStream<BufferSource> {
  return new ReadableStream<BufferSource>({
    start(c) {
      c.enqueue(daten as Uint8Array<ArrayBuffer>);
      c.close();
    },
  });
}

async function komprimiere(daten: Uint8Array): Promise<Uint8Array> {
  const strom = alsStrom(daten).pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(strom).arrayBuffer());
}

/** Entpackt mit Obergrenze, damit kleine Links keine riesigen Daten erzeugen können. */
async function dekomprimiere(daten: Uint8Array): Promise<Uint8Array> {
  const strom = alsStrom(daten).pipeThrough(new DecompressionStream('deflate-raw'));
  const leser = strom.getReader();
  const teile: Uint8Array[] = [];
  let summe = 0;
  try {
    for (;;) {
      const { done, value } = await leser.read();
      if (done) break;
      summe += value.length;
      if (summe > MAX_GROESSE) {
        await leser.cancel();
        throw new SpeicherFehler('zu-gross', 'Der Link enthält zu viele Daten.');
      }
      teile.push(value);
    }
  } catch (e) {
    if (e instanceof SpeicherFehler) throw e;
    throw new SpeicherFehler('ungueltig', 'Der Link ist beschädigt.');
  }
  const aus = new Uint8Array(summe);
  let pos = 0;
  for (const t of teile) {
    aus.set(t, pos);
    pos += t.length;
  }
  return aus;
}

/** Baut den Hash-Teil (ohne "#") für einen Plan: "plan=…". */
export async function planZuHash(plan: Pick<Plan, 'name' | 'daten'>): Promise<string> {
  const nutzlast = new TextEncoder().encode(
    JSON.stringify({ schemaVersion: SCHEMA_VERSION, name: plan.name, daten: plan.daten }),
  );
  if (hatKompression()) return `${LINK_PRAEFIX}z${nachBase64url(await komprimiere(nutzlast))}`;
  return `${LINK_PRAEFIX}r${nachBase64url(nutzlast)}`;
}

/** true, wenn der Hash (mit oder ohne "#") ein Plan-Link ist. */
export function istPlanHash(hash: string): boolean {
  return hash.replace(/^#/, '').startsWith(LINK_PRAEFIX);
}

/** Liest einen Plan aus dem Hash. Wirft SpeicherFehler, wenn er kein gültiger Plan-Link ist. */
export async function entwurfAusHash(hash: string): Promise<Entwurf> {
  const h = hash.replace(/^#/, '');
  if (!h.startsWith(LINK_PRAEFIX)) throw new SpeicherFehler('ungueltig', 'Das ist kein Plan-Link.');
  const wert = h.slice(LINK_PRAEFIX.length);
  if (wert.length > MAX_GROESSE) throw new SpeicherFehler('zu-gross', 'Der Link ist zu lang.');
  const art = wert[0];
  const daten = vonBase64url(wert.slice(1));
  let nutzlast: Uint8Array;
  if (art === 'z') {
    if (!hatKompression()) {
      throw new SpeicherFehler('ungueltig', 'Dieser Browser kann komprimierte Links nicht lesen.');
    }
    nutzlast = await dekomprimiere(daten);
  } else if (art === 'r') {
    if (daten.length > MAX_GROESSE) throw new SpeicherFehler('zu-gross', 'Der Link enthält zu viele Daten.');
    nutzlast = daten;
  } else {
    throw new SpeicherFehler('ungueltig', 'Der Link hat ein unbekanntes Format.');
  }
  let roh: unknown;
  try {
    roh = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(nutzlast));
  } catch {
    throw new SpeicherFehler('ungueltig', 'Der Link ist beschädigt.');
  }
  return liesEntwurf(roh);
}
