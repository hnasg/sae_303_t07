# Décor végétal — relevés du PDF (note de travail)

**Ce fichier n'est pas une page du site.** C'est le relevé de ton PDF
« Design sans titre (2) », pour ne pas avoir à le redécomposer.
À supprimer quand les SVG seront faits, et à ne pas déposer sur web-mmi.

## Ce que contient le PDF

Fond = une capture du site actuel (1897 × 996 px), soit un navigateur de
**1265 px de large à 1,5×**. Trois plantes en pot sont posées par-dessus, dans
le vide à droite du titre.

| Objet PDF | Nature | Taille source |
|---|---|---|
| `20 0 obj` | **Forme vectorielle** — BBox 164,4 × 388,3 ; 4 tracés, 1 729 courbes | vectoriel |
| `23 0 obj` | image + masque alpha `22 0 obj` — plante **suspendue** (chlorophytum) | 398 × 587 |
| `25 0 obj` | image + masque alpha `24 0 obj` — plante **à larges feuilles** | 315 × 478 |

Les trois ont été extraites dans le brouillon de session
(`…\scratchpad\pdfimg\` : `ill1.png`, `ill2.png`, `x2.txt`). Dossier volatile :
si tu reprends plus tard et qu'il a disparu, tout est reproductible depuis le PDF.

## Palettes relevées (moyennes par grappe, pas des pixels isolés)

**Plante haute (vectorielle)** — couleurs exactes, lues dans le flux PDF :

| Rôle | Couleur |
|---|---|
| Vert clair | `#69B25E` |
| Vert foncé | `#4B883F` |
| Crème | `#F0DDCE` |
| Ocre (pot) | `#C47F2A` |

**Plante suspendue** :

| Rôle | Couleur |
|---|---|
| Pot terre cuite | `#BD6133` |
| Crème des feuilles panachées | `#FAF4EA` · `#FBF9EE` |
| Crème verdie | `#ECEED3` |
| Verts du feuillage | `#9CC97C` · `#98C770` · `#83B865` · `#65A44E` |
| Vert foncé (suspentes) | `#30692F` |

**Plante à larges feuilles** :

| Rôle | Couleur |
|---|---|
| Vert dominant | `#729E6B` |
| Vert foncé | `#3A6340` · `#3A6443` |
| Vert olive | `#79964C` |
| Vert pâle (nervures) | `#99B885` |
| Pot | `#BE9671` |
| Rebord du pot | `#DFBB99` |
| Terre | `#523A22` |

**Ombres au sol** : deux ellipses aplaties `#2D4964`, opaques.

## Emplacements

En pixels CSS, **mesurés par rapport au `.cadre`** (1202 px de large sur la
capture). Les trois plantes posent sur une même ligne de sol à **292 px** du
haut du `.cadre` — à conserver, c'est ce qui les fait tenir ensemble.

| Plante | depuis la droite | haut | largeur | hauteur |
|---|---|---|---|---|
| Haute (vectorielle) | 15 px | 0 | 121 | 285 (+ ombre 283→292, pleine largeur) |
| Suspendue | 169 px | 0 | 150 | 223 (+ ombre : droite 174, haut 283, 76 × 9) |
| À larges feuilles | 352 px | 153 | 91 | 139 (soucoupe déjà dans le dessin) |

Le bloc de décor fait donc **443 × 292 px**, calé en haut à droite du `.cadre`.
Il tient entièrement dans l'en-tête : la première carte commence à 307 px.

## Conversion de la plante vectorielle

Pas besoin de la redessiner, elle se transpose. Dans le flux de `20 0 obj` :

- opérateurs `m` `l` `c` `h` `f` uniquement, avec `scn` pour la couleur ;
- la matrice de pose contient déjà le retournement de l'axe Y, donc les
  coordonnées du flux se reportent **telles quelles**, avec une simple
  homothétie : `× 0,73281` pour passer en pixels CSS ;
- soit un `<g transform="scale(0.73281)">` autour des tracés bruts, dans un
  `viewBox="0 0 121 292"`.

⚠️ En PowerShell, forcer `InvariantCulture` pour lire les nombres : en locale
française, `[double]::TryParse("0.4117647")` échoue et le rendu part en vrille.

## Reste à faire

1. `plante-haute.svg` — conversion mécanique décrite ci-dessus.
2. `plante-suspendue.svg` — redessin (≈ 20 feuilles arquées panachées,
   3 suspentes, 2 tiges retombantes).
3. `plante-feuilles.svg` — redessin (≈ 10 feuilles lancéolées, nervures pâles).
4. Intégration : un bloc décoratif en `position: absolute` dans le `.cadre`,
   `aria-hidden="true"` et `pointer-events: none`, en `z-index: 0` pour que la
   navigation reste cliquable par-dessus.
5. **Masquer tout le décor en dessous de 1080 px** : entre 860 et 1080 px, le
   titre s'élargit et viendrait buter dans la plante à larges feuilles.

## Points en suspens

- **L'ocre `#C47F2A` du pot est proche du `#9C4A10` qui signale « sol sec ».**
  Couleurs conservées telles que demandées ; si on veut lever l'ambiguïté,
  c'est une seule valeur à changer.
- Si les illustrations viennent de Canva, vérifier ce que la licence autorise
  avant la mise en ligne sur web-mmi.
