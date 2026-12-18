/** Eingabe oder Auswahl ist ungültig (unbekanntes Item, Rate <= 0, falsches Rezept ...). */
export class RechenFehler extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RechenFehler';
  }
}

/** Die gewählten Rezepte bilden einen Kreis, der Bedarf wäre unendlich. */
export class ZyklusFehler extends RechenFehler {
  /** Item-IDs auf dem Kreis, erstes und letztes Element sind gleich */
  readonly pfad: string[];

  constructor(pfad: string[], message: string) {
    super(message);
    this.name = 'ZyklusFehler';
    this.pfad = pfad;
  }
}
