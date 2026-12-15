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
const corrections = ADMIN ? JSON.parse(localStorage.getItem(CLE_CORR) || "{}") : {};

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

// un mot de la requête trouve un mot de la fiche : début identique, ou graphie proche (1 faute dès 4 lettres, 2 dès 7)
function motTrouve(q, mots) {
  const tol = q.length >= 7 ? 2 : q.length >= 4 ? 1 : 0;
  return mots.some((m) => m.startsWith(q) || (tol && levenshtein(q, m, tol) <= tol));
}

function appliquer(f) {
  const c = corrections[cle(f)];
  return c ? { ...f, ...c.valeurs, validation: c.validation } : f;
}

function chercher() {
  const p = new URLSearchParams(location.search);
  const q = norm(p.get("q")).split(" ").filter(Boolean);
  const de = parseInt(p.get("de"), 10), a = parseInt(p.get("a"), 10), statut = p.get("statut") || "";
  $("#q").value = p.get("q") || ""; $("#de").value = p.get("de") || ""; $("#a").value = p.get("a") || ""; $("#statut").value = statut;
  vue = p.get("vue") === "registre" ? "registre" : "fiches";
  // page publique : la vitrine tant qu'on ne cherche rien, les résultats dès qu'on cherche
  document.body.classList.toggle("a-requete", !!(q.length || de || a || statut));
  document.querySelectorAll(".onglet").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.vue === vue)));

  resultats = fiches.map(appliquer).filter((f) => {
    if (statut && f.validation.statut !== statut) return false;
    const y = annee(f);
    if ((de || a) && !y) return false;
    if (de && y < de) return false;
    if (a && y > a) return false;
    return q.every((m) => motTrouve(m, f._mots));
  });
  affiches = 0;
  $("#liste").innerHTML = "";
  if (!q.length && !de && !a && !statut) {
    $("#compte").textContent = `${fiches.length} fiches dans le registre. Tapez un nom pour commencer, ou parcourez-les ci-dessous.`;
  } else {
    $("#compte").textContent = resultats.length ? `${resultats.length} fiche${resultats.length > 1 ? "s" : ""} trouvée${resultats.length > 1 ? "s" : ""}.` : "";
  }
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

function marque(f, k) {
  return f.incertain.includes(k) ? ` <span class="incertain">lecture incertaine</span>` : "";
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
  const auto = f.validation.statut === "a_verifier" ? `<p class="avertissement">Transcription automatique, à vérifier sur le registre.</p>` : "";
  return `<article class="fiche" aria-labelledby="t-${id}">
    <div class="fiche-tete">
      <h3 id="t-${id}">${esc(nom)}${f.incertain.some((k) => k === "nom" || k === "prenoms") ? ` <span class="incertain">lecture incertaine</span>` : ""}</h3>
      ${badge(f)}
    </div>
    <p class="source">Vue ${vueTxt(f.source.vue)}, ligne ${f.source.ligne ?? "sans numéro"}</p>
    ${auto}
    <dl>${lignes}</dl>
    <details class="brut"><summary>Transcription complète de la ligne</summary><p>${abreger(f.transcription_brute)}</p></details>
    <div class="actions">
      <button type="button" class="bouton" data-voir="${f.source.vue}" data-ligne="${f.source.ligne ?? ""}">Voir sur le registre</button>
      ${ADMIN ? `<button type="button" class="lien-bouton" data-corriger="${id}">Corriger ou valider</button>` : ""}
    </div>
  </article>`;
}

