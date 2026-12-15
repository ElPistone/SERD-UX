"use strict";
// Original : recherche dans les fiches (data/index.json), visionneuse, corrections locales.

const PAGE = 50;
const CHAMPS = [
  ["nom", "Nom"], ["prenoms", "Prénoms"], ["age", "Âge"], ["profession", "Profession"],
  ["etat_civil", "État civil"], ["domicile", "Domicile"], ["date_deces", "Date de décès"],
  ["heritiers", "Héritiers"],
];
const ETAT_CIVIL = { celibataire: "célibataire", marie: "marié(e)", veuf: "veuf", veuve: "veuve" };
const STATUTS = { a_verifier: "À vérifier", valide: "Validée", corrige: "Corrigée" };
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
// abréviations courantes du registre, expliquées au survol et au lecteur d'écran
const ABREV = { "7bre": "septembre", "8bre": "octobre", "9bre": "novembre", "xbre": "décembre", "vve": "veuve", "id": "idem, comme la ligne du dessus", "cult": "cultivateur", "cultr": "cultivateur" };
const CLE_CORR = "serdux-corrections";

const $ = (s) => document.querySelector(s);
const ADMIN = document.body.dataset.mode === "admin"; // la page publique ne montre ni correction ni brouillon local
let fiches = [], resultats = [], affiches = 0, vue = "fiches";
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
  return tol && d <= tol ? 2 + d : null;
}

// commune d'une fiche : le premier lieu du domicile (« Seloncourt né à … » -> Seloncourt). Même règle pour compter et pour filtrer.
function communeDe(f) {
  const c = (f.domicile || "").split(/,| n[ée]e? | \+ /)[0].replace(/^\+\s*/, "").trim();
  return c.length > 2 && !/^(id|idem|\?)$/i.test(c) ? c : "";
}
const pluriel = (n, mot) => `${n.toLocaleString("fr-FR")} ${mot}${n > 1 ? "s" : ""}`;

function appliquer(f) {
  const c = corrections[cle(f)];
  return c ? { ...f, ...c.valeurs, incertain: c.incertain ?? f.incertain, validation: c.validation } : f;
}

function chercher() {
  const p = new URLSearchParams(location.search);
  const q = norm(p.get("q")).split(" ").filter(Boolean);
  const de = parseInt(p.get("de"), 10), a = parseInt(p.get("a"), 10), statut = p.get("statut") || "", commune = p.get("commune") || "";
  $("#q").value = p.get("q") || ""; $("#de").value = p.get("de") || ""; $("#a").value = p.get("a") || ""; $("#statut").value = statut;
  vue = p.get("vue") === "registre" ? "registre" : "fiches";
  // page publique : la vitrine tant qu'on ne cherche rien, les résultats dès qu'on cherche
  const requete = !!(q.length || de || a || statut || commune);
  document.body.classList.toggle("a-requete", requete);
  document.querySelectorAll(".onglet").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.vue === vue)));

  const nc = norm(commune);
  let proches = 0;
  resultats = [];
  for (const base of fiches) {
    const f = appliquer(base);
    if (statut && f.validation.statut !== statut) continue;
    if (nc && norm(communeDe(f)) !== nc) continue;
    const y = annee(f);
    if ((de || a) && !y) continue;
    if ((de && y < de) || (a && y > a)) continue;
    const rangs = q.map((m) => rangMot(m, base));
    if (rangs.includes(null)) continue;
    f._score = rangs.reduce((t, r) => t + r, 0);
    f._proche = rangs.some((r) => r >= 3);
    if (f._proche) proches++;
    resultats.push(f);
  }
  if (q.length) resultats.sort((x, y) => x._score - y._score || x._i - y._i);
  affiches = 0;
  $("#liste").innerHTML = "";
  const n = resultats.length;
  if (!requete) $("#compte").textContent = `${pluriel(fiches.length, "fiche")} dans le registre. Tapez un nom pour commencer, ou parcourez-les ci-dessous.`;
  else if (q.length && proches) $("#compte").textContent = `${pluriel(n, "fiche")} : ${pluriel(n - proches, "exacte")}, ${proches} graphie${proches > 1 ? "s" : ""} proche${proches > 1 ? "s" : ""}.`;
  else $("#compte").textContent = `${pluriel(n, "fiche")}${commune ? ` à ${commune}` : ""}.`;
  if (!resultats.length) {
    $("#liste").innerHTML = `<div class="etat"><p><strong>Aucune fiche ne correspond.</strong></p><p>Essayez un nom plus court (les premières lettres suffisent), retirez les années ou le statut.</p></div>`;
    $("#plus-zone").hidden = true;
    return;
  }
  afficherSuite();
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
  return esc(t).replace(/\b(7bre|8bre|9bre|xbre|vve|id|cultr?)\b/gi, (m) => `<abbr title="${ABREV[m.toLowerCase()]}">${m}</abbr>`);
}

