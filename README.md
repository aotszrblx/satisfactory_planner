# satisfactory_planner

Planer für Satisfactory 1.2 als statische Web-App (Vite + TypeScript, ohne Backend).

## Starten

```
npm install
npm run dev      # Entwicklungsserver, Adresse steht in der Ausgabe
npm test         # Tests
npm run build    # Bau nach dist/
```

Die Seite liegt unter `/satisfactory_planner/` (siehe `base` in `vite.config.ts`).
Veröffentlicht wird sie von `.github/workflows/pages.yml` aus `main`.
Einmalig im Repo: Settings > Pages > Source: „GitHub Actions“.
Spieldaten und ihre Quelle: `src/data/README.md`.

## Oberfläche

Eine schlanke Top-Bar hält Plan-Auswahl und Aktionen zusammen. Das Menü `...` bietet Umbenennen, Duplizieren, Löschen, Export, Import und Link kopieren. Das Ziel wählst du in einer Combobox mit Suche. In der Rezeptauswahl kennzeichnet das Badge „Alt“ Alternativrezepte. Die Takt-Tabelle ist kompakt gehalten.

![Oberfläche, breite Ansicht](docs/screenshots/v15-breit.png)

### Layout-Canvas

Der Layout-Canvas zeigt die Fabrik als Karte:

- Gebäude haben Ports für Ein- und Ausgänge.
- Bänder laufen orthogonal (Manhattan), also nur waagerecht und senkrecht.
- Überlastete Bänder werden markiert.
- Auto-Layout ordnet nach Produktionsstufe: Spalten von links nach rechts, Rohstoffe ganz links.
- 8-m-Raster: Ziehen rastet auf 8 m ein, mit Umschalt auf 1 m.
- Rückgängig: Strg+Z, Wiederherstellen: Strg+Umschalt+Z oder Strg+Y (letzte 20 Schritte, nur im Speicher).

![Layout-Canvas](docs/screenshots/layout-canvas.png)
