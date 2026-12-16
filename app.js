"use strict";
// Original : recherche dans les fiches (data/index.json), visionneuse, corrections locales.

const PAGE = 50;
const CHAMPS = [
  ["nom", "Nom"], ["prenoms", "Prénoms"], ["age", "Âge"], ["profession", "Profession"],
  ["etat_civil", "État civil"], ["domicile", "Domicile"], ["date_deces", "Date de décès"],
  ["heritiers", "Héritiers"],
];
// colonnes du tableau dans l'ordre de la double page du registre
const COLONNES_REGISTRE = [["ligne", "N°"], ["nom", "Nom"], ["prenoms", "Prénoms"], ["profession", "Profession"], ["domicile", "Domicile"], ["age", "Âge"],
  ["date_deces", "Date du décès"], ["etat_civil", "Situation"], ["heritiers", "Héritiers"], ["vue", "Page"], ["statut", "Statut"]];
const TRIS = { "": "Pertinence", nom: "Nom, de A à Z", date: "Date du décès, la plus ancienne d’abord", "-date": "Date du décès, la plus récente d’abord", age: "Âge, le plus jeune d’abord", "-age": "Âge, le plus âgé d’abord", commune: "Commune, de A à Z", vue: "Ordre du registre" };
const DEPOT = "https://github.com/ElPistone/SERD-UX";
const ETAT_CIVIL = { celibataire: "célibataire", marie: "marié(e)", veuf: "veuf", veuve: "veuve" };
const STATUTS = { a_verifier: "À vérifier", valide: "Validée", corrige: "Corrigée" };
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
// abréviations courantes du registre, expliquées au survol et au lecteur d'écran
const ABREV = { "7bre": "septembre", "8bre": "octobre", "9bre": "novembre", "xbre": "décembre", "vve": "veuve", "id": "idem, comme la ligne du dessus", "cult": "cultivateur", "cultr": "cultivateur" };
const CLE_CORR = "serdux-corrections";

const $ = (s) => document.querySelector(s);
const ADMIN = document.body.dataset.mode === "admin"; // la page publique ne montre ni correction ni brouillon local
let fiches = [], resultats = [], affiches = 0, vue = "fiches", tri = { col: null, sens: 1 }, choisie = null;
const large = matchMedia("(min-width: 75rem)"); // assez large pour montrer le registre à côté de la liste
const propositions = JSON.parse(localStorage.getItem("original-propositions") || "{}");
const dire = (t) => { $("#message").textContent = t; };
const ICONE_CROIX = `<svg viewBox="0 0 10 10" aria-hidden="true" focusable="false"><path d="M1 1l8 8M9 1l-8 8"/></svg>`;
const corrections = {};
const reduit = matchMedia("(prefers-reduced-motion: reduce)").matches;
const tactile = matchMedia("(pointer: coarse)").matches;

// Stockage des corrections, interchangeable : localStorage aujourd'hui, Supabase plus tard.
// Pour passer à Supabase : créer la table corrections(id text primary key, contenu jsonb),
// remplir url et cle (clé publique « anon »), protéger l'écriture par une règle RLS, puis STOCKAGE = STOCKAGES.supabase.
const STOCKAGES = {
  local: {
    async charger() { return JSON.parse(localStorage.getItem(CLE_CORR) || "{}"); },
    async enregistrer(id, c) {
      const tout = JSON.parse(localStorage.getItem(CLE_CORR) || "{}");
      if (c) tout[id] = c; else delete tout[id];
      localStorage.setItem(CLE_CORR, JSON.stringify(tout));
    },
  },
  supabase: {
    url: "", cle: "",
    entetes() { return { apikey: this.cle, Authorization: `Bearer ${this.cle}`, "Content-Type": "application/json" }; },
    async charger() {
      const r = await fetch(`${this.url}/rest/v1/corrections?select=id,contenu`, { headers: this.entetes() });
      if (!r.ok) throw new Error(r.status);
      return Object.fromEntries((await r.json()).map((x) => [x.id, x.contenu]));
    },
    async enregistrer(id, c) {
      const r = c
        ? await fetch(`${this.url}/rest/v1/corrections`, { method: "POST", headers: { ...this.entetes(), Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ id, contenu: c }) })
        : await fetch(`${this.url}/rest/v1/corrections?id=eq.${encodeURIComponent(id)}`, { method: "DELETE", headers: this.entetes() });
      if (!r.ok) throw new Error(r.status);
    },
  },
};
const STOCKAGE = STOCKAGES.local;

const cle = (f) => `${f.source.vue}-${f.source.ligne ?? "x" + f._i}`;
const norm = (s) => (s ?? "").toString().normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/œ/g, "oe").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const esc = (s) => (s ?? "").toString().replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const vueTxt = (v) => String(v).padStart(3, "0");
const annee = (f) => parseInt((f.date_deces || "").slice(0, 4), 10) || null;

function levenshtein(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let min = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      min = Math.min(min, cur[j]);
    }
    if (min > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// rang d'un mot de la requête dans une fiche, pour trier par pertinence :
// 0 nom identique, 1 autre mot identique, 2 début de mot, 3 et plus graphie proche (1 faute dès 4 lettres, 2 dès 7) ; null si absent
function rangMot(q, f) {
  if (f._nom.includes(q)) return 0;
  if (f._mots.includes(q)) return 1;
  if (f._mots.some((m) => m.startsWith(q))) return 2;
  const tol = q.length >= 7 ? 2 : q.length >= 4 ? 1 : 0;
  let d = tol + 1;
  for (const m of f._mots) d = Math.min(d, levenshtein(q, m, tol));
  if (tol && d <= tol) return 2 + d;
  // en dernier recours, même prononciation (Mathey / Mattei, Schmitt / Chmit)
  return q.length >= 4 && f._phon.includes(phon(q)) ? 5 : null;
}

// clé phonétique simplifiée du français, pour les graphies d'époque
function phon(w) {
  return w.replace(/ph/g, "f").replace(/sch|sh/g, "ch").replace(/h/g, "").replace(/[ckq]/g, "k").replace(/z/g, "s").replace(/y/g, "i")
    .replace(/eau|au/g, "o").replace(/ai|ei/g, "e").replace(/(.)\1+/g, "$1").replace(/(?<=...)[estdx]$/, "");
}

// commune d'une fiche : le premier lieu du domicile (« Seloncourt né à … » -> Seloncourt), rapproché de la commune officielle
// (Vx Charmont -> Vieux-Charmont, Voujaucourt -> Voujeaucourt). Même règle pour la liste, la carte et le filtre.
const cleCommune = (c) => norm(c).replace(/\bvx\b/g, "vieux").replace(/\bgd\b/g, "grand").replace(/\bste\b/g, "sainte").replace(/\bst\b/g, "saint");
const GEO = { index: new Map(), pma: [], cache: new Map() };
function preparerGeo(geo) {
  for (const c of geo?.communes || []) {
    const k = cleCommune(c.nom);
    if (!GEO.index.has(k) || c.pma) GEO.index.set(k, c);
    if (c.pma) GEO.pma.push([k, c]);
  }
}
function resoudreCommune(texte) {
  const k = cleCommune(texte);
  if (!k) return null;
  if (GEO.cache.has(k)) return GEO.cache.get(k);
  let c = GEO.pma.find(([n]) => n === k)?.[1] || GEO.pma.find(([n]) => n.startsWith(k + " "))?.[1] || GEO.index.get(k);
  if (!c && k.length >= 6) c = GEO.pma.find(([n]) => levenshtein(k, n, 2) <= 2)?.[1];
  GEO.cache.set(k, c || null);
  return c || null;
}
function communeDe(f) {
  if (f._commune !== undefined) return f._commune;
  const brut = (f.domicile || "").replace(/^\s*\+?\s*n[ée]e?\s+(à|a)\s+/i, "").split(/,| n[ée]e? | \+ | morte? /)[0].replace(/^\+\s*/, "").trim();
  const ok = brut.length > 2 && !/^(id|idem|\?)$/i.test(brut);
  return (f._commune = ok ? resoudreCommune(brut)?.nom || brut : "");
}
const pluriel = (n, mot) => `${n.toLocaleString("fr-FR")} ${mot}${n > 1 ? "s" : ""}`;

function appliquer(f) {
  const c = corrections[cle(f)];
  return c ? { ...f, ...c.valeurs, incertain: c.incertain ?? f.incertain, validation: c.validation } : f;
}

// critères de filtrage, tous lus dans l'adresse de la page (seule source de vérité)
function lireCriteres(p) {
  const nombre = (k) => { const v = p.get(k); return v !== null && /^\d+$/.test(v.trim()) ? +v : null; };
  return {
    q: norm(p.get("q")).split(" ").filter(Boolean), statut: STATUTS[p.get("statut")] ? p.get("statut") : "",
    commune: p.get("commune") || "", metier: norm(p.get("metier")), km: p.get("commune") ? nombre("km") || null : null,
    ec: SITUATIONS[p.get("ec")] ? p.get("ec") : "", carnet: p.get("carnet") === "1",
    de: nombre("de"), a: nombre("a"), amin: nombre("amin"), amax: nombre("amax"),
  };
}

// chaque critère pris à part, pour savoir ce qu'une fiche rate
function tester(c, base, f) {
  const y = annee(f), ag = f.age;
  const rangs = c.q.map((m) => rangMot(m, base));
  return {
    rangs,
    q: !rangs.includes(null),
    statut: !c.statut || f.validation.statut === c.statut,
    commune: !c.commune || (c.km ? distanceKm(communeDe(base), c.commune) <= c.km : communeDe(base) === c.commune),
    ec: !c.ec || (c.ec === "inconnu" ? !f.etat_civil : f.etat_civil === c.ec),
    carnet: !c.carnet || carnet.has(cle(base)),
    metier: !c.metier || norm(f.profession).includes(c.metier),
    periode: (c.de === null && c.a === null) || (y !== null && (c.de === null || y >= c.de) && (c.a === null || y <= c.a)),
    age: (c.amin === null && c.amax === null) || (ag !== null && ag !== undefined && (c.amin === null || ag >= c.amin) && (c.amax === null || ag <= c.amax)),
  };
}
const CRITERES = ["q", "statut", "commune", "metier", "periode", "age", "ec", "carnet"];
const SITUATIONS = { celibataire: "célibataire", marie: "marié(e)", veuf: "veuf", veuve: "veuve", inconnu: "non lue" };
// distance à vol d'oiseau entre deux communes (1 unité de la carte = 1/1000 de degré de latitude, soit 111,2 m)
function distanceKm(a, b) {
  const x = resoudreCommune(a), y = resoudreCommune(b);
  return x && y ? Math.hypot(x.x - y.x, x.y - y.y) * 0.1112 : Infinity;
}
const carnet = new Set(JSON.parse(localStorage.getItem("original-carnet") || "[]"));
const sauf = (t, k) => CRITERES.every((x) => x === k || t[x]);
// fiches qui passent tous les filtres sauf la commune (ou sauf le métier) : base des compteurs des listes
const facettes = { commune: [], metier: [] };

function chercher() {
  const p = new URLSearchParams(location.search);
  const c = lireCriteres(p), { q, de, a, statut, commune, metier } = c;
  $("#q").value = p.get("q") || "";
  const t = TRIS[p.get("tri")] ? p.get("tri") : "";
  tri = t ? { col: t.replace(/^-/, ""), sens: t.startsWith("-") ? -1 : 1 } : { col: null, sens: 1 };
  if ($("#tri")) $("#tri").value = t;
  vue = p.get("vue") === "registre" ? "registre" : "fiches";
  const filtre = !!(statut || commune || metier || de !== null || a !== null || c.amin !== null || c.amax !== null || c.ec || c.carnet);
  // page publique : la vitrine tant qu'on ne cherche rien, les résultats dès qu'on cherche ou filtre
  const requete = !!(q.length || filtre || p.get("tri"));
  document.body.classList.toggle("a-requete", requete);
  document.querySelectorAll(".onglet").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.vue === vue)));
  pastilles(p);
  dire("");

  // un seul passage : les résultats, et les compteurs de chaque statut calculés avec tous les autres filtres actifs
  const parStatut = { a_verifier: 0, valide: 0, corrige: 0 }, parEc = { celibataire: 0, marie: 0, veuf: 0, veuve: 0, inconnu: 0 };
  let proches = 0;
  resultats = []; facettes.commune = []; facettes.metier = [];
  for (const base of fiches) {
    const f = appliquer(base), r = tester(c, base, f);
    if (sauf(r, "statut")) parStatut[f.validation.statut]++;
    if (sauf(r, "ec")) parEc[f.etat_civil in parEc ? f.etat_civil : "inconnu"]++;
    if (sauf(r, "commune")) facettes.commune.push(f);
    if (sauf(r, "metier")) facettes.metier.push(f);
    if (!CRITERES.every((x) => r[x])) continue;
    f._score = r.rangs.reduce((s, x) => s + x, 0);
    f._proche = r.rangs.some((x) => x >= 3);
    if (f._proche) proches++;
    resultats.push(f);
  }
  synchroniserFiltres(c, parStatut, filtre, parEc);
  if (q.length) resultats.sort((x, y) => x._score - y._score || x._i - y._i);
  if (tri.col) resultats.sort((x, y) => comparer(valeurTri(x, tri.col), valeurTri(y, tri.col), tri.sens) || x._i - y._i);
  affiches = 0;
  $("#liste").innerHTML = "";
  const n = resultats.length;
  if (!requete) $("#compte").textContent = `${pluriel(fiches.length, "fiche")} dans le registre. Tapez un nom pour commencer, ou parcourez-les ci-dessous.`;
  else if (q.length && proches) $("#compte").textContent = `${pluriel(n, "fiche")} : ${pluriel(n - proches, "exacte")}, ${proches} graphie${proches > 1 ? "s" : ""} proche${proches > 1 ? "s" : ""}.`;
  else $("#compte").textContent = `${pluriel(n, "fiche")}${c.carnet ? " dans votre carnet" : ""}${commune ? ` à ${commune}${c.km ? ` et à moins de ${c.km} km` : ""}` : ""}${metier ? `, métier « ${p.get("metier")} »` : ""}.`;
  if (choisie && !resultats.some((f) => cle(f) === choisie)) montrerSource(null);
  if (!resultats.length) {
    $("#liste").innerHTML = aucunResultat({ q, de, a, statut, commune, metier });
    $("#plus-zone").hidden = true;
    return;
  }
  afficherSuite();
}

