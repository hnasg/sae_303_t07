const scene = document.querySelector('a-scene');
const statut = document.querySelector('#statut');
const panneau = document.querySelector('#panneau');

// La palette du dessin, en dur : A-Frame ne lit pas les variables CSS
const COULEURS = {
  lavande: '#b5aedd',
  indigo: '#595bfa',
  nuit: '#211175',
  menthe: '#5ad29a',
  turquoise: '#23abb4',
  orchidee: '#c26bfd',
  blanc: '#ffffff',
};
const COULEUR_ETAT = {
  ok: COULEURS.menthe,
  wet: COULEURS.turquoise,
  dry: COULEURS.orchidee,
  unknown: COULEURS.lavande,
};

// Repère d'une ancre : origine au centre du tracker, largeur du tracker = 1,
// +Z sort du bois. Le tracker est carré : y va donc de -0,5 à 0,5.
const LARGEUR_JAUGE = 0.9;

const scenePrete = new Promise((ok) => {
  if (scene.hasLoaded) ok();
  else scene.addEventListener('loaded', ok, { once: true });
});

// Les animations d'ambiance sont coupées si le système demande moins de mouvement
const MOINS_DE_MOUVEMENT = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Raccourci : crée une entité A-Frame avec ses attributs
function a(balise, attributs) {
  const noeud = document.createElement(balise);
  for (const cle in attributs) noeud.setAttribute(cle, attributs[cle]);
  return noeud;
}

// Les matériaux restent plats : ni reflet ni ombre, comme les aplats du dessin
const PLAT = 'shader: flat; side: double';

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

// ===== Le décor 3D posé sur le tracker =====

// Une feuille : une ellipse plate, attachée à la tige et orientée par sa monture.
// L'ellipse est décalée de sa demi-hauteur pour que sa base touche la tige.
function creerFeuille(hauteurFeuille, largeurFeuille) {
  const monture = a('a-entity', {});
  const lame = a('a-circle', {
    radius: 1,
    scale: largeurFeuille + ' ' + hauteurFeuille + ' 1',
    position: '0 ' + hauteurFeuille + ' 0',
    material: PLAT,
    color: COULEURS.menthe,
  });
  monture.append(lame);
  monture.lame = lame;
  return monture;
}

// Une plante : une tige en bleu nuit et six feuilles alternées.
// Rien ici n'invente de donnée : seules la couleur et l'inclinaison des feuilles
// changent, et elles viennent de soil_status.state.
function creerPlante(hauteur) {
  const plante = a('a-entity', {});

  plante.append(a('a-plane', {
    width: 0.016, height: hauteur,
    position: '0 ' + (hauteur / 2).toFixed(3) + ' 0',
    material: PLAT, color: COULEURS.nuit,
  }));

  const feuilles = [];
  const nombre = 6;
  for (let i = 0; i < nombre; i++) {
    const cote = i % 2 === 0 ? -1 : 1;
    const avancement = 0.3 + (i / (nombre - 1)) * 0.65; // de 30 % à 95 % de la tige
    const hauteurFeuille = 0.075 * (1 - avancement * 0.4);
    const monture = creerFeuille(hauteurFeuille, hauteurFeuille * 0.5);
    monture.setAttribute('position', '0 ' + (hauteur * avancement).toFixed(3) + ' 0.003');
    monture.cote = cote;
    plante.append(monture);
    feuilles.push(monture);
  }

  plante.feuilles = feuilles;
  return plante;
}

// La jauge d'humidité, posée sous le tracker : fond, plage correcte, remplissage, curseur.
// Chaque couche est décalée en Z pour éviter que les plans ne clignotent entre eux.
function creerJauge3d() {
  const jauge = a('a-entity', {});

  jauge.append(a('a-plane', {
    width: LARGEUR_JAUGE, height: 0.075,
    material: PLAT, color: COULEURS.nuit,
  }));

  const bonne = a('a-plane', {
    width: 0.001, height: 0.075, position: '0 0 0.002',
    material: PLAT, color: COULEURS.lavande,
  });
  const remplissage = a('a-plane', {
    width: 0.001, height: 0.045, position: '0 0 0.004',
    material: PLAT, color: COULEURS.menthe,
  });
  const curseur = a('a-plane', {
    width: 0.018, height: 0.105, position: '0 0 0.006',
    material: PLAT, color: COULEURS.blanc,
  });

  jauge.append(bonne, remplissage, curseur);
  jauge.pieces = { bonne, remplissage, curseur };
  return jauge;
}

