// Typen für die Spieldaten (Satisfactory 1.2). Die Daten selbst liegen unter src/data/.
// Mengen bei Flüssigkeiten und Gasen sind in m³, sonst Stück.

export interface Item {
  id: string;
  name: string;
  /** Kategorie aus der Quelle: resources, components, equipment, project-assembly */
  kategorie: string;
  fluessig: boolean;
  /** Stapelgröße, nur bei Items, die man tragen kann */
  stapelgroesse?: number;
  /** Brennwert in MJ pro Stück (bei Flüssigkeiten pro m³), nur bei Brennstoffen */
  brennwertMJ?: number;
}

export interface Zutat {
  item: string;
  menge: number;
}

export interface Rezept {
  id: string;
  name: string;
  kategorie: string;
  /** Dauer eines Durchlaufs in Sekunden bei 100 % Takt */
  dauerS: number;
  /** IDs der Maschinen, die das Rezept ausführen können */
  maschinen: string[];
  eingang: Zutat[];
  ausgang: Zutat[];
  /** true bei Alternativrezepten (per Hard Drive freigeschaltet) */
  alternativ: boolean;
  /** true bei Abbau-Rezepten (Miner, Pumpen), die nur Rohstoffe liefern */
  abbau: boolean;
  /** Eigener Stromverbrauch des Rezepts in MW, falls er vom Maschinenwert abweicht */
  verbrauchMW?: number;
}

export interface Maschine {
  id: string;
  name: string;
  /** Faktor auf die Rezeptdauer (Miner Mk.2 = 2) */
  geschwindigkeit: number;
  /** Stromverbrauch bei 100 % Takt in MW; bei variablen Maschinen der Durchschnitt */
  verbrauchMW: number;
  /** Stromerzeugung bei 100 % Takt in MW (Kraftwerke) */
  erzeugungMW: number;
  /** true, wenn der Verbrauch je Rezept schwankt (siehe Rezept.verbrauchMW) */
  stromVariabel: boolean;
  /** false, wenn die Maschine keinen einstellbaren Takt hat. Fehlt das Feld, gilt true (siehe calc/takt.ts). */
  uebertaktbar?: boolean;
  /**
   * Baukosten je Maschine (Material für den Bau, ohne Power-Shards). Stehen für alle Maschinen in
   * src/data/maschinen.json. Fehlt das Feld (z. B. in Testdaten), zeigt die Einkaufsliste nur die Maschinen.
   */
  baukosten?: Zutat[];
}

export interface Meta {
  spielversion: string;
  quelle: string;
  quelleRepo: string;
  quellCommit: string;
  abgeglichenMit: string;
  /** Quelle der Baukosten (von Hand aus dem Wiki übernommen) */
  baukosten?: string;
  anzahl: {
    items: number;
    rezepte: number;
    alternativrezepte: number;
    maschinen: number;
  };
}