// pourquoi rien ne correspond, et quoi faire
function aucunResultat({ q, de, a, statut, commune, metier }) {
  let titre = "Aucune fiche ne correspond.", texte = "Retirez un filtre ci-dessus, ou essayez un nom plus court : les premières lettres suffisent.", actions = "";
  if (de !== null && a !== null && de > a) {
    titre = `La période est inversée : ${de} vient après ${a}.`;
    texte = "Les décès vont de la première année à la seconde.";
    actions = `<button type="button" class="bouton" data-inverser>Chercher de ${a} à ${de}</button>`;
  } else if (statut && !fiches.some((f) => appliquer(f).validation.statut === statut)) {
    titre = `Aucune fiche n’a encore le statut « ${STATUTS[statut]} ».`;
    texte = "Les relecteurs n’ont pas encore validé ou corrigé de fiche. Retirez ce filtre pour voir les autres.";
  } else if (q.length) {
    const cherche = q.join(" ");
    const noms = [...new Set(fiches.map((f) => f.nom).filter(Boolean))]
      .map((nom) => [nom, levenshtein(cherche, norm(nom), 99)]).sort((x, y) => x[1] - y[1]).slice(0, 3).map(([nom]) => nom);
    titre = `Aucun nom ne ressemble assez à « ${esc(cherche)} »${document.querySelector("#filtres .pastille[data-retirer]:not([data-retirer='q'])") ? " avec ces filtres" : ""}.`;
    texte = "Les noms les plus proches dans le registre :";
    actions = noms.map((nom) => `<button type="button" class="pastille" data-suggerer="${esc(nom)}">${esc(nom)}</button>`).join("");
  }
  return `<div class="etat"><p><strong>${titre}</strong></p><p>${texte}</p>${actions ? `<div class="propositions">${actions}</div>` : ""}</div>`;
}

// filtres actifs, chacun retirable, et « Effacer la recherche »
const LIBELLES = { q: "Nom", statut: "Statut", "commune km": "Commune", metier: "Métier", "de a": "Période", "amin amax": "Âge", ec: "Situation", carnet: "Carnet" };
function intervalle(min, max, unite = "") {
  if (min !== null && max !== null) return min === max ? `${min}${unite}` : `${min} à ${max}${unite}`;
  return min !== null ? `à partir de ${min}${unite}` : `jusqu’à ${max}${unite}`;
}
function pastilles(p) {
  const c = lireCriteres(p);
  const valeurs = {
    q: p.get("q"), statut: STATUTS[c.statut], "commune km": c.commune && c.commune + (c.km ? ` et alentours (${c.km} km)` : ""), metier: p.get("metier"),
    ec: SITUATIONS[c.ec], carnet: c.carnet ? "mes fiches épinglées" : "",
    "de a": c.de !== null || c.a !== null ? intervalle(c.de, c.a) : "",
    "amin amax": c.amin !== null || c.amax !== null ? intervalle(c.amin, c.amax, " ans") : "",
  };
  const actifs = Object.keys(LIBELLES).filter((k) => valeurs[k]);
  const zone = $("#filtres");
  zone.hidden = !actifs.length;
  zone.innerHTML = actifs.map((k) => `<button type="button" class="pastille" data-retirer="${k}" aria-label="Retirer le filtre ${LIBELLES[k]} : ${esc(valeurs[k])}">${LIBELLES[k]} : ${esc(valeurs[k])} ${ICONE_CROIX}</button>`).join("")
    + (actifs.length ? `<button type="button" class="lien-bouton" data-retirer="tout">Effacer la recherche</button>` : "");
}

// tri des colonnes du registre
function valeurTri(f, col) {
  if (col === "vue") return f.source.vue * 10000 + (f.source.ligne ?? 0);
  if (col === "date" || col === "date_deces") return f.date_deces || null;
  if (col === "commune") return norm(communeDe(f)) || null;
  if (col === "ligne") return f.source.ligne;
  if (col === "statut") return STATUTS[f.validation.statut];
  return col === "age" ? f.age : f[col] == null ? null : norm(f[col]);
}
// les valeurs vides vont toujours à la fin, quel que soit le sens
function comparer(x, y, sens = 1) {
  if (x == null || x === "") return y == null || y === "" ? 0 : 1;
  if (y == null || y === "") return -1;
  return (typeof x === "number" ? x - y : x.localeCompare(y, "fr")) * sens;
}

function afficherSuite() {
  const lot = resultats.slice(affiches, affiches + PAGE);
  const html = vue === "registre" ? tableau(lot, affiches === 0) : lot.map(carte).join("");
  if (vue === "registre" && affiches > 0) $("#liste tbody").insertAdjacentHTML("beforeend", html);
  else $("#liste").insertAdjacentHTML("beforeend", html);
  affiches += lot.length;
  $("#plus-zone").hidden = affiches >= resultats.length;
}

function abreger(t) {
  return esc(t).replace(/\b(7bre|8bre|9bre|xbre|vve|id|cultr?)\b/gi, (m) => `<button type="button" class="abrev" data-sens="${ABREV[m.toLowerCase()]}">${m}<span class="sr"> (${ABREV[m.toLowerCase()]})</span></button>`);
}

function valeur(f, k) {
  const v = f[k];
  if (k === "date_deces" && !v && f.date_deces_texte) return dateCellule(f);
  if (v === null || v === undefined || v === "") return `<span class="vide">non renseigné</span>`;
  if (k === "etat_civil") return ETAT_CIVIL[v] || esc(v);
  if (k === "age") return v === 0 ? "moins d'un an" : `${v} ans`;
  if (k === "date_deces") return dateCellule(f);
  return abreger(v);
}

function dateCellule(f) {
  const ecrit = f.date_deces_texte ? `<span class="original">écrit « ${abreger(f.date_deces_texte)} »</span>` : "";
  return `${f.date_deces ? dateLisible(f.date_deces) : `<span class="vide">date non lue</span>`}${ecrit}`;
}

function dateLisible(d) {
  const [y, m, j] = d.split("-");
  return [j && String(+j), m && MOIS[+m - 1], y].filter(Boolean).join(" ");
}

const ICONE_DOUTE = `<svg class="doute-icone" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="7"/><path d="M6.1 6.2a1.9 1.9 0 1 1 2.7 1.7c-.5.3-.8.6-.8 1.2v.5M8 11.4v.2"/></svg>`;
const DOUTE = `<span class="doute">${ICONE_DOUTE}incertain</span>`;
const DOUTE_COURT = `<span class="doute">${ICONE_DOUTE}<span class="sr">lecture incertaine</span></span>`;
function marque(f, k) {
  return f.incertain.includes(k) ? ` ${DOUTE}` : "";
}

function badge(f) {
  const s = f.validation.statut;
  return `<span class="badge badge-${s}">${STATUTS[s] || s}</span>`;
}

// ce qu'a lu l'IA, ce qu'un humain a validé, ce que le visiteur a proposé : toujours visibles
function provenance(f, k) {
  const ia = f.lecture_ia && k in f.lecture_ia ? `<span class="provenance">L’IA avait lu « ${esc(f.lecture_ia[k] ?? "rien")} »</span>` : "";
  const prop = propositions[`${cle(f)}|${k}`];
  return ia + (prop ? `<span class="provenance proposee">Vous avez proposé « ${esc(prop.valeur)} », en attente de relecture</span>` : "");
}
const ICONE_CRAYON = `<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2.5 13.5l.8-3.2 7.6-7.6 2.4 2.4-7.6 7.6zM9.6 4l2.4 2.4"/></svg>`;
function boutonProposer(f, k, l) {
  return ADMIN ? "" : `<button type="button" class="proposer" data-proposer="${cle(f)}" data-champ="${k}" title="Proposer une correction : ${l}">${ICONE_CRAYON}<span class="sr">Proposer une correction : ${l}</span></button>`;
}

function carte(f) {
  const id = cle(f);
  const nom = [f.prenoms, f.nom].filter(Boolean).join(" ") || "Nom illisible";
  const lignes = CHAMPS.map(([k, l]) => `<div class="ligne-fiche${f.incertain.includes(k) ? " est-incertain" : ""}"><dt>${l}</dt><dd><span class="valeur">${valeur(f, k)}${marque(f, k)}${provenance(f, k)}</span>${boutonProposer(f, k, l)}</dd></div>`).join("");
  const humain = historique(f);
  return `<article class="fiche${choisie === id ? " choisie" : ""}" data-fiche="${id}" aria-labelledby="t-${id}">
    <div class="fiche-tete">
      <h3 id="t-${id}">${esc(nom)}${f.incertain.some((k) => k === "nom" || k === "prenoms") ? ` ${DOUTE}` : ""}</h3>
      ${badge(f)}
    </div>
    <p class="source">Page ${f.source.vue} du registre (vue ${vueTxt(f.source.vue)}), ligne ${f.source.ligne ?? "sans numéro"}</p>
    ${humain}
    <dl>${lignes}</dl>
    <details class="brut"><summary>Transcription complète de la ligne</summary><p>${abreger(f.transcription_brute)}</p></details>
    ${homonymes(f)}
    <div class="actions">
      <button type="button" class="bouton" data-voir="${id}" aria-pressed="${choisie === id}">Voir sur le registre</button>
      <button type="button" class="lien-bouton" data-epingler="${id}" aria-pressed="${carnet.has(id)}">${carnet.has(id) ? "Retirer de mon carnet" : "Épingler dans mon carnet"}</button>
      ${ADMIN ? `<button type="button" class="lien-bouton" data-corriger="${id}">Corriger ou valider</button>` : ""}
      ${ADMIN && corrections[id] ? `<button type="button" class="lien-bouton" data-annuler="${id}">Annuler ma correction</button>` : ""}
    </div>
  </article>`;
}

function celluleRegistre(f, k) {
  if (k === "ligne") return `<td class="num">${f.source.ligne ?? ""}</td>`;
  if (k === "vue") return `<td class="num">${f.source.vue}</td>`;
  if (k === "statut") return `<td>${badge(f)}</td>`;
  const v = k === "date_deces" ? dateCellule(f) : f[k] == null ? "" : k === "etat_civil" ? ETAT_CIVIL[f[k]] || esc(f[k]) : abreger(f[k]);
  return `<td${f.incertain.includes(k) ? ' class="est-incertain"' : ""}>${v}${f.incertain.includes(k) ? DOUTE_COURT : ""}</td>`;
}
function tableau(lot, entete) {
  const lignes = lot.map((f) => `<tr data-ligne-registre="${cle(f)}"${choisie === cle(f) ? ' class="choisie"' : ""}>
      ${COLONNES_REGISTRE.map(([k]) => celluleRegistre(f, k)).join("")}
      <td><button type="button" class="lien-bouton" data-voir="${cle(f)}" aria-pressed="${choisie === cle(f)}">Voir<span class="sr"> la ligne ${f.source.ligne ?? ""} de la page ${f.source.vue} sur le registre</span></button>${ADMIN ? `<button type="button" class="lien-bouton" data-corriger="${cle(f)}">Corriger<span class="sr"> la ligne ${f.source.ligne ?? ""} de la page ${f.source.vue}</span></button>` : ""}</td>
    </tr>`).join("");
  if (!entete) return lignes;
  return `<div class="tableau-defile" tabindex="0" role="region" aria-label="Fiches en tableau, dans l’ordre des colonnes du registre">
    <table><caption class="sr">Fiches dans l’ordre des colonnes du registre ; une icône signale une lecture incertaine ; les en-têtes trient les colonnes ; cliquer une ligne la montre sur le registre</caption>
    <thead><tr>${COLONNES_REGISTRE.map(([k, l]) => {
      const s = tri.col === k || (tri.col === "date" && k === "date_deces") ? ` aria-sort="${tri.sens > 0 ? "ascending" : "descending"}"` : "";
      return `<th scope="col"${s}><button type="button" class="tri" data-tri="${k}">${l}<svg viewBox="0 0 10 10" aria-hidden="true" focusable="false"><path d="M2 4l3-3 3 3M5 1v8"/></svg><span class="sr">, trier</span></button></th>`;
    }).join("")}<th scope="col">Registre</th></tr></thead>
    <tbody>${lignes}</tbody></table></div>`;
}

