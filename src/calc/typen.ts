// Typen des Rechenkerns. Alle Raten sind pro Minute, Strom in MW.

export interface Eingabe {
  zielItem: string;
  /** Gewünschte Rate des Zielitems pro Minute (größer als 0) */
  rate: number;
  /**
   * Gewähltes Rezept je Item (Item-ID -> Rezept-ID). Fehlt ein Item hier,
   * gilt sein Standardrezept. Einträge für Items, die im Baum nicht vorkommen
   * oder Rohstoffe sind, werden ignoriert.
   */
  rezeptAuswahl?: Record<string, string>;
}

/** Ein Knoten im Ergebnisbaum: ein Item in einem Zweig. Werte gelten nur für diesen Zweig. */
export interface Knoten {
  item: string;
  /** Rezept-ID, `null` bei Blättern (Rohstoffe und Items ohne Rezept) */
  rezept: string | null;
  /** Benötigte Rate in diesem Zweig */
  rate: number;
  /** true bei Blättern: wird nicht hergestellt, sondern gebraucht (Rohstoff) */
  blatt: boolean;
  maschine: string | null;
  maschinenExakt: number;
  maschinenAufgerundet: number;
  /** Takt der letzten Maschine in % (die anderen laufen mit 100 %) */
  taktLetzte: number;
  stromMW: number;
  kinder: Knoten[];
}

/**
 * Ein Item mit seinem Gesamtbedarf über alle Zweige. Nur hier fließen gleiche
 * Items aus verschiedenen Zweigen zusammen, die Summen beruhen darauf.
 */
export interface Position {
  item: string;
  rezept: string;
  rate: number;
  maschine: string;
  maschinenExakt: number;
  maschinenAufgerundet: number;
  taktLetzte: number;
  stromMW: number;
}

export interface Menge {
  item: string;
  rate: number;
}

export interface MaschinenSumme {
  maschine: string;
  /** Summe der aufgerundeten Anzahl je Position */
  anzahl: number;
  /** Summe der Bruchwerte */
  anzahlExakt: number;
  stromMW: number;
}

export interface Ergebnis {
  eingabe: Eingabe;
  baum: Knoten;
  /** Alle hergestellten Items, Zielitem zuerst, sonst in Abhängigkeitsreihenfolge */
  positionen: Position[];
  rohstoffe: Menge[];
  maschinen: MaschinenSumme[];
  gesamtstromMW: number;
  /** Nicht verrechnet: Nebenprodukte werden nur ausgewiesen, nicht von Bedarfen abgezogen */
  nebenprodukte: Menge[];
}
