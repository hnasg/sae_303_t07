const scene = document.querySelector('a-scene');
const statut = document.querySelector('#statut');
const panneau = document.querySelector('#panneau');

// La palette du décor 3D, en dur : A-Frame ne lit pas les variables CSS.
// Elle est volontairement plus lumineuse que celle du tableau de bord : ces
// aplats sont posés sur l'image de la caméra, pas sur du blanc.
const COULEURS = {
  foret: '#1d3a2b',        // le vert sombre : tiges et feuilles d'ombre
  feuille: '#3f8f63',      // le vert du feuillage au repos
  feuilleClaire: '#8dbfa3', // les plages claires sur le vert sombre
  // Les bandeaux et la jauge reprennent la palette du site : le violet du
  // bandeau, et le bleu cobalt pour signaler notre zone. Le vert reste au végétal.
  prune: '#4b2a86',       // le violet des bandeaux et du fond de la jauge (blanc dessus : 10,6:1)
  accent: '#3563e9',      // le bandeau de notre tracker, en cobalt (blanc dessus : 5,1:1)
  violet: '#7a63c8',      // les fleurs bleues et violettes
  rose: '#c4466f',        // les fleurs roses et rouges
  jaune: '#e8c23d',       // les fleurs jaunes
  blanc: '#ffffff',
};
// Les trois états du sol, en version lumineuse : ces aplats se lisent sur le
// vert sombre de la jauge et par-dessus l'image de la caméra.
const COULEUR_ETAT = {
  ok: '#43b87c',
  wet: '#37a6c6',
  dry: '#e07b2a',
  unknown: '#9aa8a0',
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

// ===== Lire la botanique de l'API =====

// flower_colors est une énumération en français, de la teinte dominante vers les
// secondaires : « rouge écarlate (calices et tiges pourpre-noir) », « violet,
// bleu-violet, blanc ». On retient donc la PREMIÈRE couleur citée, pas celle
// qui viendrait en tête d'une liste de priorités à nous : l'iris est violet, et
// la sauge de Russell rouge, même si « blanc » et « pourpre » apparaissent après.
const TEINTES_FLEUR = [
  [/blanc/, COULEURS.blanc],
  [/bleu|violet|lavande|mauve|lilas|pourpre/, COULEURS.violet],
  [/rose|rouge|écarlate|ecarlate|orange|corail/, COULEURS.rose],
  [/jaune/, COULEURS.jaune],
  [/vert/, COULEURS.feuilleClaire],
];

// La couleur retenue est la vraie couleur annoncée par l'espèce : blanc, violet,
// rose, jaune ou vert. Rien n'est ramené de force dans une palette décorative.
function couleurFleurDe(espece) {
  const texte = ((espece && espece.flower_colors) || '').toLowerCase();
  let couleur = COULEURS.violet;
  let position = Infinity;
  for (const [motif, teinte] of TEINTES_FLEUR) {
    const trouve = texte.match(motif);
    if (trouve && trouve.index < position) {
      position = trouve.index;
      couleur = teinte;
    }
  }
  return couleur;
}

// ===== La plante, en volume =====
//
// Une seule plante pour la zone, grande, faite de formes simples : un pot
// évasé sur sa soucoupe, une touffe de feuilles tout autour du cœur, et une
// fleur par espèce de la zone, dans la vraie couleur de ses fleurs. Les trois
// espèces sont donc toutes présentes, sans trois petites plantes à l'écran.
//
// Elle est dessinée debout dans une hauteur de 1, puis mise à l'échelle d'un
// bloc (x, y et z ensemble) : elle garde son volume. Elle pousse le long du
// tracker, de bas en haut ; les feuilles réparties tout autour du cœur la font
// changer d'aspect quand on se déplace, puisque MindAR recalcule à chaque image
// la position du tracker par rapport au téléphone.

// Des matériaux éclairés : avec des aplats, une plante en volume paraîtrait
// plate. Les facettes (flatShading) et peu de segments donnent un style
// « low poly » proche des aplats du site, et restent légers à calculer.
const MATIERE = 'roughness: 1; metalness: 0; flatShading: true';
const SEGMENTS = { 'segments-width': 10, 'segments-height': 7 };

// Les couleurs du pot, reprises des plantes dessinées du tableau de bord
const TERRE_CUITE = '#c9703e';
const TERRE_CUITE_CLAIRE = '#d98a55';
const TERREAU = '#5a3a22';
const SOUCOUPE = '#2d4863';

const HAUTEUR_PLANTE = 0.95; // la plante occupe presque toute la hauteur du tracker
// Le recul au-dessus du bois : les feuilles de derrière ne doivent pas s'enfoncer
// dans le tracker (en unités de la plante, donc proportionnel à sa taille).
const RECUL = 0.42;

// Une feuille : une sphère aplatie avec une nervure claire, accrochée au cœur
// par sa base. La monture tourne autour du cœur ; le pivot incline la feuille
// vers l'extérieur, et c'est lui qu'on abaisse quand le sol est sec.
function feuille3d(y, angle, inclinaison, longueur, largeur) {
  const monture = a('a-entity', { position: '0 ' + y.toFixed(3) + ' 0', rotation: '0 ' + angle.toFixed(1) + ' 0' });
  const pivot = a('a-entity', { rotation: '0 0 ' + inclinaison });
  const lame = a('a-sphere', {
    radius: 1, ...SEGMENTS,
    scale: (largeur / 2).toFixed(3) + ' ' + (longueur / 2).toFixed(3) + ' 0.016',
    position: '0 ' + (longueur / 2).toFixed(3) + ' 0',
    material: MATIERE, color: COULEURS.feuille,
  });
  const nervure = a('a-box', {
    width: 0.01, height: (longueur * 0.8).toFixed(3), depth: 0.036,
    position: '0 ' + (longueur / 2).toFixed(3) + ' 0',
    material: MATIERE, color: COULEURS.feuilleClaire,
  });
  pivot.append(lame, nervure);
  monture.append(pivot);
  monture.pivot = pivot;
  monture.lame = lame;
  monture.inclinaison = inclinaison;
  return monture;
}

// Une fleur tournée vers le tracker, donc vers la personne : six pétales
// autour d'un cœur. Le cœur reste vert sombre si les pétales sont jaunes.
function fleur3d(couleur) {
  const fleur = a('a-entity', {});
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    fleur.append(a('a-sphere', {
      radius: 0.06, ...SEGMENTS,
      scale: '1 0.75 0.35',
      position: (Math.cos(angle) * 0.065).toFixed(3) + ' ' + (Math.sin(angle) * 0.065).toFixed(3) + ' 0',
      rotation: '0 0 ' + (i * 60),
      material: MATIERE, color: couleur,
    }));
  }
  fleur.append(a('a-sphere', {
    radius: 0.042, ...SEGMENTS, scale: '1 1 0.7', position: '0 0 0.018',
    material: MATIERE, color: couleur === COULEURS.jaune ? COULEURS.foret : COULEURS.jaune,
  }));
  return fleur;
}

