import { describe, expect, it } from 'vitest';
import { SpeicherFehler } from './fehler';
import { MIGRATIONEN, SCHEMA_VERSION, liesPlan, migriere } from './plan';
import { INDEX_VERSION, type KeyValueStore, erstellePlanSpeicher } from './speicher';

/** localStorage-Ersatz im Speicher, optional mit Platzgrenze (Zeichen) oder Sperre. */
class FakeStore implements KeyValueStore {
  daten = new Map<string, string>();
  grenze = Infinity;
  gesperrt = false;
  get length() {
    return this.daten.size;
  }
  key(i: number) {
    return [...this.daten.keys()][i] ?? null;
  }
  getItem(k: string) {
    if (this.gesperrt) throw new Error('SecurityError');
    return this.daten.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.gesperrt) throw new Error('SecurityError');
    const gesamt = [...this.daten].reduce((s, [kk, vv]) => (kk === k ? s : s + kk.length + vv.length), 0);
    if (gesamt + k.length + v.length > this.grenze) {
      const e = new Error('voll');
      e.name = 'QuotaExceededError';
      throw e;
    }
    this.daten.set(k, v);
  }
  removeItem(k: string) {
    this.daten.delete(k);
  }
}

function neu(store = new FakeStore()) {
  let t = 1000;
  let n = 0;
  const sp = erstellePlanSpeicher({ store, jetzt: () => (t += 10), neueId: () => `id${++n}` });
  return { store, sp };
}

const daten = { zielItem: 'computer', rate: 5, rezeptAuswahl: { screw: 'screw-cast' }, einkauf: { 'maschine:assembler': 1 }, takt: { computer: 125 }, gleichmaessig: true, extern: ['plastic'], layout: { platzierungen: [{ id: 'computer#0', maschine: 'manufacturer', x: 4, y: 8, drehung: 0 as const }], bandTier: 2, manuell: true } };

describe('Speichern und Laden', () => {
  it('anlegen und laden', () => {
    const { sp } = neu();
    const p = sp.anlegen('Mein Plan', daten);
    expect(p).toMatchObject({ schemaVersion: 5, id: 'id1', name: 'Mein Plan', daten });
    expect(p.erstellt).toBe(p.geändert);
    expect(sp.laden('id1')).toEqual(p);
  });

  it('speichern ändert Daten und Zeitstempel, nicht den Namen', () => {
    const { sp } = neu();
    const p = sp.anlegen('A', daten);
    const q = sp.speichern(p.id, { zielItem: 'iron-plate', rate: 60, rezeptAuswahl: {}, einkauf: {}, takt: {}, gleichmaessig: false, extern: [], layout: { platzierungen: [], bandTier: 1, manuell: false } });
    expect(q.daten.zielItem).toBe('iron-plate');
    expect(q.name).toBe('A');
    expect(q.geändert).toBeGreaterThan(p.geändert);
    expect(q.erstellt).toBe(p.erstellt);
    expect(sp.laden(p.id)).toEqual(q);
  });

  it('gespeicherte Daten teilen kein Objekt mit dem Aufrufer', () => {
    const { sp } = neu();
    const d = { zielItem: 'a', rate: 1, rezeptAuswahl: { x: 'y' } };
    const p = sp.anlegen('A', d);
    d.rezeptAuswahl.x = 'geändert';
    expect(sp.laden(p.id).daten.rezeptAuswahl.x).toBe('y');
  });

  it('umbenennen', () => {
    const { sp } = neu();
    const p = sp.anlegen('Alt');
    expect(sp.umbenennen(p.id, '  Neu  ').name).toBe('Neu');
    expect(sp.laden(p.id).name).toBe('Neu');
  });

  it('leerer Name wird abgelehnt', () => {
    const { sp } = neu();
    const p = sp.anlegen('A');
    expect(() => sp.umbenennen(p.id, '   ')).toThrow(SpeicherFehler);
    expect(sp.laden(p.id).name).toBe('A');
  });

  it('duplizieren hängt " (Kopie)" an und kopiert die Daten', () => {
    const { sp } = neu();
    const p = sp.anlegen('Eisen', daten);
    const k = sp.duplizieren(p.id);
    expect(k.name).toBe('Eisen (Kopie)');
    expect(k.id).not.toBe(p.id);
    expect(k.daten).toEqual(p.daten);
    expect(sp.liste().plaene).toHaveLength(2);
  });

  it('löschen entfernt nur den einen Plan', () => {
    const { sp } = neu();
    const a = sp.anlegen('A');
    const b = sp.anlegen('B');
    sp.loeschen(a.id);
    expect(sp.liste().plaene.map((p) => p.id)).toEqual([b.id]);
    expect(() => sp.laden(a.id)).toThrow(/existiert nicht/);
  });

  it('Liste ist nach Name sortiert', () => {
    const { sp } = neu();
    sp.anlegen('Zink');
    sp.anlegen('Alpha');
    expect(sp.liste().plaene.map((p) => p.name)).toEqual(['Alpha', 'Zink']);
  });

  it('aktueller Plan wird gemerkt und beim Löschen zurückgesetzt', () => {
    const { sp } = neu();
    const a = sp.anlegen('A');
    expect(sp.aktuelleId()).toBeNull();
    sp.setzeAktuell(a.id);
    expect(sp.aktuelleId()).toBe(a.id);
    sp.loeschen(a.id);
    expect(sp.aktuelleId()).toBeNull();
  });

  it('Namen werden nur als Text geführt, Steuerzeichen fliegen raus', () => {
    const { sp } = neu();
    const p = sp.anlegen('<img src=x onerror=alert(1)>\u0000\n');
    expect(p.name).toBe('<img src=x onerror=alert(1)>');
  });
});

