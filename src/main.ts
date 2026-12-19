import { meta } from './lib/daten';
import { starteApp } from './ui/app';
import './style.css';

const app = document.querySelector<HTMLDivElement>('#app')!;

const kopf = document.createElement('header');
kopf.className = 'kopfleiste';
const titel = document.createElement('h1');
titel.append('Satisfactory ');
const titelRest = document.createElement('span');
titelRest.className = 'titel-rest';
titelRest.textContent = 'Planner';
titel.append(titelRest);
const navigation = document.createElement('div');
navigation.className = 'kopf-navigation';
const planBereich = document.createElement('div');
planBereich.className = 'kopf-plan';
kopf.append(titel, navigation, planBereich);

const inhalt = document.createElement('div');
inhalt.className = 'inhalt';
const info = document.createElement('p');
info.className = 'datenstand';
info.textContent = `Daten: Satisfactory ${meta.spielversion}, ${meta.anzahl.items} Items, ${meta.anzahl.rezepte} Rezepte (${meta.anzahl.alternativrezepte} alternativ), ${meta.anzahl.maschinen} Maschinen.`;
const appInhalt = document.createElement('div');
inhalt.append(info, appInhalt);

app.append(kopf, inhalt);
starteApp(appInhalt, { reiterZiel: navigation, planZiel: planBereich });