// --- retour à la source : la zone exacte du registre, à côté de la liste (en grand sur petit écran) ---
// extrait d'une image : x0..x1 et y0..y1 en % de la largeur et de la hauteur.
// RATIO (hauteur / largeur moyenne des doubles pages) réserve la place ; la vraie proportion est posée au chargement.
const RATIO = 0.775;
function caler(img, larg, haut) { img.parentNode.style.aspectRatio = `${larg * img.naturalWidth} / ${haut * img.naturalHeight}`; }
function extrait(f, x0, x1, y0, y1, alt, avecBande = true) {
  const larg = x1 - x0, haut = y1 - y0;
  const bande = avecBande && f.y_haut != null ? `<span class="extrait-bande" style="top:${(((f.y_haut - y0) / haut) * 100).toFixed(2)}%;height:${(((f.y_bas - f.y_haut) / haut) * 100).toFixed(2)}%"></span>` : "";
  return `<span class="extrait" style="aspect-ratio:${larg} / ${(haut * RATIO).toFixed(2)}">
    <img src="images/15Q375_${vueTxt(f.source.vue)}.jpg" alt="${esc(alt)}" decoding="async" onload="caler(this, ${larg}, ${haut})"
      style="width:${((100 / larg) * 100).toFixed(2)}%;left:${((-x0 / larg) * 100).toFixed(2)}%;top:${((-y0 / haut) * 100).toFixed(2)}%">${bande}</span>`;
}
function montrerSource(id) {
  const panneau = $("#source");
  const f = id && resultats.find((x) => cle(x) === id);
  choisie = f ? id : null;
  document.querySelectorAll(".choisie").forEach((e) => e.classList.remove("choisie"));
  document.querySelectorAll("[data-voir][aria-pressed]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.voir === choisie)));
  if (!panneau) return;
  if (!f) { panneau.hidden = true; document.body.classList.remove("avec-source"); return; }
  document.querySelector(`[data-fiche="${id}"], [data-ligne-registre="${id}"]`)?.classList.add("choisie");
  const y0 = Math.max(0, (f.y_haut ?? 13) - 5), y1 = Math.min(100, (f.y_bas ?? 97) + 5);
  const nom = [f.prenoms, f.nom].filter(Boolean).join(" ") || "nom illisible";
  $("#source-titre").textContent = `${nom} sur le registre`;
  $("#source-corps").innerHTML = `<p class="source">Page ${f.source.vue} du registre (vue ${vueTxt(f.source.vue)}), ligne ${f.source.ligne ?? "sans numéro"}. La bande marque la ligne.</p>
    <figure class="source-extrait">${extrait(f, 0, 50, y0, y1, `Page de gauche du registre, ligne de ${nom}`)}
      <figcaption>Page de gauche : numéro, nom, prénoms, profession, domicile, âge, date du décès.</figcaption></figure>
    <figure class="source-extrait">${extrait(f, 50, 100, y0, y1, `Page de droite du registre, suite de la ligne de ${nom}`)}
      <figcaption>Page de droite : situation, déclarations, héritiers.</figcaption></figure>
    <p><button type="button" class="bouton" data-agrandir="${id}">Ouvrir la page entière</button></p>`;
  panneau.hidden = false;
  document.body.classList.add("avec-source");
  $("#source-annonce").textContent = `Ligne ${f.source.ligne ?? ""} de ${nom} affichée à côté de la liste.`;
}

// --- visionneuse zoomable : ouvre la vue, zoome sur la ligne et la surligne ---
const vis = { e: 1, x: 0, y: 0, f: null, retour: null, ptrs: new Map(), pince: null, tap: null };
function ouvrirVue(f, depuis) {
  vis.retour = depuis; vis.f = f;
  const v = vueTxt(f.source.vue), l = f.source.ligne, aLigne = f.y_haut != null;
  $("#vis-titre").textContent = `Page ${f.source.vue} du registre (vue ${v})${l ? `, ligne ${l}` : ""}`;
  $("#vis-aide").textContent = tactile
    ? "Pincez avec deux doigts pour zoomer, touchez deux fois pour agrandir, glissez un doigt pour déplacer."
    : "Faites glisser pour déplacer. Molette, double-clic ou boutons pour zoomer ; au clavier, flèches pour déplacer, + et − pour zoomer.";
  $("#vis-cadre").innerHTML = `<div id="vis-scene" class="vis-scene"><img id="vis-img" alt="Double page ${v} du registre 15Q375"><span class="vis-bande" hidden></span></div>
    <p id="vis-charge" class="vis-charge" role="status">Chargement de l’image…</p>`;
  $("#vis-ligne").hidden = !aLigne;
  $("#vis-annonce").textContent = "";
  const img = $("#vis-img");
  img.onload = () => {
    $("#vis-charge").remove();
    $("#vis-scene").style.width = img.naturalWidth + "px";
    if (!aLigne) return ajuster();
    const bande = $(".vis-bande");
    bande.style.top = f.y_haut + "%"; bande.style.height = (f.y_bas - f.y_haut) + "%"; bande.hidden = false;
    allerLigne();
    $("#vis-annonce").textContent = `Ligne ${l ?? ""} surlignée sur l’image.`;
  };
  img.onerror = () => { $("#vis-charge").textContent = "L’image n’a pas pu être chargée."; };
  img.src = `images/15Q375_${v}.jpg`;
  $("#visionneuse").showModal();
}
function poser() { const s = $("#vis-scene"); if (s) s.style.transform = `translate(${vis.x}px, ${vis.y}px) scale(${vis.e})`; }
function ajuster() {
  const c = $("#vis-cadre"), i = $("#vis-img");
  if (!i?.naturalWidth) return;
  vis.e = Math.min(c.clientWidth / i.naturalWidth, c.clientHeight / i.naturalHeight);
  vis.x = (c.clientWidth - i.naturalWidth * vis.e) / 2; vis.y = (c.clientHeight - i.naturalHeight * vis.e) / 2; poser();
}
// la ligne assez grande pour être lue (bande d'au moins 56 px), le début de ligne (le nom) à gauche
function allerLigne() {
  const c = $("#vis-cadre"), i = $("#vis-img"), f = vis.f;
  if (!i?.naturalWidth || f.y_haut == null) return;
  const hBande = ((f.y_bas - f.y_haut) / 100) * i.naturalHeight;
  vis.e = Math.min(4, Math.max(c.clientWidth / i.naturalWidth, 56 / hBande));
  const larg = i.naturalWidth * vis.e;
  vis.x = larg <= c.clientWidth ? (c.clientWidth - larg) / 2 : 0;
  vis.y = c.clientHeight / 2 - ((f.y_haut + f.y_bas) / 200) * i.naturalHeight * vis.e;
  poser();
}
function zoomer(k, cx, cy) {
  const c = $("#vis-cadre").getBoundingClientRect();
  cx = cx ?? c.width / 2; cy = cy ?? c.height / 2;
  const e = Math.min(4, Math.max(0.05, vis.e * k));
  vis.x = cx - (cx - vis.x) * (e / vis.e); vis.y = cy - (cy - vis.y) * (e / vis.e);
  vis.e = e; poser();
}
function pince() {
  const [a, b] = [...vis.ptrs.values()];
  return { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2 };
}

function brancher() {
  const form = $("#recherche");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const p = new URLSearchParams(location.search), q = $("#q").value.trim();
    q ? p.set("q", q) : p.delete("q");
    history.pushState(null, "", "?" + p);
    chercher();
    $("#resultats").focus();
  });
  window.addEventListener("popstate", chercher);
  construireFiltres();
  $("#tri")?.addEventListener("change", (e) => {
    const p = new URLSearchParams(location.search);
    e.target.value ? p.set("tri", e.target.value) : p.delete("tri");
    history.replaceState(null, "", "?" + p);
    chercher();
  });
  $("#source")?.addEventListener("click", (e) => {
    const g = e.target.closest("[data-agrandir]");
    if (g) ouvrirVue(resultats.find((f) => cle(f) === g.dataset.agrandir), g);
    if (e.target.closest("#source-fermer")) { const id = choisie; montrerSource(null); document.querySelector(`[data-voir="${id}"]`)?.focus(); }
  });
  large.addEventListener("change", () => { if (!large.matches) montrerSource(null); });
  $("#taille")?.addEventListener("click", () => taille(!document.documentElement.classList.contains("gros")));
  brancherExtras();
  $("#prop-form")?.addEventListener("submit", envoyerProposition);
  $("#prop-annuler")?.addEventListener("click", () => $("#proposition").close());
  $("#proposition")?.addEventListener("close", () => propEnCours?.depuis?.focus());
  $("#lire-alphabet")?.addEventListener("click", alphabet);
  document.querySelectorAll(".onglet").forEach((b) => b.addEventListener("click", () => {
    const p = new URLSearchParams(location.search);
    b.dataset.vue === "registre" ? p.set("vue", "registre") : p.delete("vue");
    history.replaceState(null, "", "?" + p);
    chercher();
  }));
  $("#plus").addEventListener("click", () => {
    const avant = affiches;
    afficherSuite();
    const cible = vue === "registre" ? document.querySelectorAll("#liste tbody tr")[avant]?.querySelector("button") : document.querySelectorAll(".fiche")[avant]?.querySelector("h3");
    if (cible) { cible.tabIndex = cible.tabIndex < 0 ? -1 : cible.tabIndex; cible.focus(); }
  });
  const relancer = (p, focus) => { history.pushState(null, "", p.toString() ? "?" + p : location.pathname); chercher(); focus?.(); };
  $("#filtres").addEventListener("click", (e) => {
    const b = e.target.closest("[data-retirer]");
    if (!b) return;
    const p = new URLSearchParams(location.search);
    (b.dataset.retirer === "tout" ? [...Object.keys(LIBELLES), "tri"] : [b.dataset.retirer]).forEach((k) => k.split(" ").forEach((x) => p.delete(x)));
    relancer(p, () => (document.querySelector("#filtres .pastille") || $("#q")).focus());
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && document.activeElement?.classList.contains("abrev")) document.activeElement.classList.add("ferme"); });
  document.addEventListener("focusout", (e) => e.target.classList?.remove("ferme"));
  $("#liste").addEventListener("click", (e) => {
    const inv = e.target.closest("[data-inverser]");
    if (inv) { const p = new URLSearchParams(location.search), de = p.get("de"); p.set("de", p.get("a")); p.set("a", de); return relancer(p, () => $("#resultats").focus()); }
    const sugg = e.target.closest("[data-suggerer]");
    if (sugg) { const p = new URLSearchParams(location.search); p.set("q", sugg.dataset.suggerer); return relancer(p, () => $("#resultats").focus()); }
    const t = e.target.closest("[data-tri]");
    if (t) {
      const col = t.dataset.tri === "date_deces" ? "date" : t.dataset.tri;
      const p = new URLSearchParams(location.search);
      p.set("tri", (tri.col === col && tri.sens > 0 ? "-" : "") + col);
      if (!TRIS[p.get("tri")]) TRIS[p.get("tri")] = TRIS[col] || col; // colonne sans tri nommé : on l'accepte quand même
      history.replaceState(null, "", "?" + p);
      chercher();
      return $(`[data-tri="${t.dataset.tri}"]`).focus();
    }
    const prop = e.target.closest("[data-proposer]");
    if (prop) return ouvrirProposition(prop.dataset.proposer, prop.dataset.champ, prop);
    const epi = e.target.closest("[data-epingler]");
    if (epi) return epingler(epi);
    const voir = e.target.closest("[data-voir]") || (!e.target.closest("button, a, summary") && e.target.closest("tr[data-ligne-registre]"));
    if (voir) {
      const id = voir.dataset.voir || voir.dataset.ligneRegistre;
      if (large.matches && $("#source")) {
        montrerSource(id);
        if (e.detail === 0) $("#source-titre").focus(); // au clavier, on suit l'extrait ; à la souris, on reste dans la liste
        return;
      }
      return ouvrirVue(resultats.find((f) => cle(f) === id), voir.dataset.voir ? voir : voir.querySelector("[data-voir]"));
    }
    const corr = e.target.closest("[data-corriger]");
    if (corr) return ouvrirEdition(corr.dataset.corriger, corr);
    const annul = e.target.closest("[data-annuler]");
    if (annul) annulerCorrection(annul.dataset.annuler);
  });
  $("#export").addEventListener("click", () => exporter("csv"));
  $("#export-json")?.addEventListener("click", () => exporter("json"));
  $("#export-corr")?.addEventListener("click", () => {
    const n = Object.keys(corrections).length;
    if (!n) { dire("Aucune correction enregistrée dans ce navigateur."); return; }
    telecharger(new Blob([JSON.stringify(corrections, null, 1)], { type: "application/json" }), `original-corrections-${new Date().toISOString().slice(0, 10)}.json`);
    dire(`${n} correction${n > 1 ? "s" : ""} téléchargée${n > 1 ? "s" : ""}.`);
  });

  const cadre = $("#vis-cadre");
  document.querySelectorAll("[data-zoom]").forEach((b) => b.addEventListener("click", () => (+b.dataset.zoom ? zoomer(+b.dataset.zoom > 0 ? 1.25 : 0.8) : ajuster())));
  $("#vis-ligne").addEventListener("click", allerLigne);
  cadre.addEventListener("wheel", (e) => { e.preventDefault(); const r = cadre.getBoundingClientRect(); zoomer(e.deltaY < 0 ? 1.15 : 0.87, e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  // un doigt ou la souris déplace, deux doigts pincent, deux appuis rapprochés zooment
  cadre.addEventListener("pointerdown", (e) => {
    try { cadre.setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ }
    vis.ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (vis.ptrs.size === 2) vis.pince = pince();
    const r = cadre.getBoundingClientRect(), t = vis.tap;
    if (vis.ptrs.size === 1 && t && e.timeStamp - t.t < 320 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 30) {
      zoomer(vis.e >= 3.9 ? 0.5 : 2, e.clientX - r.left, e.clientY - r.top); vis.tap = null;
    } else vis.tap = { t: e.timeStamp, x: e.clientX, y: e.clientY };
  });
  cadre.addEventListener("pointermove", (e) => {
    const avant = vis.ptrs.get(e.pointerId);
    if (!avant) return;
    vis.ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (vis.ptrs.size === 2 && vis.pince) {
      const p = pince(), r = cadre.getBoundingClientRect();
      vis.x += p.cx - vis.pince.cx; vis.y += p.cy - vis.pince.cy;
      zoomer(p.d / vis.pince.d, p.cx - r.left, p.cy - r.top);
      vis.pince = p;
    } else if (vis.ptrs.size === 1) { vis.x += e.clientX - avant[0]; vis.y += e.clientY - avant[1]; poser(); }
  });
  const lacher = (e) => { vis.ptrs.delete(e.pointerId); if (vis.ptrs.size < 2) vis.pince = null; };
  cadre.addEventListener("pointerup", lacher);
  cadre.addEventListener("pointercancel", lacher);
  cadre.addEventListener("keydown", (e) => {
    const d = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key];
    if (d) { e.preventDefault(); vis.x += d[0]; vis.y += d[1]; poser(); }
    if (e.key === "+" || e.key === "=") zoomer(1.25);
    if (e.key === "-") zoomer(0.8);
  });
  $("#vis-fermer").addEventListener("click", () => $("#visionneuse").close());
  $("#visionneuse").addEventListener("close", () => { vis.ptrs.clear(); vis.retour?.focus(); });

  // menu : depuis les résultats, revenir à la vitrine et à la section demandée
  document.querySelectorAll(".nav a").forEach((a) => a.addEventListener("click", (e) => {
    if (a.pathname !== location.pathname || !a.hash) return; // lien vers l'autre page, ou vers le carnet
    e.preventDefault();
    if (a.hash === "#q") { $("#q").focus(); $("#q").scrollIntoView({ block: "center", behavior: reduit ? "auto" : "smooth" }); return; }
    if (location.search) { history.pushState(null, "", location.pathname + a.hash); chercher(); } else history.replaceState(null, "", a.hash);
    const cible = $(a.hash);
    cible.scrollIntoView({ behavior: reduit ? "auto" : "smooth" });
    cible.focus({ preventScroll: true });
  }));

  if (ADMIN) brancherEdition();
}

// --- corrections (espace de relecture) ---
let enEdition = null;
const ERREURS = {
  age: (v) => v !== "" && !(/^\d{1,3}$/.test(v) && +v <= 120) ? "L’âge doit être un nombre entier de 0 à 120." : "",
  date_deces: (v) => {
    if (v === "") return "";
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    const d = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (!m || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return "Écrivez une date réelle au format AAAA-MM-JJ, par exemple 1857-03-21.";
    return +m[1] < 1800 || +m[1] > 1970 ? "L’année doit être comprise entre 1800 et 1970." : "";
  },
  etat_civil: (v) => v !== "" && !ETAT_CIVIL[v] ? "Choisissez l’état civil dans la liste." : "",
  par: (v) => v.trim() ? "" : "Indiquez votre nom ou pseudonyme : il signe la relecture.",
};

function champEdition(k, l, f) {
  const inc = f.incertain.includes(k) ? `<span class="doute-libelle"> (lecture incertaine)</span>` : "";
  const aide = k === "date_deces" ? `<span id="aide-${k}" class="aide-champ">Format AAAA-MM-JJ, entre 1800 et 1970.</span>` : "";
  const decrit = `${k === "date_deces" ? `aide-${k} ` : ""}err-${k}`;
  const ctrl = k === "etat_civil"
    ? `<select id="ed-${k}" name="${k}" aria-describedby="${decrit}"><option value="">non renseigné</option>${Object.entries(ETAT_CIVIL).map(([v, t]) => `<option value="${v}"${f[k] === v ? " selected" : ""}>${t}</option>`).join("")}</select>`
    : `<input id="ed-${k}" name="${k}" type="text"${k === "age" ? ' inputmode="numeric"' : ""} aria-describedby="${decrit}" value="${esc(f[k] ?? "")}">`;
  return `<div class="champ"><label for="ed-${k}">${l}${inc}</label>${aide}${ctrl}<p id="err-${k}" class="erreur" hidden></p></div>`;
}

function ouvrirEdition(id, depuis) {
  const base = fiches.find((x) => cle(x) === id), f = appliquer(base);
  enEdition = { id, depuis, base, f };
  $("#ed-titre").textContent = `Relire la fiche, page ${f.source.vue} du registre, ligne ${f.source.ligne ?? "sans numéro"}`;
  $("#ed-champs").innerHTML = CHAMPS.map(([k, l]) => champEdition(k, l, f)).join("")
    + `<div class="champ"><label for="ed-par">Votre nom ou pseudonyme <span aria-hidden="true">*</span></label><input id="ed-par" name="par" type="text" required aria-required="true" autocomplete="nickname" aria-describedby="err-par" value="${esc(localStorage.getItem("serdux-nom") || "")}"><p id="err-par" class="erreur" hidden></p></div>`;
  $("#edition").showModal();
}

// vérifie les champs demandés, affiche les messages sous chaque champ, place le focus sur le premier en erreur
function verifier(noms) {
  let premier = null;
  noms.forEach((k) => {
    const el = $(`#ed-${k}`), msg = ERREURS[k] ? ERREURS[k](el.value.trim()) : "", err = $(`#err-${k}`);
    err.textContent = msg; err.hidden = !msg;
    if (msg) { el.setAttribute("aria-invalid", "true"); premier ??= el; } else el.removeAttribute("aria-invalid");
  });
  premier?.focus();
  return !premier;
}

async function sauver(id, c, message) {
  if (c) corrections[id] = c; else delete corrections[id];
  try { await STOCKAGE.enregistrer(id, c); } catch { dire("La correction n’a pas pu être enregistrée."); return; }
  const y = scrollY;
  chercher();
  scrollTo(0, y);
  dire(message);
}

async function enregistrerEdition(mode) {
  const { id, base, f, depuis } = enEdition;
  if (!verifier(mode === "valider" ? ["par"] : [...CHAMPS.map(([k]) => k), "par"])) return;
  const par = $("#ed-par").value.trim();
  localStorage.setItem("serdux-nom", par);
  const le = new Date().toISOString().slice(0, 10);
  const valeurs = {}, changes = [];
  CHAMPS.forEach(([k]) => {
    let v = mode === "valider" ? f[k] ?? null : $(`#ed-${k}`).value.trim();
    if (mode !== "valider") v = v === "" ? null : k === "age" ? parseInt(v, 10) : v;
    valeurs[k] = v;
    if (v !== (base[k] ?? null)) changes.push(k);
  });
  const corrige = mode !== "valider" && changes.length > 0;
  // un champ relu et corrigé n'est plus incertain ; une fiche validée telle quelle non plus
  const incertain = mode === "valider" ? [] : base.incertain.filter((k) => !changes.includes(k));
  enEdition = null;
  $("#edition").close();
  await sauver(id, { valeurs, incertain, validation: { statut: corrige ? "corrige" : "valide", par, le } },
    corrige ? `Fiche corrigée par ${par} (${changes.length} champ${changes.length > 1 ? "s" : ""}). Elle est enregistrée dans ce navigateur.`
      : `Fiche validée telle quelle par ${par}. Elle est enregistrée dans ce navigateur.`);
  (document.querySelector(`[data-corriger="${id}"]`) || depuis)?.focus();
}

async function annulerCorrection(id) {
  await sauver(id, null, "Correction annulée : la fiche revient à la transcription automatique.");
  document.querySelector(`[data-corriger="${id}"]`)?.focus();
}

function brancherEdition() {
  $("#ed-form").addEventListener("submit", (e) => { e.preventDefault(); enregistrerEdition("corriger"); });
  $("#ed-valider").addEventListener("click", () => enregistrerEdition("valider"));
  $("#ed-annuler").addEventListener("click", () => $("#edition").close());
  $("#edition").addEventListener("close", () => { if (enEdition) { enEdition.depuis?.focus(); enEdition = null; } });
  $("#import-corr").addEventListener("click", () => $("#import-fichier").click());
  $("#import-fichier").addEventListener("change", async (e) => {
    const fichier = e.target.files[0];
    e.target.value = "";
    if (!fichier) return;
    let lues;
    try { lues = JSON.parse(await fichier.text()); } catch { dire("Ce fichier n’est pas un fichier de corrections valide."); return; }
    const connues = new Set(fiches.map(cle));
    const bonnes = Object.entries(lues ?? {}).filter(([id, c]) => connues.has(id) && c?.valeurs && STATUTS[c?.validation?.statut]);
    for (const [id, c] of bonnes) { corrections[id] = c; await STOCKAGE.enregistrer(id, c); }
    chercher();
    dire(`${bonnes.length} correction${bonnes.length > 1 ? "s" : ""} importée${bonnes.length > 1 ? "s" : ""}${Object.keys(lues ?? {}).length > bonnes.length ? ", les autres entrées du fichier ont été ignorées" : ""}.`);
  });
}

function exporter(format = "csv") {
  if (format === "json") {
    const lot = resultats.map((f) => Object.fromEntries([["registre", f.source.cote], ["vue", f.source.vue], ["ligne", f.source.ligne], ...CHAMPS.map(([k]) => [k, f[k] ?? null]),
      ["commune", communeDe(f) || null], ["statut", f.validation.statut], ["incertain", f.incertain]]));
    const nom = `original-${new Date().toISOString().slice(0, 10)}.json`;
    telecharger(new Blob([JSON.stringify(lot, null, 1)], { type: "application/json" }), nom);
    return dire(`${pluriel(lot.length, "fiche")} exportée${lot.length > 1 ? "s" : ""} dans ${nom}.`);
  }
  const cols = ["vue", "ligne", ...CHAMPS.map(([k]) => k), "commune", "statut", "incertain"];
  const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = resultats.map((f) => [f.source.vue, f.source.ligne, ...CHAMPS.map(([k]) => f[k]), communeDe(f), f.validation.statut, f.incertain.join(" ")].map(cell).join(";"));
  const p = new URLSearchParams(location.search);
  const sujet = norm([p.get("q"), p.get("commune"), p.get("metier"), p.get("de"), p.get("a"), p.get("amin") && p.get("amin") + "ans", p.get("amax") && p.get("amax") + "ans"].filter(Boolean).join(" ")).replace(/ /g, "-") || "toutes";
  const nom = `original-${sujet}-${new Date().toISOString().slice(0, 10)}.csv`;
  telecharger(new Blob(["\ufeff" + [cols.join(";"), ...rows].join("\r\n")], { type: "text/csv" }), nom);
  dire(`${pluriel(rows.length, "fiche")} exportée${rows.length > 1 ? "s" : ""} dans ${nom}.`);
}

function telecharger(blob, nom) {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: nom });
  a.click();
  URL.revokeObjectURL(a.href);
}

