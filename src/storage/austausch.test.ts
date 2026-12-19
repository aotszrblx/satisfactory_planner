import { describe, expect, it } from 'vitest';
import { entwurfAusHash, exportiere, istPlanHash, liesEntwurfAusText, planZuHash } from './austausch';
import { SpeicherFehler } from './fehler';
import { MAX_GROESSE, type Plan } from './plan';

const plan: Plan = {
  schemaVersion: 5, id: 'a1', name: 'Mein Plan: Ärger & Eisen', erstellt: 1, geändert: 2,
  daten: { zielItem: 'computer', rate: 5, rezeptAuswahl: { screw: 'screw-cast', plastic: 'plastic-recycled' }, einkauf: { 'maschine:smelter': 2 }, takt: { computer: 150 }, gleichmaessig: true, extern: ['iron-ingot'], layout: { platzierungen: [{ id: 'computer#0', maschine: 'manufacturer', x: 0, y: 2, drehung: 90 }], bandTier: 3, manuell: true } },
};

/** base64url ohne Node-Typen */
const b64u = (daten: string | ArrayBuffer): string => {
  const b = typeof daten === 'string' ? new TextEncoder().encode(daten) : new Uint8Array(daten);
  let s = '';
  b.forEach((x) => (s += String.fromCharCode(x)));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const art = async (f: () => unknown) => {
  try {
    await f();
  } catch (e) {
    return e instanceof SpeicherFehler ? e.art : 'anderer Fehler: ' + String(e);
  }
  return 'kein Fehler';
};

describe('Export und Import (Datei)', () => {
  it('Roundtrip: exportierte Datei lässt sich wieder lesen', () => {
    const { dateiname, inhalt } = exportiere(plan);
    expect(dateiname).toMatch(/^[A-Za-z0-9_.-]+\.plan\.json$/);
    expect(liesEntwurfAusText(inhalt)).toEqual({ name: plan.name, daten: plan.daten });
  });

  it('Dateiname ist auch bei seltsamem Namen harmlos', () => {
    const n = exportiere({ ...plan, name: '../../etc/passwd<>:"|?*' }).dateiname;
    expect(n).not.toMatch(/[\\/<>:"|?*]/);
    expect(exportiere({ ...plan, name: '日本語' }).dateiname).toBe('plan.plan.json');
  });

  it('kaputtes JSON', () => {
    expect(() => liesEntwurfAusText('{nicht json')).toThrow(/gültige JSON/);
    expect(() => liesEntwurfAusText('')).toThrow(SpeicherFehler);
  });

  it('falscher Aufbau', () => {
    for (const x of ['[]', 'null', '42', '"text"', '{}', '{"schemaVersion":1}', '{"schemaVersion":1,"name":"x"}']) {
      expect(() => liesEntwurfAusText(x), x).toThrow(SpeicherFehler);
    }
  });

  it('falsche Typen in den Daten', () => {
    const mit = (daten: unknown) => JSON.stringify({ schemaVersion: 1, name: 'x', daten });
    for (const daten of [
      { zielItem: 1, rate: 1 },
      { zielItem: 'a', rate: '1' },
      { zielItem: 'a', rate: null },
      { zielItem: 'a', rate: 1e12 },
      { zielItem: 'a', rate: 1, rezeptAuswahl: [] },
      { zielItem: 'a', rate: 1, rezeptAuswahl: { a: { b: 1 } } },
      { zielItem: 'a'.repeat(101), rate: 1 },
    ]) {
      expect(() => liesEntwurfAusText(mit(daten)), JSON.stringify(daten)).toThrow(SpeicherFehler);
    }
  });

  it('übergroße Datei wird abgelehnt, bevor sie gelesen wird', async () => {
    const gross = JSON.stringify({ schemaVersion: 1, name: 'x', daten: { zielItem: 'a', rate: 1 }, fuell: 'x'.repeat(MAX_GROESSE) });
    expect(await art(() => liesEntwurfAusText(gross))).toBe('zu-gross');
  });

  it('Datei mit zu viel Rezeptauswahl wird abgelehnt', () => {
    const auswahl = Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`i${i}`, 'r']));
    expect(() =>
      liesEntwurfAusText(JSON.stringify({ schemaVersion: 1, name: 'x', daten: { zielItem: 'a', rate: 1, rezeptAuswahl: auswahl } })),
    ).toThrow(/zu groß/);
  });

  it('neuere Version wird mit klarer Meldung abgelehnt', async () => {
    expect(await art(() => liesEntwurfAusText('{"schemaVersion":7,"name":"x","daten":{}}'))).toBe('neuer');
  });

  it('fremde Felder werden nicht übernommen', () => {
    const e = liesEntwurfAusText(
      JSON.stringify({ schemaVersion: 1, name: 'x', id: 'fremd', geändert: 5, boese: '<script>', daten: { zielItem: 'a', rate: 1, rezeptAuswahl: {}, x: 1 } }),
    );
    expect(e).toEqual({ name: 'x', daten: { zielItem: 'a', rate: 1, rezeptAuswahl: {}, einkauf: {}, takt: {}, gleichmaessig: false, extern: [], layout: { platzierungen: [], bandTier: 1, manuell: false } } });
  });
});

