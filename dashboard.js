const titre = document.querySelector('#titre');
const surtitre = document.querySelector('.accueil-sur');
const contenu = document.querySelector('#contenu');
const pilules = document.querySelectorAll('.pilule[data-onglet]');

// Ce que la personne a choisi : l'onglet, la mesure affichée dans chaque
// bascule, la façon de voir le Dashboard. Tout vit en dehors des fonctions
// d'affichage : la page se reconstruit toutes les minutes, et sans ça elle
// reviendrait aux choix par défaut sous les doigts de la personne.
const choix = { sol: 'soil_moisture', conductivite: 'soil_EC', vue: 'barres' };

// ===== Les cinq mesures de la sonde =====
//
// Pour chacune : son nom, ce qu'elle mesure, le nombre de décimales qui a du
// sens, et les mots du verdict. « bas » et « haut » disent sous ou au-dessus
// de la plage de référence ; la couleur dit si c'est le côté sec (terre cuite)
// ou le côté humide/froid (bleu).
const MESURES = {
  soil_moisture: {
    nom: 'Humidité', legende: 'humidité du sol', decimales: 1, plage: 'correct',
    couleurs: { bas: 'dry', haut: 'wet' },
    mots: { ok: ETATS.ok, bas: ETATS.dry, haut: ETATS.wet },
  },
  soil_temperature: {
    nom: 'Température', legende: 'température du sol', decimales: 1, plage: 'supporté',
    couleurs: { bas: 'wet', haut: 'dry' },
    mots: {
      ok: { titre: 'Température correcte', phrase: 'Le sol reste dans ce que supportent, en moyenne, les plantes du jardin.' },
      bas: { titre: 'Le sol est froid', phrase: 'Les racines tournent au ralenti : on évite d’arroser.' },
      haut: { titre: 'Le sol est chaud', phrase: 'Les racines souffrent de la chaleur : un paillage aiderait.' },
    },
  },
  soil_EC: {
    nom: 'Conductivité', legende: 'conductivité du sol', decimales: 2, plage: 'repère',
    couleurs: { bas: 'ok', haut: 'dry' },
    mots: {
      ok: { titre: 'Sol peu salé', phrase: 'Peu de sels dissous dans la terre : rien à signaler.' },
      haut: { titre: 'Sol chargé en sels', phrase: 'Trop de sels dissous : pas d’engrais, et un arrosage à l’eau claire.' },
    },
  },
  soil_pore_EC: {
    nom: 'Cond. de l’eau', legende: 'conductivité de l’eau du sol', decimales: 2, plage: 'repère',
    couleurs: { bas: 'ok', haut: 'dry' },
    mots: {
      ok: { titre: 'Eau du sol peu salée', phrase: 'L’eau autour des racines reste douce : rien à signaler.' },
      haut: { titre: 'Eau du sol salée', phrase: 'L’eau autour des racines est chargée en sels : pas d’engrais.' },
    },
  },
  epsilon: {
    nom: 'Permittivité', legende: 'permittivité diélectrique, sans unité', decimales: 1, plage: 'correct',
    couleurs: { bas: 'dry', haut: 'wet' },
    mots: {
      ok: { titre: 'Permittivité correcte', phrase: 'Elle traduit une humidité dans la bonne plage.' },
      bas: { titre: 'Permittivité basse', phrase: 'Elle traduit un sol trop sec.' },
      haut: { titre: 'Permittivité haute', phrase: 'Elle traduit un sol détrempé.' },
    },
  },
};
const METRIQUES = Object.keys(MESURES);

// ===== Les plages de référence =====

// La permittivité est ce que la sonde mesure vraiment : l'humidité en est
// déduite par la formule de Topp (1980). On vérifie : 7,4 donne 13,5 %, et la
// sonde annonce 13,4 %. On s'en sert dans l'autre sens, pour traduire la plage
// d'humidité correcte en plage de permittivité.
function toppHumidite(e) {
  return -0.053 + 0.0292 * e - 0.00055 * e ** 2 + 0.0000043 * e ** 3;
}
function toppPermittivite(humidite) {
  let bas = 1, haut = 80; // de l'air à l'eau pure
  for (let i = 0; i < 40; i++) {
    const milieu = (bas + haut) / 2;
    if (toppHumidite(milieu) < humidite) bas = milieu; else haut = milieu;
  }
  return Math.round(((bas + haut) / 2) * 10) / 10;
}

