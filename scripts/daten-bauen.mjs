// Wandelt den FactorioLab-Datensatz (Satisfactory 1.2) in unser eigenes Format um.
//
// Aufruf:  node scripts/daten-bauen.mjs <data.json> <defaults.json> <quell-commit>
// Beispiel: node scripts/daten-bauen.mjs /tmp/sfy/data.json /tmp/sfy/defaults.json 56c8475
//
// Die Quelldateien liegen NICHT im Repo (siehe src/data/README.md, wo sie herkommen).
// Das Skript schreibt items.json, rezepte.json, maschinen.json und meta.json nach src/data/.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [datenPfad, defaultsPfad, commit] = process.argv.slice(2);
if (!datenPfad || !defaultsPfad || !commit) {
  console.error('Aufruf: node scripts/daten-bauen.mjs <data.json> <defaults.json> <quell-commit>');
  process.exit(1);
}

const roh = JSON.parse(readFileSync(datenPfad, 'utf8'));
const defaults = JSON.parse(readFileSync(defaultsPfad, 'utf8'));
const ausgabe = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data');

// Alternativrezepte: Die Quelle führt sie als "standardmäßig ausgeschlossen".
// Fünf weitere Alternativrezepte stehen dort nicht in der Liste, sind im Spiel aber
// Alternativen (Hard-Drive-Rezepte). Sie werden hier ergänzt.
const zusaetzlicheAlternativen = [
  'biocoal',
  'charcoal',
  'silica-cheap',
  'rocket-fuel-nitro',
  'turbo-rifle-ammo-blender',
];
const alternativ = new Set([...defaults.excludedRecipes, ...zusaetzlicheAlternativen]);

// Die Quelle benennt die Maschine "Constructor" mit der ID "constructor-id".
const maschinenId = (id) => (id === 'constructor-id' ? 'constructor' : id);

// Maschinen: Einträge der Quelle mit "machine"-Block. Strom in kW -> MW.
// Erzeugung steht in der Quelle als negativer Verbrauch.
const variabel = new Set(['converter', 'quantum-encoder', 'particle-accelerator']);
const maschinen = roh.items
  .filter((i) => i.machine && i.category === 'other')
  .map((i) => {
    const mw = (i.machine.usage ?? 0) / 1000;
    return {
      id: maschinenId(i.id),
      name: i.name,
      geschwindigkeit: i.machine.speed,
      verbrauchMW: Math.max(mw, 0),
      erzeugungMW: Math.max(-mw, 0),
      stromVariabel: variabel.has(i.id),
    };
  });
const maschinenIds = new Set(maschinen.map((m) => m.id));

// Baukosten stehen nicht in der Quelle. Sie liegen von Hand gepflegt in src/data/baukosten.json
// (Quelle: Satisfactory Wiki) und werden hier an die Maschinen gehängt.
const baukosten = JSON.parse(readFileSync(join(ausgabe, 'baukosten.json'), 'utf8')).kosten;
for (const id of Object.keys(baukosten)) {
  if (!maschinenIds.has(id)) throw new Error(`baukosten.json: unbekannte Maschine ${id}`);
}
for (const m of maschinen) {
  if (!Object.hasOwn(baukosten, m.id)) throw new Error(`baukosten.json: Maschine ${m.id} fehlt`);
  m.baukosten = baukosten[m.id].map((z) => ({ item: z.item, menge: z.menge }));
}

// Items: alles außer Maschinen, Förderbändern, Rohren, Wagen und Spiel-Modulen
// (Reinheitsstufen u.ä.). Kategorie "other" enthält genau diese Nicht-Items.
const items = roh.items
  .filter((i) => i.category !== 'other')
  .map((i) => {
    const item = {
      id: i.id,
      name: i.name,
      kategorie: i.category,
      fluessig: i.types?.[0] === 'fluid' && i.category !== 'project-assembly',
    };
    if (i.stack !== undefined) item.stapelgroesse = i.stack;
    if (i.fuel) item.brennwertMJ = i.fuel.value;
    return item;
  });
const itemIds = new Set(items.map((i) => i.id));

const liste = (obj) => Object.entries(obj).map(([item, menge]) => ({ item, menge }));
const rezepte = roh.recipes.map((r) => {
  const rezept = {
    id: r.id,
    name: r.name,
    kategorie: r.category,
    dauerS: r.time,
    maschinen: r.producers.map(maschinenId),
    eingang: liste(r.in),
    ausgang: liste(r.out),
    alternativ: alternativ.has(r.id),
    abbau: (r.flags ?? []).includes('mining'),
  };
  // Rezepte mit eigenem Stromverbrauch (variable Maschinen), in MW.
  if (r.usage !== undefined) rezept.verbrauchMW = r.usage / 1000;
  return rezept;
});

// Selbstprüfung: Alles, worauf verwiesen wird, muss existieren.
for (const r of rezepte) {
  for (const m of r.maschinen) {
    if (!maschinenIds.has(m)) throw new Error(`Rezept ${r.id}: unbekannte Maschine ${m}`);
  }
  for (const z of [...r.eingang, ...r.ausgang]) {
    if (!itemIds.has(z.item)) throw new Error(`Rezept ${r.id}: unbekanntes Item ${z.item}`);
  }
}
for (const m of maschinen) {
  for (const z of m.baukosten) {
    if (!itemIds.has(z.item)) throw new Error(`Baukosten ${m.id}: unbekanntes Item ${z.item}`);
    if (z.item === 'power-shard') throw new Error(`Baukosten ${m.id}: Power Shards gehören nicht dazu`);
  }
}
for (const id of alternativ) {
  if (!rezepte.some((r) => r.id === id)) throw new Error(`Alternativrezept ${id} fehlt`);
}

const meta = {
  spielversion: '1.2',
  quelle: 'FactorioLab, public/data/sfy/data.json (MIT-Lizenz)',
  quelleRepo: 'https://github.com/factoriolab/factoriolab',
  quellCommit: commit,
  abgeglichenMit: 'Spiel 1.2.4.1 (Build 513885), laut Pull Request #2008 im Quell-Repo',
  baukosten: 'Satisfactory Wiki (satisfactory.wiki.gg), von Hand übernommen, gelesen am 2026-12-18, siehe baukosten.json',
  anzahl: {
    items: items.length,
    rezepte: rezepte.length,
    alternativrezepte: rezepte.filter((r) => r.alternativ).length,
    maschinen: maschinen.length,
  },
};

const schreibe = (name, daten) =>
  writeFileSync(join(ausgabe, name), JSON.stringify(daten, null, 1) + '\n');
schreibe('items.json', items);
schreibe('rezepte.json', rezepte);
schreibe('maschinen.json', maschinen);
schreibe('meta.json', meta);
console.log(meta.anzahl);
