import { items, meta } from './lib/daten';
import './style.css';

const app = document.querySelector<HTMLDivElement>('#app')!;

const kopf = document.createElement('header');
const titel = document.createElement('h1');
titel.textContent = 'Satisfactory Planner';
const info = document.createElement('p');
info.textContent = `Kontrolle der Daten: Satisfactory ${meta.spielversion}, ${meta.anzahl.items} Items, ${meta.anzahl.rezepte} Rezepte (${meta.anzahl.alternativrezepte} alternativ), ${meta.anzahl.maschinen} Maschinen.`;
kopf.append(titel, info);

const liste = document.createElement('ul');
liste.className = 'itemliste';
for (const i of items) {
  const eintrag = document.createElement('li');
  eintrag.textContent = i.name;
  eintrag.title = i.id;
  liste.append(eintrag);
}

app.append(kopf, liste);