describe('Import mit Namenskonflikt', () => {
  it('bekommt immer eine neue ID und bei gleichem Namen einen Zähler', () => {
    const { sp } = neu();
    const a = sp.anlegen('Plan', daten);
    const i1 = sp.importieren({ name: 'Plan', daten });
    const i2 = sp.importieren({ name: 'Plan', daten });
    expect(i1.id).not.toBe(a.id);
    expect([i1.name, i2.name]).toEqual(['Plan (2)', 'Plan (3)']);
  });
});

describe('Kaputte und unbekannte Daten', () => {
  it('kaputtes JSON wird übersprungen, Rohdaten bleiben', () => {
    const { sp, store } = neu();
    sp.anlegen('Gut');
    store.setItem('satplaner:plan:kaputt', '{nicht json');
    const l = sp.liste();
    expect(l.plaene.map((p) => p.name)).toEqual(['Gut']);
    expect(l.probleme).toHaveLength(1);
    expect(l.probleme[0].schluessel).toBe('satplaner:plan:kaputt');
    expect(store.getItem('satplaner:plan:kaputt')).toBe('{nicht json');
  });

  it('neuere schemaVersion wird übersprungen und nicht verändert', () => {
    const { sp, store } = neu();
    const roh = JSON.stringify({ schemaVersion: 99, id: 'zukunft', name: 'X', daten: {} });
    store.setItem('satplaner:plan:zukunft', roh);
    const l = sp.liste();
    expect(l.plaene).toEqual([]);
    expect(l.probleme[0].grund).toMatch(/neueren Version/);
    expect(store.getItem('satplaner:plan:zukunft')).toBe(roh);
  });

  it('falsche Feldtypen werden abgelehnt', () => {
    const { sp, store } = neu();
    const p = sp.anlegen('A', daten);
    for (const kaputt of [
      { ...p, daten: { ...p.daten, rate: 'viel' } },
      { ...p, daten: { ...p.daten, rate: -1 } },
      { ...p, daten: { ...p.daten, zielItem: 5 } },
      { ...p, daten: { ...p.daten, rezeptAuswahl: { a: 5 } } },
      { ...p, daten: null },
      { ...p, name: 42 },
      { ...p, id: '../böse' },
      { ...p, erstellt: 'gestern' },
    ]) {
      store.setItem('satplaner:plan:id1', JSON.stringify(kaputt));
      expect(() => sp.laden('id1')).toThrow(SpeicherFehler);
    }
  });

  it('Plan unter falschem Schlüssel wird abgelehnt', () => {
    const { sp, store } = neu();
    const p = sp.anlegen('A');
    store.setItem('satplaner:plan:anders', JSON.stringify(p));
    expect(() => sp.laden('anders')).toThrow(/passt nicht/);
  });

  it('defekter Index wird gesichert und die Pläne bleiben auffindbar', () => {
    const { sp, store } = neu();
    const a = sp.anlegen('A');
    store.setItem('satplaner:index', '{kaputt');
    expect(sp.aktuelleId()).toBeNull();
    expect(store.getItem('satplaner:index.defekt')).toBe('{kaputt');
    expect(sp.liste().plaene.map((p) => p.id)).toEqual([a.id]);
  });

  it('der Index führt seine eigene Version, unabhängig von der Planversion', () => {
    const { sp, store } = neu();
    const a = sp.anlegen('A');
    sp.setzeAktuell(a.id);
    expect(JSON.parse(store.getItem('satplaner:index')!)).toEqual({ schemaVersion: INDEX_VERSION, aktuell: a.id });
    // ein Index mit fremder Version wird gesichert, nicht gelesen
    store.setItem('satplaner:index', JSON.stringify({ schemaVersion: INDEX_VERSION + 1, aktuell: a.id }));
    expect(sp.aktuelleId()).toBeNull();
    expect(store.getItem('satplaner:index.defekt')).toContain(`"schemaVersion":${INDEX_VERSION + 1}`);
  });

  it('unbekannte Zusatzfelder werden nicht übernommen', () => {
    const p = liesPlan({
      schemaVersion: 1, id: 'a', name: 'N', erstellt: 1, geändert: 2,
      daten: { zielItem: 'x', rate: 1, rezeptAuswahl: {}, boese: 1 }, zusatz: 'x',
    });
    expect(Object.keys(p).sort()).toEqual(['daten', 'erstellt', 'geändert', 'id', 'name', 'schemaVersion']);
    expect(Object.keys(p.daten).sort()).toEqual(['einkauf', 'extern', 'gleichmaessig', 'layout', 'rate', 'rezeptAuswahl', 'takt', 'zielItem']);
  });

  it('__proto__ in der Rezeptauswahl wird verworfen', () => {
    const roh = JSON.parse(
      '{"schemaVersion":1,"id":"a","name":"N","erstellt":1,"geändert":2,' +
        '"daten":{"zielItem":"x","rate":1,"rezeptAuswahl":{"__proto__":"y","ok":"z"}}}',
    );
    const p = liesPlan(roh);
    expect(p.daten.rezeptAuswahl).toEqual({ ok: 'z' });
    expect(({} as Record<string, unknown>).y).toBeUndefined();
  });
});