(window.FICHES ? Promise.resolve(window.FICHES) : fetch("data/index.json").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }))
  .then(async (data) => {
    if (ADMIN) Object.assign(corrections, await STOCKAGE.charger().catch(() => ({})));
    preparerGeo(window.GEO || await fetch("data/geo.json").then((r) => r.json()).catch(() => null));
    fiches = data.map((f, i) => {
      const mots = norm([f.nom, f.prenoms, f.domicile].join(" ")).split(" ").filter(Boolean);
      return { ...f, _i: i, _nom: norm(f.nom).split(" "), _mots: mots, _phon: mots.map(phon), _prof: norm(f.profession) };
    });
    fiches.forEach((f) => { const k = cleNom(f); if (k) (parNom.get(k) || parNom.set(k, []).get(k)).push(f); });
    taille(localStorage.getItem("original-taille") === "gros");
    reglages();
    suggestions();
    brancher();
    if (!ADMIN) vitrine();
    chercher();
    if (location.search && !ADMIN) $("#resultats").scrollIntoView();
  })
  .catch(() => {
    $("#compte").textContent = "";
    $("#liste").innerHTML = `<div class="etat"><p><strong>Les fiches n'ont pas pu être chargées.</strong></p><p>Vérifiez que le dossier data est bien à côté de index.html, puis rechargez la page.</p></div>`;
  });

// --- vitrine de la page publique (chiffres tirés des fiches, rien d'inventé) ---

function aller(params) {
  history.pushState(null, "", "?" + new URLSearchParams(params));
  chercher();
  $("#resultats").focus();
  $("#resultats").scrollIntoView({ behavior: reduit ? "auto" : "smooth" });
}