function valeur(f, k) {
  const v = f[k];
  if (v === null || v === undefined || v === "") return `<span class="vide">non renseigné</span>`;
  if (k === "etat_civil") return ETAT_CIVIL[v] || esc(v);
  if (k === "age") return v === 0 ? "moins d'un an" : `${v} ans`;
  if (k === "date_deces") return `${dateLisible(v)} <span class="original">(écrit « ${abreger(f.date_deces_texte || "")} »)</span>`;
  return abreger(v);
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

function carte(f) {
  const id = cle(f);
  const nom = [f.prenoms, f.nom].filter(Boolean).join(" ") || "Nom illisible";
  const lignes = CHAMPS.filter(([k]) => !["nom", "prenoms"].includes(k))
    .map(([k, l]) => `<div class="ligne-fiche${f.incertain.includes(k) ? " est-incertain" : ""}"><dt>${l}</dt><dd>${valeur(f, k)}${marque(f, k)}</dd></div>`).join("");
  return `<article class="fiche" aria-labelledby="t-${id}">
    <div class="fiche-tete">
      <h3 id="t-${id}">${esc(nom)}${f.incertain.some((k) => k === "nom" || k === "prenoms") ? ` ${DOUTE}` : ""}</h3>
      ${badge(f)}
    </div>
    <p class="source">Vue ${vueTxt(f.source.vue)}, ligne ${f.source.ligne ?? "sans numéro"}</p>
    <dl>${lignes}</dl>
    <details class="brut"><summary>Transcription complète de la ligne</summary><p>${abreger(f.transcription_brute)}</p></details>
    <div class="actions">
      <button type="button" class="bouton" data-voir="${id}">Voir sur le registre</button>
      ${ADMIN ? `<button type="button" class="lien-bouton" data-corriger="${id}">Corriger ou valider</button>` : ""}
      ${ADMIN && corrections[id] ? `<button type="button" class="lien-bouton" data-annuler="${id}">Annuler ma correction</button>` : ""}
    </div>
  </article>`;
}

function tableau(lot, entete) {
  const lignes = lot.map((f) => `<tr>
      <td class="num">${vueTxt(f.source.vue)}</td><td class="num">${f.source.ligne ?? ""}</td>
      ${CHAMPS.map(([k]) => `<td${f.incertain.includes(k) ? ' class="est-incertain"' : ""}>${k === "date_deces" ? esc(f.date_deces_texte || "") : f[k] == null ? "" : k === "etat_civil" ? ETAT_CIVIL[f[k]] || esc(f[k]) : abreger(f[k])}${f.incertain.includes(k) ? DOUTE_COURT : ""}</td>`).join("")}
      <td>${badge(f)}</td>
      <td><button type="button" class="lien-bouton" data-voir="${cle(f)}">Image<span class="sr"> de la vue ${f.source.vue}</span></button>${ADMIN ? `<button type="button" class="lien-bouton" data-corriger="${cle(f)}">Corriger<span class="sr"> la ligne ${f.source.ligne ?? ""} de la vue ${f.source.vue}</span></button>` : ""}</td>
    </tr>`).join("");
  if (!entete) return lignes;
  return `<div class="tableau-defile" tabindex="0" role="region" aria-label="Fiches en tableau, défilement horizontal">
    <table><caption class="sr">Fiches du registre ; une icône signale une lecture incertaine</caption>
    <thead><tr><th scope="col">Vue</th><th scope="col">Ligne</th>${CHAMPS.map(([, l]) => `<th scope="col">${l}</th>`).join("")}<th scope="col">Statut</th><th scope="col">Registre</th></tr></thead>
    <tbody>${lignes}</tbody></table></div>`;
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
    const p = new URLSearchParams(new FormData(form));
    [...p.keys()].forEach((k) => !p.get(k) && p.delete(k));
    if (vue === "registre") p.set("vue", "registre");
    const commune = new URLSearchParams(location.search).get("commune");
    if (commune) p.set("commune", commune);
    history.pushState(null, "", "?" + p);
    chercher();
    $("#resultats").focus();
  });
  window.addEventListener("popstate", chercher);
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
  $("#liste").addEventListener("click", (e) => {
    const voir = e.target.closest("[data-voir]");
    if (voir) return ouvrirVue(resultats.find((f) => cle(f) === voir.dataset.voir), voir);
    const corr = e.target.closest("[data-corriger]");
    if (corr) return ouvrirEdition(corr.dataset.corriger, corr);
    const annul = e.target.closest("[data-annuler]");
    if (annul) annulerCorrection(annul.dataset.annuler);
  });
  $("#export").addEventListener("click", exporter);
  $("#export-corr")?.addEventListener("click", () => {
    const n = Object.keys(corrections).length;
    if (!n) { $("#compte").textContent = "Aucune correction enregistrée dans ce navigateur."; return; }
    telecharger(new Blob([JSON.stringify(corrections, null, 1)], { type: "application/json" }), "serdux-corrections.json");
    $("#compte").textContent = `${n} correction${n > 1 ? "s" : ""} téléchargée${n > 1 ? "s" : ""}.`;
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
    if (a.pathname !== location.pathname) return; // lien vers l'autre page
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
  try { await STOCKAGE.enregistrer(id, c); } catch { $("#compte").textContent = "La correction n’a pas pu être enregistrée."; return; }
  const y = scrollY;
  chercher();
  scrollTo(0, y);
  $("#compte").textContent = message;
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
    try { lues = JSON.parse(await fichier.text()); } catch { $("#compte").textContent = "Ce fichier n’est pas un fichier de corrections valide."; return; }
    const connues = new Set(fiches.map(cle));
    const bonnes = Object.entries(lues ?? {}).filter(([id, c]) => connues.has(id) && c?.valeurs && STATUTS[c?.validation?.statut]);
    for (const [id, c] of bonnes) { corrections[id] = c; await STOCKAGE.enregistrer(id, c); }
    chercher();
    $("#compte").textContent = `${bonnes.length} correction${bonnes.length > 1 ? "s" : ""} importée${bonnes.length > 1 ? "s" : ""}${Object.keys(lues ?? {}).length > bonnes.length ? ", les autres entrées du fichier ont été ignorées" : ""}.`;
  });
}