describe('Speicher nicht verfügbar oder voll', () => {
  it('voller Speicher gibt eine klare Meldung und lässt Altes unberührt', () => {
    const { sp, store } = neu();
    const p = sp.anlegen('A', daten);
    store.grenze = JSON.stringify(p).length + 100;
    try {
      sp.speichern(p.id, { ...daten, rezeptAuswahl: Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`i${i}`, `r${i}`])) });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(SpeicherFehler);
      expect((e as SpeicherFehler).art).toBe('voll');
      expect((e as SpeicherFehler).message).toMatch(/voll/);
    }
    expect(sp.laden(p.id)).toEqual(p);
  });

  it('gesperrter Speicher gibt "nicht-verfuegbar"', () => {
    const { sp, store } = neu();
    sp.anlegen('Vorhanden');
    store.gesperrt = true;
    for (const f of [() => sp.liste(), () => sp.anlegen('A'), () => sp.laden('id1')]) {
      try {
        f();
        expect.unreachable();
      } catch (e) {
        expect((e as SpeicherFehler).art).toBe('nicht-verfuegbar');
      }
    }
  });

  it('browserSpeicher() meldet fehlendes localStorage klar', async () => {
    const { browserSpeicher } = await import('./speicher');
    // In der Node-Testumgebung gibt es kein localStorage
    expect(() => browserSpeicher()).toThrow(/nicht verfügbar/);
  });
});

