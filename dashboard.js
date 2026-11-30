const titre = document.querySelector('#titre');
const grille = document.querySelector('#plants');

async function afficherTableauDeBord() {
  try {
    const tracker = await lireApi('/ar/trackers/' + MON_TRACKER);
    titre.textContent = tracker.name;

    const plants = await lirePlants(tracker.plants);
    grille.replaceChildren(...plants.map(creerCarte));
  } catch (erreur) {
    // Si l'API ne répond pas, on le dit au lieu de rester sur « Chargement… »
    titre.textContent = 'Jardin indisponible';
    console.error(erreur);
  }
}

afficherTableauDeBord();
setInterval(afficherTableauDeBord, 60 * 1000); // les sondes n'envoient pas plus souvent
