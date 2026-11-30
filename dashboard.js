const titre = document.querySelector('#titre');
const stats = document.querySelector('#stats');
const compteurs = document.querySelector('#compteurs');
const contenu = document.querySelector('#contenu');

// Regroupe les plants par sonde : les mesures sont celles du sol, pas celles
// d'un plant en particulier, donc une sonde = un jeu de fenêtres.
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

// ===== La fenêtre =====
// Un cadre lavande, une barre de titre avec les trois boutons du dessin,
// et un contenu sur fond indigo. Toutes les cartes passent par là.
function fenetre(classe, nom, note) {
  const carte = el('article', 'c ' + classe);

  const barre = el('div', 'c-entete');
  const titres = el('div', 'c-titres');
  titres.append(el('h2', 'c-titre', nom));
  if (note) titres.append(el('span', 'c-note', note));

  // Décoratifs : ils imitent les boutons de fenêtre du dessin et n'ont aucune
  // action, donc ils sont masqués aux lecteurs d'écran.
  const boutons = el('div', 'c-boutons');
  boutons.setAttribute('aria-hidden', 'true');
  for (const signe of ['–', '□', '✕']) boutons.append(el('i', null, signe));

  barre.append(titres, boutons);

  const corps = el('div', 'c-contenu');
  carte.append(barre, corps);
  return { carte, corps };
}

// Le feuillage du dessin : des aplats francs, sans contour ni dégradé
function creerFeuillage() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'feuillage');
  svg.setAttribute('viewBox', '0 0 170 150');
  svg.setAttribute('aria-hidden', 'true');

  const feuille = (rotation, echelle, couleur, dx) => {
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('transform',
      'translate(' + (95 + dx) + ' 150) rotate(' + rotation + ') scale(' + echelle + ')');
    const forme = document.createElementNS(NS, 'path');
    forme.setAttribute('d', 'M0,0 C-34,-26 -34,-66 0,-92 C34,-66 34,-26 0,0 Z');
    forme.setAttribute('fill', couleur);
    const nervure = document.createElementNS(NS, 'path');
    nervure.setAttribute('d', 'M0,-6 L0,-84');
    nervure.setAttribute('stroke', 'var(--papier)');
    nervure.setAttribute('stroke-width', '3');
    nervure.setAttribute('fill', 'none');
    g.append(forme, nervure);
    return g;
  };

  svg.append(
    feuille(-52, 0.9, 'var(--foret)', -28),
    feuille(34, 0.78, 'var(--feuille-claire)', 26),
    feuille(-10, 1.05, 'var(--etat)', 0),
  );
  return svg;
}

// ===== La ligne de chiffres sous le titre =====

function remplirStats(plant, historique) {
  const etat = etatDe(plant);
  const sol = plant.soil_status;

  const bloc = el('div', 'stats-ligne');
  bloc.dataset.sol = etat;

  const ajouter = (libelle, noeud) => {
    const item = el('div', 'stat');
    item.append(el('span', 'stat-nom', libelle), noeud);
    bloc.append(item);
    return item;
  };

  ajouter('Humidité', el('span', 'pastille pastille--sombre', formater(mesure(plant, 'soil_moisture'))));
  ajouter('Température', el('span', 'pastille pastille--accent', formater(mesure(plant, 'soil_temperature'))));

  // La zone hachurée reprend la plage correcte annoncée par l'API
  if (sol) {
    const haut = hautEchelle(sol, [sol.moisture]);
    const piste = el('div', 'stat-piste');
    const bonne = el('div', 'stat-bonne');
    bonne.style.left = (sol.min / haut) * 100 + '%';
    bonne.style.width = ((sol.max - sol.min) / haut) * 100 + '%';
    const curseur = el('div', 'stat-curseur');
    curseur.style.left = Math.min(100, (sol.moisture / haut) * 100) + '%';
    piste.append(bonne, curseur);
    ajouter('Plage correcte ' + sol.min + '–' + sol.max + ' ' + sol.unit, piste)
      .classList.add('stat--large');
  }

  ajouter('État', el('span', 'pastille pastille--clair', ETATS[etat].mot));

  const tendance = creerTendance(historique);
  if (tendance) ajouter('Tendance', tendance);

  stats.replaceChildren(bloc);
}

