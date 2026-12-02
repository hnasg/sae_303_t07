// ===== Réglages du groupe : ce sont les seules lignes à adapter =====
const API = 'https://web-mmi2.iutbeziers.fr/~damien.marill/jardin-api';
const MON_TRACKER = 't07-nord-centre-ouest'; // notre tracker : T07 · Nord centre-ouest
// Le pack du jardin : un seul fichier .mind avec les dix trackers T01 à T10.
// Notre tracker y est le n° 6 (target_index). Pour retester sans le vrai
// tracker sous la main, le pack de remplissage s'appelle 'fake-pack'.
const PACK = 'jardin';

// ===== Vocabulaire d'affichage =====

// Les mesures affichées sous l'humidité, dans cet ordre
const MESURES_SECONDAIRES = ['soil_temperature', 'soil_EC', 'soil_pore_EC', 'epsilon'];

// Les libellés de l'API sont trop longs pour une tuile : « Conductivité de l'eau du sol »
const LIBELLES_COURTS = {
  soil_moisture: 'Humidité',
  soil_temperature: 'Température',
  soil_EC: 'Conductivité',
  soil_pore_EC: 'Cond. de l’eau',
  epsilon: 'Permittivité',
};

// Une phrase par état du sol : c'est ce que quelqu'un qui passe devant le massif veut lire
const ETATS = {
  ok: { mot: 'Correct', titre: 'Le sol est correct', phrase: 'L’humidité est dans la bonne plage, rien à faire.' },
  dry: { mot: 'Sec', titre: 'Le sol est sec', phrase: 'Il faudrait arroser le massif.' },
  wet: { mot: 'Détrempé', titre: 'Le sol est détrempé', phrase: 'Trop d’eau : on laisse sécher.' },
  unknown: { mot: 'Inconnu', titre: 'État inconnu', phrase: 'La sonde n’a rien envoyé récemment.' },
};

// ===== Lecture de l'API =====

// L'API limite chaque adresse à 120 requêtes par minute. Quand elle refuse
// (code 429), elle dit combien de secondes attendre (en-tête Retry-After) :
// l'erreur garde ce délai, pour que la page réessaie au bon moment.
async function lireApi(chemin) {
  const reponse = await fetch(API + chemin);
  if (!reponse.ok) {
    const erreur = new Error(chemin + ' a répondu ' + reponse.status);
    erreur.statut = reponse.status;
    const attente = Number(reponse.headers.get('Retry-After'));
    if (attente > 0) erreur.attente = attente;
    throw erreur;
  }
  const json = await reponse.json();
  return json.data;
}

// La fiche complète de chaque plant (dernières mesures, état du sol), en parallèle
function lirePlants(plants) {
  return Promise.all(plants.map((plant) => lireApi('/plants/' + plant.code)));
}

// Une mesure sur les dernières 24 h, un point par heure : 25 barres.
// L'API n'accepte que 15m, 1h, 6h ou 1d comme intervalle, pas une valeur libre.
function lireHistorique(deviceId, metrique = 'soil_moisture') {
  return lireApi('/devices/' + deviceId + '/measurements?metric=' + metrique + '&from=-24h&interval=1h');
}

// La fiche botanique d'une espèce : port, hauteur et largeur adultes, couleur des
// fleurs. C'est ce qui donne sa silhouette à la plante en 3D.
// La fiche d'un plant ne contient que le nom de l'espèce, pas sa morphologie :
// il faut cette seconde requête. On garde la promesse en cache, donc une seule
// requête par espèce, même quand trois plants la partagent.
const CACHE_ESPECES = new Map();
function lireEspece(slug) {
  if (!CACHE_ESPECES.has(slug)) {
    // Un échec n'est pas gardé en cache : la fiche sera redemandée la fois suivante
    CACHE_ESPECES.set(slug, lireApi('/species/' + slug).catch(() => {
      CACHE_ESPECES.delete(slug);
      return null;
    }));
  }
  return CACHE_ESPECES.get(slug);
}

// Les fiches d'espèce des plants d'une zone, dans le même ordre
function lireEspeces(plants) {
  return Promise.all(plants.map((p) => (p.species && p.species.slug ? lireEspece(p.species.slug) : null)));
}

