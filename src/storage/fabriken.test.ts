import { describe, expect, it } from 'vitest';
import { SpeicherFehler } from './fehler';
import { FABRIKEN_VERSION, erstelleFabrikAuswahl } from './fabriken';
import type { KeyValueStore } from './speicher';

class Fake implements KeyValueStore {
  daten = new Map<string, string>();
  voll = false;
  gesperrt = false;
  get length() {
    return this.daten.size;
  }
  key(i: number) {
    return [...this.daten.keys()][i] ?? null;
  }
  getItem(k: string) {
    if (this.gesperrt) throw new Error('gesperrt');
    return this.daten.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.voll) {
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

describe('Auswahl der aktiven Fabriken', () => {
  it('leer am Anfang, speichern und lesen', () => {
    const s = new Fake();
    const a = erstelleFabrikAuswahl(s);
    expect(a.aktive()).toEqual([]);
    a.setzeAktive(['id1', 'id2']);
    expect(a.aktive()).toEqual(['id1', 'id2']);
    expect(JSON.parse(s.getItem('satplaner:fabriken')!)).toEqual({ schemaVersion: FABRIKEN_VERSION, aktiv: ['id1', 'id2'] });
  });

  it('liegt unter eigenem Schlüssel, nicht im Plan-Index', () => {
    const s = new Fake();
    erstelleFabrikAuswahl(s).setzeAktive(['id1']);
    expect([...s.daten.keys()]).toEqual(['satplaner:fabriken']);
  });

  it('Doppelte und ungültige IDs fallen weg', () => {
    const a = erstelleFabrikAuswahl(new Fake());
    a.setzeAktive(['a', 'a', '../x', '', 'b c', 'ok_1']);
    expect(a.aktive()).toEqual(['a', 'ok_1']);
  });

  it('kaputte Daten: leere Auswahl, Kopie gesichert, Original bleibt', () => {
    const s = new Fake();
    s.setItem('satplaner:fabriken', '{kaputt');
    const a = erstelleFabrikAuswahl(s);
    expect(a.aktive()).toEqual([]);
    expect(s.getItem('satplaner:fabriken.defekt')).toBe('{kaputt');
    expect(s.getItem('satplaner:fabriken')).toBe('{kaputt');
  });

  it('andere Version oder falscher Aufbau: ignoriert und gesichert', () => {
    for (const roh of [
      JSON.stringify({ schemaVersion: FABRIKEN_VERSION + 1, aktiv: ['a'] }),
      JSON.stringify({ schemaVersion: FABRIKEN_VERSION, aktiv: 'a' }),
      JSON.stringify([]),
      'null',
    ]) {
      const s = new Fake();
      s.setItem('satplaner:fabriken', roh);
      expect(erstelleFabrikAuswahl(s).aktive(), roh).toEqual([]);
      expect(s.getItem('satplaner:fabriken.defekt')).toBe(roh);
    }
  });

  it('die erste Sicherung wird nicht überschrieben', () => {
    const s = new Fake();
    s.setItem('satplaner:fabriken', 'erste');
    erstelleFabrikAuswahl(s).aktive();
    s.setItem('satplaner:fabriken', 'zweite');
    erstelleFabrikAuswahl(s).aktive();
    expect(s.getItem('satplaner:fabriken.defekt')).toBe('erste');
  });

  it('ungültige Einträge in der Liste werden beim Lesen gefiltert', () => {
    const s = new Fake();
    s.setItem('satplaner:fabriken', JSON.stringify({ schemaVersion: 1, aktiv: ['gut', 5, null, '../böse', 'gut'] }));
    expect(erstelleFabrikAuswahl(s).aktive()).toEqual(['gut']);
  });

  it('Speicher voll oder gesperrt: klare Fehler', () => {
    const s = new Fake();
    const a = erstelleFabrikAuswahl(s);
    s.voll = true;
    expect(() => a.setzeAktive(['a'])).toThrow(/voll/);
    s.gesperrt = true;
    try {
      a.aktive();
      expect.unreachable();
    } catch (e) {
      expect((e as SpeicherFehler).art).toBe('nicht-verfuegbar');
    }
  });
});