function creerAncre(cible) {
  const notre = cible.tracker.slug === MON_TRACKER;
  const nbPlants = (cible.plants || []).length;

  const ancre = a('a-entity', {
    'mindar-image-target': 'targetIndex: ' + cible.target_index,
  });

  // --- le bandeau de titre, au-dessus du tracker ---
  ancre.append(a('a-plane', {
    width: 1, height: 0.25, position: '0 0.65 0',
    material: PLAT, color: notre ? COULEURS.menthe : COULEURS.nuit,
  }));
  ancre.append(a('a-text', {
    value: sansAccents(notre ? cible.tracker.name : cible.tracker.group),
    align: 'center',
    width: 0.95,      // la largeur du bandeau
    'wrap-count': 30, // taille du texte : 30 caractères par ligne
    position: '0 0.65 0.01',
    color: notre ? COULEURS.nuit : COULEURS.blanc,
  }));

  // --- les plantes, qui montent du bas du tracker ---
  // Elles ne sont construites qu'au premier passage devant le tracker : inutile
  // de poser le feuillage des dix trackers du pack dès le chargement.
  const jardin = a('a-entity', { position: '0 0 0' });
  ancre.append(jardin);

  // --- la jauge et sa valeur, sous le tracker ---
  const jauge = creerJauge3d();
  jauge.setAttribute('position', '0 -0.62 0.02');
  ancre.append(jauge);

  const valeur = a('a-text', {
    value: '...', align: 'center', width: 0.8, 'wrap-count': 26,
    position: '0 -0.75 0.02', color: COULEURS.blanc,
  });
  ancre.append(valeur);

  // On garde la main sur les morceaux à remettre à jour quand l'API a répondu
  ancre.decor = { jardin, plantes: [], nbPlants, jauge, valeur };

  ancre.addEventListener('targetFound', () => trackerTrouve(cible, ancre));
  ancre.addEventListener('targetLost', () => trackerPerdu(cible));
  return ancre;
}

// ===== La mise à jour du décor avec les vraies mesures =====

// Les feuilles prennent la couleur de l'état, et retombent quand le sol est sec :
// c'est la seule chose que le végétal raconte, et elle vient de l'API.
function orienterFeuilles(plante, etat, couleur) {
  const tombantes = etat === 'dry';
  plante.feuilles.forEach((monture, i) => {
    const angle = monture.cote * (tombantes ? -118 : -38);
    monture.setAttribute('rotation', '0 0 ' + angle);
    // Une feuille sur trois reste en bleu nuit, comme les feuillages du dessin
    monture.lame.setAttribute('color', i % 3 === 2 ? COULEURS.nuit : couleur);
  });
}

function majJauge(jauge, sol) {
  const { bonne, remplissage, curseur } = jauge.pieces;
  if (!sol || sol.moisture === null || sol.moisture === undefined) {
    bonne.setAttribute('visible', false);
    remplissage.setAttribute('visible', false);
    curseur.setAttribute('visible', false);
    return;
  }
  bonne.setAttribute('visible', true);
  remplissage.setAttribute('visible', true);
  curseur.setAttribute('visible', true);

  const haut = hautEchelle(sol, [sol.moisture]);
  const gauche = -LARGEUR_JAUGE / 2;
  // Un plan A-Frame est centré : une barre calée à gauche se place à mi-largeur
  const poser = (piece, debut, largeur, z) => {
    const l = Math.max(0.001, LARGEUR_JAUGE * largeur);
    piece.setAttribute('width', l);
    piece.setAttribute('position',
      (gauche + LARGEUR_JAUGE * debut + l / 2).toFixed(4) + ' 0 ' + z);
  };

  poser(bonne, sol.min / haut, (sol.max - sol.min) / haut, 0.002);
  poser(remplissage, 0, Math.min(1, sol.moisture / haut), 0.004);

  const x = gauche + LARGEUR_JAUGE * Math.min(1, sol.moisture / haut);
  curseur.setAttribute('position', x.toFixed(4) + ' 0 0.006');
}