// ===== Petits outils =====

// Crée un élément avec sa classe et son texte, en une ligne
function el(balise, classe, texte) {
  const noeud = document.createElement(balise);
  if (classe) noeud.className = classe;
  if (texte !== undefined) noeud.textContent = texte;
  return noeud;
}

// Une mesure de plant.latest, par nom de capteur
function mesure(plant, capteur) {
  return plant.latest.find((m) => m.sensor === capteur) || null;
}

// « 13,7 % », et « — » quand la sonde n'a rien envoyé (v vaut alors null)
function formater(m) {
  if (!m || m.v === null) return '—';
  const nombre = m.v.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
  return m.unit ? nombre + ' ' + m.unit : nombre;
}

// « il y a 4 min », « il y a 2 h » : plus parlant qu'une date ISO
function depuis(iso) {
  const minutes = Math.round((Date.now() - new Date(iso)) / 60000);
  if (!isFinite(minutes)) return '';
  if (minutes < 1) return 'à l’instant';
  if (minutes < 60) return 'il y a ' + minutes + ' min';
  const heures = Math.round(minutes / 60);
  if (heures < 24) return 'il y a ' + heures + ' h';
  return 'il y a ' + Math.round(heures / 24) + ' j';
}

// « 08 h », pour l'axe des barres
function heureCourte(iso) {
  const d = new Date(iso);
  return String(d.getHours()).padStart(2, '0') + ' h';
}

// L'état du sol d'un plant, toujours une clé connue de ETATS
function etatDe(plant) {
  const etat = plant.soil_status && plant.soil_status.state;
  return ETATS[etat] ? etat : 'unknown';
}

// Le haut de l'échelle d'humidité : un peu au-dessus du maximum correct, pour que
// la plage verte ne remplisse pas toute la barre. 5–25 % donne une échelle 0–28,75 %.
function hautEchelle(sol, valeurs) {
  const maxMesure = valeurs && valeurs.length ? Math.max(...valeurs) : 0;
  const maxCorrect = sol ? sol.max : 0;
  return Math.max(maxCorrect, maxMesure, 1) * 1.15;
}

// L'échelle complète d'une mesure, bas compris. Le bas reste à zéro, sauf si
// une valeur passe en dessous : une température peut être négative en hiver.
function echelleDe(repere, valeurs) {
  const bas = Math.min(0, repere ? repere.min : 0, ...valeurs);
  return { bas, haut: hautEchelle(repere, valeurs) };
}
// La place d'une valeur sur l'échelle, de 0 à 100 %
function partDe(valeur, echelle) {
  const part = ((valeur - echelle.bas) / (echelle.haut - echelle.bas)) * 100;
  return Math.min(100, Math.max(0, part));
}

// « 13,4 % », « 0,08 mS/cm », « 7,4 » : la permittivité n'a pas d'unité
function nombre(v, unite) {
  const texte = v.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
  return unite ? texte + ' ' + unite : texte;
}

// ===== La jauge linéaire =====
// Une barre avec la plage correcte hachurée et un curseur sur la valeur du moment.
// Utilisée par le panneau du mode AR, où la place est comptée.
function creerJauge(sol) {
  const jauge = el('div', 'jauge');
  if (!sol || sol.moisture === null || sol.moisture === undefined) return jauge;

  const haut = hautEchelle(sol, [sol.moisture]);
  const pourcent = (valeur) => Math.min(100, Math.max(0, (valeur / haut) * 100));

  const piste = el('div', 'jauge-piste');
  const bonne = el('div', 'jauge-bonne');
  bonne.style.left = pourcent(sol.min) + '%';
  bonne.style.width = pourcent(sol.max) - pourcent(sol.min) + '%';
  const curseur = el('div', 'jauge-curseur');
  curseur.style.left = pourcent(sol.moisture) + '%';
  piste.append(bonne, curseur);

  // Une description pour les lecteurs d'écran, qui ne voient pas la barre
  piste.setAttribute('role', 'img');
  piste.setAttribute('aria-label',
    'Humidité ' + sol.moisture + ' ' + sol.unit +
    ', plage correcte de ' + sol.min + ' à ' + sol.max + ' ' + sol.unit);

  const echelle = el('div', 'jauge-echelle');
  echelle.append(
    el('span', null, '0 ' + sol.unit),
    el('span', 'jauge-plage', 'correct : ' + sol.min + '–' + sol.max + ' ' + sol.unit),
    el('span', null, Math.round(haut) + ' ' + sol.unit),
  );

  jauge.append(piste, echelle);
  return jauge;
}

