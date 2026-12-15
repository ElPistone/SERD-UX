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

- **Site public** (`index.html`) : consultable par tous, sans connexion. Recherche, fiches, registre, visionneuse, export CSV. Aucune correction possible.
- **Espace de relecture** (`admin.html`, lien discret en bas de page) : les mêmes outils, plus « Corriger ou valider » et « Télécharger mes corrections ».

Sur GitHub Pages, l'espace de relecture n'est pas protégé par un mot de passe : un site statique ne peut pas vérifier une identité. Il ne modifie rien en ligne (les corrections restent dans le navigateur de la personne), donc il n'y a pas de risque pour les données publiées. Une vraie connexion demanderait un serveur ou un service comme Supabase.

## Ce que fait le site

- Recherche par nom, prénom ou commune, tolérante aux variantes d'orthographe (accents ignorés, une faute admise dès 4 lettres, deux dès 7), et par période de décès et statut. La recherche est dans l'adresse de la page : on peut la partager.
- Deux affichages : **Fiches** pour le grand public, **Registre** en tableau pour les spécialistes.
- « Voir sur le registre » ouvre la double page d'origine dans une visionneuse zoomable (souris, doigt, clavier : flèches, + et -).
- Chaque fiche non validée porte « Transcription automatique, à vérifier ». Les champs incertains sont signalés par un texte (« lecture incertaine », ou « ? » dans le tableau), pas seulement par une couleur.
- Les abréviations du registre (7bre, 9bre, id…) sont expliquées au survol.
- « Corriger ou valider » enregistre la correction dans le navigateur. « Télécharger mes corrections » produit un fichier JSON à envoyer à l'équipe.
- « Exporter en CSV » télécharge les résultats affichés (séparateur point-virgule, lisible par Excel).

## Limites connues

- Les corrections restent dans le navigateur de la personne : il n'y a pas de serveur pour les centraliser. Il faut les télécharger et les reporter dans `prepares\verite\`.
- La visionneuse montre la double page entière, sans pointer la ligne : les fiches ne contiennent pas la position de la ligne sur l'image.
- Polices chargées depuis Fontshare et Google Fonts. Hors connexion, le site utilise des polices du système.

## Fichiers

- `index.html`, `styles.css`, `app.js` : le site.
- `tokens.css`, `base.css` : couleurs, tailles et règles de base.
- `construire.py` : génère `data/index.json` et `images/`.
