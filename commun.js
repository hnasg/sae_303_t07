// ===== Réglages du groupe : ce sont les seules lignes à adapter =====
const API = 'https://web-mmi2.iutbeziers.fr/~damien.marill/jardin-api';
const MON_TRACKER = 't07-nord-centre-ouest'; // notre tracker : T07 · Nord centre-ouest
// Le pack définitif n'existe pas encore (aucun tracker compilé côté API) :
// on reste sur le pack de remplissage pour tester l'AR, à remplacer dès que Damien
// donne le slug du vrai pack. Le reste du code n'aura pas à changer.
const PACK = 'fake-pack';

// ===== Vocabulaire d'affichage =====

// Les mesures affichées en tuiles, sous la jauge d'humidité, dans cet ordre
const MESURES_SECONDAIRES = ['soil_temperature', 'soil_EC', 'soil_pore_EC', 'epsilon'];

// Les libellés de l'API sont trop longs pour une tuile : « Conductivité de l'eau du sol »
const LIBELLES_COURTS = {
  soil_temperature: 'Température',
  soil_EC: 'Conductivité',
  soil_pore_EC: 'Cond. de l’eau',
  epsilon: 'Permittivité',
};

// Une phrase par état du sol : c'est ce que quelqu'un qui passe devant le massif veut lire
const ETATS = {
  ok: { titre: 'Le sol est correct', phrase: 'L’humidité est dans la bonne plage, rien à faire.' },
  dry: { titre: 'Le sol est sec', phrase: 'Il faudrait arroser le massif.' },
  wet: { titre: 'Le sol est détrempé', phrase: 'Trop d’eau : on laisse sécher.' },
  unknown: { titre: 'État inconnu', phrase: 'La sonde n’a rien envoyé récemment.' },
};

// ===== Lecture de l'API =====

async function lireApi(chemin) {
  const reponse = await fetch(API + chemin);
  if (!reponse.ok) throw new Error(chemin + ' a répondu ' + reponse.status);
  const json = await reponse.json();
  return json.data;
}

// La fiche complète de chaque plant (dernières mesures, état du sol), en parallèle
function lirePlants(plants) {
  return Promise.all(plants.map((plant) => lireApi('/plants/' + plant.code)));
}

// L'humidité des dernières 24 h, un point par heure, pour tracer la courbe
function lireHistorique(deviceId) {
  return lireApi('/devices/' + deviceId + '/measurements?metric=soil_moisture&from=-24h&interval=1h');
}

// ===== Petits outils =====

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

// Crée un élément avec sa classe et son texte, en une ligne
function el(balise, classe, texte) {
  const noeud = document.createElement(balise);
  if (classe) noeud.className = classe;
  if (texte !== undefined) noeud.textContent = texte;
  return noeud;
}

// ===== La jauge d'humidité =====
// Une barre avec la plage correcte en vert et un curseur sur la valeur du moment :
// on voit d'un coup d'œil si on est dedans, et de quel côté on sort.
function creerJauge(sol) {
  const jauge = el('div', 'jauge');
  if (!sol || sol.moisture === null || sol.moisture === undefined) return jauge;

  // L'échelle va de 0 à un peu au-dessus du maximum correct, pour que la plage verte
  // ne remplisse pas toute la barre : 5–25 % donne une échelle 0–40 %.
  const haut = Math.ceil(Math.max(sol.max * 1.6, sol.moisture * 1.25) / 10) * 10;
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
    el('span', null, haut + ' ' + sol.unit),
  );

  jauge.append(piste, echelle);
  return jauge;
}

