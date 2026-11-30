const titre = document.querySelector('#titre');
const sousTitre = document.querySelector('#sous-titre');
const contenu = document.querySelector('#contenu');

// Regroupe les plants par sonde : les mesures sont celles du sol, pas celles
// d'un plant en particulier, donc une sonde = un bloc « état du sol ».
function grouperParSonde(plants) {
  const zones = new Map();
  for (const plant of plants) {
    const cle = (plant.device && plant.device.device_id) || 'sans-sonde';
    if (!zones.has(cle)) {
      zones.set(cle, { deviceId: plant.device ? cle : null, sonde: plant.device, plants: [] });
    }
    zones.get(cle).plants.push(plant);
  }
  return [...zones.values()];
}

// « 3 plants · Sonde de sol 1 »
function decrireZones(plants, zones) {
  const nb = plants.length + (plants.length > 1 ? ' plants' : ' plant');
  const sondes = zones.map((z) => z.sonde && z.sonde.name).filter(Boolean);
  return sondes.length ? nb + ' · ' + sondes.join(', ') : nb;
}

function creerZone(zone, historique) {
  const section = document.createElement('section');
  section.className = 'zone';

  // Les plants d'une zone partagent la sonde : le premier suffit pour l'état du sol
  section.append(creerBlocSol(zone.plants[0], historique));

  const bloc = document.createElement('section');
  bloc.className = 'plants';
  bloc.append(el('h2', 'plants-titre', zone.plants.length > 1 ? 'Nos plants' : 'Notre plant'));

  const grille = el('div', 'grille');
  grille.append(...zone.plants.map(creerCarte));
  bloc.append(grille);

  section.append(bloc);
  return section;
}

async function afficherTableauDeBord() {
  try {
    const tracker = await lireApi('/ar/trackers/' + MON_TRACKER);
    titre.textContent = tracker.name;

    const plants = await lirePlants(tracker.plants);
    const zones = grouperParSonde(plants);

    // Une courbe par sonde, en parallèle. Si l'historique échoue, le bloc s'affiche
    // quand même sans sa courbe : c'est un bonus, pas le cœur de l'information.
    const historiques = await Promise.all(
      zones.map((zone) => (zone.deviceId ? lireHistorique(zone.deviceId).catch(() => null) : null)),
    );

    sousTitre.textContent = decrireZones(plants, zones);
    contenu.replaceChildren(...zones.map((zone, i) => creerZone(zone, historiques[i])));
  } catch (erreur) {
    console.error(erreur);
    // Un rafraîchissement raté ne doit pas effacer ce qui est déjà affiché :
    // on garde les dernières valeurs connues et on prévient en haut de page.
    if (contenu.querySelector('.zone')) {
      if (!contenu.querySelector('.hors-ligne')) {
        contenu.prepend(el('p', 'message hors-ligne', 'Mesures momentanément indisponibles.'));
      }
    } else {
      titre.textContent = 'Jardin indisponible';
      contenu.replaceChildren(
        el('p', 'message', 'Impossible de joindre l’API du jardin. Réessai dans une minute.'),
      );
    }
  }
}

afficherTableauDeBord();
setInterval(afficherTableauDeBord, 60 * 1000); // les sondes n'envoient pas plus souvent
