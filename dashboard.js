const titre = document.querySelector('#titre');
const compteurs = document.querySelector('#compteurs');
const contenu = document.querySelector('#contenu');

// La façon de voir l'humidité que l'on a choisie. Elle vit en dehors des
// fonctions d'affichage : le tableau de bord se reconstruit toutes les minutes,
// et sans ça il reviendrait à la vue par défaut sous les doigts de la personne.
let vueChoisie = 'barres';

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
// Un cadre vert pâle, une barre de titre, un contenu blanc.
// Toutes les cartes passent par là.
function fenetre(classe, nom, note) {
  const carte = el('article', 'c ' + classe);

  const barre = el('div', 'c-entete');
  const titres = el('div', 'c-titres');
  titres.append(el('h2', 'c-titre', nom));
  if (note) titres.append(el('span', 'c-note', note));
  barre.append(titres);

  const corps = el('div', 'c-contenu');
  carte.append(barre, corps);
  return { carte, corps };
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

// ===== Les trois façons de voir l'humidité =====
//
// C'est toujours la même mesure. Les barres se comparent heure par heure, la
// réglette situe la mesure dans la plage correcte, l'anneau la situe sur toute
// l'échelle. Une seule est affichée à la fois : trois vues du même chiffre
// posées côte à côte, cela ne fait jamais que trois fois le même chiffre.

function creerCadran(plant) {
  const cadran = el('div', 'cadran');
  const centre = el('div', 'cadran-centre');
  centre.append(
    el('strong', null, formater(mesure(plant, 'soil_moisture'))),
    el('span', null, 'humidité du sol'),
  );
  cadran.append(creerAnneau(plant.soil_status), centre);
  return cadran;
}

const VUES = {
  barres: {
    nom: 'Barres',
    construire: (plant, historique) => creerBarres(historique, plant.soil_status),
  },
  plage: {
    nom: 'Plage',
    construire: (plant) => creerPlage(plant.soil_status, mesure(plant, 'soil_moisture')),
  },
  niveau: {
    nom: 'Niveau',
    construire: (plant) => creerCadran(plant),
  },
};

// ===== Les fenêtres =====

// La grande fenêtre : le verdict, et à côté l'humidité à voir de trois façons.
function carteZone(plant, historique, cle) {
  const etat = etatDe(plant);
  const mots = ETATS[etat];
  const sol = plant.soil_status;
  const humidite = mesure(plant, 'soil_moisture');

  const { carte, corps } = fenetre('c--zone', 'Notre zone');
  carte.dataset.sol = etat;

  // --- à gauche : ce qu'il faut savoir en un coup d'œil ---
  const resume = el('div', 'zone-resume');
  resume.append(
    el('p', 'verdict-valeur', formater(humidite)),
    el('p', 'verdict-mesure', 'humidité du sol'),
    el('p', 'verdict-titre', mots.titre),
    el('p', 'verdict-phrase', mots.phrase),
  );

  const quand = (sol && sol.measured_at) || (humidite && humidite.t);
  if (quand) {
    const date = document.createElement('time');
    date.dateTime = quand;
    date.textContent = 'Relevé ' + depuis(quand);
    date.className = 'verdict-quand';
    resume.append(date);
  }

  // --- à droite : la même humidité, vue autrement ---
  const vue = el('div', 'vue');
  const corpsVue = el('div', 'vue-corps');
  corpsVue.id = 'vue-' + cle;

  // Les trois vues sont construites d'avance : la bascule est alors immédiate,
  // et on sait tout de suite lesquelles sont possibles — sans historique, il ne
  // reste que l'anneau, et le choix n'a plus lieu d'être proposé.
  const pretes = {};
  for (const nom of Object.keys(VUES)) {
    const noeud = VUES[nom].construire(plant, historique);
    if (noeud) pretes[nom] = noeud;
  }
  const possibles = Object.keys(pretes);

  const boutons = [];
  const afficher = (nom) => {
    corpsVue.replaceChildren(pretes[nom]);
    for (const bouton of boutons) {
      bouton.setAttribute('aria-pressed', bouton.dataset.vue === nom ? 'true' : 'false');
    }
  };

  const tete = el('div', 'vue-tete');
  if (possibles.length > 1) {
    const choix = el('div', 'vue-choix');
    choix.setAttribute('role', 'group');
    choix.setAttribute('aria-label', 'Façon de voir l’humidité');
    for (const nom of possibles) {
      const bouton = el('button', 'vue-bouton', VUES[nom].nom);
      bouton.type = 'button';
      bouton.dataset.vue = nom;
      bouton.setAttribute('aria-controls', corpsVue.id);
      bouton.addEventListener('click', () => { vueChoisie = nom; afficher(nom); });
      boutons.push(bouton);
      choix.append(bouton);
    }
    tete.append(choix);
  }

  const tendance = creerTendance(historique);
  if (tendance) tete.append(tendance);
  if (tete.childElementCount) vue.append(tete);

  vue.append(corpsVue);
  afficher(pretes[vueChoisie] ? vueChoisie : possibles[0]);

  // La légende de la bande de fond : sans elle, on ne sait pas ce que la zone
  // colorée derrière les barres représente, ni ce que hachure la réglette.
  if (sol) {
    const pied = el('p', 'vue-pied');
    pied.append(el('span', 'pastille pastille--clair',
      'correct : ' + sol.min + '–' + sol.max + ' ' + sol.unit));
    vue.append(pied);
  }

  const haut = el('div', 'zone-haut');
  haut.append(resume, vue);
  corps.append(haut);
  return carte;
}

// Fenêtre de droite : la place du sol sur l'échelle, puis le détail des capteurs
function carteCapteurs(plant, sonde) {
  const etat = etatDe(plant);
  const { carte, corps } = fenetre('c--capteurs', 'Sonde', sonde ? sonde.name : '—');
  carte.dataset.sol = etat;
  const sol = plant.soil_status;

  // Les trois zones de l'échelle : celle où l'on se trouve est pleine, les autres pâles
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

  // Le panneau vert sombre : le détail brut, pour qui veut les chiffres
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

function creerZone(zone, historique, i) {
  const premier = zone.plants[0];
  const section = el('section', 'zone');
  section.append(
    carteZone(premier, historique, zone.deviceId || 'zone' + i),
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

    remplirCompteurs(plants);
    contenu.replaceChildren(...zones.map((zone, i) => creerZone(zone, historiques[i], i)));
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