// Une plage { min, max } par mesure, pour le jardin entier.
// - Humidité et température : la plage MOYENNE des plantes du jardin, d'après
//   la fiche botanique de leur espèce (chaque plant compte pour un). On compare
//   une mesure moyenne à une plage moyenne. La plage commune à toutes les
//   espèces serait trop étroite pour servir (18 à 20 % d'humidité : la menthe
//   veut beaucoup d'eau, les succulentes presque pas).
// - Conductivités : l'API n'en donne pas. Ce sont des repères agronomiques
//   courants, à ajuster si l'enseignant en fournit d'autres : un sol devient
//   « salé » vers 4 mS/cm en extrait saturé, soit environ 8 mS/cm dans l'eau
//   du sol ; la conductivité globale d'un sol sain reste sous 2 mS/cm.
// - Permittivité : la plage d'humidité traduite par Topp.
const REPERES_CONDUCTIVITE = { soil_EC: { min: 0, max: 2 }, soil_pore_EC: { min: 0, max: 8 } };

const arrondi1 = (v) => Math.round(v * 10) / 10;

// La plage moyenne d'un champ de la fiche d'espèce (care.soil_moisture_pct…)
function plageMoyenne(plants, especes, champ) {
  const plages = plants
    .map((p) => especes.get(p.species.slug))
    .map((e) => e && e.care && e.care[champ])
    .filter(Boolean);
  if (!plages.length) return null;
  const moyenne = (cle) => arrondi1(plages.reduce((s, p) => s + p[cle], 0) / plages.length);
  return { min: moyenne('min'), max: moyenne('max') };
}

function reperesJardin(plants, especes) {
  const reperes = { ...REPERES_CONDUCTIVITE };
  const humidite = plageMoyenne(plants, especes, 'soil_moisture_pct');
  if (humidite) {
    reperes.soil_moisture = humidite;
    reperes.epsilon = { min: toppPermittivite(humidite.min / 100), max: toppPermittivite(humidite.max / 100) };
  }
  const temperature = plageMoyenne(plants, especes, 'soil_temperature_c');
  if (temperature) reperes.soil_temperature = temperature;
  return reperes;
}

// Tout ce qu'il faut pour afficher une mesure, rassemblé une fois pour toutes
function lecture(cle, zone) {
  const conf = MESURES[cle];
  const m = mesure(zone.plant, cle);
  const repere = zone.reperes[cle] || null;

  let juge = 'inconnu';
  if (m && m.v !== null) {
    if (cle === 'soil_moisture') {
      // L'humidité prend le verdict calculé sur la moyenne du jardin (voir chargerJardin)
      juge = { ok: 'ok', dry: 'bas', wet: 'haut' }[etatDe(zone.plant)] || 'inconnu';
    } else if (repere) {
      juge = m.v < repere.min ? 'bas' : m.v > repere.max ? 'haut' : 'ok';
    }
  }

  return {
    cle, conf, m, repere, juge,
    historique: zone.historiques[cle] || null,
    couleur: juge === 'ok' ? 'ok' : juge === 'inconnu' ? 'unknown' : conf.couleurs[juge],
    mots: conf.mots[juge] || ETATS.unknown,
  };
}

// ===== Petites pièces =====

// Une fenêtre : un cadre vert pâle, un titre si besoin, un contenu blanc
function fenetre(classe, nom, note) {
  const carte = el('article', 'c ' + classe);
  if (nom) {
    const barre = el('div', 'c-entete');
    const titres = el('div', 'c-titres');
    titres.append(el('h2', 'c-titre', nom));
    if (note) titres.append(el('span', 'c-note', note));
    barre.append(titres);
    carte.append(barre);
  }
  const corps = el('div', 'c-contenu');
  carte.append(corps);
  return { carte, corps };
}

// La grande bascule au-dessus d'une fenêtre : « Humidité | Température »
function creerBascule(nom, cles, choisie, quandChoisir) {
  const bascule = el('div', 'bascule');
  bascule.setAttribute('role', 'group');
  bascule.setAttribute('aria-label', nom);
  for (const cle of cles) {
    const bouton = el('button', 'bascule-bouton', MESURES[cle].nom);
    bouton.type = 'button';
    bouton.setAttribute('aria-pressed', cle === choisie ? 'true' : 'false');
    bouton.addEventListener('click', () => quandChoisir(cle));
    bascule.append(bouton);
  }
  return bascule;
}

// « correct : 5–25 % », « supporté : 3–35 °C », « repère : 0–2 mS/cm »
function pastillePlage(l) {
  if (!l.repere) return null;
  const unite = l.m && l.m.unit ? ' ' + l.m.unit : '';
  const n = (v) => v.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
  return el('span', 'pastille pastille--clair',
    l.conf.plage + ' : ' + n(l.repere.min) + '–' + n(l.repere.max) + unite);
}

