// Réglages du groupe : ce sont les seules lignes à adapter
const API = 'https://web-mmi2.iutbeziers.fr/~damien.marill/jardin-api';
const MON_TRACKER = 'fake-1'; // le slug du tracker de votre groupe
const PACK = 'fake-pack';     // le pack qui réunit les trackers du jardin

async function lireApi(chemin) {
  const reponse = await fetch(API + chemin);
  if (!reponse.ok) throw new Error(chemin + ' a répondu ' + reponse.status);
  const json = await reponse.json();
  return json.data;
}

// La fiche complète de chaque plant (dernières mesures, état du sol), en parallèle
function lirePlants(plants) {
  return Promise.all(plants.map((plant) => lireApi('/plants/' + plant.code)));
}

// Une carte HTML par plant, utilisée par le tableau de bord ET par le mode AR
function creerCarte(plant) {
  const carte = document.createElement('article');
  carte.className = 'carte';

  const titre = document.createElement('h2');
  titre.textContent = plant.name + ' · ' + plant.species.common_name;
  carte.append(titre);

  for (const mesure of plant.latest) {
    const ligne = document.createElement('p');
    // v vaut null quand la sonde n'a rien envoyé sur la période
    const valeur = mesure.v === null ? '—' : mesure.v + (mesure.unit ? ' ' + mesure.unit : '');
    ligne.textContent = mesure.label + ' : ' + valeur;
    carte.append(ligne);
  }

  if (plant.soil_status) {
    carte.dataset.sol = plant.soil_status.state; // pour colorer la carte en CSS
    const etat = document.createElement('p');
    etat.className = 'sol';
    etat.textContent = 'Sol : ' + plant.soil_status.label;
    carte.append(etat);
  }
  return carte;
}