// ===== La courbe des 24 dernières heures =====
// Un SVG tracé à la main : aucune librairie à charger, et il s'adapte à la largeur.
function creerCourbe(historique) {
  const points = ((historique && historique.points) || []).filter((p) => p.v !== null);
  if (points.length < 2) return null;

  const L = 320, H = 72, marge = 6;
  const valeurs = points.map((p) => p.v);
  const bas = Math.min(...valeurs);
  const haut = Math.max(...valeurs);
  // Si la valeur n'a presque pas bougé, on garde une amplitude minimale : sinon
  // 0,2 point d'écart donnerait une courbe en montagnes russes, et ce serait faux.
  const amplitude = Math.max(haut - bas, 1);
  const milieu = (haut + bas) / 2;
  const y = (v) => H - marge - ((v - (milieu - amplitude)) / (amplitude * 2)) * (H - marge * 2);
  const x = (i) => (i / (points.length - 1)) * L;

  const coords = points.map((p, i) => x(i).toFixed(1) + ',' + y(p.v).toFixed(1));

  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'courbe');
  svg.setAttribute('viewBox', '0 0 ' + L + ' ' + H);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label',
    'Humidité sur 24 heures, de ' + bas.toLocaleString('fr-FR') + ' à ' +
    haut.toLocaleString('fr-FR') + ' ' + (historique.unit || '%'));

  // L'aire sous la courbe, pour lire la tendance même du coin de l'œil
  const aire = document.createElementNS(NS, 'polygon');
  aire.setAttribute('class', 'courbe-aire');
  aire.setAttribute('points', '0,' + H + ' ' + coords.join(' ') + ' ' + L + ',' + H);

  const ligne = document.createElementNS(NS, 'polyline');
  ligne.setAttribute('class', 'courbe-ligne');
  ligne.setAttribute('points', coords.join(' '));

  svg.append(aire, ligne);
  return svg;
}

// La variation sur la période : « −0,1 point en 24 h »
function creerTendance(historique) {
  const points = ((historique && historique.points) || []).filter((p) => p.v !== null);
  if (points.length < 2) return null;

  const ecart = points[points.length - 1].v - points[0].v;
  const arrondi = Math.round(ecart * 10) / 10;
  const ligne = el('p', 'tendance');
  if (arrondi === 0) {
    ligne.dataset.sens = 'stable';
    ligne.textContent = 'Stable sur 24 h';
    return ligne;
  }
  ligne.dataset.sens = arrondi > 0 ? 'hausse' : 'baisse';
  const fleche = arrondi > 0 ? '▲' : '▼';
  const mot = arrondi > 0 ? 'humidifié' : 'asséché';
  ligne.textContent = fleche + ' ' + Math.abs(arrondi).toLocaleString('fr-FR') +
    ' point en 24 h, le sol s’est ' + mot;
  return ligne;
}

// ===== Le bloc « état du sol » =====
// Toutes les mesures d'une zone viennent de la même sonde : on les affiche une fois
// pour la zone, au lieu de répéter les mêmes chiffres sur chacun des trois plants.
function creerBlocSol(plant, historique) {
  const sol = plant.soil_status;
  const etat = (sol && sol.state) || 'unknown';
  const mots = ETATS[etat] || ETATS.unknown;
  const humidite = mesure(plant, 'soil_moisture');

  const bloc = el('section', 'sol-bloc');
  bloc.dataset.sol = etat;

  const haut = el('div', 'sol-haut');
  const verdict = el('div', 'sol-verdict');
  verdict.append(el('p', 'sol-titre', mots.titre), el('p', 'sol-phrase', mots.phrase));
  const chiffre = el('div', 'sol-chiffre');
  chiffre.append(
    el('strong', null, formater(humidite)),
    el('span', null, 'humidité du sol'),
  );
  haut.append(verdict, chiffre);
  bloc.append(haut, creerJauge(sol));

  const courbe = creerCourbe(historique);
  if (courbe) {
    const encart = el('figure', 'courbe-encart');
    encart.append(courbe);
    const legende = document.createElement('figcaption');
    legende.append(el('span', null, 'Humidité sur les 24 dernières heures'));
    const tendance = creerTendance(historique);
    if (tendance) legende.append(tendance);
    encart.append(legende);
    bloc.append(encart);
  }

  // Les autres mesures de la sonde, en tuiles : utiles, mais secondaires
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
  if (plant.soil_status) carte.dataset.sol = plant.soil_status.state;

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
