// Feste Farbtabelle je Maschinentyp, abgestimmt auf das dunkle Design. Keine Zufallsfarben.

export interface MaschinenFarbe {
  fuell: string;
  rand: string;
}

const TABELLE: Record<string, MaschinenFarbe> = {
  constructor: { fuell: '#2c6a9c', rand: '#7fb8e6' },
  assembler: { fuell: '#2f7d4f', rand: '#7fd3a0' },
  manufacturer: { fuell: '#6c4aa6', rand: '#b79cf0' },
  smelter: { fuell: '#a05a1c', rand: '#f0b27a' },
  foundry: { fuell: '#85691a', rand: '#e6cb6a' },
  refinery: { fuell: '#3d4fa0', rand: '#93a3f0' },
  packager: { fuell: '#277f82', rand: '#7fd6d9' },
  blender: { fuell: '#66762a', rand: '#c3d57a' },
  'miner-mk1': { fuell: '#6a5742', rand: '#c4ab8c' },
  'miner-mk2': { fuell: '#6a5742', rand: '#c4ab8c' },
  'miner-mk3': { fuell: '#6a5742', rand: '#c4ab8c' },
  'water-extractor': { fuell: '#2f6a78', rand: '#86cbdc' },
  'oil-extractor': { fuell: '#2f6a78', rand: '#86cbdc' },
  'resource-well-extractor': { fuell: '#2f6a78', rand: '#86cbdc' },
};

const NEUTRAL: MaschinenFarbe = { fuell: '#4b5563', rand: '#a3acb9' };

/** Farbe eines Maschinentyps; unbekannte Typen bekommen ein neutrales Grau. */
export function maschinenFarbe(maschine: string): MaschinenFarbe {
  return Object.hasOwn(TABELLE, maschine) ? TABELLE[maschine] : NEUTRAL;
}

/** Farben für Überlappung (dunkles Rot, passend zum Design). */
export const UEBERLAPPT: MaschinenFarbe = { fuell: '#7a1f2b', rand: '#ff6b6b' };
