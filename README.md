# Plume, interface de recherche

Recherche dans la table des successions et absences du bureau de l'Enregistrement de Montbéliard (cote 15Q375), transcrite par une IA de vision. Site statique (HTML, CSS, JavaScript natif), sans serveur : il se publie tel quel sur GitHub Pages. Seule bibliothèque : Leaflet 1.9.4 (carte), copiée dans `vendor/leaflet/` (licence BSD) ; le fond de carte OpenStreetMap demande internet, le reste marche hors ligne.

## Plume en un coup d'œil

- **En-tête** : Accueil, Explorer (Statistiques, Cartographie), Déchiffre-moi, Pour aller plus loin (Registre, Méthode) ; une recherche rapide ; à droite la loupe, le carnet (fiches épinglées), « Aa » (gros caractères, mode sombre, contraste élevé, lecture facilitée) et « Connexion ». L'onglet est dans l'adresse (`#/explorer/cartographie`), la recherche aussi (`?q=Amey`).
- **Accueil** : la recherche et ses filtres, puis « Du manuscrit à la fiche, en trois temps ». Les résultats s'affichent dessous, **20, 40 ou 80 par page**, en liste, tableau ou grille, triés par pertinence, nom (A à Z, Z à A), date, âge, commune ou ordre du registre.
- **Fiche détaillée** : tous les champs avec « Proposer une correction », la mention « Relue par … le … », l'historique complet (chaque validation ou correction, avec qui, quand et quels champs), et « Cette personne apparaît peut-être aussi dans… » : état civil et tables décennales de la commune, cadastre napoléonien, cartes postales (recherches pré-remplies du portail des Archives du Doubs), et les homonymes du registre, jamais fusionnés. Chaque piste a un niveau de certitude.
- **Explorer** : on fixe d'abord la période, et au besoin une commune (Montbéliard, Bart…) ; tout l'onglet suit. Statistiques : la frise des décès mois par mois et « Ce que disent les fiches » (qui, quand, métiers et familles). Cartographie : carte OpenStreetMap, un cercle par commune ; un clic donne, sur la période, les décès, hommes, femmes, enfants (moins de 15 ans), l'âge moyen, le métier le plus fréquent, la situation matrimoniale et la carte postale ; le tableau des communes dessous offre la même chose au clavier.
- **En-tête** : sur téléphone, les onglets, le carnet, Aa et Connexion passent dans un menu (☰) ; la loupe reste visible. Le logo et « Accueil » ramènent toujours à l'accueil vide.
- **Propositions des visiteurs** (démonstration) : une correction proposée depuis une fiche, ou une lecture de Déchiffre-moi, affiche une notification « transmise aux relecteurs ». Dans l'espace de relecture, la section « Propositions des visiteurs » les liste avec l'extrait du registre : Accepter corrige la fiche et l'historique note « sur la proposition de … », Refuser la classe. Une valeur à remettre en forme (âge, situation, date) ouvre le formulaire de correction prérempli. Tout reste dans le navigateur : pour la démo, faire la proposition et la relecture sur le même navigateur. La page publique affiche aussi les corrections faites dans ce navigateur.
- **Cartes postales** : `images/cartes/<commune>.jpg` (nom sans accents ni espaces). Montbéliard : le château vu du chemin de fer. Les autres communes affichent un emplacement provisoire.
- **Hommes et femmes** : le registre n'écrit pas le sexe. Il est déduit de la situation (veuf, veuve), du prénom puis du métier au féminin ; 94 % des fiches sont déterminées, les autres comptées « non déterminé ».
- **Déchiffre-moi** : un mot incertain à la fois, sur l'extrait du registre ; « Envoyer ma lecture », « Je lis la même chose que l'IA », « Je ne sais pas », « Passer » ; progrès du jour (objectif 10 mots) ; chaque lecture part aux relecteurs dès qu'on l'envoie.
- **Pour aller plus loin** : le registre page par page (tableau et scan, ligne marquée sur l'image, export CSV de la page) ; la méthode en 6 étapes, la précision mesurée champ par champ (pages 002 et 003 relues : 90,5 % hors héritiers) et le simulateur de coût.

## Connexion de démonstration

| Compte | Identifiant | Mot de passe | Accès |
|---|---|---|---|
| Administrateur | `admin` | `Plume-Relecture-2026` | site public + espace de relecture (`admin.html`) : corriger, valider, importer et télécharger les corrections |
| Visiteur | `visiteur` | `Plume-Visite-2026` | site public |

C'est une démonstration : les empreintes des mots de passe sont dans `app.js`, et quelqu'un qui lit le code peut contourner la connexion. Une vraie base de données, avec les mots de passe vérifiés côté serveur, la remplacera à l'hébergement. Sans session administrateur, `admin.html` renvoie vers la connexion.

## Voir le site en local

Dans l'invite de commandes (cmd) :

```
cd /d "%USERPROFILE%\Downloads\Images d'archives\prepares\site"
"%LOCALAPPDATA%\Programs\Python\Python312\python.exe" -m http.server 8765
```

Puis ouvrir http://localhost:8765 dans le navigateur.

Plus simple encore : double-cliquer sur `index.html` (ou `admin.html`). Tout marche sans rien installer, tant que les dossiers `data` et `images` restent à côté.

## Mettre à jour les données

Après une nouvelle lecture par l'IA, ou quand des fiches corrigées sont ajoutées dans `prepares\verite\` :

```
"%LOCALAPPDATA%\Programs\Python\Python312\python.exe" construire.py
```

Le script fusionne toutes les fiches dans `data/index.json` (une fiche de `verite\` remplace celle de l'IA pour la même vue ; si elle est validée ou corrigée, ce que l'IA avait lu est gardé dans `lecture_ia` pour être affiché à côté) et crée les images allégées dans `images/` (2 400 px de large, environ 130 Mo pour les 155 vues).

Le fond de carte (`data/geo.json` et `data/geo.js`) se refait une seule fois, réseau requis, avec `geographie.py` (API Découpage administratif, geo.api.gouv.fr, Licence Ouverte).

## Critères du hackathon, point par point

| Critère | Où le voir |
|---|---|
| MUST Recherche tolérante | « Amstutz » trouve « Amstoutz » ; fautes admises, puis même prononciation (Schmitt, Chmit) |
| MUST Retour à la source | « Voir sur le registre », ou un clic sur une ligne du tableau : la zone de la page s'affiche **à côté** (écran large) ou en grand (téléphone) |
| MUST Deux vues | Fiches pour le grand public, Registre avec les colonnes dans l'ordre de la double page |
| BONUS Aide à la lecture | Abréviations expliquées dans les fiches, glossaire et alphabet manuscrit (section « Aide à la lecture ») |
| BONUS Carte et frise | Carte des domiciles, frise des décès ; filtres statut, commune, métier, période, âge ; tri par nom, date, âge, commune, ordre du registre |
| BONUS Correction participative | Un crayon « Proposer une correction » sur chaque champ ; on voit ce que l'IA a lu et ce qu'un humain a validé |
| Gros caractères | Bouton en haut de chaque page, retenu d'une visite à l'autre |

## Deux parties

- **Site public** (`index.html`) : consultable par tous, sans connexion. Accueil (méthode, frise des décès, carte, aide à la lecture), recherche, fiches, registre, extrait du registre à côté, visionneuse, export CSV, propositions de correction (relues dans l'espace de relecture, jamais appliquées directement).
- **Espace de relecture** (`admin.html`, lien en bas de page) : même en-tête, bandeau « Mode relecture », plus les propositions des visiteurs à accepter ou refuser, la correction, la validation, l'import et le téléchargement des corrections.

Sur GitHub Pages, l'espace de relecture n'est pas protégé par un mot de passe : un site statique ne peut pas vérifier une identité. Il ne modifie rien en ligne, car les corrections restent dans le navigateur de la personne.

## Ce que fait le site

**Recherche**
- Par nom, prénom ou commune, tolérante aux variantes d'orthographe (accents ignorés, une faute admise dès 4 lettres, deux dès 7, puis même prononciation), avec suggestions des noms du registre pendant la frappe.
- **Panneau « Filtres »**, le même sur la page publique et dans l'espace de relecture. Chaque filtre s'applique dès qu'on le touche (pas de bouton « Appliquer »), et tout se combine :
  - **Statut** : boutons segmentés Tout / À vérifier / Validée / Corrigée, un seul choix, chacun avec son nombre de fiches calculé avec les autres filtres actifs (un statut vide est désactivé).
  - **Commune du domicile** et **Métier** : listes à saisie (combobox ARIA). La liste s'ouvre au clic ou à la flèche bas, se filtre à chaque lettre (début du nom d'abord, accents et majuscules ignorés, graphie proche acceptée), montre le nombre de fiches de chaque choix, ne crée que les options visibles (liste virtualisée), et commence par « Toutes les communes » / « Toutes les professions ». Un texte qui n'est pas dans la liste est refusé avec un message.
  - **Période du décès** et **Âge au décès** : double curseur, une piste et deux poignées (souris, doigt, clavier : flèches, Page précédente/suivante, Début/Fin), plus deux champs « minimum » et « maximum » synchronisés dans les deux sens pendant le geste et la frappe. Bornes tirées des données (1846 à 1879, 0 à 97 ans) ; le minimum ne peut pas dépasser le maximum ; un champ vidé revient à la borne, une valeur hors limites est ramenée et expliquée.
  - Le nombre de fiches trouvées en bas du panneau, « Réinitialiser les filtres », et les filtres actifs en pastilles retirables une à une au-dessus des résultats.
  - L'état des filtres est dans l'adresse de la page : un lien partagé garde les filtres, et le bouton Précédent annule un choix.
- « Trier par » : pertinence, nom, date du décès (dans les deux sens), âge (dans les deux sens), commune, ordre du registre. Le tri est dans l'adresse et marche aussi dans les en-têtes du tableau.
- Tri par pertinence : nom identique d'abord, puis début de mot, puis graphies de plus en plus éloignées. Le compteur le dit : « 12 fiches : 10 exactes, 2 graphies proches ».
- Filtres actifs affichés en pastilles, chacune retirable, et « Effacer la recherche ».
- Sans résultat, le site dit pourquoi : années inversées (bouton pour les remettre dans l'ordre), statut encore vide, ou nom introuvable avec les 3 noms les plus proches du registre.
- La recherche est dans l'adresse de la page : un lien partagé ouvre directement les résultats, l'accueil replié.

**Affichage**
- **Fiches** pour le grand public, **Registre** en tableau pour les spécialistes, colonnes dans l'ordre de la double page (N°, nom, prénoms, profession, domicile, âge, date, situation, héritiers), triable par colonne.
- Chaque fiche dit qui l'a lue : « Lue par l'IA, pas encore relue », ou « Validée par … le … ». Un champ corrigé montre ce que l'IA avait lu.
- Un seul avertissement « Transcription automatique, à vérifier » en tête des résultats ; les champs incertains portent une petite icône et le mot « incertain » (lu « lecture incertaine » dans le tableau par les lecteurs d'écran).
- Dates en clair partout, la forme écrite du registre en dessous, plus petite.
- Les abréviations du registre (7bre, 9bre, id…) s'expliquent au survol, au focus clavier et au toucher ; Échap ferme l'explication.
- « Page 86 du registre (vue 086) » : la vue est le numéro de la double page numérisée.

**Retour à la source, à côté**
- Sur écran large (1 200 px et plus), « Voir sur le registre » ou un clic sur une ligne du tableau ouvre, à droite de la liste, la zone de la double page : page de gauche et page de droite, la ligne marquée d'une bande. La liste reste visible ; la fiche choisie est entourée. « Ouvrir la page entière » ouvre la visionneuse. Au clavier, le focus suit l'extrait, « Fermer » le rend au bouton.
- Sur téléphone et tablette, le même bouton ouvre directement la visionneuse.

**Visionneuse**
- « Voir sur le registre » ouvre la double page, zoomée sur la ligne de la fiche et surlignée par une bande qui suit le zoom et le déplacement. Les lecteurs d'écran entendent « Ligne 5 surlignée ». Boutons « Voir toute la page » et « Revenir à la ligne ».
- Souris (glisser, molette, double-clic), doigt (pincer à deux doigts, toucher deux fois, glisser), clavier (flèches, + et −). L'aide affichée dépend de l'appareil. Un indicateur montre le chargement de l'image.

**Accueil**
- Frise des décès par mois : années calculées depuis les données, 12 barres exactement sous chaque année, valeur du mois au survol, au toucher et au clavier (flèches), tableau équivalent pour les lecteurs d'écran. Un clic sur une année ouvre ses fiches.
- Carte des domiciles : contours des communes de Pays de Montbéliard Agglomération, un disque par commune dont la surface suit le nombre de fiches ; un clic sur un disque ouvre ses fiches. La légende dit combien de fiches sont placées et lesquelles ne le sont pas.
- Les dix communes les plus présentes, à côté de la carte : le clic ouvre le même filtre, et le nombre affiché est celui que donne le clic.
- Aide à la lecture : glossaire des abréviations et alphabet manuscrit (une lettre par nom réel, découpée dans le registre, chargée à la demande).

**Correction participative** (page publique)
- Un crayon « Proposer une correction » sur chaque champ de chaque fiche. La fenêtre montre ce que l'IA a lu, ce qu'un humain a validé, et la ligne du registre.
- La proposition part aux relecteurs avec une notification ; elle reste affichée « en attente de relecture » sur la fiche jusqu'à ce qu'un relecteur l'accepte ou la refuse dans l'espace de relecture. Rien ne change sur la fiche avant.

**Gros caractères**
- Bouton en haut de la page : tout le texte passe de 16 à 20 px, la mise en page suit, le choix est retenu.
- Coût réel mesuré : 13,74 $ pour 154 doubles pages en lecture groupée, soit 0,09 $ par double page.

**Relecture** (`admin.html`)
- Formulaire vérifié champ par champ : date AAAA-MM-JJ réelle entre 1800 et 1970, âge entier de 0 à 120, état civil choisi dans la liste, nom du relecteur obligatoire. Les erreurs s'affichent sous le champ et le focus va au premier champ en erreur.
- « Valider tel quel » ou « Enregistrer la correction » ; un champ corrigé perd sa marque « incertain ». « Annuler ma correction » remet la transcription automatique.
- « Télécharger mes corrections » et « Importer des corrections » (fichier JSON).
- Le stockage est un module interchangeable dans `app.js` (`STOCKAGES`) : `localStorage` aujourd'hui, un adaptateur Supabase prêt mais non activé (voir le commentaire au-dessus).

**Finitions**
- Polices hébergées dans `fonts/` (aucun appel à Google Fonts ni Fontshare), favicon, couleurs uniquement dans `tokens.css`, action principale en encre (le rouge reste décoratif), export CSV nommé d'après la recherche et la date avec confirmation, zones tactiles de 44 px, données chargées sans bloquer l'affichage.

- **Statistiques** (« Ce que disent les fiches ») : chiffres clés (âge moyen et médian, part des morts avant 5 ans, part des fiches relues ou incertaines) et répartitions par âge, situation familiale, métier, nom, mois et année. Chaque graphique a sa version tableau.
- **Panneau d'une commune** : un clic sur une commune (carte ou liste) ouvre à droite sa carte postale ancienne, son nom, son rang, sa distance à Montbéliard et les mêmes statistiques limitées à ses fiches. Le panneau défile seul, et « Commune précédente / suivante » passe d'une commune à l'autre. **Cartes postales** : déposer l'image dans `images/cartes/`, nommée d'après la commune sans accents ni espaces (`montbeliard.jpg`, `vieux-charmont.jpg`). Sans image, l'emplacement disparaît.
- **Filtres en plus** : situation familiale (avec compteurs), et « avec les communes à moins de X km » autour de la commune choisie (à vol d'oiseau, d'après les centres des communes).
- **Fiche** : historique (lue par l'IA, lectures signalées incertaines, relecture humaine, corrections « avant → après »), légende de la confiance au-dessus des résultats, homonymes possibles (même nom à l'oreille, jamais fusionnés), « Épingler dans mon carnet » (menu « Mon carnet », gardé dans le navigateur).
- **Déchiffre-moi** : un mot que l'IA a lu sans certitude, sur l'extrait de sa ligne ; « Proposer ma lecture » ouvre la proposition de correction.
- **Recherche à la voix** (bouton micro, navigateurs qui la proposent : Chrome, Edge, Safari) et **export JSON** à côté du CSV.
- **Menu « Affichage »** : gros caractères, mode sombre, contraste élevé, lecture facilitée (espacements WCAG 1.4.12, police Verdana). Gardé d'une visite à l'autre.
- **Passage à l'échelle** (section méthode) : un curseur calcule le coût et le temps pour N doubles pages, avec les tarifs mesurés sur ce registre.

## Accessibilité vérifiée

axe-core (règles wcag2a, wcag2aa, wcag21aa, wcag22aa et best-practice) ne trouve aucune violation sur l'accueil (avec carte et alphabet), les résultats en Fiches et en Registre, l'extrait à côté, la visionneuse, la fenêtre de proposition, l'accueil en gros caractères sur téléphone, l'espace de relecture et le formulaire de correction. Aucun débordement horizontal à 375, 768, 1366 et 1920 px. Parcours testés au clavier seul : recherche, visionneuse (ouverture, zoom, fermeture avec retour du focus), correction complète.

## Limites connues

- Les corrections restent dans le navigateur de la personne : il faut les télécharger et les reporter dans `prepares\verite\`. Le passage à Supabase demande de créer la table, une règle d'accès et une vraie connexion des relecteurs.
- Les propositions des visiteurs ne quittent pas le navigateur (démonstration) : une base de données les centralisera à l'hébergement.
- Environ 80 % des fiches sont placées sur la carte ; les domiciles illisibles, abrégés autrement ou hors de la région restent listés en légende.
- La position de la ligne sur l'image est estimée d'après son rang sur la page (marges mesurées sur 4 vues : première ligne à 13 %, dernière à 97 %, 21 lignes par page). Sur une page mal cadrée ou à lignes irrégulières, la bande peut être décalée d'une ligne.
- Sur une fiche corrigée, la recherche utilise encore le nom d'origine (la correction ne change que l'affichage).
- Les tests ont tourné sur Edge (Chromium). Le pincement a été simulé, pas essayé sur un vrai téléphone.

## Fichiers

- `index.html` (public), `admin.html` (relecture), `styles.css`, `app.js` : le site.
- `fonts/`, `favicon.svg` : polices et icône.
- `tokens.css`, `base.css` : couleurs, tailles et règles de base.
- `geographie.py` : génère `data/geo.json` et `data/geo.js` (fond de carte).
- `construire.py` : génère `data/index.json`, `data/index.js` (avec la position estimée de chaque ligne) et `images/`.