function vitrine() {
  const totalFiches = fiches.length.toLocaleString("fr-FR");
  $("#total-vies").textContent = totalFiches;

  // frise : années tirées des données (celles qui pèsent au moins 1 % des décès datés, et l'intervalle entre elles)
  const parMois = {}, parAn = {};
  fiches.forEach((f) => {
    const m = (f.date_deces || "").slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(m)) return;
    parMois[m] = (parMois[m] || 0) + 1; parAn[m.slice(0, 4)] = (parAn[m.slice(0, 4)] || 0) + 1;
  });
  const dates = Object.values(parAn).reduce((t, n) => t + n, 0);
  const fortes = Object.keys(parAn).filter((y) => parAn[y] >= dates / 100).map(Number);
  const y0 = Math.min(...fortes), y1 = Math.max(...fortes);
  const annees = Array.from({ length: y1 - y0 + 1 }, (_, i) => y0 + i);
  const mois = annees.flatMap((y) => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, "0")}`));
  const nb = (m) => parMois[m] || 0;
  const max = Math.max(...mois.map(nb));
  const total = mois.reduce((t, m) => t + nb(m), 0);
  const nomMois = (m) => `${MOIS[+m.slice(5) - 1]} ${m.slice(0, 4)}`;
  $("#frise-resume").textContent = `${total.toLocaleString("fr-FR")} décès datés entre ${y0} et ${y1}${dates > total ? `, et ${dates - total} en dehors de cette période` : ""}. Chaque barre est un mois ; choisissez une année pour voir ses fiches.`;
  const g = $("#frise-graphe");
  g.style.setProperty("--n", mois.length);
  g.innerHTML = `<p class="frise-valeur" id="frise-valeur" aria-hidden="true">Survolez, touchez ou parcourez les mois au clavier.</p>
    <div class="barres" role="slider" tabindex="0" aria-label="Décès par mois, flèches gauche et droite pour parcourir" aria-valuemin="0" aria-valuemax="${mois.length - 1}" aria-valuenow="0" aria-valuetext="${nomMois(mois[0])} : ${nb(mois[0])} décès">
    ${mois.map((m) => `<span class="barre-mois" style="--h:${(nb(m) / max).toFixed(3)}"></span>`).join("")}</div>
    <div class="annees">${annees.map((y) => `<button type="button" class="annee" data-annee="${y}">${y}<span class="annee-n">${parAn[y] || 0} décès</span></button>`).join("")}</div>`;
  const barres = g.querySelector(".barres");
  const choisir = (i) => {
    i = Math.max(0, Math.min(mois.length - 1, i));
    g.querySelector(".actif")?.classList.remove("actif");
    barres.children[i].classList.add("actif");
    barres.setAttribute("aria-valuenow", i);
    barres.setAttribute("aria-valuetext", `${nomMois(mois[i])} : ${nb(mois[i])} décès`);
    $("#frise-valeur").innerHTML = `<strong>${nomMois(mois[i])}</strong> : ${nb(mois[i])} décès`;
    return i;
  };
  let courant = 0;
  const sous = (e) => { const r = barres.getBoundingClientRect(); return Math.floor(((e.clientX - r.left) / r.width) * mois.length); };
  barres.addEventListener("pointermove", (e) => { courant = choisir(sous(e)); });
  barres.addEventListener("pointerdown", (e) => { courant = choisir(sous(e)); });
  barres.addEventListener("focus", () => { courant = choisir(courant); });
  barres.addEventListener("keydown", (e) => {
    const pas = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -12, PageUp: 12, Home: -1e4, End: 1e4 }[e.key];
    if (pas) { e.preventDefault(); courant = choisir(courant + pas); }
  });
  g.addEventListener("click", (e) => { const b = e.target.closest("[data-annee]"); if (b) aller({ de: b.dataset.annee, a: b.dataset.annee }); });
  // le même contenu en tableau pour les lecteurs d'écran
  $("#frise-tableau").innerHTML = `<div class="sr"><table><caption>Décès datés par mois et par année</caption>
    <thead><tr><th scope="col">Année</th>${MOIS.map((m) => `<th scope="col">${m}</th>`).join("")}<th scope="col">Total</th></tr></thead>
    <tbody>${annees.map((y) => `<tr><th scope="row">${y}</th>${MOIS.map((_, i) => `<td>${nb(`${y}-${String(i + 1).padStart(2, "0")}`)}</td>`).join("")}<td>${parAn[y] || 0}</td></tr>`).join("")}</tbody></table></div>`;

  // communes : rapprochées de la commune officielle (même règle que le filtre), en liste et sur la carte
  const parCommune = {};
  fiches.forEach((f) => { const c = communeDe(f); if (c) parCommune[c] = (parCommune[c] || 0) + 1; });
  const classees = Object.entries(parCommune).sort((x, y) => y[1] - x[1]);
  const top = classees.slice(0, 10);
  $("#communes-liste").innerHTML = top.map(([c, n]) => `<li><button type="button" class="commune" data-commune="${esc(c)}" style="--w:${(n / top[0][1]).toFixed(3)}">
    <span class="commune-nom">${esc(c)}</span><span class="commune-n">${n} fiches</span><span class="commune-barre" aria-hidden="true"></span></button></li>`).join("");
  communesClassees = classees;
  document.querySelectorAll("#communes-liste, #carte").forEach((el) => el.addEventListener("click", (e) => { const b = e.target.closest("[data-commune]"); if (b) ouvrirCommune(b.dataset.commune, b); }));
  dessinerCarte(classees);
  $("#stats-corps").innerHTML = stats(fiches);
  tirerMot();
  simulateur();

  // les barres poussent quand elles entrent à l'écran
  const io = new IntersectionObserver((es) => es.forEach((x) => { if (x.isIntersecting) { x.target.classList.add("vu"); io.unobserve(x.target); } }), { threshold: 0.25 });
  document.querySelectorAll(".frise-graphe, .communes-liste, .etapes").forEach((el) => io.observe(el));

  // loupe du héros : les noms lus sur la vue 2 défilent au rythme de la bande de lecture
  const noms = fiches.filter((f) => f.source.vue === 2 && f.nom).map((f) => [f.prenoms, f.nom].filter(Boolean).join(" "));
  const ol = $("#loupe-noms");
  if (!noms.length) return;
  let i = 0;
  const montrer = () => {
    ol.innerHTML = noms.slice(i, i + 4).concat(noms.slice(0, Math.max(0, i + 4 - noms.length))).map((n, k) => `<li style="--k:${k}">${esc(n)}</li>`).join("");
    i = (i + 1) % noms.length;
  };
  montrer();
  let minuteur = reduit ? null : setInterval(montrer, 2400);
  const pause = $("#loupe-pause");
  const figer = (oui) => {
    clearInterval(minuteur); minuteur = oui ? null : setInterval(montrer, 2400);
    document.body.classList.toggle("loupe-figee", oui);
    pause.setAttribute("aria-pressed", String(oui));
    pause.textContent = oui ? "Reprendre" : "Mettre en pause";
  };
  if (reduit) figer(true);
  pause.addEventListener("click", () => figer(pause.getAttribute("aria-pressed") !== "true"));
}

// --- carte des domiciles : contours des communes de Pays de Montbéliard Agglomération, un disque par commune (surface = nombre de fiches) ---
function dessinerCarte(classees) {
  const geo = window.GEO, zone = $("#carte");
  if (!geo || !zone) return;
  const [bx, by, bw, bh] = geo.boite;
  const dedans = [], dehors = [];
  for (const [nom, n] of classees) {
    const c = resoudreCommune(nom);
    if (c && c.x >= bx && c.x <= bx + bw && c.y >= by && c.y <= by + bh) dedans.push([c, n]); else dehors.push([nom, n]);
  }
  const max = dedans[0]?.[1] || 1, r = (n) => 2.5 + 15 * Math.sqrt(n / max);
  const places = dedans.reduce((t, [, n]) => t + n, 0);
  // noms des plus grosses communes, au-dessus de leur disque, sans chevauchement entre eux
  const etiquettes = [], boites = [];
  for (const [c, n] of dedans.slice(0, 12)) {
    const y = c.y - r(n) - 3, l = c.nom.length * 2.6, b = [c.x - l, y - 9, c.x + l, y + 2];
    if (boites.some((o) => b[0] < o[2] && o[0] < b[2] && b[1] < o[3] && o[1] < b[3])) continue;
    boites.push(b); etiquettes.push([c, y]);
    if (etiquettes.length === 6) break;
  }
  zone.innerHTML = `<svg class="carte-svg" viewBox="${bx} ${by} ${bw} ${bh}" role="group" aria-labelledby="carte-titre">
    <title id="carte-titre">Carte des domiciles des défunts dans le Pays de Montbéliard : ${places} fiches sur ${dedans.length} communes</title>
    <g class="carte-fond" aria-hidden="true">${geo.contours.map((c) => `<path d="${c.d}"/>`).join("")}</g>
    <g class="carte-points">${dedans.slice().reverse().map(([c, n]) => `<a href="?commune=${encodeURIComponent(c.nom)}" class="carte-point" data-commune="${esc(c.nom)}" aria-label="${esc(c.nom)} : ${n} fiche${n > 1 ? "s" : ""}">
      <circle cx="${c.x}" cy="${c.y}" r="${r(n).toFixed(1)}"><title>${esc(c.nom)} : ${n} fiche${n > 1 ? "s" : ""}</title></circle></a>`).join("")}</g>
    <g class="carte-noms" aria-hidden="true">${etiquettes.map(([c, y]) => `<text x="${c.x}" y="${y.toFixed(1)}">${esc(c.nom)}</text>`).join("")}</g>
  </svg>`;
  $("#carte-legende").textContent = `${places.toLocaleString("fr-FR")} fiches placées sur ${dedans.length} communes. La surface de chaque disque suit le nombre de fiches ; cliquez un disque pour voir ses fiches.`
    + (dehors.length ? ` Hors de la carte ou non reconnus : ${dehors.slice(0, 5).map(([c, n]) => `${c} (${n})`).join(", ")}${dehors.length > 5 ? ` et ${dehors.length - 5} autres lieux` : ""}.` : "");
  zone.addEventListener("click", (e) => { if (e.target.closest("a[data-commune]")) e.preventDefault(); });
}

// --- aide à la lecture : l'alphabet du registre, chaque lettre prise dans un vrai nom (chargé à la demande) ---
function alphabet() {
  const zone = $("#alphabet"), vus = new Set(), lettres = [];
  for (const f of fiches) {
    const l = norm(f.nom).charAt(0).toUpperCase();
    // les premières lignes d'une page, où la position estimée de la ligne est la plus sûre
    if (!/[A-Z]/.test(l) || vus.has(l) || f.incertain.includes("nom") || f.y_haut == null || !(f.source.ligne <= 3)) continue;
    vus.add(l); lettres.push([l, f]);
  }
  lettres.sort((x, y) => x[0].localeCompare(y[0]));
  zone.innerHTML = lettres.map(([l, f]) => `<li class="lettre"><span class="lettre-majuscule" aria-hidden="true">${l}</span>
    ${extrait(f, 4.5, 17, f.y_haut - 1, f.y_bas + 1, `Le nom ${f.nom} écrit à la main, qui commence par la lettre ${l}`, false)}
    <span class="lettre-nom">${esc(f.nom)}, page ${f.source.vue}</span></li>`).join("");
  zone.hidden = false;
  $("#lire-alphabet").hidden = true;
  zone.tabIndex = -1;
  zone.focus();
}

// --- gros caractères : agrandit tout le texte du site, retenu d'une visite à l'autre ---
function taille(gros) {
  document.documentElement.classList.toggle("gros", gros);
  localStorage.setItem("original-taille", gros ? "gros" : "");
  const b = $("#taille");
  if (b) b.setAttribute("aria-pressed", String(gros));
}

// --- suggestions du champ nom, tirées des fiches ---
function suggestions() {
  const d = $("#liste-noms");
  if (!d) return;
  const n = {};
  fiches.forEach((f) => f.nom && (n[f.nom] = (n[f.nom] || 0) + 1));
  d.innerHTML = Object.entries(n).sort((x, y) => y[1] - x[1]).slice(0, 600).map(([v]) => `<option value="${esc(v)}"></option>`).join("");
}

// --- correction participative : une proposition par champ, ouverte en ticket GitHub, gardée ici « en attente » ---
let propEnCours = null;
function ouvrirProposition(id, k, depuis) {
  const f = resultats.find((x) => cle(x) === id) || fiches.find((x) => cle(x) === id);
  const libelle = CHAMPS.find(([c]) => c === k)[1];
  propEnCours = { f, k, libelle, depuis };
  const lu = f.lecture_ia && k in f.lecture_ia ? f.lecture_ia[k] : f[k];
  const montre = (v) => v == null || v === "" ? "rien" : esc(k === "etat_civil" ? ETAT_CIVIL[v] || v : v);
  const v = f.validation;
  $("#prop-titre").textContent = `Proposer une correction : ${libelle}`;
  $("#prop-contexte").innerHTML = `<p>${esc([f.prenoms, f.nom].filter(Boolean).join(" ") || "Nom illisible")}, page ${f.source.vue} du registre, ligne ${f.source.ligne ?? "sans numéro"}.</p>
    <dl class="prop-lectures"><div><dt>Lu par l’IA</dt><dd>${montre(lu)}${f.incertain.includes(k) ? " (lecture incertaine)" : ""}</dd></div>
    <div><dt>Relu par un humain</dt><dd>${v.statut === "a_verifier" ? "pas encore" : `${montre(f[k])}, ${STATUTS[v.statut].toLowerCase()} par ${esc(v.par || "un relecteur")}`}</dd></div></dl>`;
  $("#prop-ligne").innerHTML = f.y_haut != null ? extrait(f, 0, 50, Math.max(0, f.y_haut - 2), Math.min(100, f.y_bas + 2), "La ligne sur le registre, page de gauche") : "";
  $("#prop-valeur").value = "";
  $("#prop-valeur").removeAttribute("aria-invalid");
  $("#prop-erreur").hidden = true;
  $("#proposition").showModal();
  $("#prop-valeur").focus();
}
function envoyerProposition(e) {
  e.preventDefault();
  const { f, k, libelle, depuis } = propEnCours;
  const valeur = $("#prop-valeur").value.trim(), err = $("#prop-erreur");
  const msg = !valeur ? "Écrivez ce que vous lisez sur le registre." : norm(valeur) === norm(f[k]) ? "C’est déjà la valeur affichée : il n’y a rien à corriger." : "";
  err.textContent = msg; err.hidden = !msg;
  if (msg) { $("#prop-valeur").setAttribute("aria-invalid", "true"); $("#prop-valeur").focus(); return; }
  const qui = $("#prop-nom").value.trim();
  const titre = `Correction proposée : ${libelle}, page ${f.source.vue} ligne ${f.source.ligne ?? "?"}`;
  const corps = [`Fiche : ${[f.prenoms, f.nom].filter(Boolean).join(" ")} (registre 15Q375, page ${f.source.vue}, ligne ${f.source.ligne ?? "?"}, clé ${cle(f)})`,
    `Champ : ${libelle} (${k})`, `Lu par l’IA : ${f.lecture_ia?.[k] ?? f[k] ?? "rien"}`, `Proposition : ${valeur}`, qui ? `Proposé par : ${qui}` : ""].filter(Boolean).join("\n");
  propositions[`${cle(f)}|${k}`] = { valeur, le: new Date().toISOString().slice(0, 10) };
  localStorage.setItem("original-propositions", JSON.stringify(propositions));
  window.open(`${DEPOT}/issues/new?title=${encodeURIComponent(titre)}&body=${encodeURIComponent(corps)}`, "_blank", "noopener");
  propEnCours = null;
  $("#proposition").close();
  const y = scrollY; chercher(); scrollTo(0, y);
  dire(`Merci. Votre proposition pour « ${libelle} » s’est ouverte dans GitHub : validez-la là-bas pour l’envoyer aux relecteurs. Elle reste affichée ici en attente de relecture.`);
  if (depuis?.closest("#dechiffre")) { tirerMot(); return $("#dechiffre-mot")?.focus(); }
  (document.querySelector(`[data-proposer="${cle(f)}"][data-champ="${k}"]`) || depuis)?.focus();
}

// =====================================================================
// --- panneau de filtres : statut, commune, métier, période, âge ---
// L'état vit dans l'adresse ; chaque contrôle l'écrit (sans empiler l'historique) puis chercher() resynchronise tout.
// =====================================================================
const panneau = { bornes: null, combos: {}, plages: {}, statut: null };

// empiler : un choix net (statut, liste, réinitialisation) entre dans l'historique ; le glissement d'un curseur non
function ecrireFiltres(changes, empiler = false) {
  const p = new URLSearchParams(location.search);
  Object.entries(changes).forEach(([k, v]) => (v === null || v === undefined || v === "" ? p.delete(k) : p.set(k, v)));
  history[empiler ? "pushState" : "replaceState"](null, "", p.toString() ? "?" + p : location.pathname);
  chercher();
}

function construireFiltres() {
  const zone = $("#panneau-filtres");
  if (!zone) return;
  const ans = fiches.map(annee).filter((y) => y !== null), ages = fiches.map((f) => f.age).filter((x) => x !== null && x !== undefined);
  panneau.bornes = { annees: [Math.min(...ans), Math.max(...ans)], ages: [0, Math.max(...ages)] };
  const [y0, y1] = panneau.bornes.annees, [a0, a1] = panneau.bornes.ages;
  zone.innerHTML = `
    <fieldset class="filtre filtre-statut">
      <legend>Statut de la fiche</legend>
      <div class="segments">${["", "a_verifier", "valide", "corrige"].map((v) => `<label class="segment">
        <input type="radio" name="statut-choix" value="${v}"><span>${v ? STATUTS[v] : "Tout"} <span class="segment-n" data-n="${v}"></span></span></label>`).join("")}</div>
    </fieldset>
    <fieldset class="filtre filtre-ec">
      <legend>Situation familiale</legend>
      <div class="segments">${["", ...Object.keys(SITUATIONS)].map((v) => `<label class="segment">
        <input type="radio" name="ec-choix" value="${v}"><span>${v ? SITUATIONS[v] : "Toutes"} <span class="segment-n"></span></span></label>`).join("")}</div>
    </fieldset>
    <div class="filtres-grille">
      <div class="filtre-commune">
        ${champCombo("commune", "Commune du domicile", "Toutes les communes", "communes")}
        <div class="champ champ-rayon">
          <label for="km-champ">Avec les communes à moins de <output id="km-lu" for="km-champ">0</output> km</label>
          <input id="km-champ" type="range" min="0" max="20" step="1" value="0" aria-describedby="km-aide">
          <p id="km-aide" class="aide-champ">Distance à vol d’oiseau. Choisissez d’abord une commune.</p>
        </div>
      </div>
      ${champCombo("metier", "Métier", "Toutes les professions", "professions")}
      ${champPlage("periode", "Période du décès", "de", "a", y0, y1, "Année minimum", "Année maximum", "")}
      ${champPlage("age", "Âge au décès", "amin", "amax", a0, a1, "Âge minimum", "Âge maximum", " ans")}
    </div>
    <div class="filtres-pied">
      <p id="filtres-compte" class="filtres-compte"></p>
      <button type="button" id="filtres-reinit" class="bouton">Réinitialiser les filtres</button>
    </div>`;
  zone.querySelectorAll("[name=statut-choix]").forEach((r) => r.addEventListener("change", () => ecrireFiltres({ statut: r.value }, true)));
  zone.querySelectorAll("[name=ec-choix]").forEach((r) => r.addEventListener("change", () => ecrireFiltres({ ec: r.value }, true)));
  let attenteKm = null;
  $("#km-champ").addEventListener("input", (e) => {
    $("#km-lu").textContent = e.target.value;
    clearTimeout(attenteKm);
    attenteKm = setTimeout(() => ecrireFiltres({ km: +e.target.value || "" }), 150);
  });
  $("#filtres-reinit").addEventListener("click", () => {
    ecrireFiltres({ statut: "", commune: "", metier: "", de: "", a: "", amin: "", amax: "", ec: "", km: "", carnet: "" }, true);
    dire("Filtres réinitialisés : toutes les fiches sont de nouveau prises en compte.");
  });
  // options des listes : toutes les valeurs présentes dans les fiches
  const parCommune = new Map();
  fiches.forEach((f) => { const c = communeDe(f); if (c) parCommune.set(c, c); });
  const parMetier = new Map(), graphies = {};
  fiches.forEach((f) => {
    const k = norm(f.profession);
    if (k.length < 3 || /^(sans|id|idem)$/.test(k)) return;
    const g = (graphies[k] ??= {}); const v = f.profession.trim(); g[v] = (g[v] || 0) + 1;
  });
  Object.entries(graphies).forEach(([k, g]) => parMetier.set(k, Object.entries(g).sort((x, y) => y[1] - x[1])[0][0]));
  panneau.combos.commune = brancherCombo("commune", [...parCommune.keys()].map((v) => ({ valeur: v, texte: v, cle: norm(v) })),
    (o) => facettes.commune.reduce((n, f) => n + (communeDe(f) === o.valeur), 0));
  panneau.combos.metier = brancherCombo("metier", [...parMetier.entries()].map(([k, v]) => ({ valeur: v, texte: v, cle: k })),
    (o) => facettes.metier.reduce((n, f) => n + (f._prof ?? norm(f.profession)).includes(o.cle), 0));
  panneau.plages.periode = brancherPlage("periode", "de", "a", y0, y1, 5);
  panneau.plages.age = brancherPlage("age", "amin", "amax", a0, a1, 10);
}

// remet chaque contrôle d'accord avec l'adresse et les données filtrées
function synchroniserFiltres(c, parStatut, filtre, parEc) {
  if (!panneau.bornes) return;
  const autres = Object.values(parStatut).reduce((s, n) => s + n, 0);
  document.querySelectorAll("[name=statut-choix]").forEach((r) => {
    const n = r.value ? parStatut[r.value] : autres;
    r.checked = r.value === c.statut;
    r.disabled = !!r.value && n === 0 && !r.checked; // un statut vide ne mène nulle part
    r.closest(".segment").querySelector(".segment-n").textContent = `(${n.toLocaleString("fr-FR")})`;
  });
  const totalEc = Object.values(parEc).reduce((s, n) => s + n, 0);
  document.querySelectorAll("[name=ec-choix]").forEach((r) => {
    const n = r.value ? parEc[r.value] : totalEc;
    r.checked = r.value === c.ec;
    r.disabled = !!r.value && n === 0 && !r.checked;
    r.closest(".segment").querySelector(".segment-n").textContent = `(${n.toLocaleString("fr-FR")})`;
  });
  const km = $("#km-champ");
  km.disabled = !c.commune;
  if (document.activeElement !== km) { km.value = c.km || 0; $("#km-lu").textContent = km.value; }
  $("#km-aide").textContent = c.commune ? `Distance à vol d’oiseau depuis ${c.commune}.` : "Distance à vol d’oiseau. Choisissez d’abord une commune.";
  panneau.combos.commune.poser(c.commune);
  panneau.combos.metier.poser(new URLSearchParams(location.search).get("metier") || "");
  panneau.plages.periode.poser(c.de, c.a);
  panneau.plages.age.poser(c.amin, c.amax);
  const actifs = document.querySelectorAll("#filtres .pastille:not([data-retirer='q'])").length;
  $("#filtres-compte").textContent = `${pluriel(resultats.length, "fiche")} correspond${resultats.length > 1 ? "ent" : ""} ${filtre ? "aux filtres" : "à la recherche"}.`;
  $("#filtres-reinit").disabled = !filtre;
  const resume = $("#filtres-resume");
  if (resume) resume.textContent = actifs ? `Filtres (${actifs} actif${actifs > 1 ? "s" : ""})` : "Filtres : statut, situation, commune, métier, période, âge";
}

// --- liste à saisie (combobox ARIA 1.2) : suggestions à chaque lettre, liste virtualisée ---
const ICONE_CHEVRON = `<svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M2 4l4 4 4-4"/></svg>`;
function champCombo(id, libelle, tous, pluriel_) {
  return `<div class="champ combo" data-combo="${id}">
    <label for="cb-${id}">${libelle}</label>
    <div class="combo-ligne">
      <input id="cb-${id}" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="lb-${id}" aria-describedby="aide-${id}"
        autocomplete="off" spellcheck="false" placeholder="${tous}">
      <button type="button" class="combo-effacer" hidden aria-label="Effacer : ${tous.toLowerCase()}">${ICONE_CROIX}</button>
      <button type="button" class="combo-ouvrir" tabindex="-1" aria-label="Afficher les ${pluriel_}" aria-controls="lb-${id}" aria-expanded="false">${ICONE_CHEVRON}</button>
      <div class="combo-liste" id="lb-${id}" role="listbox" aria-label="${libelle}" hidden></div>
    </div>
    <p id="aide-${id}" class="combo-aide">Tapez quelques lettres ou ouvrez la liste.</p>
  </div>`;
}