// ===== La jauge annulaire =====
// Un anneau gradué tracé en SVG : aucune librairie, et il reste net à toutes les tailles.
// repere : la plage de référence { min, max } ; m : la mesure { v, unit } ;
// nom : ce qui est mesuré, pour les lecteurs d'écran.
function creerAnneau(repere, m, nom) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'anneau');
  svg.setAttribute('viewBox', '0 0 220 220');

  const valeur = m && m.v !== null ? m.v : null;
  const echelle = echelleDe(repere, valeur === null ? [] : [valeur]);
  const part = valeur === null ? 0 : partDe(valeur, echelle) / 100;

  // Les graduations : 48 petits traits, comme les minutes d'un cadran
  const graduations = document.createElementNS(NS, 'g');
  graduations.setAttribute('class', 'anneau-graduations');
  for (let i = 0; i < 48; i++) {
    const angle = (i / 48) * Math.PI * 2 - Math.PI / 2;
    const trait = document.createElementNS(NS, 'line');
    trait.setAttribute('x1', (110 + Math.cos(angle) * 68).toFixed(1));
    trait.setAttribute('y1', (110 + Math.sin(angle) * 68).toFixed(1));
    trait.setAttribute('x2', (110 + Math.cos(angle) * 74).toFixed(1));
    trait.setAttribute('y2', (110 + Math.sin(angle) * 74).toFixed(1));
    // Les graduations déjà parcourues sont marquées : on lit la proportion deux fois
    if (i / 48 < part) trait.setAttribute('class', 'atteinte');
    graduations.append(trait);
  }

  const rayon = 92;
  const tour = 2 * Math.PI * rayon;

  const piste = document.createElementNS(NS, 'circle');
  piste.setAttribute('class', 'anneau-piste');
  piste.setAttribute('cx', 110); piste.setAttribute('cy', 110); piste.setAttribute('r', rayon);

  const arc = document.createElementNS(NS, 'circle');
  arc.setAttribute('class', 'anneau-arc');
  arc.setAttribute('cx', 110); arc.setAttribute('cy', 110); arc.setAttribute('r', rayon);
  arc.setAttribute('stroke-dasharray', tour.toFixed(1));
  arc.setAttribute('stroke-dashoffset', (tour * (1 - part)).toFixed(1));
  arc.style.setProperty('--tour', tour.toFixed(1)); // le point de départ de l'animation

  svg.append(graduations, piste, arc);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', valeur === null
    ? nom + ' inconnue'
    : nom + ' ' + nombre(valeur, m.unit) + ' sur une échelle de ' +
      nombre(echelle.bas, m.unit) + ' à ' + nombre(Math.round(echelle.haut * 10) / 10, m.unit));
  return svg;
}

// ===== Les barres des 24 dernières heures =====
// Barres à base zéro, avec la plage correcte dessinée en fond : on voit à la fois
// le niveau réel et s'il est dans la bonne zone. Un axe tronqué donnerait
// l'illusion de grosses variations pour deux dixièmes de point.
// On peut cliquer chaque barre pour lire la mesure correspondante.

// Le libellé de la mesure choisie : quand, combien, et ce que ça vaut.
// La plage correcte est rappelée en toutes lettres : « 11,2 % » tout seul ne
// dit pas si c'est bien ou non, et c'est justement la question qu'on se pose.
const QUAND_LONG = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
});
function detailMesure(point, unite, repere) {
  let texte = QUAND_LONG.format(new Date(point.t)) +
    ' · ' + nombre(point.v, unite);
  if (repere) {
    if (point.v < repere.min) texte += ' · sous la plage correcte';
    else if (point.v > repere.max) texte += ' · au-dessus de la plage correcte';
    else texte += ' · dans la plage correcte';
  }
  return texte;
}