function tableau(lot, entete) {
  const lignes = lot.map((f) => `<tr>
      <td class="num">${vueTxt(f.source.vue)}</td><td class="num">${f.source.ligne ?? ""}</td>
      ${CHAMPS.map(([k]) => `<td${f.incertain.includes(k) ? ' class="est-incertain"' : ""}>${k === "date_deces" ? esc(f.date_deces_texte || "") : f[k] == null ? "" : k === "etat_civil" ? ETAT_CIVIL[f[k]] || esc(f[k]) : abreger(f[k])}${f.incertain.includes(k) ? '<span class="incertain-court" title="lecture incertaine">?</span><span class="sr">, lecture incertaine</span>' : ""}</td>`).join("")}
      <td>${badge(f)}</td>
      <td><button type="button" class="lien-bouton" data-voir="${f.source.vue}" data-ligne="${f.source.ligne ?? ""}">Image<span class="sr"> de la vue ${f.source.vue}</span></button>${ADMIN ? `<button type="button" class="lien-bouton" data-corriger="${cle(f)}">Corriger<span class="sr"> la ligne ${f.source.ligne ?? ""} de la vue ${f.source.vue}</span></button>` : ""}</td>
    </tr>`).join("");
  if (!entete) return lignes;
  return `<div class="tableau-defile" tabindex="0" role="region" aria-label="Fiches en tableau, défilement horizontal">
    <table><caption class="sr">Fiches du registre ; un point d'interrogation signale une lecture incertaine</caption>
    <thead><tr><th scope="col">Vue</th><th scope="col">Ligne</th>${CHAMPS.map(([, l]) => `<th scope="col">${l}</th>`).join("")}<th scope="col">Statut</th><th scope="col">Registre</th></tr></thead>
    <tbody>${lignes}</tbody></table></div>`;
}

// --- visionneuse zoomable ---
const vis = { echelle: 1, x: 0, y: 0, glisse: null, retour: null };
function ouvrirVue(v, ligne, depuis) {
  vis.retour = depuis;
  $("#vis-titre").textContent = `Vue ${vueTxt(v)}${ligne ? `, ligne ${ligne}` : ""}`;
  $("#vis-cadre").innerHTML = '<img id="vis-img">';
  const img = $("#vis-img");
  img.alt = `Double page ${vueTxt(v)} du registre 15Q375`;
  img.onload = () => ajuster();
  img.src = `images/15Q375_${vueTxt(v)}.jpg`;
  $("#visionneuse").showModal();
}
function poser() { $("#vis-img").style.transform = `translate(${vis.x}px, ${vis.y}px) scale(${vis.echelle})`; }
function ajuster() {
  const c = $("#vis-cadre"), i = $("#vis-img");
  vis.echelle = Math.min(c.clientWidth / i.naturalWidth, c.clientHeight / i.naturalHeight) || 1;
  vis.x = (c.clientWidth - i.naturalWidth * vis.echelle) / 2; vis.y = 0; poser();
}
function zoomer(f, cx, cy) {
  const c = $("#vis-cadre").getBoundingClientRect();
  cx = cx ?? c.width / 2; cy = cy ?? c.height / 2;
  const e = Math.min(4, Math.max(0.05, vis.echelle * f));
  vis.x = cx - (cx - vis.x) * (e / vis.echelle); vis.y = cy - (cy - vis.y) * (e / vis.echelle);
  vis.echelle = e; poser();
}

