# Spieldaten (Satisfactory 1.2)

Dateien in diesem Ordner:

| Datei | Inhalt |
| --- | --- |
| `items.json` | Items und Flüssigkeiten (ID, Name, Kategorie, Stapelgröße, Brennwert) |
| `rezepte.json` | Alle Produktionsrezepte inkl. Alternativrezepte (`alternativ: true`) und Abbau (`abbau: true`) |
| `maschinen.json` | Maschinen mit Geschwindigkeit und Strom (Verbrauch/Erzeugung in MW bei 100 % Takt) |
| `meta.json` | Spielversion, Quelle, Quell-Commit, Anzahlen |
| `LICENSE-factoriolab.txt` | Lizenztext (MIT) der Quelle |

Einheiten: Zeiten in Sekunden, Strom in MW, Flüssigkeiten und Gase in m³ (je Durchlauf), alles andere in Stück.
Die Typen stehen in `src/lib/typen.ts`, die Lesefunktionen in `src/lib/daten.ts`.

## Quelle und Stand

- Quelle: [FactorioLab](https://github.com/factoriolab/factoriolab), Datei `public/data/sfy/data.json` und `defaults.json`.
- Lizenz der Quelle: MIT (Lizenztext liegt in `LICENSE-factoriolab.txt`).
- Quell-Commit: `56c8475341e6b0d5cf60af71a476f1e172160730` (letzte Änderung an den Daten: 2026-11-20).
- Spielstand: Satisfactory 1.2. Laut Pull Request #2008 im Quell-Repo ist der Datensatz mit dem Spielexport 1.2.4.1 (Build 513885) abgeglichen.
- Erzeugt am 2026-12-18 mit `scripts/daten-bauen.mjs`.

### Zur Lizenz

Die Daten selbst stammen aus dem Spiel (Coffee Stain Studios). Laut Satisfactory-Wiki
liefert das Spiel seine `Docs.json` ohne ausdrückliche Lizenz mit. Die Rohdatei
(satisfactory-docs/`Docs.json`) haben wir deshalb nicht übernommen. Wir nutzen den
MIT-lizenzierten, bereinigten Datensatz von FactorioLab, ein Community-Projekt.
Das ist keine Rechtsberatung. Es ist ein Fan-Werkzeug ohne Verbindung zu Coffee Stain.

## Was anders ist als in der Quelle

- Nur Maschinen aus der Quelle. Es fehlen die Brennstoff-Kraftwerke (Kohle, Öl, Biomasse, Geothermie) und der Alien Power Augmenter. Nur das Atomkraftwerk ist enthalten (`erzeugungMW: 2500`).
- Die Quelle führt Alternativrezepte als „standardmäßig ausgeschlossen“. Daraus wird `alternativ: true`. Fünf weitere Alternativrezepte, die in dieser Liste fehlen, haben wir ergänzt: `biocoal`, `charcoal`, `silica-cheap`, `rocket-fuel-nitro`, `turbo-rifle-ammo-blender`. Insgesamt 127.
- Variable Stromverbräuche (Converter, Quantum Encoder, Particle Accelerator): `stromVariabel: true` an der Maschine. Der Wert an der Maschine ist ein fester Durchschnitt der Quelle (Particle Accelerator: 0). Einzelne Rezepte tragen ihren eigenen Wert in `verbrauchMW`.
- Der Resource Well Extractor hat 0 MW. Der Strom steckt im Resource Well Pressurizer, der in den Daten nicht vorkommt.
- Maschine „Constructor“ heißt in der Quelle `constructor-id`, bei uns `constructor`.
- Abbau (Miner, Pumpen) steht als Rezepte mit `abbau: true`: 1 Stück je Sekunde, mal Maschinen-Geschwindigkeit (Miner Mk.1: 60/min, Wasserpumpe: 120/min). Reinheit der Vorkommen und Takt sind nicht enthalten.
- Nicht enthalten: Förderbänder, Rohre, Güterwagen, Reinheitsstufen, Module der Quelle. Noch kein Handcrafting, keine Bauteile aus dem Baumenü.

## Daten neu erzeugen

Quelldateien in einen leeren Ordner außerhalb des Projekts laden und das Skript mit den Pfaden aufrufen:

```
node scripts/daten-bauen.mjs <pfad>/data.json <pfad>/defaults.json <quell-commit>
```

Danach `meta.json`-Angaben und diese Datei (Commit, Datum) prüfen, `npm test` ausführen.