function creerBarres(historique, repere) {
  const points = ((historique && historique.points) || []).filter((p) => p.v !== null);
  if (!points.length) return null;

  // L'échelle s'arrête sur une valeur ronde, pour que l'axe tombe juste :
  // 0 – 10 – 20 – 30 plutôt que 0 – 28,75.
  const echelle = echelleDe(repere, points.map((p) => p.v));
  const pas = pasRond((echelle.haut - echelle.bas) / 3);
  echelle.haut = Math.ceil(echelle.haut / pas) * pas;
  echelle.bas = Math.floor(echelle.bas / pas) * pas;
  const unite = historique.unit || '';
  const bloc = el('div', 'barres');

  const piste = el('div', 'barres-piste');

  // La grille : une ligne fine par graduation, sa valeur à gauche
  const grille = el('div', 'barres-grille');
  grille.setAttribute('aria-hidden', 'true');
  for (let v = echelle.bas; v <= echelle.haut + pas / 2; v += pas) {
    const trait = el('span', 'grille-ligne');
    trait.style.bottom = partDe(v, echelle) + '%';
    trait.append(el('span', 'grille-valeur', nombre(Math.round(v * 100) / 100)));
    grille.append(trait);
  }
  piste.append(grille);

  // Les deux bornes de la plage correcte, en pointillés par-dessus les barres
  let bande = null;
  if (repere) {
    bande = el('div', 'barres-bande');
    bande.setAttribute('aria-hidden', 'true');
    bande.style.bottom = partDe(repere.min, echelle) + '%';
    bande.style.height = partDe(repere.max, echelle) - partDe(repere.min, echelle) + '%';
    bande.append(
      el('span', 'bande-borne bande-borne--haut', nombre(repere.max, unite)),
      el('span', 'bande-borne bande-borne--bas', nombre(repere.min, unite)),
    );
  }

  // Chaque barre est un vrai bouton : cliquable à la souris et au doigt, et
  // atteignable au clavier. La zone sensible occupe toute la hauteur de la
  // colonne, pas seulement le bâton : viser 12 px de large est déjà assez
  // difficile sur un téléphone.
  const rangee = el('div', 'barres-rangee');
  rangee.setAttribute('role', 'group');
  rangee.setAttribute('aria-label', 'Mesures heure par heure');

  const detail = el('p', 'barres-detail');
  detail.setAttribute('aria-live', 'polite');
  const colonnes = [];

  const choisir = (i) => {
    colonnes.forEach((colonne, j) => {
      colonne.dataset.choisi = i === j ? 'oui' : 'non';
      // Un seul arrêt de tabulation pour les 25 barres : on entre dans le
      // graphique, puis on le parcourt aux flèches. Vingt-cinq arrêts de
      // tabulation rendraient le reste de la page inatteignable.
      colonne.tabIndex = i === j ? 0 : -1;
    });
    detail.textContent = detailMesure(points[i], unite, repere);
  };

  points.forEach((p, i) => {
    const colonne = el('button', 'barre');
    colonne.type = 'button';
    colonne.setAttribute('aria-label',
      heureCourte(p.t) + ' : ' + nombre(p.v, unite));

    const hauteur = Math.max(3, partDe(p.v, echelle));
    const trait = el('span', 'barre-trait');
    trait.style.height = hauteur + '%';

    const bulle = el('span', 'barre-bulle', nombre(p.v, unite));
    // Au-dessus du sommet de la barre, reliée à elle par un trait fin :
    // pas en haut du graphique, sinon elle se poserait sur le titre.
    bulle.style.bottom = 'calc(' + hauteur + '% + 34px)';

    // Le rang de la barre : l'animation d'apparition les fait pousser l'une après l'autre
    colonne.style.setProperty('--i', i);
    colonne.append(trait, bulle);
    colonne.addEventListener('click', () => choisir(i));
    colonne.addEventListener('focus', () => choisir(i));
    colonnes.push(colonne);
    rangee.append(colonne);
  });

  rangee.addEventListener('keydown', (evenement) => {
    const pas = { ArrowRight: 1, ArrowLeft: -1, Home: -points.length, End: points.length }[evenement.key];
    if (!pas) return;
    evenement.preventDefault();
    const actuel = colonnes.findIndex((c) => c.dataset.choisi === 'oui');
    const vise = Math.min(points.length - 1, Math.max(0, actuel + pas));
    // On choisit explicitement avant de donner le focus : se reposer sur
    // l'événement « focus » seul laisserait le clavier sans effet si le
    // document n'a pas le focus au moment de la touche.
    choisir(vise);
    colonnes[vise].focus();
  });

  piste.append(rangee);
  if (bande) piste.append(bande);
  // La dernière mesure est choisie d'office : c'est celle qu'on vient lire.
  choisir(points.length - 1);

  bloc.append(piste, creerAxe(points), detail);
  return bloc;
}