function brancher() {
  const form = $("#recherche");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const p = new URLSearchParams(new FormData(form));
    [...p.keys()].forEach((k) => !p.get(k) && p.delete(k));
    if (vue === "registre") p.set("vue", "registre");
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
    if (voir) return ouvrirVue(+voir.dataset.voir, voir.dataset.ligne, voir);
    const corr = e.target.closest("[data-corriger]");
    if (corr) ouvrirEdition(corr.dataset.corriger, corr);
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
  cadre.addEventListener("wheel", (e) => { e.preventDefault(); const r = cadre.getBoundingClientRect(); zoomer(e.deltaY < 0 ? 1.15 : 0.87, e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  cadre.addEventListener("pointerdown", (e) => { vis.glisse = [e.clientX - vis.x, e.clientY - vis.y]; cadre.setPointerCapture(e.pointerId); });
  cadre.addEventListener("pointermove", (e) => { if (vis.glisse) { vis.x = e.clientX - vis.glisse[0]; vis.y = e.clientY - vis.glisse[1]; poser(); } });
  cadre.addEventListener("pointerup", () => (vis.glisse = null));
  cadre.addEventListener("keydown", (e) => {
    const d = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key];
    if (d) { e.preventDefault(); vis.x += d[0]; vis.y += d[1]; poser(); }
    if (e.key === "+" || e.key === "=") zoomer(1.25);
    if (e.key === "-") zoomer(0.8);
  });
  $("#vis-fermer").addEventListener("click", () => $("#visionneuse").close());
  $("#visionneuse").addEventListener("close", () => vis.retour?.focus());
  $("#edition")?.addEventListener("close", enregistrer);
}

// --- corrections (gardées dans le navigateur, faute de serveur) ---
let enEdition = null;
function ouvrirEdition(id, depuis) {
  const f = appliquer(fiches.find((x) => cle(x) === id));
  enEdition = { id, depuis, base: fiches.find((x) => cle(x) === id) };
  $("#ed-titre").textContent = `Corriger la fiche, vue ${vueTxt(f.source.vue)}, ligne ${f.source.ligne ?? "sans numéro"}`;
  $("#ed-champs").innerHTML = CHAMPS.map(([k, l]) => k === "etat_civil"
    ? `<div class="champ"><label for="ed-${k}">${l}</label><select id="ed-${k}" name="${k}"><option value="">non renseigné</option>${Object.entries(ETAT_CIVIL).map(([v, t]) => `<option value="${v}"${f[k] === v ? " selected" : ""}>${t}</option>`).join("")}</select></div>`
    : `<div class="champ"><label for="ed-${k}">${l}${k === "date_deces" ? " (AAAA-MM-JJ)" : ""}${f.incertain.includes(k) ? ", lecture incertaine" : ""}</label><input id="ed-${k}" name="${k}" ${k === "age" ? 'type="number" min="0" max="120"' : 'type="text"'} value="${esc(f[k] ?? "")}"></div>`).join("")
    + `<div class="champ"><label for="ed-par">Votre nom ou pseudonyme</label><input id="ed-par" name="par" type="text" required autocomplete="nickname" value="${esc(localStorage.getItem("serdux-nom") || "")}"></div>`;
  $("#edition").showModal();
}

function enregistrer() {
  const d = $("#edition");
  if (!enEdition) return;
  const { id, depuis, base } = enEdition;
  enEdition = null;
  if (d.returnValue !== "enregistrer") return depuis.focus();
  const fd = new FormData($("#ed-form"));
  const par = (fd.get("par") || "").trim() || "anonyme";
  localStorage.setItem("serdux-nom", par);
  const valeurs = {};
  let change = false;
  CHAMPS.forEach(([k]) => {
    let v = (fd.get(k) ?? "").trim();
    v = v === "" ? null : k === "age" ? parseInt(v, 10) : v;
    valeurs[k] = v;
    if (v !== (base[k] ?? null)) change = true;
  });
  corrections[id] = { valeurs, validation: { statut: change ? "corrige" : "valide", par, le: new Date().toISOString().slice(0, 10) } };
  localStorage.setItem(CLE_CORR, JSON.stringify(corrections));
  const y = scrollY;
  chercher();
  scrollTo(0, y);
  $("#compte").textContent = `Fiche ${change ? "corrigée" : "validée"} par ${par}. Elle est enregistrée dans ce navigateur.`;
  document.querySelector(`[data-corriger="${id}"]`)?.focus();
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
  .then((data) => {
    fiches = data.map((f, i) => ({ ...f, _i: i, _mots: norm([f.nom, f.prenoms, f.domicile].join(" ")).split(" ").filter(Boolean) }));
    brancher();
    if (!ADMIN) vitrine();
    chercher();
  })
  .catch(() => {
    $("#compte").textContent = "";
    $("#liste").innerHTML = `<div class="etat"><p><strong>Les fiches n'ont pas pu être chargées.</strong></p><p>Vérifiez que le dossier data est bien à côté de index.html, puis rechargez la page.</p></div>`;
  });

// --- vitrine de la page publique (chiffres tirés des fiches, rien d'inventé) ---
const reduit = matchMedia("(prefers-reduced-motion: reduce)").matches;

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
  const parCommune = {};
  fiches.forEach((f) => {
    const c = (f.domicile || "").split(/,| n[ée]e? | \+ /)[0].replace(/^\+\s*/, "").trim();
    if (c && c.length > 2 && !/^(id|idem|\?)$/i.test(c)) parCommune[c] = (parCommune[c] || 0) + 1;
  });
  const top = Object.entries(parCommune).sort((a, b) => b[1] - a[1]).slice(0, 10);
  $("#communes-liste").innerHTML = top.map(([c, n]) => `<li><button type="button" class="commune" data-commune="${esc(c)}" style="--w:${(n / top[0][1]).toFixed(3)}">
    <span class="commune-nom">${esc(c)}</span><span class="commune-n">${n} fiches</span><span class="commune-barre" aria-hidden="true"></span></button></li>`).join("");
  $("#communes-liste").addEventListener("click", (e) => { const b = e.target.closest("[data-commune]"); if (b) aller({ q: b.dataset.commune }); });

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