describe('Alte Dateien und Links (Version 1)', () => {
  const v1 = {
    schemaVersion: 1, id: 'alt', name: 'Alter Export', erstellt: 1, geändert: 2,
    daten: { zielItem: 'computer', rate: 5, rezeptAuswahl: { screw: 'screw-cast' } },
  };

  it('alte Importdatei lädt und bekommt leeren Einkaufsstand und Takt 100 %', () => {
    const e = liesEntwurfAusText(JSON.stringify(v1, null, 2));
    expect(e).toEqual({
      name: 'Alter Export',
      daten: { zielItem: 'computer', rate: 5, rezeptAuswahl: { screw: 'screw-cast' }, einkauf: {}, takt: {}, gleichmaessig: false, extern: [], layout: { platzierungen: [], bandTier: 1, manuell: false } },
    });
  });

  it('alter Link (Version 1, unkomprimiert) lädt', async () => {
    const nutzlast = JSON.stringify({ schemaVersion: 1, name: v1.name, daten: v1.daten });
    const e = await entwurfAusHash(`plan=r${b64u(nutzlast)}`);
    expect(e.daten.einkauf).toEqual({});
    expect(e.daten.zielItem).toBe('computer');
  });

  it('der Stand der Einkaufsliste reist mit Datei und Link', async () => {
    const stand = { 'maschine:smelter': 2 };
    const mitStand = { ...plan, daten: { ...plan.daten, einkauf: stand } };
    expect(liesEntwurfAusText(exportiere(mitStand).inhalt).daten.einkauf).toEqual(stand);
    expect((await entwurfAusHash(await planZuHash(mitStand))).daten.einkauf).toEqual(stand);
  });

  it('Takt und Verteilung reisen mit Datei und Link', async () => {
    expect(liesEntwurfAusText(exportiere(plan).inhalt).daten).toMatchObject({ takt: { computer: 150 }, gleichmaessig: true });
    expect((await entwurfAusHash(await planZuHash(plan))).daten).toMatchObject({ takt: { computer: 150 }, gleichmaessig: true });
  });

  it('alte Datei der Version 2 (mit Einkauf, ohne Takt) lädt', () => {
    const v2 = { schemaVersion: 2, name: 'V2', daten: { zielItem: 'computer', rate: 5, rezeptAuswahl: {}, einkauf: { 'maschine:assembler': 2 } } };
    expect(liesEntwurfAusText(JSON.stringify(v2)).daten).toEqual({
      zielItem: 'computer', rate: 5, rezeptAuswahl: {}, einkauf: { 'maschine:assembler': 2 }, takt: {}, gleichmaessig: false, extern: [], layout: { platzierungen: [], bandTier: 1, manuell: false },
    });
  });

  it('ungültiger Takt in einer Datei wird abgelehnt', () => {
    for (const takt of [{ a: 0 }, { a: 0.5 }, { a: 251 }, { a: 'x' }, { a: null }, { a: NaN }, [], 'x']) {
      const doc = { schemaVersion: 3, name: 'x', daten: { zielItem: 'a', rate: 1, takt } };
      expect(() => liesEntwurfAusText(JSON.stringify(doc)), JSON.stringify(takt)).toThrow(SpeicherFehler);
    }
    const ok = { schemaVersion: 3, name: 'x', daten: { zielItem: 'a', rate: 1, takt: { a: 1, b: 250, c: 100, d: 66.6667 }, gleichmaessig: true } };
    expect(liesEntwurfAusText(JSON.stringify(ok)).daten.takt).toEqual({ a: 1, b: 250, d: 66.6667 }); // 100 entfällt
    const falsch = { schemaVersion: 3, name: 'x', daten: { zielItem: 'a', rate: 1, gleichmaessig: 'ja' } };
    expect(() => liesEntwurfAusText(JSON.stringify(falsch))).toThrow(SpeicherFehler);
  });

  it('kaputter Einkaufsstand in einer Datei wird abgelehnt', () => {
    const kaputt = { ...v1, schemaVersion: 3, daten: { ...v1.daten, einkauf: { a: -4 } } };
    expect(() => liesEntwurfAusText(JSON.stringify(kaputt))).toThrow(SpeicherFehler);
  });
});

