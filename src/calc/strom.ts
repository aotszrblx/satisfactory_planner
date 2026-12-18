// Stromformel nach den Spielregeln (Übertaktung, Satisfactory 1.2):
//   Verbrauch = Grundverbrauch × (Takt / 100)^1,321928
// Der Exponent steht so im Spiel (Wiki: "Clock speed", Abschnitt Power usage).
// Eine Maschine bei 50 % Takt braucht also 0,5^1,321928 ≈ 40 % des Grundverbrauchs,
// nicht 50 %: Unterlasten spart relativ mehr Strom.
//
// Verteilung bei einer gebrochenen Maschinenanzahl n: floor(n) Maschinen laufen mit
// 100 %, die letzte mit dem Rest als Takt (n = 2,5 -> zwei mit 100 %, eine mit 50 %).
// Mit eigenem Takt je Item (Übertaktung) siehe takt.ts, das nutzt dieselbe Formel.

export const TAKT_EXPONENT = 1.321928;

const EPS = 1e-9;

/** Rundet Rechenrauschen weg: 2,9999999999 gilt als 3. */
export function glatt(n: number): number {
  const r = Math.round(n);
  return Math.abs(n - r) < EPS ? r : n;
}

export function aufgerundet(n: number): number {
  return Math.ceil(glatt(n));
}

/** Takt der letzten Maschine in Prozent (100, wenn die Anzahl ganz ist). */
export function taktLetzte(n: number): number {
  const g = glatt(n);
  const rest = g - Math.floor(g);
  return rest === 0 ? 100 : rest * 100;
}

/** Strom einer einzelnen Maschine bei einem Takt in Prozent. */
export function stromBeiTakt(grundMW: number, taktProzent: number): number {
  return grundMW * Math.pow(taktProzent / 100, TAKT_EXPONENT);
}

/** Gesamtstrom für n (gebrochen) Maschinen mit Grundverbrauch grundMW je Maschine. */
export function stromFuerAnzahl(grundMW: number, n: number): number {
  const g = glatt(n);
  const voll = Math.floor(g);
  const rest = g - voll;
  return grundMW * voll + (rest === 0 ? 0 : stromBeiTakt(grundMW, rest * 100));
}