function exporter() {
  const cols = ["vue", "ligne", ...CHAMPS.map(([k]) => k), "statut", "incertain"];
  const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = resultats.map((f) => [f.source.vue, f.source.ligne, ...CHAMPS.map(([k]) => f[k]), f.validation.statut, f.incertain.join(" ")].map(cell).join(";"));
  telecharger(new Blob(["\ufeff" + [cols.join(";"), ...rows].join("\r\n")], { type: "text/csv" }), "serdux-fiches.csv");
}

function telecharger(blob, nom) {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: nom });
  a.click();
  URL.revokeObjectURL(a.href);
}

(window.FICHES ? Promise.resolve(window.FICHES) : fetch("data/index.json").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }))
  .then(async (data) => {
    if (ADMIN) Object.assign(corrections, await STOCKAGE.charger().catch(() => ({})));
    fiches = data.map((f, i) => ({ ...f, _i: i, _nom: norm(f.nom).split(" "), _mots: norm([f.nom, f.prenoms, f.domicile].join(" ")).split(" ").filter(Boolean) }));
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
  const nb = fiches.length.toLocaleString("fr-FR");
  $("#total-vies").textContent = nb;

  // frise : un mois par barre, de la première à la dernière année bien couverte
  const parMois = {};
  fiches.forEach((f) => { const m = (f.date_deces || "").slice(0, 7); if (/^\d{4}-\d{2}$/.test(m)) parMois[m] = (parMois[m] || 0) + 1; });
  const annees = [1855, 1856, 1857, 1858, 1859, 1860];
  const mois = annees.flatMap((y) => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, "0")}`));
  const max = Math.max(...mois.map((m) => parMois[m] || 0));
  const total = mois.reduce((t, m) => t + (parMois[m] || 0), 0);
  $("#frise-resume").textContent = `${total.toLocaleString("fr-FR")} décès datés entre 1855 et 1860. Chaque barre est un mois ; choisissez une année pour voir ses fiches.`;
  $("#frise-graphe").innerHTML = `<div class="barres" aria-hidden="true">${mois.map((m) => {
    const n = parMois[m] || 0;
    return `<span class="barre-mois" style="--h:${(n / max).toFixed(3)}" title="${MOIS[+m.slice(5) - 1]} ${m.slice(0, 4)} : ${n} décès"></span>`;
  }).join("")}</div><div class="annees">${annees.map((y) => {
    const n = mois.filter((m) => m.startsWith(y)).reduce((t, m) => t + (parMois[m] || 0), 0);
    return `<button type="button" class="annee" data-annee="${y}">${y}<span class="annee-n">${n} décès</span></button>`;
  }).join("")}</div>`;
  $("#frise-graphe").addEventListener("click", (e) => { const b = e.target.closest("[data-annee]"); if (b) aller({ de: b.dataset.annee, a: b.dataset.annee }); });

  // communes : premier lieu du domicile (« Seloncourt né à … » -> Seloncourt)
  // regroupées comme le filtre (accents et casse ignorés), affichées sous leur graphie la plus fréquente
  const parCommune = {};
  fiches.forEach((f) => {
    const c = communeDe(f), k = norm(c);
    if (!k) return;
    const e = (parCommune[k] ??= { n: 0, graphies: {} });
    e.n++; e.graphies[c] = (e.graphies[c] || 0) + 1;
  });
  const top = Object.values(parCommune).sort((a, b) => b.n - a.n).slice(0, 10)
    .map((e) => [Object.entries(e.graphies).sort((a, b) => b[1] - a[1])[0][0], e.n]);
  $("#communes-liste").innerHTML = top.map(([c, n]) => `<li><button type="button" class="commune" data-commune="${esc(c)}" style="--w:${(n / top[0][1]).toFixed(3)}">
    <span class="commune-nom">${esc(c)}</span><span class="commune-n">${n} fiches</span><span class="commune-barre" aria-hidden="true"></span></button></li>`).join("");
  $("#communes-liste").addEventListener("click", (e) => { const b = e.target.closest("[data-commune]"); if (b) aller({ commune: b.dataset.commune }); });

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
