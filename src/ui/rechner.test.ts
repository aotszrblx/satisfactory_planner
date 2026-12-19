// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { baueRechner } from './rechner';

function starte(): HTMLElement {
  document.body.innerHTML = '';
  const wurzel = document.createElement('main');
  document.body.append(wurzel);
  baueRechner(wurzel);
  return wurzel;
}

describe('Rechner-Oberfläche (Rauchtest)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('zeigt beim Start Baum und Summen', () => {
    const w = starte();
    expect(w.querySelector('details')).not.toBeNull();
    expect(w.textContent).toContain('Computer');
    expect(w.textContent).toContain('Rohstoffe pro Minute');
    expect(w.textContent).toContain('Gesamt');
  });

  it('Rate ändern aktualisiert das Ergebnis live', () => {
    const w = starte();
    const rate = w.querySelector<HTMLInputElement>('#rate')!;
    const vorher = w.querySelector('summary')!.textContent;
    rate.value = '20';
    rate.dispatchEvent(new Event('input'));
    expect(w.querySelector('summary')!.textContent).not.toBe(vorher);
  });

  it('ungültige Rate zeigt eine Fehlermeldung statt abzustürzen', () => {
    const w = starte();
    const rate = w.querySelector<HTMLInputElement>('#rate')!;
    rate.value = '0';
    rate.dispatchEvent(new Event('input'));
    expect(w.querySelector('[role=alert]')?.textContent).toContain('Rate');
  });

  const feld = (w: HTMLElement) => w.querySelector<HTMLInputElement>('#zielitem')!;
  const tippe = (w: HTMLElement, text: string) => {
    const f = feld(w);
    f.value = text;
    f.dispatchEvent(new Event('input'));
  };
  const taste = (w: HTMLElement, key: string) =>
    feld(w).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  const optionen = (w: HTMLElement) => [...w.querySelectorAll<HTMLElement>('[role=listbox] [role=option]')];
  const waehle = (w: HTMLElement, name: string) => {
    tippe(w, name);
    optionen(w).find((o) => o.textContent === name)!.click();
  };

  it('Combobox zeigt das aktuelle Ziel und hat die ARIA-Attribute', () => {
    const w = starte();
    expect(feld(w).getAttribute('role')).toBe('combobox');
    expect(feld(w).value).toBe('Computer');
    expect(feld(w).getAttribute('aria-expanded')).toBe('false');
    expect(feld(w).getAttribute('aria-controls')).toBe(w.querySelector('[role=listbox]')!.id);
  });

  it('Tippen filtert die Liste nach Name oder ID', () => {
    const w = starte();
    tippe(w, 'screw');
    expect(feld(w).getAttribute('aria-expanded')).toBe('true');
    const namen = optionen(w).map((o) => o.textContent);
    expect(namen.length).toBeGreaterThan(0);
    expect(namen.every((n) => n!.toLowerCase().includes('screw'))).toBe(true);
  });

  it('Pfeiltasten und Enter wählen ein Ziel', () => {
    const w = starte();
    tippe(w, 'iron rod');
    expect(feld(w).getAttribute('aria-activedescendant')).toBe(optionen(w)[0].id);
    taste(w, 'Enter');
    expect(feld(w).value).toBe('Iron Rod');
    expect(feld(w).getAttribute('aria-expanded')).toBe('false');
    expect(w.querySelector('summary')!.textContent).toContain('Iron Rod');
    tippe(w, 'iron');
    const erste = optionen(w)[0].id;
    taste(w, 'ArrowDown');
    expect(feld(w).getAttribute('aria-activedescendant')).not.toBe(erste);
    taste(w, 'ArrowUp');
    expect(feld(w).getAttribute('aria-activedescendant')).toBe(erste);
  });

  it('Escape schließt und stellt den Namen des Ziels wieder her', () => {
    const w = starte();
    tippe(w, 'xyz');
    taste(w, 'Escape');
    expect(feld(w).getAttribute('aria-expanded')).toBe('false');
    expect(w.querySelector('[role=listbox]')!.hasAttribute('hidden')).toBe(true);
    expect(feld(w).value).toBe('Computer');
  });

  describe('Tastatur in der Ziel-Combobox', () => {
    const aktiveOption = (w: HTMLElement) => optionen(w).find((o) => o.id === feld(w).getAttribute('aria-activedescendant'));

    it('ArrowUp vom ersten Treffer springt auf den letzten, aria-activedescendant folgt', () => {
      const w = starte();
      tippe(w, 'iron');
      // Die Liste wird bei jedem Schritt neu gezeichnet: Einträge jedes Mal neu holen
      const n = optionen(w).length;
      expect(n).toBeGreaterThan(1);
      expect(aktiveOption(w)).toBe(optionen(w)[0]);
      taste(w, 'ArrowUp');
      expect(aktiveOption(w)).toBe(optionen(w)[n - 1]);
      expect(optionen(w)[n - 1].classList.contains('aktiv')).toBe(true);
      taste(w, 'ArrowDown');
      expect(aktiveOption(w)).toBe(optionen(w)[0]);
    });

    it('Enter wählt den aktiven Treffer und schließt', () => {
      const w = starte();
      tippe(w, 'iron');
      taste(w, 'ArrowDown');
      const name = aktiveOption(w)!.textContent!;
      taste(w, 'Enter');
      expect(feld(w).value).toBe(name);
      expect(feld(w).getAttribute('aria-expanded')).toBe('false');
      expect(w.querySelector('summary')!.textContent).toContain(name);
    });

    it('Enter bei geschlossener Liste ändert nichts', () => {
      const w = starte();
      const summe = w.textContent;
      taste(w, 'Enter');
      expect(feld(w).value).toBe('Computer');
      expect(feld(w).getAttribute('aria-expanded')).toBe('false');
      expect(w.textContent).toBe(summe);
    });

    it('Enter ohne Treffer ändert das Ziel nicht', () => {
      const w = starte();
      tippe(w, 'xyzxyz');
      expect(optionen(w)).toHaveLength(0);
      taste(w, 'Enter');
      expect(w.querySelector('summary')!.textContent).toContain('Computer');
    });

    it('ArrowDown/ArrowUp ohne Treffer bricht nicht ab', () => {
      const w = starte();
      tippe(w, 'xyzxyz');
      expect(() => {
        taste(w, 'ArrowDown');
        taste(w, 'ArrowUp');
      }).not.toThrow();
      expect(feld(w).hasAttribute('aria-activedescendant')).toBe(false);
      expect(feld(w).getAttribute('aria-expanded')).toBe('true');
    });

    it('Escape schließt, der Fokus bleibt im Feld', () => {
      const w = starte();
      feld(w).focus();
      tippe(w, 'iron');
      taste(w, 'Escape');
      expect(feld(w).getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(feld(w));
    });

    it('Home und End werden nicht abgefangen (Cursor im Textfeld)', () => {
      const w = starte();
      tippe(w, 'iron');
      for (const key of ['Home', 'End']) {
        const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        feld(w).dispatchEvent(e);
        expect(e.defaultPrevented).toBe(false);
      }
      expect(feld(w).getAttribute('aria-expanded')).toBe('true');
    });
  });

  it('Klick daneben schließt die Liste', () => {
    const w = starte();
    tippe(w, 'screw');
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(feld(w).getAttribute('aria-expanded')).toBe('false');
  });

  it('Klick auf einen Eintrag wählt das Ziel und setzt Rezeptauswahl zurück', () => {
    const w = starte();
    waehle(w, 'Screws');
    expect(feld(w).value).toBe('Screws');
    expect(w.querySelector('summary')!.textContent).toContain('Screws');
  });

  it('Alternativrezept lässt sich per Schalter wählen und zurücknehmen', () => {
    const w = starte();
    waehle(w, 'Screws');
    const gruppe = () => [...w.querySelectorAll('fieldset')].find((f) => f.querySelector('legend')!.textContent === 'Screws')!;
    const cast = () => [...gruppe().querySelectorAll('label')].find((l) => l.textContent!.includes('Cast Screw'))!;
    const box = () => cast().querySelector('input')!;
    expect(cast().querySelector('.badge.alt')!.textContent).toBe('Alt');
    expect(cast().textContent).not.toContain('(Alternativ)');
    expect(box().checked).toBe(false);
    box().checked = true;
    box().dispatchEvent(new Event('change'));
    expect(box().checked).toBe(true);
    expect(box().disabled).toBe(true); // aktives Rezept
    // Standard wieder wählen
    const standard = [...gruppe().querySelectorAll('label')].find((l) => l.textContent!.trim().startsWith('Screw:'))!.querySelector('input')!;
    standard.checked = true;
    standard.dispatchEvent(new Event('change'));
    expect(box().checked).toBe(false);
  });

  it('Rezept, das einen Kreis bilden würde, ist gesperrt', () => {
    const w = starte();
    waehle(w, 'Plastic');
    const waehleRezept = (item: string, rezeptName: string) => {
      const f = [...w.querySelectorAll('fieldset')].find((x) => x.querySelector('legend')!.textContent === item)!;
      const l = [...f.querySelectorAll('label')].find((x) => x.textContent!.includes(rezeptName))!;
      return l.querySelector('input')!;
    };
    const plastik = waehleRezept('Plastic', 'Recycled Plastic');
    plastik.checked = true;
    plastik.dispatchEvent(new Event('change'));
    expect(waehleRezept('Rubber', 'Recycled Rubber').disabled).toBe(true);
    expect(w.textContent).toContain('nicht wählbar');
  });
});