function dateReleve(l) {
  if (!l.m || !l.m.t) return null;
  const date = document.createElement('time');
  date.dateTime = l.m.t;
  date.textContent = 'Relevé ' + depuis(l.m.t);
  date.className = 'verdict-quand';
  return date;
}

// Le verdict : l'aplat de couleur et la phrase qui dit quoi faire
function verdict(l, avecValeur) {
  const bloc = el('div', 'zone-resume');
  if (avecValeur) {
    // Le chiffre en grand, l'unité à côté en plus petit : on lit d'abord la valeur
    const valeur = el('p', 'verdict-valeur');
    if (!l.m || l.m.v === null) valeur.textContent = '—';
    else {
      valeur.textContent = nombre(l.m.v);
      if (l.m.unit) valeur.append(el('span', 'verdict-unite', l.m.unit));
    }
    bloc.append(el('p', 'verdict-mesure', l.conf.legende), valeur);
  }
  bloc.append(el('p', 'verdict-titre', l.mots.titre), el('p', 'verdict-phrase', l.mots.phrase));
  return bloc;
}

// Trois lignes sous le verdict : la plage, la variation, l'heure du relevé.
// Ce sont les questions qu'on se pose juste après avoir lu le chiffre.
const QUAND_COURT = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});
function listeResume(l) {
  const liste = el('dl', 'resume-liste');
  const ligne = (cle, valeur, classe) => {
    const rang = el('div', classe);
    rang.append(el('dt', null, cle), el('dd', null, valeur));
    liste.append(rang);
  };
  const unite = l.m && l.m.unit ? ' ' + l.m.unit : '';
  if (l.repere) {
    const nomPlage = { correct: 'Plage correcte', supporté: 'Plage supportée', repère: 'Repère' }[l.conf.plage] || 'Plage';
    ligne(nomPlage, nombre(l.repere.min) + ' – ' + nombre(l.repere.max) + unite);
  }
  const tendance = creerTendance(l.historique, l.conf.decimales);
  if (tendance) {
    ligne('Sur 24 h', tendance.textContent.replace(' sur 24 h', ''), 'resume-tendance');
  }
  if (l.m && l.m.t) ligne('Dernier relevé', QUAND_COURT.format(new Date(l.m.t)));
  return liste.childElementCount ? liste : null;
}

// ===== Onglet Dashboard : humidité ou température =====
//
// Une mesure à la fois, choisie par la bascule. À gauche ce qu'il faut savoir,
// à droite la même mesure vue en barres (cycle de la journée) ou sur la
// réglette (sa place dans la plage de référence).

const VUES = {
  barres: { nom: 'Barres', construire: (l) => creerBarres(l.historique, l.repere) },
  plage: { nom: 'Plage', construire: (l) => creerPlage(l.repere, l.m, l.conf.nom) },
};