describe('Link', () => {
  it('Roundtrip mit Sonderzeichen im Namen', async () => {
    const hash = await planZuHash(plan);
    expect(istPlanHash(hash)).toBe(true);
    expect(istPlanHash('#' + hash)).toBe(true);
    expect(hash).toMatch(/^plan=[zr][A-Za-z0-9_-]+$/); // base64url: kein +, / oder =
    expect(await entwurfAusHash('#' + hash)).toEqual({ name: plan.name, daten: plan.daten });
  });

  it('Link ist kürzer als der unkomprimierte Plan', async () => {
    const gross = { ...plan, daten: { ...plan.daten, rezeptAuswahl: Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`item-${i}`, `rezept-${i}`])) } };
    const hash = await planZuHash(gross);
    expect(hash.length).toBeLessThan(JSON.stringify(gross).length);
    expect(await entwurfAusHash(hash)).toEqual({ name: gross.name, daten: gross.daten });
  });

  it('unkomprimierte Ersatzform "r" wird gelesen', async () => {
    const nutzlast = JSON.stringify({ schemaVersion: 1, name: 'R', daten: { zielItem: 'a', rate: 2, rezeptAuswahl: {} } });
    const b64 = b64u(nutzlast);
    expect((await entwurfAusHash(`plan=r${b64}`)).name).toBe('R');
  });

  it('kaputte Links', async () => {
    for (const h of ['plan=', 'plan=zAAAA', 'plan=z***', 'plan=q123', 'plan=r!!', 'plan=rAAAA', 'anderes=1']) {
      expect(await art(() => entwurfAusHash(h)), h).toBe('ungueltig');
    }
  });

  it('Link mit gültigem Inhalt, aber falschem Aufbau wird wie Import geprüft', async () => {
    const b64 = b64u(JSON.stringify({ schemaVersion: 1, name: 'x', daten: { zielItem: 1, rate: 1 } }));
    expect(await art(() => entwurfAusHash(`plan=r${b64}`))).toBe('ungueltig');
  });

  it('Entpack-Bombe wird gestoppt', async () => {
    const bombe = await new Response(
      new Blob([new Uint8Array(5_000_000)]).stream().pipeThrough(new CompressionStream('deflate-raw')),
    ).arrayBuffer();
    expect(bombe.byteLength).toBeLessThan(20_000);
    expect(await art(() => entwurfAusHash(`plan=z${b64u(bombe)}`))).toBe('zu-gross');
  });

  it('zu langer Link', async () => {
    expect(await art(() => entwurfAusHash('plan=r' + 'A'.repeat(MAX_GROESSE + 1)))).toBe('zu-gross');
  });
});

describe('Stockwerke in Datei und Link', () => {
  const mehr: Plan = {
    ...plan,
    daten: {
      ...plan.daten,
      layout: {
        platzierungen: [
          { id: 'a#0', maschine: 'smelter', x: 0, y: 0, drehung: 0 },
          { id: 'a#1', maschine: 'smelter', x: 0, y: 0, drehung: 0, ebene: 1 },
          { id: 'a#2', maschine: 'smelter', x: 0, y: 0, drehung: 90, ebene: 2 },
        ],
        bandTier: 1, manuell: true, ebenenAnzahl: 4,
      },
    },
  };

  it('Datei-Roundtrip erhält Ebenen', () => {
    const e = liesEntwurfAusText(exportiere(mehr).inhalt);
    expect(e.daten.layout).toEqual(mehr.daten.layout);
  });

  it('Link-Roundtrip erhält Ebenen', async () => {
    const e = await entwurfAusHash(await planZuHash(mehr));
    expect(e.daten.layout).toEqual(mehr.daten.layout);
  });

  it('alter Plan ohne Ebenen bleibt ohne neue Felder', async () => {
    expect(JSON.stringify((liesEntwurfAusText(exportiere(plan).inhalt)).daten.layout)).not.toContain('ebene');
    expect(JSON.stringify((await entwurfAusHash(await planZuHash(plan))).daten.layout)).not.toContain('ebene');
  });
});