describe('Migration', () => {
  it('die aktuelle Version braucht keine Umwandlung', () => {
    const doc = { schemaVersion: SCHEMA_VERSION, name: 'x' };
    expect(migriere(doc)).toEqual(doc);
    expect(Object.keys(MIGRATIONEN).map(Number)).toEqual([1, 2, 3, 4]);
  });

  it('Migration 3 auf 4: leere Liste extern bezogener Items, Rest bleibt, Original bleibt', () => {
    const v3 = {
      schemaVersion: 3, id: 'a', name: 'N', erstellt: 1, geändert: 2,
      daten: { zielItem: 'computer', rate: 5, rezeptAuswahl: {}, einkauf: {}, takt: { computer: 150 }, gleichmaessig: true },
    };
    const kopie = JSON.stringify(v3);
    expect(liesPlan(v3)).toEqual({ ...v3, schemaVersion: 5, daten: { ...v3.daten, extern: [], layout: { platzierungen: [], bandTier: 1, manuell: false } } });
    expect(JSON.stringify(v3)).toBe(kopie);
  });

  it('Migration 4 auf 5: leeres Layout, Rest bleibt, Original bleibt', () => {
    const v4 = {
      schemaVersion: 4, id: 'a', name: 'N', erstellt: 1, geändert: 2,
      daten: { zielItem: 'computer', rate: 5, rezeptAuswahl: {}, einkauf: {}, takt: {}, gleichmaessig: false, extern: ['plastic'] },
    };
    const kopie = JSON.stringify(v4);
    expect(liesPlan(v4)).toEqual({ ...v4, schemaVersion: 5, daten: { ...v4.daten, layout: { platzierungen: [], bandTier: 1, manuell: false } } });
    expect(JSON.stringify(v4)).toBe(kopie);
  });

  it('Layout: nur ganze Koordinaten, Drehung 0/90, eindeutige IDs, Band-Tier 1 bis 6', () => {
    const mit = (layout: unknown) => ({
      schemaVersion: 5, id: 'a', name: 'N', erstellt: 1, geändert: 2,
      daten: { zielItem: 'x', rate: 1, rezeptAuswahl: {}, layout },
    });
    const gut = { id: 'm#0', maschine: 'smelter', x: -4, y: 12, drehung: 90 };
    expect(liesPlan(mit({ platzierungen: [gut], bandTier: 6, manuell: true })).daten.layout)
      .toEqual({ platzierungen: [gut], bandTier: 6, manuell: true });
    expect(liesPlan(mit(undefined)).daten.layout).toEqual({ platzierungen: [], bandTier: 1, manuell: false });
    const kaputt: unknown[] = [
      [], 'x', { platzierungen: 'x' }, { platzierungen: [5] },
      { platzierungen: [{ ...gut, x: 1.5 }] }, { platzierungen: [{ ...gut, y: 'a' }] }, { platzierungen: [{ ...gut, x: 1e9 }] },
      { platzierungen: [{ ...gut, drehung: 45 }] }, { platzierungen: [{ ...gut, id: '' }] }, { platzierungen: [{ ...gut, maschine: 3 }] },
      { platzierungen: [gut, gut] }, { platzierungen: [], bandTier: 0 }, { platzierungen: [], bandTier: 7 },
      { platzierungen: [], bandTier: 1.5 }, { platzierungen: [], manuell: 'ja' },
    ];
    for (const k of kaputt) expect(() => liesPlan(mit(k)), JSON.stringify(k)).toThrow(SpeicherFehler);
    const zuViele = Array.from({ length: 2001 }, (_, i) => ({ ...gut, id: `m#${i}` }));
    expect(() => liesPlan(mit({ platzierungen: zuViele }))).toThrow(/zu viele/);
    // fremde Felder fallen weg
    expect(liesPlan(mit({ platzierungen: [{ ...gut, boese: 1 }], extra: 1 })).daten.layout).toEqual({ platzierungen: [gut], bandTier: 1, manuell: false });
  });

  it('extern: nur Textliste, ohne Doppelte, begrenzt', () => {
    const mit = (extern: unknown) => ({
      schemaVersion: 5, id: 'a', name: 'N', erstellt: 1, geändert: 2,
      daten: { zielItem: 'x', rate: 1, rezeptAuswahl: {}, extern },
    });
    expect(liesPlan(mit(['a', 'b', 'a'])).daten.extern).toEqual(['a', 'b']);
    expect(liesPlan(mit(undefined)).daten.extern).toEqual([]);
    for (const kaputt of ['a', { a: 1 }, [1], [''], [null], ['x'.repeat(101)]]) {
      expect(() => liesPlan(mit(kaputt)), JSON.stringify(kaputt)).toThrow(SpeicherFehler);
    }
    expect(() => liesPlan(mit(Array.from({ length: 501 }, (_, i) => `i${i}`)))).toThrow(/zu lang/);
  });

  it('Migration 2 auf 3: Takt leer (alles 100 %), Einkaufsstand bleibt, Original bleibt', () => {
    const v2 = {
      schemaVersion: 2, id: 'a', name: 'N', erstellt: 1, geändert: 2,
      daten: { zielItem: 'computer', rate: 5, rezeptAuswahl: {}, einkauf: { 'maschine:assembler': 2 } },
    };
    const kopie = JSON.stringify(v2);
    expect(liesPlan(v2)).toEqual({
      ...v2, schemaVersion: 5,
      daten: { ...v2.daten, takt: {}, gleichmaessig: false, extern: [], layout: { platzierungen: [], bandTier: 1, manuell: false } },
    });
    expect(JSON.stringify(v2)).toBe(kopie);
    expect(migriere(v2).schemaVersion).toBe(5);
  });

  it('Migration 1 auf 2 (und weiter bis zur aktuellen Version): leerer Einkaufsstand und Takt, Rest unverändert, Original bleibt', () => {
    const v1 = {
      schemaVersion: 1, id: 'alt', name: 'Alter Plan', erstellt: 1, geändert: 2,
      daten: { zielItem: 'computer', rate: 5, rezeptAuswahl: { screw: 'screw-cast' } },
    };
    const kopie = JSON.stringify(v1);
    const p = liesPlan(v1);
    expect(p).toEqual({
      ...v1, schemaVersion: 5,
      daten: { zielItem: 'computer', rate: 5, rezeptAuswahl: { screw: 'screw-cast' }, einkauf: {}, takt: {}, gleichmaessig: false, extern: [], layout: { platzierungen: [], bandTier: 1, manuell: false } },
    });
    expect(JSON.stringify(v1)).toBe(kopie);
  });

  it('ein bereits gespeicherter Plan der Version 1 lädt weiter und wird beim Speichern zu Version 5', () => {
    const { sp, store } = neu();
    store.setItem('satplaner:plan:alt', JSON.stringify({
      schemaVersion: 1, id: 'alt', name: 'Alt', erstellt: 1, geändert: 2,
      daten: { zielItem: 'iron-plate', rate: 60, rezeptAuswahl: {} },
    }));
    expect(sp.liste().plaene.map((p) => p.name)).toEqual(['Alt']);
    expect(sp.laden('alt').schemaVersion).toBe(5);
    sp.speichern('alt', { ...sp.laden('alt').daten, einkauf: { 'maschine:smelter': 3 } });
    const roh = JSON.parse(store.getItem('satplaner:plan:alt')!);
    expect(roh.schemaVersion).toBe(5);
    expect(roh.daten.einkauf).toEqual({ 'maschine:smelter': 3 });
  });

  it('Einkaufsstand: nur ganze Zahlen von 0 bis 1 000 000, bekannte Struktur', () => {
    const mit = (einkauf: unknown) => ({
      schemaVersion: 5, id: 'a', name: 'N', erstellt: 1, geändert: 2,
      daten: { zielItem: 'x', rate: 1, rezeptAuswahl: {}, einkauf },
    });
    expect(liesPlan(mit({ 'maschine:a': 3 })).daten.einkauf).toEqual({ 'maschine:a': 3 });
    expect(liesPlan(mit(undefined)).daten.einkauf).toEqual({});
    for (const kaputt of [[], 'x', { a: -1 }, { a: 1.5 }, { a: '3' }, { a: null }, { a: 1e7 }, { a: NaN }, { '': 1 }]) {
      expect(() => liesPlan(mit(kaputt)), JSON.stringify(kaputt)).toThrow(SpeicherFehler);
    }
    const zuViele = Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`e${i}`, 1]));
    expect(() => liesPlan(mit(zuViele))).toThrow(/zu groß/);
    const proto = JSON.parse('{"__proto__":5,"ok":1}');
    expect(liesPlan(mit(proto)).daten.einkauf).toEqual({ ok: 1 });
  });

  it('Fake-Version 0 wird Schritt für Schritt auf die aktuelle Version gehoben', () => {
    // Version 0 hatte "titel" statt "name" und "menge" statt "rate"
    const migrationen = {
      0: (d: Record<string, unknown>) => ({ ...d, name: d.titel, daten: { ...(d.daten as object), rate: (d.daten as { menge: number }).menge } }),
    };
    const alt = { schemaVersion: 0, titel: 'Alt', daten: { zielItem: 'a', menge: 7 } };
    const neu = migriere(alt, { aktuell: 1, migrationen });
    expect(neu).toMatchObject({ schemaVersion: 1, name: 'Alt', daten: { rate: 7 } });
    expect(alt.schemaVersion).toBe(0); // Original unverändert
  });

  it('mehrere Schritte nacheinander', () => {
    const reihe: string[] = [];
    const migrationen = {
      0: (d: Record<string, unknown>) => (reihe.push('0>1'), d),
      1: (d: Record<string, unknown>) => (reihe.push('1>2'), d),
    };
    expect(migriere({ schemaVersion: 0 }, { aktuell: 2, migrationen }).schemaVersion).toBe(2);
    expect(reihe).toEqual(['0>1', '1>2']);
  });

  it('fehlende Migration, neuere und fehlende Version', () => {
    expect(() => migriere({ schemaVersion: 0 })).toThrow(/keine Umwandlung/);
    expect(() => migriere({ schemaVersion: SCHEMA_VERSION + 1 })).toThrow(/neueren Version/);
    expect(() => migriere({})).toThrow(/Versionsnummer/);
    expect(() => migriere({ schemaVersion: 1.5 })).toThrow(SpeicherFehler);
    expect(() => migriere(null)).toThrow(SpeicherFehler);
    expect(() => migriere([])).toThrow(SpeicherFehler);
  });
});