// Une hampe florale : une tige inclinée, une fleur à son bout
function hampe(longueur, inclinaison, couleur) {
  const pivot = a('a-entity', { position: '0 0.27 0', rotation: '0 0 ' + inclinaison });
  pivot.append(a('a-cylinder', {
    radius: 0.012, height: longueur, position: '0 ' + (longueur / 2).toFixed(3) + ' 0',
    'segments-radial': 6, material: MATIERE, color: COULEURS.foret,
  }));
  const fleur = fleur3d(couleur);
  fleur.setAttribute('position', '0 ' + longueur.toFixed(3) + ' 0.03');
  // La fleur reste face à la personne même quand sa tige penche
  fleur.setAttribute('rotation', '0 0 ' + (-inclinaison));
  pivot.append(fleur);
  return pivot;
}

// couleurs : une couleur de fleur par espèce de la zone (trois au plus)
function creerPlante(couleurs) {
  const corps = a('a-entity', {
    position: '0 0 ' + (RECUL * HAUTEUR_PLANTE).toFixed(4),
    scale: HAUTEUR_PLANTE + ' ' + HAUTEUR_PLANTE + ' ' + HAUTEUR_PLANTE,
  });

  // La soucoupe, le pot évasé, sa collerette et le terreau
  corps.append(a('a-cylinder', {
    radius: 0.16, height: 0.025, position: '0 0.0125 0', 'segments-radial': 14,
    material: MATIERE, color: SOUCOUPE,
  }));
  corps.append(a('a-cone', {
    'radius-bottom': 0.12, 'radius-top': 0.16, height: 0.2, position: '0 0.125 0',
    'segments-radial': 14, material: MATIERE, color: TERRE_CUITE,
  }));
  corps.append(a('a-cylinder', {
    radius: 0.175, height: 0.05, position: '0 0.245 0', 'segments-radial': 14,
    material: MATIERE, color: TERRE_CUITE_CLAIRE,
  }));
  corps.append(a('a-cylinder', {
    radius: 0.155, height: 0.012, position: '0 0.272 0', 'segments-radial': 14,
    material: MATIERE, color: TERREAU,
  }));

  // Neuf feuilles qui tournent autour du cœur d'un angle d'or (137,5°), la
  // disposition des vraies plantes : aucune ne cache tout à fait la suivante.
  // Les premières, plus longues, s'ouvrent davantage ; les dernières se dressent.
  const montures = [];
  for (let i = 0; i < 9; i++) {
    const f = feuille3d(0.27, i * 137.5, -62 + i * 5, 0.44 - i * 0.018, 0.15);
    corps.append(f);
    montures.push(f);
  }

  // Les hampes florales, au-dessus du feuillage : une par couleur
  const tiges = [[0.62, 0], [0.5, 16], [0.54, -15]];
  couleurs.slice(0, 3).forEach((couleur, i) => {
    corps.append(hampe(tiges[i][0], tiges[i][1], couleur));
  });

  // La zone à toucher : une boîte invisible qui englobe toute la plante
  const cible = a('a-box', {
    class: 'cliquable',
    width: 0.9, height: 1, depth: 0.8, position: '0 0.5 0',
    material: 'opacity: 0; transparent: true; depthWrite: false',
  });
  corps.append(cible);

  const plante = a('a-entity', {});
  plante.append(corps);
  plante.corps = corps;
  plante.cible = cible;
  plante.montures = montures;
  return plante;
}