// ===== La réglette de la plage correcte =====
// Toute l'échelle de la sonde sur une ligne : la plage correcte en hachures,
// la mesure du moment au curseur. On ne lit pas un chiffre, on lit une place —
// « au milieu du bon », « tout près du seuil bas ». C'est la seule des trois
// vues qui répond d'un coup d'œil à « est-ce qu'on est loin du problème ? ».
// repere : la plage correcte { min, max } ; m : la mesure { v, unit } ;
// nom : ce qui est mesuré, pour les lecteurs d'écran.
function creerPlage(repere, m, nom) {
  if (!repere || !m || m.v === null) return null;

  const echelle = echelleDe(repere, [m.v]);
  const part = partDe(m.v, echelle);
  const arrondi = (v) => Math.round(v * 10) / 10;

  const bloc = el('div', 'plage');
  const piste = el('div', 'plage-piste');

  const bonne = el('div', 'plage-bonne');
  bonne.style.left = partDe(repere.min, echelle) + '%';
  bonne.style.width = partDe(repere.max, echelle) - partDe(repere.min, echelle) + '%';

  const curseur = el('div', 'plage-curseur');
  curseur.style.left = part + '%';

  const bulle = el('span', 'barre-bulle plage-bulle', formater(m));
  // Centrée sur le curseur, mais jamais à cheval sur le bord : à zéro
  // le curseur est tout à gauche, et la bulle déborderait de la carte.
  bulle.style.left = 'clamp(34px, ' + part + '%, calc(100% - 34px))';

  piste.append(bonne, curseur, bulle);
  piste.setAttribute('role', 'img');
  piste.setAttribute('aria-label', nom + ' ' + nombre(m.v, m.unit) +
    ' sur une échelle de ' + nombre(arrondi(echelle.bas), m.unit) + ' à ' + nombre(arrondi(echelle.haut), m.unit) +
    ', plage correcte de ' + nombre(repere.min, m.unit) + ' à ' + nombre(repere.max, m.unit));

  const graduation = el('div', 'plage-echelle');
  graduation.append(
    el('span', null, nombre(arrondi(echelle.bas), m.unit)),
    el('span', null, nombre(Math.round(echelle.haut), m.unit)),
  );

  bloc.append(piste, graduation);
  return bloc;
}


// Un pas de graduation « rond » : 1, 2 ou 5, à la bonne puissance de dix
function pasRond(brut) {
  if (!(brut > 0)) return 1;
  const puissance = 10 ** Math.floor(Math.log10(brut));
  const n = brut / puissance;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * puissance;
}

// L’axe des heures sous les barres : une heure sur quatre,
// assez pour se repérer sans tout encombrer.
function creerAxe(points) {
  const axe = el('div', 'barres-axe');
  const dernier = points.length - 1;
  points.forEach((p, i) => {
    const montrer = i === dernier || (i % 4 === 0 && dernier - i > 2);
    axe.append(el('span', null, montrer ? heureCourte(p.t) : ''));
  });
  return axe;
}