// Pose une plante par plant de la zone, en un rang si elles tiennent, en deux
// rangs au-delà de cinq : le tracker fait 10 cm, un rang de dix plantes se
// chevaucherait. Le rang du fond est plus petit et plus haut, comme un massif.
function peuplerJardin(decor) {
  if (decor.plantes.length || !decor.nbPlants) return;

  const deuxRangs = decor.nbPlants > 5;
  const fond = deuxRangs ? Math.ceil(decor.nbPlants / 2) : 0;
  const rangs = deuxRangs
    ? [{ n: fond, y: -0.30, z: 0.015, echelle: 0.74 },
       { n: decor.nbPlants - fond, y: -0.46, z: 0.035, echelle: 1 }]
    : [{ n: decor.nbPlants, y: -0.46, z: 0.025, echelle: 1 }];

  let numero = 0;
  for (const rang of rangs) {
    const pas = rang.n > 1 ? 0.64 / (rang.n - 1) : 0;
    for (let i = 0; i < rang.n; i++) {
      const x = rang.n > 1 ? -0.32 + i * pas : 0;
      // Des hauteurs légèrement différentes : un rang parfaitement égal ferait
      // décor de carton-pâte. Rien de tout cela n'est une mesure.
      const hauteur = 0.48 + ((numero % 3) * 0.055);
      const plante = creerPlante(hauteur);
      plante.setAttribute('position',
        x.toFixed(3) + ' ' + rang.y + ' ' + (rang.z + i * 0.003).toFixed(3));
      plante.setAttribute('scale', rang.echelle + ' ' + rang.echelle + ' 1');
      decor.jardin.append(plante);
      decor.plantes.push(plante);
      numero++;
    }
  }
}

function majDecor(ancre, plant) {
  if (!ancre.decor) return;
  const etat = etatDe(plant);
  const couleur = COULEUR_ETAT[etat] || COULEURS.lavande;
  const sol = plant.soil_status;

  peuplerJardin(ancre.decor);
  for (const plante of ancre.decor.plantes) orienterFeuilles(plante, etat, couleur);

  majJauge(ancre.decor.jauge, sol);
  ancre.decor.jauge.pieces.remplissage.setAttribute('color', couleur);

  const humidite = mesure(plant, 'soil_moisture');
  ancre.decor.valeur.setAttribute('value',
    sansAccents(formater(humidite) + '  ' + ETATS[etat].mot));
  ancre.decor.valeur.setAttribute('color', couleur);

  // Un balancement discret, une seule animation par plante plutôt qu'une par feuille
  if (!MOINS_DE_MOUVEMENT) {
    ancre.decor.plantes.forEach((plante, i) => {
      if (plante.anime) return;
      plante.anime = true;
      plante.setAttribute('animation__souffle', {
        property: 'rotation',
        from: '0 0 -2.5', to: '0 0 2.5',
        dur: 3200 + i * 450, dir: 'alternate', loop: true, easing: 'easeInOutSine',
      });
    });
  }
}

// La police 3D d'A-Frame ne connaît que l'ASCII : « Crète » s'afficherait « Crte »
function sansAccents(texte) {
  return texte.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[–—]/g, '-');
}

// ===== Le panneau HTML =====

let visible = null; // le tracker affiché en ce moment

async function trackerTrouve(cible, ancre) {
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

  // Le décor 3D et le panneau lisent la même fiche : ils ne peuvent pas diverger
  majDecor(ancre, plants[0]);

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
