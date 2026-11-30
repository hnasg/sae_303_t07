const scene = document.querySelector('a-scene');
const statut = document.querySelector('#statut');
const panneau = document.querySelector('#panneau');

const scenePrete = new Promise((ok) => {
  if (scene.hasLoaded) ok();
  else scene.addEventListener('loaded', ok, { once: true });
});

async function demarrerAR() {
  // Le pack : un seul .mind qui contient tous les trackers, et la liste des trackers
  // dans le même ordre (target_index 0, 1, 2…)
  const pack = await lireApi('/ar/packs/' + PACK);
  await scenePrete;

  for (const cible of pack.targets) {
    scene.append(creerAncre(cible));
  }

  const systeme = scene.systems['mindar-image-system'];
  systeme.imageTargetSrc = pack.mind.file_url;
  systeme.start();
  statut.textContent = 'Visez un tracker du jardin';
}

// Repère d'une ancre : origine au centre du tracker, largeur du tracker = 1, +Z sort du bois
function creerAncre(cible) {
  const notre = cible.tracker.slug === MON_TRACKER;

  const ancre = document.createElement('a-entity');
  ancre.setAttribute('mindar-image-target', 'targetIndex: ' + cible.target_index);

  const bandeau = document.createElement('a-plane');
  bandeau.setAttribute('width', 1);
  bandeau.setAttribute('height', 0.25);
  bandeau.setAttribute('position', '0 0.65 0');
  bandeau.setAttribute('color', notre ? '#1f7a4d' : '#0e1512');
  bandeau.setAttribute('opacity', 0.85);

  const texte = document.createElement('a-text');
  texte.setAttribute('value', sansAccents(notre ? cible.tracker.name : cible.tracker.group));
  texte.setAttribute('align', 'center');
  texte.setAttribute('width', 0.95);   // la largeur du bandeau
  texte.setAttribute('wrap-count', 30); // taille du texte : 30 caractères par ligne
  texte.setAttribute('position', '0 0.65 0.01');

  ancre.append(bandeau, texte);
  ancre.addEventListener('targetFound', () => trackerTrouve(cible));
  ancre.addEventListener('targetLost', () => trackerPerdu(cible));
  return ancre;
}

// La police 3D d'A-Frame ne connaît que l'ASCII : « Crète » s'afficherait « Crte »
function sansAccents(texte) {
  return texte.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[–—]/g, '-');
}

let visible = null; // le tracker affiché en ce moment

async function trackerTrouve(cible) {
  visible = cible;
  statut.hidden = true;
  const notre = cible.tracker.slug === MON_TRACKER;

  // Le titre s'affiche tout de suite, avant même que l'API ait répondu
  const titre = el('p', 'panneau-titre');
  titre.dataset.notre = notre ? 'oui' : 'non';
  titre.append(
    el('em', null, notre ? 'Notre zone' : 'Autre groupe'),
    el('span', null, cible.tracker.name),
  );
  panneau.replaceChildren(titre);
  panneau.hidden = false;

  const plants = await lirePlants(cible.plants);
  // Le temps que l'API réponde, on a pu viser un autre tracker : sans ce test,
  // le panneau afficherait les plants du précédent.
  if (visible !== cible || !plants.length) return;

  // Même blocs que le tableau de bord, le CSS les met à plat sur la caméra.
  // Pas d'historique ici : la courbe n'a pas sa place sur un écran en AR.
  panneau.append(creerBlocSol(plants[0]));

  const bloc = el('section', 'plants');
  bloc.append(el('h2', 'plants-titre', plants.length > 1 ? 'Les plants' : 'Le plant'));
  const grille = el('div', 'grille');
  grille.append(...plants.map(creerCarte));
  bloc.append(grille);
  panneau.append(bloc);
}

function trackerPerdu(cible) {
  if (visible !== cible) return;
  visible = null;
  panneau.hidden = true;
  statut.hidden = false;
}

scene.addEventListener('arError', () => {
  statut.textContent = 'Caméra inaccessible : autorisez-la et vérifiez que la page est en HTTPS.';
});

demarrerAR();
