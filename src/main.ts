import { meta } from './lib/daten';
import { starteApp } from './ui/app';
import './style.css';

const app = document.querySelector<HTMLDivElement>('#app')!;

const kopf = document.createElement('header');
const titel = document.createElement('h1');
titel.textContent = 'Satisfactory Planner';
const info = document.createElement('p');
info.textContent = `Daten: Satisfactory ${meta.spielversion}, ${meta.anzahl.items} Items, ${meta.anzahl.rezepte} Rezepte (${meta.anzahl.alternativrezepte} alternativ), ${meta.anzahl.maschinen} Maschinen.`;
kopf.append(titel, info);

const inhalt = document.createElement('div');
app.append(kopf, inhalt);
starteApp(inhalt);
