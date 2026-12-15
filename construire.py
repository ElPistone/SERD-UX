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


def main():
    fiches = []
    for f in sorted((PREP / "fiches").glob("15Q375_*.json")):
        verite = PREP / "verite" / f.name
        fiches += json.loads((verite if verite.exists() else f).read_text(encoding="utf-8"))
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


if __name__ == "__main__":
    main()
