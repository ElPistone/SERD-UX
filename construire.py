"""Prépare les données du site : data/index.json (toutes les fiches) et images/ (vues allégées pour le web).

Usage (depuis prepares\\site) : python construire.py
À relancer après une nouvelle lecture par l'IA. Les fiches corrigées à la main dans
../verite/ remplacent celles de l'IA pour la même vue.
"""
import json
from pathlib import Path

import cv2
import numpy as np

ICI = Path(__file__).resolve().parent
PREP = ICI.parent
LARGEUR_WEB = 2400  # assez pour lire l'écriture au zoom, ~0,5 Mo par vue
# Position estimée des lignes (en % de la hauteur de l'image), mesurée sur les vues 002, 050, 086 et 120 :
# la première ligne commence vers 13 %, la 21e finit vers 97 %. Une page pleine compte 21 lignes.
MARGE_HAUT, MARGE_BAS, LIGNES_PAR_PAGE = 13.0, 97.0, 21
CHAMPS_LUS = ["nom", "prenoms", "age", "profession", "etat_civil", "domicile", "date_deces", "heritiers"]


def positionner(fiches_vue):
    """Ajoute y_haut et y_bas à chaque fiche d'après son rang sur la vue.
    shortcut: estimation par le rang, pas une vraie détection des lignes ; à remplacer si l'IA renvoie la position."""
    pas = (MARGE_BAS - MARGE_HAUT) / max(len(fiches_vue), LIGNES_PAR_PAGE)
    for rang, f in enumerate(fiches_vue):
        f["y_haut"] = round(MARGE_HAUT + rang * pas, 1)
        f["y_bas"] = round(MARGE_HAUT + (rang + 1) * pas, 1)
    return fiches_vue


def main():
    fiches = []
    for f in sorted((PREP / "fiches").glob("15Q375_*.json")):
        verite = PREP / "verite" / f.name
        lues = json.loads(f.read_text(encoding="utf-8"))
        if verite.exists():
            # fiche relue par un humain : on garde ce que l'IA avait lu pour chaque champ changé, pour l'afficher à côté
            ia = {x["source"]["ligne"]: x for x in lues}
            lues = json.loads(verite.read_text(encoding="utf-8"))
            for x in lues:
                avant = ia.get(x["source"]["ligne"], {})
                ecarts = {k: avant.get(k) for k in CHAMPS_LUS if k in avant and avant.get(k) != x.get(k)}
                if ecarts and x.get("validation", {}).get("statut") in ("valide", "corrige"):
                    x["lecture_ia"] = ecarts
        fiches += positionner(lues)
    (ICI / "data").mkdir(exist_ok=True)
    (ICI / "data" / "index.json").write_text(json.dumps(fiches, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    # même contenu en script : le site marche aussi en double-cliquant sur index.html (le navigateur bloque fetch en file://)
    (ICI / "data" / "index.js").write_text("window.FICHES=" + json.dumps(fiches, ensure_ascii=False, separators=(",", ":")) + ";", encoding="utf-8")
    print(f"{len(fiches)} fiches -> data/index.json")

    (ICI / "images").mkdir(exist_ok=True)
    for src in sorted((PREP / "doubles").glob("15Q375_*.jpg")):
        dst = ICI / "images" / src.name
        if dst.exists():
            continue
        im = cv2.imdecode(np.fromfile(str(src), np.uint8), cv2.IMREAD_GRAYSCALE)
        f = LARGEUR_WEB / im.shape[1]
        im = cv2.resize(im, None, fx=f, fy=f, interpolation=cv2.INTER_AREA)
        cv2.imencode(".jpg", im, [cv2.IMWRITE_JPEG_QUALITY, 78])[1].tofile(str(dst))
    print("images -> images/")


assert positionner([{}] * 21)[20]["y_bas"] == MARGE_BAS and positionner([{}])[0]["y_haut"] == MARGE_HAUT

if __name__ == "__main__":
    main()
