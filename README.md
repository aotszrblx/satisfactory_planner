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