// La variation sur la période : « ▼ −0,2 pt sur 24 h ». Un écart de
// pourcentages se dit en points ; les autres mesures gardent leur unité.
function creerTendance(historique, decimales = 1) {
  const points = ((historique && historique.points) || []).filter((p) => p.v !== null);
  if (points.length < 2) return null;

  const facteur = 10 ** decimales;
  const ecart = points[points.length - 1].v - points[0].v;
  const arrondi = Math.round(ecart * facteur) / facteur;
  const unite = historique.unit === '%' ? 'pt' : historique.unit;
  const ligne = el('p', 'tendance');
  if (arrondi === 0) {
    ligne.dataset.sens = 'stable';
    ligne.textContent = '— stable sur 24 h';
    return ligne;
  }
  ligne.dataset.sens = arrondi > 0 ? 'hausse' : 'baisse';
  ligne.textContent = (arrondi > 0 ? '▲ +' : '▼ −') + nombre(Math.abs(arrondi), unite) + ' sur 24 h';
  return ligne;
}

// ===== La liste des capteurs =====
// Reprend la forme d'une check-list : un capteur qui n'a rien envoyé reste en gris.
function creerListeCapteurs(plant) {
  const liste = el('ul', 'capteurs-liste');
  for (const m of plant.latest) {
    const ligne = el('li', 'capteur');
    ligne.dataset.recu = m.v === null ? 'non' : 'oui';

    const texte = el('div', 'capteur-texte');
    texte.append(
      el('span', 'capteur-nom', LIBELLES_COURTS[m.sensor] || m.label),
      el('span', 'capteur-heure', m.t ? depuis(m.t) : ''),
    );
    ligne.append(texte, el('span', 'capteur-valeur', formater(m)));
    liste.append(ligne);
  }
  return liste;
}

// ===== Le bloc « état du sol » compact =====
// Utilisé par le panneau du mode AR : verdict, jauge linéaire et tuiles de mesures.
function creerBlocSol(plant, historique) {
  const etat = etatDe(plant);
  const mots = ETATS[etat];
  const sol = plant.soil_status;
  const humidite = mesure(plant, 'soil_moisture');

  const bloc = el('section', 'sol-bloc');
  bloc.dataset.sol = etat;

  const haut = el('div', 'sol-haut');
  const verdict = el('div', 'sol-verdict');
  verdict.append(el('p', 'sol-titre', mots.titre), el('p', 'sol-phrase', mots.phrase));
  const chiffre = el('div', 'sol-chiffre');
  chiffre.append(el('strong', null, formater(humidite)), el('span', null, 'humidité du sol'));
  haut.append(verdict, chiffre);
  bloc.append(haut, creerJauge(sol));

  const tuiles = el('div', 'tuiles');
  for (const capteur of MESURES_SECONDAIRES) {
    const m = mesure(plant, capteur);
    if (!m) continue;
    const tuile = el('div', 'tuile');
    tuile.append(
      el('span', 'tuile-valeur', formater(m)),
      el('span', 'tuile-nom', LIBELLES_COURTS[capteur] || m.label),
    );
    tuiles.append(tuile);
  }
  if (tuiles.children.length) bloc.append(tuiles);

  const quand = (sol && sol.measured_at) || (humidite && humidite.t);
  if (quand) {
    const ligne = el('p', 'sol-quand');
    const date = document.createElement('time');
    date.dateTime = quand;
    date.textContent = depuis(quand);
    ligne.append(document.createTextNode('Relevé '), date);
    bloc.append(ligne);
  }
  return bloc;
}

// ===== La carte d'un plant =====
// Une carte d'identité : qui c'est, quelle espèce, où il est planté.
// Utilisée par le tableau de bord ET par le mode AR.
function creerCarte(plant) {
  const carte = el('article', 'carte');
  carte.dataset.sol = etatDe(plant);

  carte.append(el('h3', 'carte-nom', plant.name));
  carte.append(el('p', 'carte-espece', plant.species.common_name));

  const latin = plant.species.display_name || plant.species.scientific_name;
  if (latin) carte.append(el('p', 'carte-latin', latin));

  // location.note vaut « Zone T07 Nord centre-ouest · parcelle B2 » : la zone est
  // déjà dans le titre de la page, on ne garde que la fin, donc la parcelle.
  const note = plant.location && plant.location.note;
  if (note) carte.append(el('p', 'carte-lieu', note.split('·').pop().trim()));

  carte.append(el('p', 'carte-code', plant.code));
  return carte;
}
