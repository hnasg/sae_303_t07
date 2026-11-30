const scene = document.querySelector('a-scene');
const statut = document.querySelector('#statut');
const panneau = document.querySelector('#panneau');

// La palette du décor 3D, en dur : A-Frame ne lit pas les variables CSS.
// Elle est volontairement plus lumineuse que celle du tableau de bord : ces
// aplats sont posés sur l'image de la caméra, pas sur du blanc.
const COULEURS = {
  foret: '#1d3a2b',        // le vert sombre : tiges, cernes, bandeaux
  feuille: '#3f8f63',      // le vert du feuillage au repos
  feuilleClaire: '#8dbfa3', // les plages claires sur le vert sombre
  vert: '#277a4d',        // le bandeau de notre tracker (blanc dessus : 5,3:1)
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

// Échelle du décor : 1 cm de plante vaut 0,0042 unité. Les hauteurs relatives
// des espèces sont donc exactes entre elles (l'euphorbe à 150 cm est bien deux
// fois plus haute que la scabieuse à 80), sans occuper tout l'écran.
const UNITE_CM = 0.0042;
const ETALEMENT = 0.55; // les touffes adultes se chevauchent : on les resserre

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

// Le port de la plante, déduit de sa fiche : aucun nom d'espèce n'est écrit en
// dur, donc les trackers des autres groupes sont dessinés aussi bien que le nôtre.
function formeDe(espece) {
  if (!espece) return 'touffe';
  const hauteur = espece.height_max_cm || 100;
  const largeur = espece.width_max_cm || hauteur;
  if (espece.plant_type === 'succulente') return 'rosette';
  if (espece.plant_type === 'arbuste') return 'buisson';
  if (largeur / hauteur < 0.5) return 'hampe';  // haute et étroite, comme l'iris
  if (hauteur >= 120) return 'touffe';          // tiges dressées, comme l'euphorbe
  return 'coussin';                             // touffe arrondie et basse
}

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

// Les dimensions de la plante dans le repère du tracker
function tailleDe(espece) {
  const hauteurCm = (espece && espece.height_max_cm) || 100;
  const largeurCm = (espece && espece.width_max_cm) || hauteurCm;
  return {
    hauteur: hauteurCm * UNITE_CM,
    largeur: largeurCm * UNITE_CM * ETALEMENT,
  };
}

// ===== Les briques du végétal, en primitives A-Frame =====

// Une masse de feuillage : un cercle aplati en ellipse. C'est la brique de base
// des buissons et des coussins, et elle reste un aplat, comme dans le dessin.
function masse(largeur, hauteur, x, y, z) {
  return a('a-circle', {
    radius: 1,
    scale: (largeur / 2).toFixed(4) + ' ' + (hauteur / 2).toFixed(4) + ' 1',
    position: x.toFixed(4) + ' ' + y.toFixed(4) + ' ' + (z || 0).toFixed(4),
    material: PLAT, color: COULEURS.feuille,
  });
}

// Une feuille attachée à un point : la monture porte l'inclinaison, l'ellipse est
// décalée de sa demi-hauteur pour que sa base touche le point d'attache.
function feuille(longueur, largeur, x, y, z) {
  const monture = a('a-entity', {
    position: x.toFixed(4) + ' ' + y.toFixed(4) + ' ' + (z || 0).toFixed(4),
  });
  const lame = a('a-circle', {
    radius: 1,
    scale: (largeur / 2).toFixed(4) + ' ' + (longueur / 2).toFixed(4) + ' 1',
    position: '0 ' + (longueur / 2).toFixed(4) + ' 0',
    material: PLAT, color: COULEURS.feuille,
  });
  monture.append(lame);
  monture.lame = lame;
  return monture;
}

// Une tige : un rectangle fin en vert sombre, pivotant autour de sa base
function tige(hauteur, epaisseur, x, angle, z) {
  const pivot = a('a-entity', {
    position: x.toFixed(4) + ' 0 ' + (z || 0).toFixed(4),
    rotation: '0 0 ' + angle,
  });
  pivot.append(a('a-plane', {
    width: epaisseur, height: hauteur,
    position: '0 ' + (hauteur / 2).toFixed(4) + ' 0',
    material: PLAT, color: COULEURS.foret,
  }));
  pivot.hauteur = hauteur;
  return pivot;
}

// Le cerne d'une fleur déborde de 24 % : il faut en tenir compte pour que le
// sommet d'une plante coiffée d'une fleur tombe quand même pile sur 1.
const CERNE = 1.24;

// Une fleur : un disque de la couleur de l'espèce posé sur un disque vert sombre
// un peu plus grand. Ce cerne la détache du feuillage même quand l'état du sol
// donne à celui-ci la même teinte — le ciste a des fleurs roses, et « sec »
// colore le feuillage en terre cuite : sans cerne, ses fleurs s'y fondraient.
function fleur(taille, x, y, z, couleur) {
  const groupe = a('a-entity', {
    position: x.toFixed(4) + ' ' + y.toFixed(4) + ' ' + z.toFixed(4),
  });
  groupe.append(a('a-circle', {
    radius: 1,
    scale: (taille / 2 * CERNE).toFixed(4) + ' ' + (taille / 2 * CERNE).toFixed(4) + ' 1',
    material: PLAT, color: COULEURS.foret,
  }));
  const disque = a('a-circle', {
    radius: 1,
    scale: (taille / 2).toFixed(4) + ' ' + (taille / 2).toFixed(4) + ' 1',
    position: '0 0 0.001',
    material: PLAT, color: couleur,
  });
  groupe.append(disque);
  groupe.disque = disque;
  return groupe;
}

// ===== Les cinq silhouettes =====
//
// Toutes sont dessinées dans un carré de HAUTEUR 1, le sommet de la plante
// touchant exactement y = 1. « l » est la largeur adulte rapportée à la hauteur
// adulte (width_max_cm / height_max_cm). La mise à l'échelle se fait ensuite en
// une fois dans creerPlante() : les hauteurs relatives entre espèces sont donc
// exactement celles de l'API, sans qu'une silhouette dépasse plus qu'une autre.

// Arbuste : un tronc court et un dôme de masses qui se chevauchent.
// Chez nous : le Ciste de Crète, 100 cm, fleurs roses.
function creerBuisson(l, couleurFleur) {
  const plante = a('a-entity', {});
  const feuillage = [], montures = [], fleurs = [];

  plante.append(a('a-plane', {
    width: l * 0.07, height: 0.45,
    position: '0 0.22 0',
    material: PLAT, color: COULEURS.foret,
  }));

  // La masse principale est centrée à 0,66 et fait 0,68 de haut : son sommet
  // tombe pile sur 1.
  const masses = [
    [l * 0.98, 0.68, 0, 0.66, 0.004],
    [l * 0.62, 0.44, -l * 0.28, 0.42, 0.002],
    [l * 0.58, 0.40, l * 0.30, 0.46, 0.006],
  ];
  for (const [ml, mh, mx, my, mz] of masses) {
    const m = masse(ml, mh, mx, my, mz);
    plante.append(m); feuillage.push(m);
  }

  // Quelques feuilles en bordure : elles retombent quand le sol est sec
  for (let i = 0; i < 4; i++) {
    const cote = i % 2 === 0 ? -1 : 1;
    const f = feuille(0.18, 0.09, cote * l * 0.42, 0.34 + i * 0.09, 0.008);
    f.cote = cote;
    plante.append(f); montures.push(f); feuillage.push(f.lame);
  }

  const rayon = l * 0.08;
  for (const [fx, fy] of [[-l * 0.2, 0.74], [l * 0.24, 0.64], [0, 0.86 - rayon * CERNE]]) {
    const o = fleur(rayon * 2, fx, fy, 0.012, couleurFleur);
    plante.append(o); fleurs.push(o);
  }

  plante.feuillage = feuillage; plante.montures = montures; plante.fleurs = fleurs;
  return plante;
}

// Tiges dressées coiffées d'une inflorescence ronde.
// Chez nous : l'Euphorbe characias, 150 cm, bractées jaune-vert.
function creerTouffe(l, couleurFleur) {
  const plante = a('a-entity', {});
  const feuillage = [], montures = [], fleurs = [];

  const rayonTete = l * 0.15;
  const nombre = 4;
  for (let i = 0; i < nombre; i++) {
    const part = nombre > 1 ? i / (nombre - 1) - 0.5 : 0; // de -0,5 à 0,5
    // Les tiges hautes sont calculées pour que le sommet de leur capitule soit à 1
    const hauteurTige = (i % 2 ? 1 : 0.82) - rayonTete * CERNE;
    const t = tige(hauteurTige, l * 0.05, part * l * 0.5, (part * 24).toFixed(1), i * 0.003);
    plante.append(t);

    const cote = i % 2 === 0 ? -1 : 1;
    const f = feuille(0.16, 0.055, 0, hauteurTige * 0.5, 0.002);
    f.cote = cote;
    t.append(f); montures.push(f); feuillage.push(f.lame);

    const tete = fleur(rayonTete * 2, 0, hauteurTige, 0.004, couleurFleur);
    t.append(tete); fleurs.push(tete);
  }

  plante.feuillage = feuillage; plante.montures = montures; plante.fleurs = fleurs;
  return plante;
}

// Coussin bas surmonté de capitules sur tiges fines.
// Chez nous : la Scabieuse de Crète, 80 cm, capitules bleu lavande.
function creerCoussin(l, couleurFleur) {
  const plante = a('a-entity', {});
  const feuillage = [], montures = [], fleurs = [];

  const masses = [
    [l * 1.0, 0.46, 0, 0.2, 0.004],
    [l * 0.6, 0.3, -l * 0.34, 0.14, 0.002],
    [l * 0.56, 0.28, l * 0.36, 0.15, 0.006],
  ];
  for (const [ml, mh, mx, my, mz] of masses) {
    const m = masse(ml, mh, mx, my, mz);
    plante.append(m); feuillage.push(m);
  }

  const base = 0.16;          // les tiges partent du coussin, pas du sol
  const rayonCapitule = l * 0.1;
  const nombre = 4;
  for (let i = 0; i < nombre; i++) {
    const part = nombre > 1 ? i / (nombre - 1) - 0.5 : 0;
    const hauteurTige = (i % 2 ? 1 : 0.84) - base - rayonCapitule * CERNE;
    const t = tige(hauteurTige, l * 0.035, part * l * 0.56, (part * 20).toFixed(1), 0.008 + i * 0.002);
    t.setAttribute('position',
      (part * l * 0.56).toFixed(4) + ' ' + base + ' ' + (0.008 + i * 0.002).toFixed(4));
    plante.append(t);

    const capitule = fleur(rayonCapitule * 2, 0, hauteurTige, 0.002, couleurFleur);
    t.append(capitule); fleurs.push(capitule);
  }

  plante.feuillage = feuillage; plante.montures = montures; plante.fleurs = fleurs;
  return plante;
}

// Rosette basse et étalée : les succulentes du jardin
function creerRosette(l, couleurFleur) {
  const plante = a('a-entity', {});
  const feuillage = [], montures = [], fleurs = [];

  const base = 0.06;
  const nombre = 7;
  for (let i = 0; i < nombre; i++) {
    const angle = -70 + (i / (nombre - 1)) * 140;
    // La feuille du milieu est verticale : c'est elle qui atteint 1
    const f = feuille(1 - base, l * 0.22, 0, base, 0.002 + i * 0.001);
    f.setAttribute('rotation', '0 0 ' + angle.toFixed(1));
    f.cote = angle < 0 ? -1 : 1;
    f.fixe = true; // une rosette ne retombe pas : ses feuilles sont déjà étalées
    plante.append(f); montures.push(f); feuillage.push(f.lame);
  }

  const o = fleur(l * 0.22, 0, 0.8, 0.01, couleurFleur);
  plante.append(o); fleurs.push(o);

  plante.feuillage = feuillage; plante.montures = montures; plante.fleurs = fleurs;
  return plante;
}

// Haute et étroite : feuilles en glaive et une fleur au sommet, comme l'iris
function creerHampe(l, couleurFleur) {
  const plante = a('a-entity', {});
  const feuillage = [], montures = [], fleurs = [];

  const nombre = 3;
  for (let i = 0; i < nombre; i++) {
    const part = nombre > 1 ? i / (nombre - 1) - 0.5 : 0;
    const f = feuille(0.72 + (i % 2) * 0.12, l * 0.34, part * l * 0.5, 0, 0.002 + i * 0.001);
    f.cote = part < 0 ? -1 : 1;
    plante.append(f); montures.push(f); feuillage.push(f.lame);
  }

  const rayon = l * 0.25;
  const hauteurTige = 1 - rayon * CERNE;
  const t = tige(hauteurTige, l * 0.12, 0, 0, 0.006);
  plante.append(t);
  const o = fleur(rayon * 2, 0, hauteurTige, 0.008, couleurFleur);
  plante.append(o); fleurs.push(o);

  plante.feuillage = feuillage; plante.montures = montures; plante.fleurs = fleurs;
  return plante;
}

const SILHOUETTES = {
  buisson: creerBuisson,
  touffe: creerTouffe,
  coussin: creerCoussin,
  rosette: creerRosette,
  hampe: creerHampe,
};

// Fabrique la plante correspondant à une fiche d'espèce. Si l'API n'a pas
// répondu pour cette espèce, on retombe sur la touffe, qui convient à tout.
// L'entité rendue est un conteneur : sa mise à l'échelle sert au rang du massif,
// celle de la silhouette qu'il porte sert à la taille adulte et à l'affaissement.
function creerPlante(espece) {
  const forme = formeDe(espece);
  const construire = SILHOUETTES[forme] || creerTouffe;
  const { hauteur, largeur } = tailleDe(espece);

  const silhouette = construire(largeur / hauteur, couleurFleurDe(espece));
  silhouette.setAttribute('scale', hauteur.toFixed(4) + ' ' + hauteur.toFixed(4) + ' 1');

  const plante = a('a-entity', {});
  plante.append(silhouette);
  plante.silhouette = silhouette;
  plante.hauteur = hauteur;
  plante.forme = forme;
  plante.feuillage = silhouette.feuillage;
  plante.montures = silhouette.montures;
  plante.fleurs = silhouette.fleurs;
  return plante;
}

// ===== La jauge d'humidité =====

// Posée sous le tracker : fond, plage correcte, remplissage, curseur.
// Chaque couche est décalée en Z pour éviter que les plans ne clignotent entre eux.
function creerJauge3d() {
  const jauge = a('a-entity', {});

  jauge.append(a('a-plane', {
    width: LARGEUR_JAUGE, height: 0.075,
    material: PLAT, color: COULEURS.foret,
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
    material: PLAT, color: notre ? COULEURS.vert : COULEURS.foret,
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
  // quoi. Le bandeau vert sombre lui garantit 12,4:1 en toutes circonstances.
  ancre.append(a('a-plane', {
    width: 0.86, height: 0.125, position: '0 -0.75 0.015',
    material: PLAT, color: COULEURS.foret,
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
// Les fleurs gardent la couleur de leur espèce : elles disent qui est la plante,
// pas comment elle va. C'est la seule chose que le végétal raconte, et elle
// vient de soil_status.state.
function majVegetal(plante, etat, couleur) {
  const sec = etat === 'dry';

  plante.feuillage.forEach((noeud, i) => {
    // Une masse sur trois reste en vert sombre, comme les feuillages du dessin
    noeud.setAttribute('color', i % 3 === 2 ? COULEURS.foret : couleur);
  });

  for (const monture of plante.montures) {
    if (monture.fixe) continue;
    const angle = monture.cote * (sec ? -118 : -38);
    monture.setAttribute('rotation', '0 0 ' + angle);
  }

  // La plante se tasse un peu quand elle a soif. L'échelle est posée sur la
  // silhouette, pas sur le conteneur, qui porte déjà celle du rang du massif.
  const h = plante.hauteur;
  plante.silhouette.setAttribute('scale',
    h.toFixed(4) + ' ' + (h * (sec ? 0.86 : 1)).toFixed(4) + ' 1');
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

// Pose une plante par plant de la zone, chacune avec la silhouette de son espèce,
// en un rang si elles tiennent, en deux rangs au-delà de cinq : le tracker fait
// 10 cm, un rang de dix plantes se chevaucherait. Le rang du fond est plus petit
// et plus haut, comme dans un massif.
function peuplerJardin(decor, plants, especes) {
  if (decor.plantes.length || !plants.length) return;

  const deuxRangs = plants.length > 5;
  const coupe = deuxRangs ? Math.ceil(plants.length / 2) : plants.length;
  const rangs = deuxRangs
    ? [{ de: 0, a: coupe, y: -0.30, z: 0.015, echelle: 0.74 },
       { de: coupe, a: plants.length, y: -0.46, z: 0.035, echelle: 1 }]
    : [{ de: 0, a: plants.length, y: -0.46, z: 0.025, echelle: 1 }];

  for (const rang of rangs) {
    const nombre = rang.a - rang.de;
    const pas = nombre > 1 ? 0.64 / (nombre - 1) : 0;
    for (let i = 0; i < nombre; i++) {
      const indice = rang.de + i;
      const x = nombre > 1 ? -0.32 + i * pas : 0;
      const plante = creerPlante(especes[indice]);
      plante.setAttribute('position',
        x.toFixed(3) + ' ' + rang.y + ' ' + (rang.z + i * 0.003).toFixed(3));
      plante.setAttribute('scale', rang.echelle + ' ' + rang.echelle + ' 1');
      plante.code = plants[indice].code;
      decor.jardin.append(plante);
      decor.plantes.push(plante);
    }
  }
}

function majDecor(ancre, plants, especes) {
  if (!ancre.decor) return;
  const premier = plants[0];
  const etat = etatDe(premier);
  const couleur = COULEUR_ETAT[etat] || COULEUR_ETAT.unknown;

  peuplerJardin(ancre.decor, plants, especes);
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

  // Le panneau n'attend pas la botanique : il s'affiche avec les mesures
  panneau.append(creerBlocSol(plants[0]));

  const bloc = el('section', 'plants');
  bloc.append(el('h2', 'plants-titre', plants.length > 1 ? 'Les plants' : 'Le plant'));
  const grille = el('div', 'grille');
  grille.append(...plants.map(creerCarte));
  bloc.append(grille);
  panneau.append(bloc);

  // Les fiches d'espèce donnent le port de chaque plante. Elles sont en cache :
  // au deuxième passage devant le même tracker, il n'y a plus de requête.
  const especes = await lireEspeces(plants);
  if (visible !== cible) return;

  // Le décor 3D et le panneau lisent la même fiche : ils ne peuvent pas diverger
  majDecor(ancre, plants, especes);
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