function carteMesure(l) {
  const { carte, corps } = fenetre('c--mesure');
  carte.dataset.sol = l.couleur;
  carte.setAttribute('aria-label', l.conf.nom);

  const resume = verdict(l, true);
  const liste = listeResume(l);
  if (liste) resume.append(liste);
  const quand = dateReleve(l);
  if (quand) resume.append(quand);

  const vue = el('div', 'vue');
  const corpsVue = el('div', 'vue-corps');
  corpsVue.id = 'vue-' + l.cle;

  // Les vues sont construites d'avance : la bascule est immédiate, et on sait
  // tout de suite lesquelles sont possibles (sans historique, pas de barres).
  const pretes = {};
  for (const nom of Object.keys(VUES)) {
    const noeud = VUES[nom].construire(l);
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
  const titreVue = el('h2', 'vue-titre', l.conf.nom + (l.historique ? ' sur 24 h' : ''));
  if (l.m && l.m.unit) titreVue.append(el('span', null, 'en ' + l.m.unit));
  tete.append(titreVue);
  const reglages = el('div', 'vue-reglages');
  const tendance = creerTendance(l.historique, l.conf.decimales);
  if (tendance) reglages.append(tendance);
  if (possibles.length > 1) {
    const groupe = el('div', 'vue-choix');
    groupe.setAttribute('role', 'group');
    groupe.setAttribute('aria-label', 'Façon de voir la mesure');
    for (const nom of possibles) {
      const bouton = el('button', 'vue-bouton', VUES[nom].nom);
      bouton.type = 'button';
      bouton.dataset.vue = nom;
      bouton.setAttribute('aria-controls', corpsVue.id);
      bouton.addEventListener('click', () => { choix.vue = nom; afficher(nom); });
      boutons.push(bouton);
      groupe.append(bouton);
    }
    reglages.append(groupe);
  }
  if (reglages.childElementCount) tete.append(reglages);
  vue.append(tete);

  vue.append(corpsVue);
  if (possibles.length) afficher(pretes[choix.vue] ? choix.vue : possibles[0]);

  // La légende de la bande de fond et des hachures
  const plage = pastillePlage(l);
  if (plage) {
    const pied = el('p', 'vue-pied');
    pied.append(plage);
    vue.append(pied);
  }

  const haut = el('div', 'zone-haut');
  haut.append(resume, vue);
  corps.append(haut);
  return carte;
}

function ongletTableau(zone) {
  const bloc = el('div', 'bloc');
  const dessiner = () => {
    bloc.replaceChildren(
      creerBascule('Mesure affichée', ['soil_moisture', 'soil_temperature'], choix.sol, (cle) => {
        choix.sol = cle;
        dessiner();
        // La bascule vient d'être reconstruite : on rend le focus au bouton choisi
        bloc.querySelector('.bascule-bouton[aria-pressed="true"]').focus();
      }),
      carteMesure(lecture(choix.sol, zone)),
    );
  };
  dessiner();
  return [bloc];
}

// ===== Onglet Données =====

// La permittivité : une réglette, et ce qu'elle veut dire en humidité
function cartePermittivite(zone) {
  const l = lecture('epsilon', zone);
  const { carte, corps } = fenetre('c--permittivite', l.conf.nom);
  carte.dataset.sol = l.couleur;

  const haut = el('div', 'perm-haut');
  haut.append(verdict(l, true));
  const tendance = creerTendance(l.historique, l.conf.decimales);
  if (tendance) haut.append(tendance);
  corps.append(haut);

  const plage = creerPlage(l.repere, l.m, l.conf.nom);
  if (plage) corps.append(plage);

  // Les infos qui donnent un sens au chiffre : une permittivité seule ne
  // parle à personne, une humidité et deux repères physiques, si.
  const infos = el('dl', 'perm-infos');
  const ligne = (cle, valeur) => infos.append(el('dt', null, cle), el('dd', null, valeur));
  if (l.m && l.m.v !== null) {
    const humidite = Math.round(toppHumidite(l.m.v) * 1000) / 10;
    ligne('Humidité correspondante', '≈ ' + nombre(humidite, '%') + ' (formule de Topp)');
  }
  const sol = zone.plant.soil_status;
  if (l.repere && sol) {
    ligne('Plage correcte', nombre(l.repere.min) + ' à ' + nombre(l.repere.max) +
      ', soit ' + sol.min + ' à ' + sol.max + ' ' + sol.unit + ' d’humidité');
  }
  ligne('Repères', 'air 1 · sol sec 3 à 5 · eau 80');
  corps.append(infos);

  const pied = el('div', 'perm-pied');
  const pastille = pastillePlage(l);
  if (pastille) pied.append(pastille);
  const quand = dateReleve(l);
  if (quand) pied.append(quand);
  corps.append(pied);
  return carte;
}

// Les deux conductivités, une à la fois, avec l'anneau pour seul graphique
function carteConductivite(l) {
  const { carte, corps } = fenetre('c--conductivite');
  carte.dataset.sol = l.couleur;
  carte.setAttribute('aria-label', l.conf.nom);

  const cadran = el('div', 'cadran');
  const centre = el('div', 'cadran-centre');
  centre.append(el('strong', null, formater(l.m)), el('span', null, l.conf.legende));
  cadran.append(creerAnneau(l.repere, l.m, l.conf.nom), centre);
  corps.append(cadran, verdict(l, false));

  const pied = el('div', 'cond-pied');
  const tendance = creerTendance(l.historique, l.conf.decimales);
  if (tendance) pied.append(tendance);
  const plage = pastillePlage(l);
  if (plage) pied.append(plage);
  corps.append(pied);

  const quand = dateReleve(l);
  if (quand) corps.append(quand);
  return carte;
}

// Les détails qu'on ne regarde pas tous les jours : d'où viennent les moyennes
function carteDetails(jardin) {
  const { plant, sondes, plants, parcelles } = jardin;
  const { carte, corps } = fenetre('c--details', 'Détails');
  carte.dataset.sol = etatDe(plant);
  const sol = plant.soil_status;

  const sections = [];
  sections.push(['Sondes', sondes.map((s) =>
    [s.name, s.parcelles + (s.parcelles > 1 ? ' parcelles' : ' parcelle')])]);
  if (sol) {
    sections.push(['Plage correcte', [
      ['Minimum moyen', nombre(sol.min, sol.unit)],
      ['Maximum moyen', nombre(sol.max, sol.unit)],
      ['Humidité moyenne', nombre(sol.moisture, sol.unit)],
    ]]);
  }
  // Les espèces du jardin, avec leur nombre de plants, de la plus présente à la moins présente
  const especes = new Map();
  for (const p of plants) especes.set(p.species.common_name, (especes.get(p.species.common_name) || 0) + 1);
  sections.push(['Espèces', [...especes].sort((x, y) => y[1] - x[1])
    .map(([nom, nombre]) => [nom, nombre + (nombre > 1 ? ' plants' : ' plant')])]);
  sections.push(['Calcul', [
    ['Parcelles', parcelles + ', de T01 à T' + String(parcelles).padStart(2, '0')],
    ['Plants', String(plants.length)],
    ['Moyenne', 'une voix par parcelle'],
  ]]);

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

function ongletDonnees(zone) {
  const grille = el('div', 'donnees');

  const conductivite = el('div', 'bloc donnees-cond');
  const dessiner = () => {
    conductivite.replaceChildren(
      creerBascule('Conductivité affichée', ['soil_EC', 'soil_pore_EC'], choix.conductivite, (cle) => {
        choix.conductivite = cle;
        dessiner();
        conductivite.querySelector('.bascule-bouton[aria-pressed="true"]').focus();
      }),
      carteConductivite(lecture(choix.conductivite, zone)),
    );
  };
  dessiner();

  grille.append(cartePermittivite(zone), conductivite, carteDetails(zone));
  return [grille];
}

// ===== Onglet Plantes =====

// Une illustration par espèce, reconnue à son nom latin : la fiche garde son
// dessin même si l'API change l'ordre des plants ou leur surnom.
const ILLUSTRATIONS = [
  [/cistus/i, 'illu-ciste.svg'],             // Ciste de Crète
  [/euphorbia/i, 'illu-euphorbe.svg'],       // Euphorbe characias
  [/lomelosia|scabiosa/i, 'illu-scabieuse.svg'], // Scabieuse de Crète
];

function illustrationDe(plant) {
  const latin = [plant.species.scientific_name, plant.species.display_name].join(' ');
  const trouvee = ILLUSTRATIONS.find(([motif]) => motif.test(latin));
  return trouvee ? trouvee[1] : null;
}

// La fiche du dashboard : celle de commun.js, plus l'illustration, posée entre
// le nom latin et la parcelle. Purement décorative : le texte dit déjà tout.
function carteIllustree(plant) {
  const carte = creerCarte(plant);
  const src = illustrationDe(plant);
  if (src) {
    // Une image de fond plutôt qu'un <img> : elle n'impose pas sa hauteur à la
    // fiche, elle remplit seulement la place qui reste.
    const image = el('div', 'carte-illu');
    image.style.backgroundImage = 'url(' + src + ')';
    image.setAttribute('aria-hidden', 'true');
    carte.insertBefore(image, carte.querySelector('.carte-lieu, .carte-code'));
  }
  return carte;
}

// La fiche d'un plant sur le dashboard : celle de commun.js, avec sa parcelle
// complète (« T04 · Sud-centre-est · parcelle C1 ») puisque tout le jardin est
// affiché ; les plants de notre parcelle gardent en plus leur illustration.
function carteJardin(plant, illustree) {
  const carte = illustree ? carteIllustree(plant) : creerCarte(plant);
  const lieu = carte.querySelector('.carte-lieu');
  if (lieu && plant.tracker) lieu.textContent = plant.tracker.name + ' · ' + lieu.textContent;
  return carte;
}

// Deux grilles : nos trois plants en grand avec leur dessin, puis tous les
// autres plants du jardin, en fiches compactes sans dessin, parcelle par parcelle.
function ongletPlantes(jardin) {
  const notres = jardin.plants.filter((p) => p.tracker && p.tracker.slug === MON_TRACKER);
  const autres = jardin.plants
    .filter((p) => !notres.includes(p))
    .sort((x, y) => (x.tracker ? x.tracker.slug : '').localeCompare(y.tracker ? y.tracker.slug : '')
      || x.code.localeCompare(y.code));

  const blocs = [];
  if (notres.length) {
    const notre = el('section', 'plantes-groupe plantes-groupe--notre');
    const grille = el('div', 'grille grille--plantes');
    grille.append(...notres.map((p) => carteJardin(p, true)));
    notre.append(el('h2', 'plantes-titre', 'Notre parcelle · ' + notres.length + ' plants'), grille);
    blocs.push(notre);
  }
  if (autres.length) {
    const reste = el('section', 'plantes-groupe');
    const grille = el('div', 'grille grille--jardin');
    grille.append(...autres.map((p) => carteJardin(p, false)));
    reste.append(el('h2', 'plantes-titre', 'Le reste du jardin · ' + autres.length + ' plants'), grille);
    blocs.push(reste);
  }
  return blocs;
}

// ===== Les onglets =====
// Trois vues d'une même page : l'adresse (#donnees, #plantes) dit laquelle
// montrer. Le bouton « précédent » du navigateur et le rechargement marchent
// donc comme sur des pages séparées, sans tout recharger depuis l'API.

const ONGLETS = { tableau: ongletTableau, donnees: ongletDonnees, plantes: ongletPlantes };

function ongletDemande() {
  const nom = location.hash.slice(1);
  return ONGLETS[nom] ? nom : 'tableau';
}

function montrerOnglet() {
  const actif = ongletDemande();
  for (const pilule of pilules) {
    const oui = pilule.dataset.onglet === actif;
    pilule.classList.toggle('pilule--active', oui);
    if (oui) pilule.setAttribute('aria-current', 'page');
    else pilule.removeAttribute('aria-current');
  }
  for (const section of contenu.querySelectorAll('.onglet')) {
    section.hidden = section.dataset.onglet !== actif;
  }
}

// Une animation d'apparition, jouée une fois puis retirée : le
// rafraîchissement de chaque minute reconstruit la page sans la rejouer.
function jouerApparition(noeud, classe) {
  noeud.classList.remove(classe);
  void noeud.offsetWidth; // relance l'animation si elle tournait encore
  noeud.classList.add(classe);
  clearTimeout(noeud.minuteurApparition);
  noeud.minuteurApparition = setTimeout(() => noeud.classList.remove(classe), 1800);
}

window.addEventListener('hashchange', () => {
  montrerOnglet();
  const section = contenu.querySelector('.onglet:not([hidden])');
  if (section) jouerApparition(section, 'onglet--entree');
});

// ===== Le menu déroulant =====
// Les onglets restent en ligne tant qu'ils tiennent, centrés entre le logo et
// le bord. Sinon ils passent dans un menu « Menu ». On mesure la place réelle
// plutôt que de fixer une largeur d'écran : la taille du texte varie d'un
// téléphone à l'autre, et l'utilisateur peut l'agrandir.

const nav = document.querySelector('.nav');
const menuBouton = document.querySelector('.menu-bouton');
const menuOnglets = document.querySelector('#menu-onglets');
const logo = nav.querySelector('.logo');

function ouvrirMenu(oui) {
  nav.classList.toggle('nav--ouvert', oui);
  menuBouton.setAttribute('aria-expanded', oui ? 'true' : 'false');
}

function ajusterMenu() {
  // On mesure toujours la barre dépliée : repliée, elle n'a plus de largeur.
  // Les deux changements de classe ont lieu dans la même image : aucun clignotement.
  nav.classList.remove('nav--replie');
  const besoin = menuOnglets.scrollWidth;
  // Centrés, les onglets ont la place laissée par le logo… des deux côtés
  const place = nav.clientWidth - 2 * (logo.offsetWidth + 10);
  const replie = besoin > place;
  nav.classList.toggle('nav--replie', replie);
  if (!replie) ouvrirMenu(false);
}

menuBouton.addEventListener('click', () => ouvrirMenu(!nav.classList.contains('nav--ouvert')));
// Choisir un onglet referme le menu
menuOnglets.addEventListener('click', (evenement) => {
  if (evenement.target.closest('.pilule')) ouvrirMenu(false);
});
// Échap ou un clic ailleurs le referment aussi
document.addEventListener('keydown', (evenement) => {
  if (evenement.key === 'Escape' && nav.classList.contains('nav--ouvert')) {
    ouvrirMenu(false);
    menuBouton.focus();
  }
});
document.addEventListener('click', (evenement) => {
  if (!nav.contains(evenement.target)) ouvrirMenu(false);
});

window.addEventListener('resize', ajusterMenu);
ajusterMenu();
// Les polices peuvent arriver après le premier calcul et élargir les onglets
if (document.fonts) document.fonts.ready.then(ajusterMenu);

// La fiche Permittivité remplit le premier écran : le CSS a besoin de savoir
// où commence le contenu, sous le menu et le titre (variable --haut-entete).
function mesurerEntete() {
  const haut = contenu.getBoundingClientRect().top + window.scrollY;
  document.documentElement.style.setProperty('--haut-entete', Math.round(haut) + 'px');
}
window.addEventListener('resize', mesurerEntete);

// ===== Le chargement : la moyenne de tout le jardin =====
//
// Hors du mode AR, le site montre le jardin entier : chaque mesure est la
// moyenne des dix parcelles. Une parcelle n'a qu'une sonde, mais une sonde
// couvre plusieurs parcelles (la sonde 1 en couvre quatre) : chaque sonde est
// donc pondérée par son nombre de parcelles, pour que chaque parcelle compte
// pour une voix. Les mesures d'une sonde partagée comptent ainsi autant de
// fois qu'elle couvre de parcelles.
//
// Les requêtes : voir « Ce qui n'a pas besoin d'être relu chaque minute » plus bas.

// La moyenne pondérée de valeurs { v, poids } ; null si aucune n'a été reçue
function moyennePonderee(valeurs) {
  const recues = valeurs.filter((x) => x.v !== null && x.v !== undefined);
  const poids = recues.reduce((s, x) => s + x.poids, 0);
  if (!poids) return null;
  return recues.reduce((s, x) => s + x.v * x.poids, 0) / poids;
}

// Arrondie au nombre de décimales qui a du sens pour la mesure
function arrondiMesure(v, cle) {
  if (v === null) return null;
  const facteur = 10 ** MESURES[cle].decimales;
  return Math.round(v * facteur) / facteur;
}

// Les dernières mesures moyennes, au même format que plant.latest : toutes
// les fonctions d'affichage les lisent comme celles d'un plant
function derniersMoyens(sondes) {
  return METRIQUES.map((cle) => {
    const avec = sondes
      .map((s) => ({ s, m: (s.latest || []).find((x) => x.sensor === cle) }))
      .filter((x) => x.m);
    const v = moyennePonderee(avec.map(({ s, m }) => ({ v: m.v, poids: s.parcelles })));
    // La date affichée est celle du relevé le plus récent
    const dates = avec.map(({ m }) => m.t).filter(Boolean).sort();
    return {
      sensor: cle,
      label: avec.length ? avec[0].m.label : MESURES[cle].nom,
      unit: avec.length ? avec[0].m.unit : null,
      v: arrondiMesure(v, cle),
      t: dates.length ? dates[dates.length - 1] : null,
    };
  });
}

// L'historique moyen d'une mesure : heure par heure, la moyenne pondérée des
// sondes qui ont envoyé quelque chose à cette heure-là
function historiqueMoyen(series, sondes, cle) {
  const heures = new Map();
  series.forEach((serie, i) => {
    if (!serie || !serie.points) return;
    for (const p of serie.points) {
      if (!heures.has(p.t)) heures.set(p.t, []);
      heures.get(p.t).push({ v: p.v, poids: sondes[i].parcelles });
    }
  });
  const modele = series.find((s) => s && s.points);
  if (!modele) return null;
  return {
    sensor: cle, unit: modele.unit, interval: modele.interval,
    points: [...heures]
      .sort((x, y) => x[0].localeCompare(y[0]))
      .map(([t, valeurs]) => ({ t, v: arrondiMesure(moyennePonderee(valeurs), cle) })),
  };
}

// ===== Ce qui n'a pas besoin d'être relu chaque minute =====
//
// L'API accepte 120 requêtes par minute et par adresse. Seules les dernières
// mesures des sondes changent d'une minute à l'autre : le reste est gardé.
// - La liste des plants : relue toutes les 30 minutes (les plantations ne
//   bougent pas pendant une visite).
// - Les historiques : un point par heure, donc relus toutes les 15 minutes.
// - Les fiches d'espèce : une fois par visite (cache de commun.js).
// En régime normal, il ne reste que 3 requêtes par minute, une par sonde.
// Si une relecture échoue, on garde la version précédente.

const DUREE_PLANTS = 30 * 60 * 1000;
const DUREE_HISTORIQUE = 15 * 60 * 1000;

let plantsEnCache = null;
let plantsLus = 0;
async function plantsDuJardin() {
  if (!plantsEnCache || Date.now() - plantsLus > DUREE_PLANTS) {
    try {
      plantsEnCache = await lireApi('/plants');
      plantsLus = Date.now();
    } catch (erreur) {
      if (!plantsEnCache) throw erreur; // sans liste du tout, impossible d'afficher
    }
  }
  return plantsEnCache;
}

const historiquesEnCache = new Map(); // « sonde|mesure » → { serie, lu }
async function historiqueDe(id, cle) {
  const cleCache = id + '|' + cle;
  const connu = historiquesEnCache.get(cleCache);
  if (connu && Date.now() - connu.lu < DUREE_HISTORIQUE) return connu.serie;
  try {
    const serie = await lireHistorique(id, cle);
    historiquesEnCache.set(cleCache, { serie, lu: Date.now() });
    return serie;
  } catch {
    // Refusé ou injoignable : l'ancienne série s'il y en a une, sinon pas de barres
    return connu ? connu.serie : null;
  }
}

// Tout ce que les onglets affichent, pour le jardin entier
async function chargerJardin() {
  const plants = await plantsDuJardin();

  // Les sondes du jardin, et les parcelles que chacune couvre
  const parcellesParSonde = new Map();
  for (const p of plants) {
    if (!p.device || !p.tracker) continue;
    if (!parcellesParSonde.has(p.device.device_id)) parcellesParSonde.set(p.device.device_id, new Set());
    parcellesParSonde.get(p.device.device_id).add(p.tracker.slug);
  }
  const ids = [...parcellesParSonde.keys()].sort();
  const parcelles = new Set(plants.filter((p) => p.tracker).map((p) => p.tracker.slug)).size;
  const slugs = [...new Set(plants.map((p) => p.species.slug))];

  // Tout part en parallèle. Un historique qui échoue n'empêche rien : la
  // mesure s'affiche, simplement sans ses barres.
  const [details, series, fiches] = await Promise.all([
    Promise.all(ids.map((id) => lireApi('/devices/' + id))),
    Promise.all(ids.map((id) => Promise.all(METRIQUES.map((cle) => historiqueDe(id, cle))))),
    Promise.all(slugs.map(lireEspece)),
  ]);
  const sondes = details.map((d, i) => ({ ...d, parcelles: parcellesParSonde.get(ids[i]).size }));
  const especes = new Map(slugs.map((s, i) => [s, fiches[i]]));
  const reperes = reperesJardin(plants, especes);

  // Un « plant moyen » : ses dernières mesures, et l'état du sol jugé sur la
  // plage d'humidité moyenne des plantes du jardin
  const latest = derniersMoyens(sondes);
  const humidite = latest.find((m) => m.sensor === 'soil_moisture');
  const plage = reperes.soil_moisture;
  let etat = null;
  if (plage) {
    const v = humidite ? humidite.v : null;
    etat = {
      state: v === null ? 'unknown' : v < plage.min ? 'dry' : v > plage.max ? 'wet' : 'ok',
      moisture: v, unit: '%', min: plage.min, max: plage.max,
      measured_at: humidite ? humidite.t : null,
    };
  }
  const historiques = Object.fromEntries(METRIQUES.map((cle, j) =>
    [cle, historiqueMoyen(series.map((s) => s[j]), sondes, cle)]));

  return { plant: { latest, soil_status: etat }, plants, sondes, parcelles, historiques, reperes };
}

async function afficherTableauDeBord() {
  try {
    const jardin = await chargerJardin();
    titre.textContent = 'Tout le jardin';
    document.title = 'T07 · Tout le jardin';
    surtitre.textContent = 'Jardin de l’IUT · moyenne des ' + jardin.parcelles + ' parcelles';

    const sections = Object.entries(ONGLETS).map(([nom, construire]) => {
      const section = el('section', 'onglet onglet--' + nom);
      section.dataset.onglet = nom;
      section.append(...construire(jardin));
      return section;
    });
    const premiereFois = !contenu.querySelector('.onglet');
    contenu.replaceChildren(...sections);
    montrerOnglet();
    if (premiereFois) jouerApparition(contenu, 'apparition');
    mesurerEntete();
  } catch (erreur) {
    console.error(erreur);
    // Refusé pour cause de quota (429) : on réessaie après le délai que l'API
    // demande ; sinon au bout de 10 secondes. Pas une minute : c'était trop long.
    const secondes = erreur.attente ? erreur.attente + 1 : 10;
    const raison = erreur.statut === 429
      ? 'L’API du jardin est très sollicitée'
      : 'L’API du jardin ne répond pas';
    // Un rafraîchissement raté ne doit pas effacer ce qui est déjà affiché :
    // on garde les dernières valeurs connues et on prévient en haut de page.
    if (contenu.querySelector('.onglet')) {
      if (!contenu.querySelector('.hors-ligne')) {
        contenu.prepend(el('p', 'message hors-ligne', 'Mesures momentanément indisponibles.'));
      }
    } else {
      titre.textContent = 'Chargement…';
      contenu.replaceChildren(
        el('p', 'message', raison + ' : nouvel essai dans ' + secondes + ' secondes.'),
      );
    }
    return secondes * 1000;
  }
  return 60 * 1000; // les sondes n'envoient pas plus souvent
}

// Les rafraîchissements s'enchaînent : le suivant ne part qu'une fois le
// précédent terminé. Avec un setInterval, une API lente ferait se chevaucher
// deux chargements, et doublerait les requêtes.
async function rafraichir() {
  const attente = await afficherTableauDeBord();
  setTimeout(rafraichir, attente);
}
rafraichir();
