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

  it('Suche filtert die Itemliste', () => {
    const w = starte();
    const suche = w.querySelector<HTMLInputElement>('#suche')!;
    suche.value = 'screw';
    suche.dispatchEvent(new Event('input'));
    const namen = [...w.querySelectorAll('#zielitem option')].map((o) => o.textContent);
    expect(namen.length).toBeGreaterThan(0);
    expect(namen.every((n) => n!.toLowerCase().includes('screw'))).toBe(true);
  });

  it('Alternativrezept lässt sich per Schalter wählen und zurücknehmen', () => {
    const w = starte();
    const liste = w.querySelector<HTMLSelectElement>('#zielitem')!;
    const suche = w.querySelector<HTMLInputElement>('#suche')!;
    suche.value = 'Screw';
    suche.dispatchEvent(new Event('input'));
    liste.value = 'screw';
    liste.dispatchEvent(new Event('change'));
    const gruppe = () => [...w.querySelectorAll('fieldset')].find((f) => f.querySelector('legend')!.textContent === 'Screws')!;
    const cast = () => [...gruppe().querySelectorAll('label')].find((l) => l.textContent!.includes('Cast Screw'))!;
    const box = () => cast().querySelector('input')!;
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
    const liste = w.querySelector<HTMLSelectElement>('#zielitem')!;
    const suche = w.querySelector<HTMLInputElement>('#suche')!;
    suche.value = 'Plastic';
    suche.dispatchEvent(new Event('input'));
    liste.value = 'plastic';
    liste.dispatchEvent(new Event('change'));
    const waehle = (item: string, rezeptName: string) => {
      const f = [...w.querySelectorAll('fieldset')].find((x) => x.querySelector('legend')!.textContent === item)!;
      const l = [...f.querySelectorAll('label')].find((x) => x.textContent!.includes(rezeptName))!;
      return l.querySelector('input')!;
    };
    const plastik = waehle('Plastic', 'Recycled Plastic');
    plastik.checked = true;
    plastik.dispatchEvent(new Event('change'));
    expect(waehle('Rubber', 'Recycled Rubber').disabled).toBe(true);
    expect(w.textContent).toContain('nicht wählbar');
  });
});