function brancherCombo(id, options, compter) {
  const champ = $(`#cb-${id}`), liste = $(`#lb-${id}`), aide = $(`#aide-${id}`), boite = champ.closest(".combo");
  const ouvrir = boite.querySelector(".combo-ouvrir"), effacer = boite.querySelector(".combo-effacer");
  const TOUS = { valeur: "", texte: champ.placeholder, cle: "" };
  const H = 44; // hauteur d'une option, en px : la liste ne crée que celles qui sont visibles
  let choix = "", items = [], actif = -1, comptes = null;
  const nb = (o) => (comptes ??= new Map()).get(o.cle) ?? comptes.set(o.cle, compter(o)).get(o.cle);

  function trier(saisie) {
    const n = norm(saisie);
    comptes = null; // les compteurs dépendent des autres filtres : recalculés à chaque ouverture
    const vivantes = options.filter((o) => o.valeur === choix || nb(o) > 0);
    if (!n) return [TOUS, ...vivantes.sort((x, y) => nb(y) - nb(x) || x.texte.localeCompare(y.texte, "fr"))];
    // début du nom, début d'un mot, n'importe où, puis graphie proche (« voujaucourt » trouve Voujeaucourt)
    const tol = n.length >= 7 ? 2 : n.length >= 4 ? 1 : 0;
    const rang = (o) => o.cle.startsWith(n) ? 0 : o.cle.split(" ").some((m) => m.startsWith(n)) ? 1 : o.cle.includes(n) ? 2
      : tol && levenshtein(n, o.cle.slice(0, n.length + 1), tol) <= tol ? 3 : 4;
    return vivantes.filter((o) => rang(o) < 4).sort((x, y) => rang(x) - rang(y) || nb(y) - nb(x) || x.texte.localeCompare(y.texte, "fr"));
  }
  function dessiner() {
    const vus = Math.ceil((liste.clientHeight || 6 * H) / H) + 4;
    const debut = Math.max(0, Math.min(Math.floor(liste.scrollTop / H) - 2, items.length - vus));
    const fin = Math.min(items.length, debut + vus);
    // deux cales vides gardent la hauteur totale de la liste, seules les options visibles existent
    const cale = (n) => n ? `<div role="none" class="combo-cale" style="height:${n * H}px"></div>` : "";
    liste.innerHTML = cale(debut) + items.slice(debut, fin).map((o, i) => {
      const k = debut + i;
      return `<div role="option" id="op-${id}-${k}" class="combo-option${k === actif ? " actif" : ""}" aria-selected="${o.valeur === choix}" aria-setsize="${items.length}" aria-posinset="${k + 1}" data-k="${k}">
        <span>${esc(o.texte)}</span>${o.valeur ? `<span class="combo-n">${nb(o).toLocaleString("fr-FR")}<span class="sr"> fiche${nb(o) > 1 ? "s" : ""}</span></span>` : ""}</div>`;
    }).join("") + cale(items.length - fin);
    if (actif >= 0 && actif >= debut && actif < fin) champ.setAttribute("aria-activedescendant", `op-${id}-${actif}`);
    else champ.removeAttribute("aria-activedescendant");
  }
  function montrer(saisie) {
    items = trier(saisie);
    actif = saisie ? (items.length ? 0 : -1) : Math.max(0, items.findIndex((o) => o.valeur === choix));
    liste.hidden = false; liste.scrollTop = 0;
    [champ, ouvrir].forEach((e) => e.setAttribute("aria-expanded", "true"));
    dessiner(); voir(actif);
    const n = items.filter((o) => o.valeur).length;
    aide.textContent = n ? `${n.toLocaleString("fr-FR")} choix : flèches pour parcourir, Entrée pour choisir, Échap pour fermer.` : `Aucune valeur ne contient « ${saisie} » avec les autres filtres actifs.`;
  }
  function fermer() {
    liste.hidden = true; actif = -1;
    [champ, ouvrir].forEach((e) => e.setAttribute("aria-expanded", "false"));
    champ.removeAttribute("aria-activedescendant");
  }
  function voir(k) {
    if (k < 0) return;
    if (k * H < liste.scrollTop) liste.scrollTop = k * H;
    else if ((k + 1) * H > liste.scrollTop + liste.clientHeight) liste.scrollTop = (k + 1) * H - liste.clientHeight;
    dessiner();
  }
  function choisir(o) {
    fermer();
    champ.value = o.valeur ? o.texte : "";
    aide.textContent = o.valeur ? `Filtre actif : ${o.texte}.` : "Tapez quelques lettres ou ouvrez la liste.";
    if (o.valeur !== choix) ecrireFiltres({ [id]: o.valeur }, true);
  }
  // quitter le champ : vide = aucun filtre, texte exact = ce choix, sinon on revient au choix en cours et on le dit
  function valider() {
    const n = norm(champ.value);
    if (!n) return choix && choisir(TOUS);
    const o = options.find((x) => x.cle === n || norm(x.texte) === n);
    if (o) return o.valeur !== choix ? choisir(o) : (champ.value = o.texte);
    aide.textContent = `« ${champ.value} » n’est pas dans la liste : choisissez une proposition. Le filtre n’a pas changé.`;
    champ.value = options.find((x) => x.valeur === choix)?.texte || "";
  }

  champ.addEventListener("input", () => montrer(champ.value));
  champ.addEventListener("click", () => (liste.hidden ? montrer("") : fermer()));
  champ.addEventListener("focus", () => champ.select());
  champ.addEventListener("keydown", (e) => {
    const ouvert = !liste.hidden;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!ouvert) return montrer(e.altKey ? "" : champ.value === (options.find((x) => x.valeur === choix)?.texte || "") ? "" : champ.value);
      if (e.altKey && e.key === "ArrowUp") return fermer();
      actif = Math.max(0, Math.min(items.length - 1, actif + (e.key === "ArrowDown" ? 1 : -1)));
      voir(actif);
    } else if ((e.key === "PageDown" || e.key === "PageUp") && ouvert) {
      e.preventDefault(); actif = Math.max(0, Math.min(items.length - 1, actif + (e.key === "PageDown" ? 6 : -6))); voir(actif);
    } else if (e.key === "Enter") {
      e.preventDefault(); // Entrée choisit ; elle ne lance pas la recherche par nom
      if (ouvert && items[actif]) choisir(items[actif]); else valider();
    } else if (e.key === "Escape") {
      if (ouvert) { e.preventDefault(); e.stopPropagation(); fermer(); champ.value = options.find((x) => x.valeur === choix)?.texte || ""; }
      else if (choix) { e.preventDefault(); choisir(TOUS); }
    } else if (e.key === "Tab" && ouvert) fermer();
  });
  champ.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== champ) { fermer(); valider(); } }, 0));
  liste.addEventListener("scroll", dessiner);
  liste.addEventListener("pointerdown", (e) => e.preventDefault()); // le focus reste dans le champ
  liste.addEventListener("click", (e) => { const op = e.target.closest("[data-k]"); if (op) { choisir(items[+op.dataset.k]); champ.focus(); } });
  ouvrir.addEventListener("pointerdown", (e) => e.preventDefault());
  ouvrir.addEventListener("click", () => { if (liste.hidden) { montrer(""); champ.focus(); } else fermer(); });
  effacer.addEventListener("click", () => { choisir(TOUS); champ.focus(); });
  document.addEventListener("pointerdown", (e) => { if (!liste.hidden && !boite.contains(e.target)) { fermer(); valider(); } });
  return {
    poser(v) {
      choix = v;
      effacer.hidden = !v;
      if (document.activeElement !== champ) champ.value = v ? options.find((x) => x.valeur === v || x.cle === norm(v))?.texte || v : "";
      if (!liste.hidden) { items = trier(document.activeElement === champ ? champ.value : ""); dessiner(); }
    },
  };
}

