"""Prépare data/geo.json : contours des communes de Pays de Montbéliard Agglomération et centres des communes voisines.
Source : API Découpage administratif (geo.api.gouv.fr, données IGN/INSEE, Licence Ouverte). À lancer une seule fois (réseau requis).
Usage : python geographie.py
"""
import json
import math
import urllib.request
from pathlib import Path

ICI = Path(__file__).resolve().parent
API = "https://geo.api.gouv.fr"


def lire(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return json.load(r)


def main():
    pma = lire(f"{API}/epcis/200065647/communes?fields=nom,code,centre,contour")
    voisines = []
    for dep in ("25", "70", "90", "68", "39"):
        voisines += lire(f"{API}/departements/{dep}/communes?fields=nom,code,centre")
    lon0, lat0 = 6.80, 47.50  # centre approximatif du Pays de Montbéliard
    k = math.cos(math.radians(lat0))
    # projection simple (équirectangulaire), assez juste à l'échelle d'une agglomération ; 1 unité = 1/1000 de degré de latitude
    proj = lambda lon, lat: (round((lon - lon0) * k * 1000, 1), round((lat0 - lat) * 1000, 1))

    def chemin(contour):
        polys = contour["coordinates"] if contour["type"] == "Polygon" else [p[0] for p in contour["coordinates"]]
        out = []
        for anneau in polys if contour["type"] == "MultiPolygon" else [polys[0]]:
            pts = [proj(*c) for c in anneau[:: max(1, len(anneau) // 60)]]
            out.append("M" + "L".join(f"{x},{y}" for x, y in pts) + "Z")
        return "".join(out)

    contours = [{"nom": c["nom"], "d": chemin(c["contour"])} for c in pma]
    xs = [float(v) for c in contours for p in c["d"].replace("M", "L").replace("Z", "").split("L") if p for v in [p.split(",")[0]]]
    ys = [float(v) for c in contours for p in c["d"].replace("M", "L").replace("Z", "").split("L") if p for v in [p.split(",")[1]]]
    marge = 25
    boite = [min(xs) - marge, min(ys) - marge, max(xs) - min(xs) + 2 * marge, max(ys) - min(ys) + 2 * marge]
    communes = {}
    for c in voisines + pma:
        if not c.get("centre"):
            continue
        x, y = proj(*c["centre"]["coordinates"])
        communes[c["code"]] = {"nom": c["nom"], "x": x, "y": y, "pma": c in pma}
    # on garde les communes à moins de 60 km environ : les domiciles du registre sont presque tous là
    proches = [c for c in communes.values() if abs(c["x"]) < 600 and abs(c["y"]) < 600]
    geo = {"source": "geo.api.gouv.fr (IGN, INSEE), Licence Ouverte", "boite": boite, "contours": contours, "communes": proches}
    texte = json.dumps(geo, ensure_ascii=False, separators=(",", ":"))
    (ICI / "data" / "geo.json").write_text(texte, encoding="utf-8")
    # même contenu en script, pour que le site marche aussi en ouvrant index.html directement
    (ICI / "data" / "geo.js").write_text("window.GEO=" + texte + ";", encoding="utf-8")
    print(len(contours), "contours,", len(communes), "communes ->", "data/geo.json", boite)


if __name__ == "__main__":
    main()