// ===== La jauge d'humidité =====

// Posée sous le tracker : fond, plage correcte, remplissage, curseur.
// Chaque couche est décalée en Z pour éviter que les plans ne clignotent entre eux.
function creerJauge3d() {
  const jauge = a('a-entity', {});

  jauge.append(a('a-plane', {
    width: LARGEUR_JAUGE, height: 0.075,
    material: PLAT, color: COULEURS.prune,
  }));

  const bonne = a('a-plane', {
    width: 0.001, height: 0.075, position: '0 0 0.002',
    material: PLAT, color: COULEURS.feuilleClaire,
  });
  const remplissage = a('a-plane', {
    width: 0.001, height: 0.045, position: '0 0 0.004',
    material: PLAT, color: COULEURS.feuille,
  });
  const curseur = a('a-plane', {
    width: 0.018, height: 0.105, position: '0 0 0.006',
    material: PLAT, color: COULEURS.blanc,
  });

  jauge.append(bonne, remplissage, curseur);
  jauge.pieces = { bonne, remplissage, curseur };
  return jauge;
}

// ===== L'ancre =====

function creerAncre(cible) {
  const notre = cible.tracker.slug === MON_TRACKER;

  const ancre = a('a-entity', {
    'mindar-image-target': 'targetIndex: ' + cible.target_index,
  });

  // --- le bandeau de titre, au-dessus du tracker ---
  ancre.append(a('a-plane', {
    width: 1, height: 0.25, position: '0 0.65 0',
    material: PLAT, color: notre ? COULEURS.accent : COULEURS.prune,
  }));
  ancre.append(a('a-text', {
    value: sansAccents(notre ? cible.tracker.name : cible.tracker.group),
    align: 'center',
    width: 0.95,      // la largeur du bandeau
    'wrap-count': 30, // taille du texte : 30 caractères par ligne
    position: '0 0.65 0.01',
    color: COULEURS.blanc,
  }));

  // --- les plantes, qui montent du bas du tracker ---
  // Elles ne sont construites qu'au premier passage devant le tracker : inutile
  // de poser le feuillage des dix trackers du pack dès le chargement, et il faut
  // de toute façon attendre les fiches d'espèce pour connaître leur port.
  const jardin = a('a-entity', { position: '0 0 0' });
  ancre.append(jardin);

  // --- la jauge et sa valeur, sous le tracker ---
  const jauge = creerJauge3d();
  jauge.setAttribute('position', '0 -0.62 0.02');
  ancre.append(jauge);

  // Le texte de la valeur est posé sur l'image de la caméra : sans fond opaque,
  // il se lirait par-dessus ce que filme l'objectif, donc par-dessus n'importe
  // quoi. Le bandeau violet lui garantit 10,6:1 en toutes circonstances.
  ancre.append(a('a-plane', {
    width: 0.86, height: 0.125, position: '0 -0.75 0.015',
    material: PLAT, color: COULEURS.prune,
  }));
  const valeur = a('a-text', {
    value: '...', align: 'center', width: 0.8, 'wrap-count': 26,
    position: '0 -0.75 0.02', color: COULEURS.blanc,
  });
  ancre.append(valeur);

  // On garde la main sur les morceaux à remettre à jour quand l'API a répondu
  ancre.decor = { jardin, plantes: [], jauge, valeur };

  ancre.addEventListener('targetFound', () => trackerTrouve(cible, ancre));
  ancre.addEventListener('targetLost', () => trackerPerdu(cible));
  return ancre;
}

