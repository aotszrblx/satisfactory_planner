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
  /**
   * Takt in % je Item (Item-ID -> 1 bis 250). Das Item bestimmt die Maschinen, die es herstellen;
   * der Takt gilt für alle diese Maschinen. Fehlt ein Item, gilt 100 %.
   */
  takt?: Record<string, number>;
  /** true: alle Maschinen eines Items bekommen denselben Takt, statt ganze Maschinen plus eine Restmaschine */
  gleichmaessig?: boolean;
  /**
   * Items, die von außen bezogen werden (z. B. aus einer anderen Fabrik): Sie werden im Baum zu
   * Blättern, ihr Bedarf steht in `externBezug`. Das Zielitem selbst und Rohstoffe sind davon unberührt.
   */
  extern?: string[];
}

/** Ein Knoten im Ergebnisbaum: ein Item in einem Zweig. Werte gelten nur für diesen Zweig. */
export interface Knoten {
  item: string;
  /** Rezept-ID, `null` bei Blättern (Rohstoffe und Items ohne Rezept) */
  rezept: string | null;
  /** Benötigte Rate in diesem Zweig */
  rate: number;
  /** true bei Blättern: wird nicht hergestellt, sondern gebraucht (Rohstoff oder extern) */
  blatt: boolean;
  /** true bei Blättern, die nur wegen der Option `extern` Blätter sind */
  extern: boolean;
  maschine: string | null;
  maschinenExakt: number;
  maschinenAufgerundet: number;
  /** Takt der vollen Maschinen in % (Standard 100) */
  takt: number;
  /** Takt der letzten Maschine in % (bei ganzer Anzahl gleich `takt`) */
  taktLetzte: number;
  stromMW: number;
  /** Power-Shards für die Maschinen dieses Zweigs */
  shards: number;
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
  takt: number;
  taktLetzte: number;
  stromMW: number;
  shards: number;
  /** Ausbeute einer Maschine bei 100 % (Stück pro Minute), Grundlage für den Takt */
  proMaschine: number;
  /** false bei Maschinen ohne einstellbaren Takt */
  uebertaktbar: boolean;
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
  shards: number;
}

export interface Ergebnis {
  eingabe: Eingabe;
  baum: Knoten;
  /** Alle hergestellten Items, Zielitem zuerst, sonst in Abhängigkeitsreihenfolge */
  positionen: Position[];
  /** Bedarf an Rohstoffen und Items ohne Rezept */
  rohstoffe: Menge[];
  /** Bedarf an extern bezogenen Items (siehe Eingabe.extern) */
  externBezug: Menge[];
  maschinen: MaschinenSumme[];
  gesamtstromMW: number;
  /** Power-Shards insgesamt */
  shards: number;
  /** Nicht verrechnet: Nebenprodukte werden nur ausgewiesen, nicht von Bedarfen abgezogen */
  nebenprodukte: Menge[];
}