// --- double curseur : une piste, deux poignées indépendantes, deux champs synchronisés ---
function champPlage(id, legende, kMin, kMax, min, max, libMin, libMax, unite) {
  const poignee = (bout, lib) => `<span class="poignee" role="slider" tabindex="0" data-bout="${bout}" aria-label="${lib}" aria-orientation="horizontal"
    aria-valuemin="${min}" aria-valuemax="${max}"></span>`;
  return `<fieldset class="filtre plage" data-plage="${id}" aria-describedby="err-${id}">
    <legend>${legende}</legend>
    <p class="plage-lue" id="lue-${id}"></p>
    <div class="curseur" data-unite="${unite}">
      <span class="curseur-piste" aria-hidden="true"><span class="curseur-plage"></span></span>
      ${poignee("min", libMin)}${poignee("max", libMax)}
    </div>
    <p class="curseur-bornes" aria-hidden="true"><span>${min}${unite}</span><span>${max}${unite}</span></p>
    <div class="plage-champs">
      <div class="champ"><label for="${kMin}-champ">${libMin}</label>
        <input id="${kMin}-champ" type="number" inputmode="numeric" step="1" min="${min}" max="${max}" data-bout="min"></div>
      <div class="champ"><label for="${kMax}-champ">${libMax}</label>
        <input id="${kMax}-champ" type="number" inputmode="numeric" step="1" min="${min}" max="${max}" data-bout="max"></div>
    </div>
    <p class="erreur" id="err-${id}" role="alert" hidden></p>
  </fieldset>`;
}

function brancherPlage(id, kMin, kMax, B0, B1, pasPage) {
  const boite = document.querySelector(`[data-plage="${id}"]`), curseur = boite.querySelector(".curseur");
  const unite = curseur.dataset.unite, lib = (v) => `${v}${unite}`;
  const poignees = { min: boite.querySelector('[data-bout="min"].poignee'), max: boite.querySelector('[data-bout="max"].poignee') };
  const champs = { min: $(`#${kMin}-champ`), max: $(`#${kMax}-champ`) };
  const plage = boite.querySelector(".curseur-plage"), lue = $(`#lue-${id}`), err = $(`#err-${id}`);
  const v = { min: B0, max: B1 };
  let minuteur = null;

  function afficher(saufChamp) {
    const pc = (x) => ((x - B0) / (B1 - B0)) * 100;
    poignees.min.style.left = pc(v.min) + "%"; poignees.max.style.left = pc(v.max) + "%";
    plage.style.left = pc(v.min) + "%"; plage.style.width = pc(v.max) - pc(v.min) + "%";
    // chaque poignée ne peut aller que jusqu'à l'autre
    poignees.min.setAttribute("aria-valuemax", v.max); poignees.max.setAttribute("aria-valuemin", v.min);
    ["min", "max"].forEach((b) => {
      poignees[b].setAttribute("aria-valuenow", v[b]); poignees[b].setAttribute("aria-valuetext", lib(v[b]));
      if (b !== saufChamp) champs[b].value = v[b];
    });
    champs.min.max = v.max; champs.max.min = v.min;
    const entier = v.min === B0 && v.max === B1;
    lue.textContent = entier ? `Toutes : ${lib(B0)} à ${lib(B1)}` : v.min === v.max ? `Seulement ${lib(v.min)}` : `De ${lib(v.min)} à ${lib(v.max)}`;
    curseur.classList.toggle("restreint", !entier);
  }
  // une poignée aux bornes = pas de limite de ce côté
  function appliquer(tout = false) {
    clearTimeout(minuteur); minuteur = null;
    const ecrire = () => { minuteur = null; ecrireFiltres({ [kMin]: v.min === B0 ? "" : v.min, [kMax]: v.max === B1 ? "" : v.max }); };
    tout ? ecrire() : (minuteur = setTimeout(ecrire, 120));
  }
  function poser(bout, x, saufChamp) {
    x = Math.round(x);
    v[bout] = bout === "min" ? Math.max(B0, Math.min(x, v.max)) : Math.min(B1, Math.max(x, v.min));
    afficher(saufChamp); appliquer();
  }
  function dire_(m) { err.textContent = m; err.hidden = !m; }

  // souris et doigt : la poignée la plus proche suit le pointeur
  let tenue = null;
  const valeurA = (e) => { const r = curseur.getBoundingClientRect(); return B0 + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (B1 - B0); };
  curseur.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    const x = valeurA(e);
    tenue = e.target.closest(".poignee")?.dataset.bout
      || (x <= v.min ? "min" : x >= v.max ? "max" : x - v.min < v.max - x ? "min" : "max");
    if (v.min === v.max && !e.target.closest(".poignee")) tenue = x < v.min ? "min" : "max";
    try { curseur.setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ }
    poignees[tenue].focus({ preventScroll: true });
    e.preventDefault();
    poser(tenue, x);
  });
  curseur.addEventListener("pointermove", (e) => { if (tenue) poser(tenue, valeurA(e)); });
  const lacher = () => { if (tenue) { tenue = null; appliquer(true); } };
  curseur.addEventListener("pointerup", lacher);
  curseur.addEventListener("pointercancel", lacher);
  // clavier, sur chaque poignée
  Object.entries(poignees).forEach(([bout, el]) => el.addEventListener("keydown", (e) => {
    const pas = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -pasPage, PageUp: pasPage }[e.key];
    if (pas) { e.preventDefault(); poser(bout, v[bout] + pas); }
    else if (e.key === "Home") { e.preventDefault(); poser(bout, bout === "min" ? B0 : v.min); }
    else if (e.key === "End") { e.preventDefault(); poser(bout, bout === "max" ? B1 : v.max); }
  }));
  // champs : la poignée suit pendant la frappe ; à la sortie, vide = borne, hors limites = ramené et expliqué
  Object.entries(champs).forEach(([bout, el]) => {
    el.addEventListener("input", () => {
      const x = el.value.trim();
      if (/^\d+$/.test(x) && +x >= (bout === "min" ? B0 : v.min) && +x <= (bout === "max" ? B1 : v.max)) { dire_(""); el.removeAttribute("aria-invalid"); poser(bout, +x, bout); }
    });
    el.addEventListener("change", () => {
      const x = el.value.trim(), nom = el.labels[0].textContent;
      el.removeAttribute("aria-invalid");
      if (x === "") { dire_(""); return poser(bout, bout === "min" ? B0 : B1); }
      if (!/^\d+$/.test(x)) { el.setAttribute("aria-invalid", "true"); dire_(`${nom} : écrivez un nombre entier, par exemple ${bout === "min" ? B0 : B1}.`); return afficher(); }
      const lo = bout === "min" ? B0 : v.min, hi = bout === "max" ? B1 : v.max;
      if (+x < lo || +x > hi) dire_(`${nom} : ${x}${unite} est hors limites, la valeur a été ramenée à ${lib(Math.max(lo, Math.min(+x, hi)))} (de ${lib(lo)} à ${lib(hi)} possible).`);
      else dire_("");
      poser(bout, +x);
      appliquer(true);
    });
  });
  afficher();
  return {
    poser(a, b) {
      if (tenue || minuteur) return; // l'utilisateur est en train de bouger ce curseur
      v.min = a === null ? B0 : Math.max(B0, Math.min(a, B1));
      v.max = b === null ? B1 : Math.min(B1, Math.max(b, v.min));
      afficher(boite.contains(document.activeElement) && document.activeElement.tagName === "INPUT" ? document.activeElement.dataset.bout : null);
    },
  };
}

// =====================================================================
// --- historique de la fiche : lecture, doutes, relecture, corrections ---
// =====================================================================
const libelle = (k) => CHAMPS.find(([c]) => c === k)?.[1];
function historique(f) {
  const v = f.validation, doutes = f.incertain.map(libelle).filter(Boolean);
  const corriges = Object.keys(f.lecture_ia || {}).filter((k) => libelle(k) && String(f.lecture_ia[k] ?? "") !== String(f[k] ?? ""));
  const etapes = [
    `Lue par l’IA sur la page ${f.source.vue} du registre.`,
    doutes.length ? `L’IA a signalé ${doutes.length > 1 ? `${doutes.length} lectures incertaines` : "une lecture incertaine"} : ${doutes.join(", ").toLowerCase()}.` : "L’IA n’a signalé aucune lecture incertaine.",
    v.statut === "a_verifier" ? "Pas encore relue par un humain." : `${v.statut === "corrige" ? "Corrigée" : "Validée"} par ${esc(v.par || "un relecteur")}${v.le ? ` le ${dateLisible(v.le)}` : ""}.`,
    ...corriges.map((k) => `${libelle(k)} corrigé : « ${esc(f.lecture_ia[k] ?? "rien")} » devient « ${esc(f[k] ?? "rien")} ».`),
  ];
  return `<ol class="historique" aria-label="Historique de la fiche">${etapes.map((t, i) => `<li${i === 2 && v.statut !== "a_verifier" ? ' class="fait"' : ""}>${t}</li>`).join("")}</ol>`;
}

// --- homonymes possibles : même nom à l'oreille (phon), jamais fusionnés ---
const parNom = new Map();
const cleNom = (f) => { const n = norm(f.nom).split(" ")[0]; return n.length > 2 ? phon(n) : ""; };
function homonymes(f) {
  const autres = (parNom.get(cleNom(f)) || []).filter((o) => o !== f && o._i !== f._i);
  if (!autres.length) return "";
  const lignes = autres.slice(0, 6).map((o) => `<li><a href="?q=${encodeURIComponent(o.nom)}">${esc([o.prenoms, o.nom].filter(Boolean).join(" "))}</a>${o.date_deces ? `, décès le ${dateLisible(o.date_deces)}` : ""}${communeDe(o) ? `, ${esc(communeDe(o))}` : ""}${o.age != null ? `, ${o.age} ans` : ""}</li>`).join("");
  return `<details class="homonymes"><summary>${autres.length > 1 ? `${autres.length} homonymes possibles` : "1 homonyme possible"}</summary>
    <p class="aide-champ">Même nom à l’oreille ailleurs dans le registre. C’est une piste : rien n’est fusionné, vérifiez les prénoms, l’âge et le domicile.</p>
    <ul>${lignes}</ul>${autres.length > 6 ? `<p><a href="?q=${encodeURIComponent(f.nom)}">Voir les ${autres.length} fiches</a></p>` : ""}</details>`;
}

// --- carnet : fiches épinglées, gardées dans ce navigateur ---
function epingler(b) {
  const id = b.dataset.epingler, oui = !carnet.has(id);
  oui ? carnet.add(id) : carnet.delete(id);
  localStorage.setItem("original-carnet", JSON.stringify([...carnet]));
  b.setAttribute("aria-pressed", String(oui));
  b.textContent = oui ? "Retirer de mon carnet" : "Épingler dans mon carnet";
  compterCarnet();
  dire(oui ? `Fiche épinglée. Votre carnet en compte ${carnet.size}.` : `Fiche retirée du carnet (${carnet.size} restante${carnet.size > 1 ? "s" : ""}).`);
}
function compterCarnet() {
  const n = $("#carnet-n");
  if (n) n.textContent = carnet.size ? ` (${carnet.size})` : "";
}