// ===== La mise à jour du décor avec les vraies mesures =====

// Le feuillage prend la couleur de l'état et s'affaisse quand le sol est sec.
// Les fleurs gardent la couleur de leur espèce : elles disent qui pousse dans
// la zone, pas comment va le sol. C'est la seule chose que le végétal raconte,
// et elle vient de soil_status.state.
function majVegetal(plante, etat, couleur) {
  const sec = etat === 'dry';

  plante.montures.forEach((monture, i) => {
    // Une feuille sur trois reste en vert sombre : le feuillage garde du relief
    monture.lame.setAttribute('color', i % 3 === 2 ? COULEURS.foret : couleur);
    // Sol sec : chaque feuille retombe de 60° de plus que sa position habituelle
    monture.pivot.setAttribute('rotation', '0 0 ' + (monture.inclinaison - (sec ? 60 : 0)));
  });

  // La plante se tasse un peu quand elle a soif
  const h = HAUTEUR_PLANTE;
  plante.corps.setAttribute('scale', h + ' ' + (h * (sec ? 0.88 : 1)).toFixed(4) + ' ' + h);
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

// Pose la plante de la zone, une seule fois : au premier passage devant le
// tracker. Ses fleurs prennent les couleurs des espèces de la zone, sans
// doublon (deux plants de la même espèce donnent une seule fleur de plus).
function poserPlante(decor, especes, cible) {
  if (decor.plantes.length) return;

  const couleurs = [...new Set(especes.map(couleurFleurDe))];
  const plante = creerPlante(couleurs.length ? couleurs : [COULEURS.violet]);
  // Le pied du pot au bas du tracker, la plante centrée
  plante.setAttribute('position', '0 -0.52 0.02');
  // Toucher la plante ouvre la fiche de la zone en plein écran. Elle lit les
  // dernières mesures reçues, pas celles du premier passage.
  plante.cible.addEventListener('click', () => ouvrirFiche(decor.plants, decor.especes, cible));
  decor.jardin.append(plante);
  decor.plantes.push(plante);
}

function majDecor(ancre, plants, especes, cible) {
  if (!ancre.decor) return;
  const premier = plants[0];
  const etat = etatDe(premier);
  const couleur = COULEUR_ETAT[etat] || COULEUR_ETAT.unknown;

  ancre.decor.plants = plants;
  ancre.decor.especes = especes;
  poserPlante(ancre.decor, especes, cible);
  for (const plante of ancre.decor.plantes) majVegetal(plante, etat, couleur);

  majJauge(ancre.decor.jauge, premier.soil_status);
  ancre.decor.jauge.pieces.remplissage.setAttribute('color', couleur);

  const humidite = mesure(premier, 'soil_moisture');
  ancre.decor.valeur.setAttribute('value',
    sansAccents(formater(humidite) + '  ' + ETATS[etat].mot));
  // Le texte reste blanc sur son fond vert sombre : la couleur de l'état est
  // déjà portée par le remplissage de la jauge et par le feuillage.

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

// ===== La fiche en plein écran =====
//
// Elle ne s'ouvre que quand on touche la plante : le reste du temps, rien ne
// couvre l'image de la caméra. C'est un <dialog> : le navigateur gère le plein
// écran modal, la touche Échap et le retour du focus sans une ligne de plus.

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet',
  'août', 'septembre', 'octobre', 'novembre', 'décembre'];

// Ce que la fiche botanique dit de l'espèce, en lignes « clé : valeur »
function lignesEspece(espece) {
  if (!espece) return [];
  const soin = espece.care || {};
  const lignes = [];
  const f = espece.flowering;
  if (f && f.start_month && f.end_month) {
    lignes.push(['Floraison', 'de ' + MOIS[f.start_month - 1] + ' à ' + MOIS[f.end_month - 1]]);
  }
  if (espece.flower_colors) lignes.push(['Fleurs', espece.flower_colors]);
  if (espece.height_max_cm) {
    lignes.push(['Taille adulte', espece.height_max_cm + ' cm de haut' +
      (espece.width_max_cm ? ', ' + espece.width_max_cm + ' cm de large' : '')]);
  }
  if (soin.exposure) lignes.push(['Exposition', soin.exposure]);
  if (soin.water_needs) lignes.push(['Besoins en eau', soin.water_needs]);
  if (soin.drought_tolerance) lignes.push(['Résistance à la sécheresse', soin.drought_tolerance]);
  return lignes;
}

function ouvrirFiche(plants, especes, cible) {
  const notre = cible.tracker.slug === MON_TRACKER;

  const tete = el('div', 'fiche-tete');
  const titre = el('p', 'panneau-titre');
  titre.dataset.notre = notre ? 'oui' : 'non';
  titre.append(
    el('em', null, notre ? 'Notre zone' : 'Autre groupe'),
    el('span', null, cible.tracker.name),
  );
  const fermer = el('button', 'fiche-fermer', 'Fermer');
  fermer.type = 'button';
  fermer.addEventListener('click', () => panneau.close());
  tete.append(titre, fermer);

  // D'abord le sol, commun à toute la zone ; puis chaque plant avec son espèce
  const corps = el('div', 'fiche-corps');
  corps.append(creerBlocSol(plants[0]));

  plants.forEach((plant, i) => {
    const espece = especes[i];
    const bloc = el('section', 'fiche-plant');
    bloc.append(creerCarte(plant));

    const lignes = lignesEspece(espece);
    if (lignes.length || (espece && espece.summary)) {
      const infos = el('div', 'fiche-espece');
      if (espece && espece.summary) infos.append(el('p', 'fiche-resume', espece.summary));
      const liste = el('dl', 'pli-liste');
      for (const [cle, valeur] of lignes) liste.append(el('dt', null, cle), el('dd', null, valeur));
      infos.append(liste);
      bloc.append(infos);
    }
    corps.append(bloc);
  });

  panneau.replaceChildren(tete, corps);
  if (!panneau.open) panneau.showModal();
  panneau.scrollTop = 0;
}

// ===== Le suivi des trackers =====

let visible = null; // le tracker visé en ce moment

async function trackerTrouve(cible, ancre) {
  visible = cible;
  statut.textContent = 'Touchez la plante pour ouvrir la fiche';

  const plants = await lirePlants(cible.plants);
  // Le temps que l'API réponde, on a pu viser un autre tracker
  if (visible !== cible || !plants.length) return;

  // Les fiches d'espèce donnent la taille et la couleur de chaque plante. Elles
  // sont en cache : au deuxième passage devant le même tracker, plus de requête.
  const especes = await lireEspeces(plants);
  if (visible !== cible) return;

  // Le décor 3D et la fiche lisent les mêmes données : ils ne peuvent pas diverger
  majDecor(ancre, plants, especes, cible);
}

// Perdre le tracker ne ferme pas une fiche ouverte : on la lit en baissant le
// téléphone, et elle disparaîtrait au moment où l'on commence à lire.
function trackerPerdu(cible) {
  if (visible !== cible) return;
  visible = null;
  statut.textContent = 'Visez un tracker du jardin';
}

scene.addEventListener('arError', () => {
  statut.textContent = 'Caméra inaccessible : autorisez-la et vérifiez que la page est en HTTPS.';
});

demarrerAR();