function remplirCompteurs(plants) {
  const capteurs = plants[0] ? plants[0].latest.length : 0;
  const chiffres = [
    [String(plants.length), plants.length > 1 ? 'Plants' : 'Plant'],
    [String(capteurs), capteurs > 1 ? 'Capteurs' : 'Capteur'],
    ['24 h', 'Suivi'],
  ];
  compteurs.replaceChildren(...chiffres.map(([valeur, nom]) => {
    const item = el('div', 'compteur');
    item.append(el('strong', null, valeur), el('span', null, nom));
    return item;
  }));
}

// ===== Les fenêtres =====

// Fenêtre haute à gauche : le verdict, en grand, avec le feuillage du dessin
function carteVerdict(plant) {
  const etat = etatDe(plant);
  const mots = ETATS[etat];
  const sol = plant.soil_status;
  const humidite = mesure(plant, 'soil_moisture');

  const { carte, corps } = fenetre('c--verdict', 'Notre zone');
  carte.dataset.sol = etat;

  const haut = el('div');
  haut.append(
    el('p', 'verdict-valeur', formater(humidite)),
    el('p', 'verdict-mesure', 'humidité du sol'),
  );

  const bas = el('div');
  bas.append(el('p', 'verdict-titre', mots.titre), el('p', 'verdict-phrase', mots.phrase));

  const quand = (sol && sol.measured_at) || (humidite && humidite.t);
  if (quand) {
    const date = document.createElement('time');
    date.dateTime = quand;
    date.textContent = 'Relevé ' + depuis(quand);
    date.className = 'verdict-quand';
    bas.append(date);
  }

  corps.append(creerFeuillage(), haut, bas);
  return carte;
}

// Fenêtre des barres : l'humidité des 24 dernières heures
function carteHistorique(plant, historique) {
  const { carte, corps } = fenetre('c--barres', 'Humidité', 'sur 24 h');
  carte.dataset.sol = etatDe(plant);

  const barres = creerBarres(historique, plant.soil_status);
  corps.append(barres || el('p', 'discret', 'Pas d’historique disponible pour cette sonde.'));
  return carte;
}

// Fenêtre de l'anneau : la même valeur, lue autrement
function carteAnneau(plant) {
  const { carte, corps } = fenetre('c--anneau', 'Niveau', 'maintenant');
  carte.dataset.sol = etatDe(plant);
  const sol = plant.soil_status;

  const cadran = el('div', 'cadran');
  const centre = el('div', 'cadran-centre');
  centre.append(
    el('strong', null, formater(mesure(plant, 'soil_moisture'))),
    el('span', null, 'humidité du sol'),
  );
  cadran.append(creerAnneau(sol), centre);

  const pied = el('div', 'cadran-pied');
  if (sol) {
    pied.append(el('span', 'pastille pastille--clair',
      'correct : ' + sol.min + '–' + sol.max + ' ' + sol.unit));
  }
  const lien = el('a', 'rond rond--sombre');
  lien.href = 'ar.html';
  lien.setAttribute('aria-label', 'Voir cette zone en réalité augmentée');
  lien.append(el('span', null, '◎'));
  pied.append(lien);

  corps.append(cadran, pied);
  return carte;
}