describe('Stockwerke im Speicherformat', () => {
  const mit = (layout: unknown, schemaVersion = 5) => ({
    schemaVersion, id: 'a', name: 'N', erstellt: 1, geändert: 2,
    daten: { zielItem: 'x', rate: 1, rezeptAuswahl: {}, layout },
  });
  const basis = { id: 'm#0', maschine: 'smelter', x: 0, y: 0, drehung: 0 as const };
  const art = (f: () => unknown) => {
    try {
      f();
    } catch (e) {
      return e instanceof SpeicherFehler ? e.art : 'anderer Fehler';
    }
    return 'kein Fehler';
  };

  it('alter Plan ohne ebene lädt unverändert, Roundtrip erzeugt keine neuen Felder', () => {
    for (const v of [1, 2, 3, 4, 5]) {
      const alt = v === 5 ? mit({ platzierungen: [basis], bandTier: 2, manuell: true }, 5) : mit(undefined, v);
      const p = liesPlan(alt);
      const roh = JSON.stringify(liesPlan(JSON.parse(JSON.stringify(p))));
      expect(roh, `v${v}`).toBe(JSON.stringify(p));
      expect(roh).not.toContain('ebene');
      for (const q of p.daten.layout!.platzierungen) expect(q.ebene ?? 0).toBe(0);
    }
  });

  it('ebene 0 und ebenenAnzahl 1 werden nicht gespeichert', () => {
    const l = liesPlan(mit({ platzierungen: [{ ...basis, ebene: 0 }], bandTier: 1, manuell: false, ebenenAnzahl: 1 })).daten.layout!;
    expect(l).toEqual({ platzierungen: [basis], bandTier: 1, manuell: false });
    expect(JSON.stringify(l)).not.toContain('ebene');
  });

  it('Ebenen 0/1/2 und ebenenAnzahl bleiben erhalten', () => {
    const layout = {
      platzierungen: [basis, { ...basis, id: 'm#1', ebene: 1 }, { ...basis, id: 'm#2', ebene: 2 }],
      bandTier: 1, manuell: true, ebenenAnzahl: 5,
    };
    const p = liesPlan(mit(layout));
    expect(p.daten.layout).toEqual(layout);
    expect(liesPlan(JSON.parse(JSON.stringify(p))).daten.layout).toEqual(layout);
    const { sp } = neu();
    const q = sp.anlegen('S', { ...daten, layout });
    expect(sp.laden(q.id)?.daten.layout).toEqual(layout);
  });

  it('ungültige ebene und ebenenAnzahl sind Fehler', () => {
    for (const e of [-1, 1.5, '1', 99, 16, null, NaN]) {
      expect(art(() => liesPlan(mit({ platzierungen: [{ ...basis, ebene: e }] }))), `ebene ${String(e)}`).toBe('ungueltig');
    }
    for (const n of [0, 17, '2', 1.5, null]) {
      expect(art(() => liesPlan(mit({ platzierungen: [basis], ebenenAnzahl: n }))), `anzahl ${String(n)}`).toBe('ungueltig');
    }
    expect(art(() => liesPlan(mit({ platzierungen: [{ ...basis, ebene: 15 }], ebenenAnzahl: 16 })))).toBe('kein Fehler');
  });

  it('zu kleine ebenenAnzahl wird angehoben', () => {
    const l = liesPlan(mit({ platzierungen: [{ ...basis, ebene: 3 }], ebenenAnzahl: 2 })).daten.layout!;
    expect(l.ebenenAnzahl).toBe(4);
    const l1 = liesPlan(mit({ platzierungen: [{ ...basis, ebene: 1 }], ebenenAnzahl: 1 })).daten.layout!;
    expect(l1.ebenenAnzahl).toBe(2);
  });

  it('unbekannte Felder werden weiter verworfen', () => {
    const l = liesPlan(mit({ platzierungen: [{ ...basis, ebene: 1, boese: 1 }], ebenenAnzahl: 2, extra: 1 })).daten.layout!;
    expect(l.platzierungen[0]).toEqual({ ...basis, ebene: 1 });
    expect(l).not.toHaveProperty('extra');
  });

  it('Limit der Platzierungen gilt gesamt, auch mit Ebenen', () => {
    const viele = Array.from({ length: 2001 }, (_, i) => ({ ...basis, id: `m#${i}`, ebene: i % 3 }));
    expect(art(() => liesPlan(mit({ platzierungen: viele })))).toBe('ungueltig');
  });
});