// =====================================================================
// --- statistiques : chiffres clés et répartitions, avec leur tableau ---
// =====================================================================
const TRANCHES = [[0, 0, "moins d’un an"], [1, 4, "1 à 4 ans"], [5, 19, "5 à 19 ans"], [20, 39, "20 à 39 ans"], [40, 59, "40 à 59 ans"], [60, 79, "60 à 79 ans"], [80, 200, "80 ans et plus"]];
const pct = (n, t) => t ? `${((100 * n) / t).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %` : "0 %";
function compter(lot, fn) {
  const m = new Map();
  for (const f of lot) { const k = fn(f); if (k !== null && k !== undefined && k !== "") m.set(k, (m.get(k) || 0) + 1); }
  return m;
}
function blocBarres(titre, paires, note = "") {
  if (!paires.length) return "";
  const max = Math.max(...paires.map((x) => x[1])), tot = paires.reduce((s, x) => s + x[1], 0);
  return `<figure class="stat">
    <figcaption class="stat-titre">${titre}</figcaption>
    <ol class="stat-barres">${paires.map(([l, n]) => `<li><span class="stat-nom">${esc(l)}</span><span class="stat-n">${n.toLocaleString("fr-FR")}</span><span class="stat-barre" style="--w:${(n / max).toFixed(3)}" aria-hidden="true"></span></li>`).join("")}</ol>
    ${note ? `<p class="aide-champ">${note}</p>` : ""}
    <details class="stat-tableau"><summary>Afficher en tableau</summary>
      <table><caption class="sr">${titre}</caption><thead><tr><th scope="col">${titre}</th><th scope="col">Fiches</th><th scope="col">Part</th></tr></thead>
      <tbody>${paires.map(([l, n]) => `<tr><th scope="row">${esc(l)}</th><td>${n.toLocaleString("fr-FR")}</td><td>${pct(n, tot)}</td></tr>`).join("")}</tbody></table></details>
  </figure>`;
}
function stats(lot, avecCommunes = false) {
  const ages = lot.map((f) => f.age).filter((x) => x !== null && x !== undefined).sort((x, y) => x - y);
  const moy = ages.length ? ages.reduce((s, x) => s + x, 0) / ages.length : null;
  const med = ages.length ? ages[Math.floor(ages.length / 2)] : null;
  const enfants = ages.filter((x) => x < 5).length;
  const valides = lot.filter((f) => f.validation.statut !== "a_verifier").length, doutes = lot.filter((f) => f.incertain.length).length;
  const ans = [...compter(lot, annee)].sort((x, y) => x[0] - y[0]);
  const parMoisAn = compter(lot, (f) => /^\d{4}-\d{2}/.test(f.date_deces || "") ? +f.date_deces.slice(5, 7) : null);
  const top = (m, n) => [...m].sort((x, y) => y[1] - x[1] || String(x[0]).localeCompare(String(y[0]))).slice(0, n);
  const metiers = top(compter(lot, (f) => { const k = (f.profession || "").trim(); const m = k.toLowerCase(); return k.length > 2 && !/^(id|idem|sans)$/.test(m) ? (/^cultr?$/.test(m) ? "cultivateur" : m) : null; }), 8);
  const noms = top(compter(lot, (f) => (f.nom || "").trim() || null), 8);
  const chiffre = (n, t) => `<div><dt>${t}</dt><dd>${n}</dd></div>`;
  const pire = ages.length ? lot.find((f) => f.age === ages[ages.length - 1]) : null;
  return `<dl class="stat-chiffres">
      ${chiffre(lot.length.toLocaleString("fr-FR"), lot.length > 1 ? "fiches" : "fiche")}
      ${moy !== null ? chiffre(`${Math.round(moy)} ans`, "âge moyen au décès") : ""}
      ${med !== null ? chiffre(`${med} ans`, "âge médian") : ""}
      ${ages.length ? chiffre(pct(enfants, ages.length), "morts avant 5 ans") : ""}
      ${pire ? chiffre(`${pire.age} ans`, `le plus âgé : ${esc([pire.prenoms, pire.nom].filter(Boolean).join(" "))}`) : ""}
      ${chiffre(pct(valides, lot.length), "relues par un humain")}
      ${chiffre(pct(doutes, lot.length), "avec au moins une lecture incertaine")}
    </dl>
    <div class="stat-grille">
      ${blocBarres("Âge au décès", TRANCHES.map(([a, b, l]) => [l, ages.filter((x) => x >= a && x <= b).length]).filter((x) => x[1]), ages.length < lot.length ? `${lot.length - ages.length} fiche${lot.length - ages.length > 1 ? "s" : ""} sans âge lisible.` : "")}
      ${blocBarres("Situation familiale", Object.entries(SITUATIONS).map(([k, l]) => [l, lot.filter((f) => (k === "inconnu" ? !f.etat_civil : f.etat_civil === k)).length]).filter((x) => x[1]), "Le registre écrit « marié » sans distinguer homme et femme.")}
      ${blocBarres("Métiers les plus fréquents", metiers, "Graphies du registre, telles qu’écrites.")}
      ${blocBarres("Noms de famille les plus fréquents", noms)}
      ${blocBarres("Décès selon le mois de l’année", MOIS.map((m, i) => [m, parMoisAn.get(i + 1) || 0]).filter((x) => x[1]))}
      ${ans.length > 1 ? blocBarres("Décès par année", ans.map(([y, n]) => [String(y), n])) : ""}
      ${avecCommunes ? blocBarres("Communes les plus présentes", top(compter(lot, communeDe), 8)) : ""}
    </div>`;
}

// =====================================================================
// --- panneau d'une commune : carte postale ancienne, nom, statistiques ---
// La carte postale se dépose dans images/cartes/<nom-sans-accents>.jpg (ex. montbeliard.jpg, vieux-charmont.jpg).
// =====================================================================
let communesClassees = [], communeOuverte = -1;
const fichierCarte = (nom) => `images/cartes/${norm(nom).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}.jpg`;
function ouvrirCommune(nom, depuis) {
  const d = $("#commune-fiche");
  if (!d) return aller({ commune: nom });
  communeOuverte = communesClassees.findIndex(([c]) => c === nom);
  const lot = fiches.filter((f) => communeDe(f) === nom);
  const km = distanceKm(nom, "Montbéliard");
  $("#cf-titre").textContent = nom;
  $("#cf-corps").innerHTML = `
    <figure class="cf-carte">
      <img src="${fichierCarte(nom)}" alt="Carte postale ancienne de ${esc(nom)}" onerror="this.closest('figure').classList.add('provisoire')">
      <div class="cf-provisoire" aria-hidden="true"><span class="cf-provisoire-nom">${esc(nom)}</span><span>Souvenir du Pays de Montbéliard</span></div>
      <figcaption>Carte postale ancienne de ${esc(nom)}<span class="cf-attente"> : image provisoire, la vraie carte arrive bientôt</span>.</figcaption>
    </figure>
    <p class="cf-rang">${communeOuverte >= 0 ? `${communeOuverte + 1}<sup>${communeOuverte ? "e" : "re"}</sup> commune la plus présente (sur ${communesClassees.length} lieux cités)` : ""}${km !== Infinity && km > 0.5 ? `, à ${Math.round(km)} km de Montbéliard` : ""}. ${pct(lot.length, fiches.length)} des fiches du registre.</p>
    <p><button type="button" class="bouton bouton-plein" data-voir-commune="${esc(nom)}">Voir les ${pluriel(lot.length, "fiche")}</button></p>
    ${stats(lot)}`;
  $("#cf-prec").disabled = communeOuverte <= 0;
  $("#cf-suiv").disabled = communeOuverte < 0 || communeOuverte >= communesClassees.length - 1;
  if (!d.open) { d.retour = depuis; d.showModal(); }
  d.querySelector(".tiroir-corps").scrollTop = 0;
  $("#cf-titre").focus();
}

// =====================================================================
// --- déchiffre-moi : un mot incertain à la fois, sur l'extrait du registre ---
// =====================================================================
const GAUCHE = ["nom", "prenoms", "profession", "domicile", "age", "date_deces"];
let motCourant = null;
function tirerMot() {
  const zone = $("#dechiffre-corps");
  if (!zone) return;
  const reste = [];
  for (const f of fiches) if (f.y_haut != null && f.validation.statut === "a_verifier") for (const k of f.incertain) if (libelle(k) && !propositions[`${cle(f)}|${k}`]) reste.push([f, k]);
  const faites = Object.keys(propositions).length;
  if (!reste.length) { zone.innerHTML = `<p><strong>Plus aucun mot à déchiffrer : merci !</strong></p>`; return; }
  const [f, k] = reste[Math.floor(Math.random() * reste.length)];
  motCourant = [f, k];
  const gauche = GAUCHE.includes(k), lu = f[k] == null || f[k] === "" ? "rien" : k === "etat_civil" ? ETAT_CIVIL[f[k]] || f[k] : f[k];
  zone.innerHTML = `<div class="dechiffre-carte">
      <p class="source">Page ${f.source.vue} du registre, ligne ${f.source.ligne ?? "sans numéro"}, ${gauche ? "page de gauche" : "page de droite"}. La bande marque la ligne.</p>
      <figure class="dechiffre-extrait">${extrait(f, gauche ? 0 : 50, gauche ? 50 : 100, Math.max(0, f.y_haut - 3), Math.min(100, f.y_bas + 3), `Ligne du registre où se trouve le champ ${libelle(k).toLowerCase()} à déchiffrer`)}</figure>
      <h3 id="dechiffre-mot" tabindex="-1">${libelle(k)} : l’IA a lu « ${esc(lu)} », sans en être sûre</h3>
      <p>Que lisez-vous sur la ligne ? Même une lecture partielle aide les relecteurs.</p>
      <div class="dechiffre-actions">
        <button type="button" class="bouton bouton-plein" data-dechiffrer>Proposer ma lecture</button>
        <button type="button" class="bouton" data-autre-mot>Un autre mot</button>
      </div>
    </div>
    <p class="dechiffre-progres">${faites ? `Vous avez proposé ${pluriel(faites, "lecture")}. ` : ""}Il reste ${pluriel(reste.length, "lecture incertaine")} à vérifier dans le registre.</p>`;
}

// =====================================================================
// --- passage à l'échelle : coût et temps mesurés sur ce registre ---
// =====================================================================
const COUT = { groupe: 13.74 / 154, direct: 0.18, secondes: 50 };
function simulateur() {
  const r = $("#sim-pages");
  if (!r) return;
  const majs = () => {
    const n = +r.value, h = (n * COUT.secondes) / 3600;
    const prix = (x) => x.toLocaleString("fr-FR", { minimumFractionDigits: x < 100 ? 2 : 0, maximumFractionDigits: x < 100 ? 2 : 0 });
    $("#sim-n").textContent = n.toLocaleString("fr-FR");
    $("#sim-resultat").innerHTML = `<div><dt>Lecture groupée</dt><dd>${prix(n * COUT.groupe)} $</dd><dd class="aide-champ">résultats en quelques heures, tarif réduit de moitié</dd></div>
      <div><dt>Lecture directe</dt><dd>${prix(n * COUT.direct)} $</dd><dd class="aide-champ">environ ${h < 1 ? `${Math.round(h * 60)} minutes` : `${prix(h)} heures`} de lecture, une page après l’autre</dd></div>`;
  };
  r.addEventListener("input", majs);
  majs();
}

// =====================================================================
// --- réglages d'affichage : mode sombre, contraste élevé, lecture facilitée ---
// =====================================================================
const REGLAGES = ["sombre", "contraste", "espace"];
function reglages(nom, oui) {
  const actifs = new Set(JSON.parse(localStorage.getItem("original-reglages") || "[]").filter((x) => REGLAGES.includes(x)));
  if (nom) { oui ? actifs.add(nom) : actifs.delete(nom); localStorage.setItem("original-reglages", JSON.stringify([...actifs])); }
  REGLAGES.forEach((r) => {
    document.documentElement.classList.toggle(r, actifs.has(r));
    document.querySelector(`[data-reglage="${r}"]`)?.setAttribute("aria-pressed", String(actifs.has(r)));
  });
}

// --- branchements des ajouts ---
function brancherExtras() {
  document.querySelectorAll("[data-reglage]").forEach((b) => b.addEventListener("click", () => reglages(b.dataset.reglage, b.getAttribute("aria-pressed") !== "true")));
  const menu = $("#acces");
  if (menu) {
    document.addEventListener("click", (e) => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
    menu.addEventListener("keydown", (e) => { if (e.key === "Escape" && menu.open) { menu.open = false; menu.querySelector("summary").focus(); } });
  }
  compterCarnet();

  // recherche à la voix (Chrome, Edge, Safari) ; le bouton reste caché ailleurs
  const Reco = window.SpeechRecognition || window.webkitSpeechRecognition, micro = $("#micro");
  if (Reco && micro) {
    micro.hidden = false;
    let ecoute = null;
    const finir = (texte) => { ecoute = null; micro.setAttribute("aria-pressed", "false"); $("#micro-etat").textContent = texte; };
    micro.addEventListener("click", () => {
      if (ecoute) return ecoute.stop();
      ecoute = new Reco();
      ecoute.lang = "fr-FR"; ecoute.interimResults = false; ecoute.maxAlternatives = 1;
      ecoute.onresult = (e) => {
        const dit = e.results[0][0].transcript.replace(/[.?!,]+$/, "").trim();
        $("#q").value = dit;
        finir(`Vous avez dit « ${dit} ». Recherche lancée.`);
        $("#recherche").requestSubmit();
      };
      ecoute.onerror = (e) => finir(e.error === "not-allowed" ? "Le micro est bloqué : autorisez-le dans le navigateur, ou tapez le nom." : "Je n’ai rien entendu. Réessayez, ou tapez le nom.");
      ecoute.onend = () => { if (ecoute) finir(""); };
      micro.setAttribute("aria-pressed", "true");
      $("#micro-etat").textContent = "Je vous écoute : dites un nom de famille.";
      ecoute.start();
    });
  }

  // panneau de commune
  const d = $("#commune-fiche");
  if (d) {
    d.addEventListener("click", (e) => {
      if (e.target === d || e.target.closest("#cf-fermer")) return d.close();
      if (e.target.closest("#cf-prec")) return ouvrirCommune(communesClassees[communeOuverte - 1][0]);
      if (e.target.closest("#cf-suiv")) return ouvrirCommune(communesClassees[communeOuverte + 1][0]);
      const v = e.target.closest("[data-voir-commune]");
      if (v) { d.close(); aller({ commune: v.dataset.voirCommune }); }
    });
    d.addEventListener("close", () => { if (!document.body.classList.contains("a-requete")) d.retour?.focus(); });
  }

  // déchiffre-moi
  $("#dechiffre-corps")?.addEventListener("click", (e) => {
    if (e.target.closest("[data-autre-mot]")) { tirerMot(); return $("#dechiffre-mot").focus(); }
    const b = e.target.closest("[data-dechiffrer]");
    if (b && motCourant) ouvrirProposition(cle(motCourant[0]), motCourant[1], b);
  });
  const leg = $("#legende");
  if (leg) leg.innerHTML = `${DOUTE} : l’IA n’est pas sûre de sa lecture, vérifiez sur l’image. Sans marque : lecture nette. Le badge dit si un humain a relu la fiche.`;
}