// Fenêtre haute à droite : la place du sol sur l'échelle, puis le détail des capteurs
function carteCapteurs(plant, sonde) {
  const etat = etatDe(plant);
  const { carte, corps } = fenetre('c--capteurs', 'Sonde', sonde ? sonde.name : '—');
  carte.dataset.sol = etat;
  const sol = plant.soil_status;

  // Les trois zones de l'échelle : celle où l'on se trouve est pleine, les autres en sourdine
  if (sol) {
    const haut = hautEchelle(sol, [sol.moisture]);
    // L'unité n'est écrite qu'une fois, au milieu : les segments extrêmes sont
    // étroits et « > 25 % » s'y afficherait tronqué.
    const segments = [
      { cle: 'dry', texte: '< ' + sol.min, part: sol.min / haut },
      { cle: 'ok', texte: sol.min + '–' + sol.max + ' ' + sol.unit, part: (sol.max - sol.min) / haut },
      { cle: 'wet', texte: '> ' + sol.max, part: (haut - sol.max) / haut },
    ];
    const noms = el('div', 'segments-noms');
    const barre = el('div', 'segments');
    for (const segment of segments) {
      const nom = el('span', null, segment.texte);
      nom.style.flex = segment.part;
      noms.append(nom);

      const part = el('div', 'segment');
      part.style.flex = segment.part;
      part.dataset.actif = segment.cle === etat ? 'oui' : 'non';
      part.dataset.zone = segment.cle;
      if (segment.cle === etat) part.textContent = ETATS[etat].mot;
      barre.append(part);
    }
    corps.append(noms, barre);
  }

  // Le panneau bleu nuit : le détail brut, pour qui veut les chiffres
  const sombre = el('div', 'panneau-sombre');
  const tete = el('div', 'sombre-tete');
  const recus = plant.latest.filter((m) => m.v !== null).length;
  tete.append(el('h3', null, 'Relevés'), el('span', 'sombre-compte', recus + '/' + plant.latest.length));
  sombre.append(tete, creerListeCapteurs(plant));
  corps.append(sombre);

  return carte;
}

// Fenêtre du bas à gauche : les détails qu'on ne regarde pas tous les jours
function carteDetails(plant, sonde, plants) {
  const { carte, corps } = fenetre('c--details', 'Détails');
  carte.dataset.sol = etatDe(plant);
  const sol = plant.soil_status;

  const sections = [];
  if (sonde) {
    sections.push(['Sonde', [
      ['Nom', sonde.name],
      ['Identifiant', sonde.device_id],
      ['Type', sonde.kind],
    ]]);
  }
  if (sol) {
    sections.push(['Plage correcte', [
      ['Minimum', sol.min + ' ' + sol.unit],
      ['Maximum', sol.max + ' ' + sol.unit],
      ['Mesure', sol.moisture + ' ' + sol.unit],
    ]]);
  }
  sections.push(['Espèces', plants.map((p) => [p.name, p.species.common_name])]);
  if (plant.location && plant.location.note) {
    sections.push(['Emplacement', [['Zone', plant.location.note]]]);
  }

  sections.forEach(([nom, lignes], i) => {
    const pli = document.createElement('details');
    pli.className = 'pli';
    if (i === 0) pli.open = true;
    const tete = document.createElement('summary');
    tete.append(el('span', null, nom), el('span', 'pli-chevron', '⌄'));
    pli.append(tete);

    const liste = el('dl', 'pli-liste');
    for (const [cle, valeur] of lignes) {
      liste.append(el('dt', null, cle), el('dd', null, String(valeur)));
    }
    pli.append(liste);
    corps.append(pli);
  });

  return carte;
}

// Fenêtre du bas : les plants de la zone
function cartePlants(plants) {
  const { carte, corps } = fenetre(
    'c--plants',
    plants.length > 1 ? 'Nos plants' : 'Notre plant',
    plants.length + (plants.length > 1 ? ' fiches' : ' fiche'),
  );
  const grille = el('div', 'grille');
  grille.append(...plants.map(creerCarte));
  corps.append(grille);
  return carte;
}

function creerZone(zone, historique) {
  const premier = zone.plants[0];
  const section = el('section', 'zone');
  section.append(
    carteVerdict(premier),
    carteHistorique(premier, historique),
    carteAnneau(premier),
    carteCapteurs(premier, zone.sonde),
    carteDetails(premier, zone.sonde, zone.plants),
    cartePlants(zone.plants),
  );
  return section;
}

// ===== Le chargement =====

async function afficherTableauDeBord() {
  try {
    const tracker = await lireApi('/ar/trackers/' + MON_TRACKER);
    titre.textContent = tracker.name;

    const plants = await lirePlants(tracker.plants);
    const zones = grouperParSonde(plants);

    // Une série par sonde, en parallèle. Si l'historique échoue, les fenêtres
    // s'affichent quand même : c'est un bonus, pas le cœur de l'information.
    const historiques = await Promise.all(
      zones.map((zone) => (zone.deviceId ? lireHistorique(zone.deviceId).catch(() => null) : null)),
    );

    remplirStats(plants[0], historiques[0]);
    remplirCompteurs(plants);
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
