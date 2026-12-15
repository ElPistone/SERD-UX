# Original, interface de recherche

Recherche dans la table des successions et absences du bureau de l'Enregistrement de Montbéliard (cote 15Q375), transcrite par une IA de vision. Site statique (HTML, CSS, JavaScript natif), sans serveur ni dépendance : il se publie tel quel sur GitHub Pages.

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

Le script fusionne toutes les fiches dans `data/index.json` (une fiche de `verite\` remplace celle de l'IA pour la même vue) et crée les images allégées dans `images/` (2 400 px de large, environ 130 Mo pour les 155 vues).

## Deux parties

- **Site public** (`index.html`) : consultable par tous, sans connexion. Accueil (méthode, frise des décès, communes), recherche, fiches, registre, visionneuse, export CSV. Aucune correction possible.
- **Espace de relecture** (`admin.html`, lien en bas de page) : même en-tête, bandeau « Mode relecture », plus la correction, la validation, l'import et le téléchargement des corrections.

Sur GitHub Pages, l'espace de relecture n'est pas protégé par un mot de passe : un site statique ne peut pas vérifier une identité. Il ne modifie rien en ligne, car les corrections restent dans le navigateur de la personne.

## Ce que fait le site

**Recherche**
- Par nom, prénom ou commune, tolérante aux variantes d'orthographe (accents ignorés, une faute admise dès 4 lettres, deux dès 7), par période de décès et par statut (avec le nombre de fiches de chaque statut ; un statut vide est désactivé).
- Tri par pertinence : nom identique d'abord, puis début de mot, puis graphies de plus en plus éloignées. Le compteur le dit : « 12 fiches : 10 exactes, 2 graphies proches ».
- Filtres actifs affichés en pastilles, chacune retirable, et « Effacer la recherche ».
- Sans résultat, le site dit pourquoi : années inversées (bouton pour les remettre dans l'ordre), statut encore vide, ou nom introuvable avec les 3 noms les plus proches du registre.
- La recherche est dans l'adresse de la page : un lien partagé ouvre directement les résultats, l'accueil replié.

**Affichage**
- **Fiches** pour le grand public, **Registre** en tableau pour les spécialistes, triable par colonne (en-têtes cliquables).
- Un seul avertissement « Transcription automatique, à vérifier » en tête des résultats ; les champs incertains portent une petite icône et le mot « incertain » (lu « lecture incertaine » dans le tableau par les lecteurs d'écran).
- Dates en clair partout, la forme écrite du registre en dessous, plus petite.
- Les abréviations du registre (7bre, 9bre, id…) s'expliquent au survol, au focus clavier et au toucher ; Échap ferme l'explication.
- « Page 86 du registre (vue 086) » : la vue est le numéro de la double page numérisée.

**Visionneuse**
- « Voir sur le registre » ouvre la double page, zoomée sur la ligne de la fiche et surlignée par une bande qui suit le zoom et le déplacement. Les lecteurs d'écran entendent « Ligne 5 surlignée ». Boutons « Voir toute la page » et « Revenir à la ligne ».
- Souris (glisser, molette, double-clic), doigt (pincer à deux doigts, toucher deux fois, glisser), clavier (flèches, + et −). L'aide affichée dépend de l'appareil. Un indicateur montre le chargement de l'image.

**Accueil**
- Frise des décès par mois : années calculées depuis les données, 12 barres exactement sous chaque année, valeur du mois au survol, au toucher et au clavier (flèches), tableau équivalent pour les lecteurs d'écran. Un clic sur une année ouvre ses fiches.
- Communes les plus présentes : le clic ouvre un filtre exact sur la commune (`?commune=`), et le nombre affiché est celui que donne le clic.
- Coût réel mesuré : 13,74 $ pour 154 doubles pages en lecture groupée, soit 0,09 $ par double page.

**Relecture** (`admin.html`)
- Formulaire vérifié champ par champ : date AAAA-MM-JJ réelle entre 1800 et 1970, âge entier de 0 à 120, état civil choisi dans la liste, nom du relecteur obligatoire. Les erreurs s'affichent sous le champ et le focus va au premier champ en erreur.
- « Valider tel quel » ou « Enregistrer la correction » ; un champ corrigé perd sa marque « incertain ». « Annuler ma correction » remet la transcription automatique.
- « Télécharger mes corrections » et « Importer des corrections » (fichier JSON).
- Le stockage est un module interchangeable dans `app.js` (`STOCKAGES`) : `localStorage` aujourd'hui, un adaptateur Supabase prêt mais non activé (voir le commentaire au-dessus).

**Finitions**
- Polices hébergées dans `fonts/` (aucun appel à Google Fonts ni Fontshare), favicon, couleurs uniquement dans `tokens.css`, action principale en encre (le rouge reste décoratif), export CSV nommé d'après la recherche et la date avec confirmation, zones tactiles de 44 px, données chargées sans bloquer l'affichage.

## Accessibilité vérifiée

axe-core (règles wcag2a, wcag2aa, wcag21aa, wcag22aa et best-practice) ne trouve aucune violation sur l'accueil, les résultats en Fiches et en Registre, la visionneuse, l'espace de relecture et le formulaire de correction. Aucun débordement horizontal à 375, 768, 1366 et 1920 px. Parcours testés au clavier seul : recherche, visionneuse (ouverture, zoom, fermeture avec retour du focus), correction complète.

## Limites connues

- Les corrections restent dans le navigateur de la personne : il faut les télécharger et les reporter dans `prepares\verite\`. Le passage à Supabase demande de créer la table, une règle d'accès et une vraie connexion des relecteurs.
- La position de la ligne sur l'image est estimée d'après son rang sur la page (marges mesurées sur 4 vues : première ligne à 13 %, dernière à 97 %, 21 lignes par page). Sur une page mal cadrée ou à lignes irrégulières, la bande peut être décalée d'une ligne.
- Sur une fiche corrigée, la recherche utilise encore le nom d'origine (la correction ne change que l'affichage).
- Les tests ont tourné sur Edge (Chromium). Le pincement a été simulé, pas essayé sur un vrai téléphone.

## Fichiers

- `index.html` (public), `admin.html` (relecture), `styles.css`, `app.js` : le site.
- `fonts/`, `favicon.svg` : polices et icône.
- `tokens.css`, `base.css` : couleurs, tailles et règles de base.
- `construire.py` : génère `data/index.json`, `data/index.js` (avec la position estimée de chaque ligne) et `images/`.
