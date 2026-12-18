import { meta } from './lib/daten';
import { baueRechner } from './ui/rechner';
import './style.css';

const app = document.querySelector<HTMLDivElement>('#app')!;

const kopf = document.createElement('header');
const titel = document.createElement('h1');
titel.textContent = 'Satisfactory Planner';
const info = document.createElement('p');
info.textContent = `Daten: Satisfactory ${meta.spielversion}, ${meta.anzahl.items} Items, ${meta.anzahl.rezepte} Rezepte (${meta.anzahl.alternativrezepte} alternativ), ${meta.anzahl.maschinen} Maschinen.`;
kopf.append(titel, info);

const rechner = document.createElement('main');
rechner.className = 'rechner';
app.append(kopf, rechner);
baueRechner(rechner);
