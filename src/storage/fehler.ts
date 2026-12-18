export type FehlerArt =
  | 'nicht-verfuegbar' // localStorage fehlt oder ist gesperrt
  | 'voll' // Speicher voll
  | 'ungueltig' // Daten kaputt oder falsch aufgebaut
  | 'zu-gross' // Datei oder Link über dem Größenlimit
  | 'neuer' // schemaVersion neuer als diese App kennt
  | 'unbekannt' // Plan existiert nicht
  ;

/** Fehler im Speicher oder beim Import. Die Meldung ist für Menschen gedacht und auf Deutsch. */
export class SpeicherFehler extends Error {
  readonly art: FehlerArt;

  constructor(art: FehlerArt, message: string) {
    super(message);
    this.name = 'SpeicherFehler';
    this.art = art;
  }
}
