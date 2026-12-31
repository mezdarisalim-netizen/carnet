"use strict";
const $ = id => document.getElementById(id);
const DAY = 86400000;
const LOCAL_KEY = "carnet-v2";
const LEGACY_KEY = "carnet-maison";

const docs = new Map();
let store = null;
let assets = null;
// Réglages propres à chaque utilisateur, gardés sur l'appareil et synchronisés avec son compte.
const PREFS_KEY = "carnet-prefs";
const TABS = ["home", "money", "budgets", "care", "trips", "report"];
const cleanPrefs = p => ({
  unit: p?.unit === "euro" ? "euro" : "percent",
  period: p?.period === "week" ? "week" : "month",
  // Première ouverture depuis l'ajout de l'accueil : on y arrive, puis le dernier onglet est retenu.
  home: true,
  tab: p?.home === true && TABS.includes(p.tab) ? p.tab : "home",
  blocks: Array.isArray(p?.blocks) ? p.blocks.filter(id => typeof id === "string" && /^[\w-]{1,40}$/.test(id)).slice(0, 30) : [],
  hideIncome: p?.hideIncome === true,
  hideSaving: p?.hideSaving === true,
  opened: Array.isArray(p?.opened) ? p.opened.filter(id => typeof id === "string" && /^[\w-]{1,80}$/.test(id)).slice(0, 100) : [],
  hidden: Array.isArray(p?.hidden) ? p.hidden.filter(id => typeof id === "string" && /^[\w-]{1,80}$/.test(id)).slice(0, 50) : [],
  payer: typeof p?.payer === "string" ? p.payer.slice(0, 30) : "",
  category: typeof p?.category === "string" ? p.category.slice(0, 80) : ""
});
function storedPrefs() {
  const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
  try {
    const saved = JSON.parse(read(PREFS_KEY));
    if (saved) return cleanPrefs(saved);
    return cleanPrefs({
      unit: read("carnet-unit"), hideIncome: read("carnet-hide-income") === "1", hideSaving: read("carnet-hide-saving") === "1",
      hidden: JSON.parse(read("carnet-hidden") || "[]"), payer: read("carnet-payer"), category: read("carnet-category")
    });
  } catch { return cleanPrefs(); }
}
let prefs = storedPrefs();
let settings = null;
let saveTimer = 0;
const keepLocal = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {} };
const markDirty = dirty => { try { dirty ? localStorage.setItem("carnet-prefs-dirty", "1") : localStorage.removeItem("carnet-prefs-dirty"); } catch {} };
async function pushPrefs() {
  if (!settings) return;
  try { await settings.save(prefs); markDirty(false); } catch {}
}
function savePrefs(change) {
  prefs = cleanPrefs({ ...prefs, ...change });
  keepLocal();
  markDirty(true);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(pushPrefs, 600);
}
async function syncPrefs() {
  if (!settings) return;
  try {
    let dirty = false;
    try { dirty = !!localStorage.getItem("carnet-prefs-dirty"); } catch {}
    const remote = await settings.load();
    if (dirty || !remote) { await pushPrefs(); return; }
    prefs = cleanPrefs(remote);
    keepLocal();
    applyPrefs();
  } catch {}
}

let period = prefs.period;
let offset = 0;
const editing = { equipment: null, expense: null, category: null, income: null, trip: null };

const ICONS = ["🏠", "🔑", "⚡", "💧", "📶", "🛡️", "🛒", "🍽️", "🥖", "🚗", "⛽", "🔧", "🅿️", "🚌", "✈️", "❤️", "💊", "🩺", "🎉", "🏋️", "🎬", "📺", "🎮", "👨‍👩‍👧", "🧒", "👕", "🎓", "🐾", "🎁", "💼", "🧾", "🏦", "💳", "📱", "🛋️", "🔨", "🌿", "📦", "📉", "🛍️", "💰", "🧺", "🥩", "☂️", "🚘", "🍼", "🏷️"];
const DEFAULT_ICONS = {
  "Crèche": "🍼",
  "Crédit": "💰", "Crédit Action logement": "💰", "Courses": "🧺", "Boucherie": "🥩", "Assurance crédit": "☂️", "Assurance auto": "🚘", "Assurance voiture": "🚘",
  "Découvert": "📉", "Divers Achats": "🛍️",
  "Logement": "🏠", "Loyer ou crédit": "🔑", "Électricité et gaz": "⚡", "Eau": "💧", "Internet et mobile": "📶", "Assurance habitation": "🛡️",
  "Alimentation": "🛒", "Restaurants": "🍽️", "Transport": "🚌", "Carburant": "⛽", "Entretien véhicule": "🔧", "Parking et péages": "🅿️",
  "Santé": "❤️", "Pharmacie": "💊", "Consultations": "🩺", "Loisirs": "🎉", "Sport": "🏋️", "Sorties": "🎬", "Abonnements": "📺",
  "Famille": "👨‍👩‍👧", "Enfants": "🧒", "Habillement": "👕", "Impôts": "🧾", "Divers": "📦"
};
const ICON_NAMES = ["Maison", "Clés, loyer", "Électricité", "Eau", "Internet, mobile", "Assurance", "Courses", "Restaurant", "Boulangerie", "Voiture", "Carburant", "Réparation", "Parking", "Transports", "Voyage", "Santé", "Pharmacie", "Médecin", "Loisirs", "Sport", "Cinéma", "Télévision", "Jeux", "Famille", "Enfant", "Vêtements", "Études", "Animaux", "Cadeaux", "Travail", "Factures", "Banque", "Carte bancaire", "Téléphone", "Mobilier", "Bricolage", "Jardin", "Colis", "Découvert", "Achats divers", "Crédit", "Panier de courses", "Boucherie", "Assurance crédit", "Assurance voiture", "Crèche", "Divers"];
const iconOf = c => c?.icon ?? DEFAULT_ICONS[c?.name] ?? "🏷️";
const isMonth = v => /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const isShort = v => typeof v === "string" && v.length <= 80;

const all = kind => [...docs.values()].filter(d => d.kind === kind);
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const say = text => { $("status").textContent = text; };

const isoOf = date => date.toISOString().slice(0, 10);
const parseIso = iso => new Date(iso + "T00:00:00Z");
const todayIso = () => {
  const n = new Date();
  return isoOf(new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())));
};
const addMonths = (iso, months) => {
  const [y, m, d] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return isoOf(new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))));
};
const daysUntil = iso => Math.round((parseIso(iso) - parseIso(todayIso())) / DAY);
const frDate = iso => parseIso(iso).toLocaleDateString("fr-FR", { timeZone: "UTC" });
const km = v => v.toLocaleString("fr-FR") + " km";
const euro = cents => (cents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

const isDate = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const isCount = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
const isOptional = (v, test) => v === undefined || test(v);
const isText = v => typeof v === "string" && v.length > 0 && v.length <= 120;
const validators = {
  equipment: d => isText(d.name) && isDate(d.date) && (d.type === "voiture" || isCount(d.months, 240))
    && isOptional(d.km, v => isCount(v, 2000000))
    && isOptional(d.kmService, v => isCount(v, 2500000)) && isOptional(d.serviceDate, isDate)
    && (d.type !== "voiture" || d.km !== undefined),
  category: d => isText(d.name) && isCount(d.budget, 1e11) && isCount(d.threshold, 200) && ["week", "month"].includes(d.period)
    && isOptional(d.budgetMonth, v => isCount(v, 1e11)) && isOptional(d.budgetWeek, v => isCount(v, 1e11)) && isOptional(d.icon, v => ICONS.includes(v)),
  fixed: d => isText(d.categoryId) && isCount(d.amount, 1e11) && d.amount > 0 && isMonth(d.start) && isCount(d.day, 31) && d.day > 0
    && isOptional(d.count, v => isCount(v, 600) && v > 0) && isOptional(d.end, isMonth)
    && isOptional(d.product, isShort) && isOptional(d.organism, isShort) && isOptional(d.payer, isShort),
  meta: () => true,
  trip: d => isText(d.name) && isDate(d.start) && isDate(d.end) && d.end >= d.start && Array.isArray(d.lines) && d.lines.length <= 30
    && d.lines.every(l => !!l && isText(l.label) && isCount(l.amount, 1e11) && typeof l.daily === "boolean"),
  income: d => isText(d.name) && isCount(d.amount, 1e11) && d.amount > 0 && isMonth(d.start) && typeof d.monthly === "boolean" && isOptional(d.end, isMonth),
  expense: d => isOptional(d.tripId, isText) && isOptional(d.week, isDate) && isOptional(d.payer, v => typeof v === "string" && v.length <= 30) && isOptional(d.month, v => /^\d{4}-(0[1-9]|1[0-2])$/.test(v)) && isText(d.categoryId) && isCount(d.amount, 1e11) && d.amount > 0 && isDate(d.date)
};
const isDoc = d => !!d && typeof d.id === "string" && /^[\w-]{1,80}$/.test(d.id) && !!validators[d.kind]?.(d);
const clean = d => JSON.parse(JSON.stringify(d));

function readJson(key) {
  try { return JSON.parse(localStorage.getItem(key) || "[]"); } catch { return []; }
}
const legacyDocs = () => [
  ...readJson(LOCAL_KEY),
  ...readJson(LEGACY_KEY).map(x => ({ ...x, kind: "equipment", type: x.type ?? "appareil" }))
].filter(isDoc);

function localStore() {
  legacyDocs().forEach(d => docs.set(d.id, d));
  const persist = () => localStorage.setItem(LOCAL_KEY, JSON.stringify([...docs.values()]));
  return {
    async put(d) { docs.set(d.id, d); persist(); render(); },
    async remove(id) { docs.delete(id); persist(); try { localStorage.removeItem(LEGACY_KEY); } catch {} render(); }
  };
}

const DEFAULT_CATEGORIES = {
  "Logement": ["Loyer ou crédit", "Électricité et gaz", "Eau", "Internet et mobile", "Assurance habitation"],
  "Alimentation": ["Courses", "Restaurants"],
  "Transport": ["Carburant", "Assurance auto", "Entretien véhicule", "Parking et péages"],
  "Santé": ["Pharmacie", "Consultations"],
  "Loisirs": ["Sport", "Sorties", "Abonnements"],
  "Famille": ["Enfants", "Habillement"],
  "Impôts": [],
  "Divers": []
};

async function seed() {
  if (docs.has("meta-seed")) return;
  const find = (name, parentId) => all("category").find(c => c.name === name && (c.parentId ?? null) === parentId);
  const category = async (id, name, parentId) => {
    const found = find(name, parentId);
    if (found) return found.id;
    await store.put({ kind: "category", id, name, parentId, budget: 0, period: "month", threshold: 80 });
    return id;
  };
  let index = 0;
  for (const [name, children] of Object.entries(DEFAULT_CATEGORIES)) {
    const parentId = await category("cat-" + index, name, null);
    for (const [i, child] of children.entries()) await category(`cat-${index}-${i}`, child, parentId);
    index++;
  }
  await store.put({ kind: "meta", id: "meta-seed" });
}

function ready(newStore, message) {
  store = newStore;
  $("add").disabled = false;
  say(message);
  render();
}

async function migrate(shared, personal) {
  const old = await personal.get();
  for (const snap of old.docs) {
    const d = { ...snap.data(), id: snap.id };
    if (isDoc(d) && !docs.has(d.id)) await shared.doc(d.id).set(clean(d));
    await personal.doc(d.id).delete();
  }
  if (!localStorage.getItem("carnet-migrated")) {
    for (const d of legacyDocs()) if (!docs.has(d.id)) await shared.doc(d.id).set(clean(d));
    localStorage.setItem("carnet-migrated", "1");
  }
}

async function connect() {
  const use = async name => window.claude?.use ? window.claude.use(name) : null;
  const [db, user, files, userSettings] = await Promise.all([use("db"), use("user"), use("assets"), use("settings")]);
  assets = files;
  settings = userSettings;
  syncPrefs();
  $("invoiceLabel").hidden = !assets;
  const uid = user ? await user.id() : null;
  if (!db || !uid) {
    ready(localStore(), "Mode local : non synchronisé entre téléphones.");
    await seed();
    return;
  }
  const shared = db.collection("items");
  const remote = {
    put: d => shared.doc(d.id).set(clean(d)),
    remove: id => shared.doc(id).delete()
  };
  let initialised = false;
  shared.onSnapshot(async snap => {
    docs.clear();
    snap.docs.forEach(s => { const d = { ...s.data(), id: s.id }; if (isDoc(d)) docs.set(d.id, d); });
    if (snap.metadata.fromCache && !store) return;
    if ($("status").textContent.startsWith("Accès aux données")) say("");
    if (!store) ready(remote, ""); else render();
    if (initialised || snap.metadata.fromCache) return;
    initialised = true;
    try {
      await migrate(shared, db.collection("data/users/" + uid));
      await seed();
    } catch { say("Initialisation incomplète : vérifiez vos droits d'écriture."); }
  }, () => say("Accès aux données impossible ou connexion perdue."));
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function button(text, action) {
  const node = el("button", text);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}
function row(...nodes) {
  const node = el("div", "", "links");
  node.append(...nodes);
  return node;
}

const TITLES = { expense: ["Nouvelle dépense", "Modifier la dépense"], category: ["Nouvelle catégorie", "Modifier la catégorie"], equipment: ["Nouvel équipement", "Modifier l'équipement"], income: ["Nouvelle ressource", "Modifier la ressource"], trip: ["Nouvelles vacances", "Modifier les vacances"] };
const fail = (kind, text) => { $(kind + "Error").textContent = text; };

function openForm(kind, id = null) {
  editing[kind] = id;
  $(kind + "Form").reset();
  fail(kind, "");
  $(kind + "Title").textContent = TITLES[kind][id ? 1 : 0];
  $(kind + "Delete").hidden = !id;
  $(kind + "Delete").textContent = "Supprimer";
  $(kind + "Submit").disabled = false;
  $(kind + "Box").showModal();
}
const closeForm = kind => $(kind + "Box").close();

async function submit(kind, doc, after) {
  if (!isDoc(doc)) { fail(kind, "Saisie incomplète ou invalide."); return; }
  $(kind + "Submit").disabled = true;
  try {
    await store.put(doc);
    closeForm(kind);
    say("Enregistré.");
    if (after) await after();
  } catch {
    fail(kind, "Enregistrement refusé ou impossible.");
    $(kind + "Submit").disabled = false;
  }
}

const toggleCar = () => {
  const car = $("type").value === "voiture";
  $("carFields").hidden = !car;
  $("monthsLabel").hidden = car;
  const contract = $("type").value === "contrat";
  $("dateLabel").textContent = contract ? "Date d'échéance du contrat" : "Date d'achat";
  $("monthsText").textContent = contract ? "Préavis (mois)" : "Durée de garantie (mois)";
};
const optionalNumber = id => $(id).value === "" ? undefined : Number($(id).value);

async function removeAsset(invoice) {
  if (invoice && assets) try { await assets.delete(invoice.id); } catch { say("Ancienne facture non supprimée."); }
}

$("equipmentForm").addEventListener("submit", async event => {
  event.preventDefault();
  const old = docs.get(editing.equipment);
  const doc = {
    kind: "equipment", id: editing.equipment ?? newId(), type: $("type").value,
    name: $("name").value.trim(), date: $("date").value, months: $("type").value === "voiture" ? undefined : optionalNumber("months"),
    invoice: old?.invoice
  };
  if (doc.type === "voiture") {
    doc.km = optionalNumber("km");
    const inKm = optionalNumber("inKm");
    const inYears = optionalNumber("inYears");
    doc.kmService = inKm === undefined ? old?.kmService : doc.km + inKm;
    doc.serviceDate = inYears === undefined ? old?.serviceDate : addMonths(todayIso(), Math.round(inYears * 12));
  }
  if (!isDoc(doc)) { fail("equipment", "Indiquez un nom, une date, la garantie (appareil) ou le kilométrage (voiture)."); return; }
  const file = $("invoice").files[0];
  let uploaded = null;
  if (file && assets) {
    $("equipmentSubmit").disabled = true;
    fail("equipment", "Envoi de la facture...");
    try {
      const result = await assets.upload(file);
      uploaded = { id: result.id, type: result.contentType };
      doc.invoice = uploaded;
    } catch (error) {
      fail("equipment", "Facture refusée : " + (error?.message ?? "format non pris en charge"));
      $("equipmentSubmit").disabled = false;
      return;
    }
  }
  await submit("equipment", doc, () => uploaded ? removeAsset(old?.invoice) : undefined);
});

function editEquipment(d) {
  openForm("equipment", d?.id ?? null);
  $("inKm").placeholder = d?.kmService !== undefined ? "Vide = garder " + km(d.kmService) : "";
  $("inYears").placeholder = d?.serviceDate ? "Vide = garder " + frDate(d.serviceDate) : "";
  if (d) {
    $("type").value = d.type ?? "appareil";
    for (const f of ["name", "date", "km"]) $(f).value = d[f] ?? "";
    $("months").value = d.months ?? 24;
  }
  toggleCar();
}

function calendarLink(label, title, iso) {
  const day = new Date(parseIso(iso) - 30 * DAY);
  const compact = date => isoOf(date).replaceAll("-", "");
  const link = el("a", label);
  link.href = "https://calendar.google.com/calendar/render?" + new URLSearchParams({
    action: "TEMPLATE", text: title, dates: compact(day) + "/" + compact(new Date(+day + DAY))
  });
  link.target = "_blank";
  link.rel = "noopener";
  return link;
}

// Contrat reconduit chaque année : la prochaine date limite pour résilier.
function cancellation(d) {
  const today = todayIso();
  let end = d.date, limit = addMonths(end, -d.months);
  for (let year = 1; limit < today && year < 200; year++) {
    end = addMonths(d.date, 12 * year);
    limit = addMonths(end, -d.months);
  }
  return { end, limit };
}

function contractState(d) {
  const { end, limit } = cancellation(d), days = daysUntil(limit);
  const lines = [[`Échéance le ${frDate(end)} (préavis ${d.months} mois)`, "mute"], [`Résiliez avant le ${frDate(limit)} : ${days} jours restants`, days <= 30 ? "warn" : "ok"]];
  return { end: limit, lines, alerts: days <= 30 ? [`à résilier avant le ${frDate(limit)}`] : [], links: days > 30 ? [calendarLink("Rappel résiliation", "Résiliation possible dans 30 jours : " + d.name, limit)] : [] };
}

function equipmentState(d) {
  if (d.type === "contrat") return contractState(d);
  const car = d.type === "voiture";
  const end = car ? d.serviceDate ?? "9999-12-31" : addMonths(d.date, d.months);
  const lines = [], alerts = [], links = [];
  lines.push([`Acheté le ${frDate(d.date)}`, "mute"]);
  if (!car) {
    const days = daysUntil(end);
    const expired = days < 0;
    lines.push([expired ? `Garantie expirée (échéance ${frDate(end)})` : `Garantie jusqu'au ${frDate(end)} : ${days} jours restants`, expired ? "bad" : days <= 30 ? "warn" : "ok"]);
    if (expired) alerts.push("garantie expirée"); else if (days <= 30) alerts.push(`garantie : ${days} jours restants`);
    if (days > 30) links.push(calendarLink("Rappel garantie", "Fin de garantie dans 30 jours : " + d.name, end));
  }
  if (car) {
    lines.push(["Compteur : " + km(d.km), "mute"]);
    if (d.kmService !== undefined) {
      const left = d.kmService - d.km;
      lines.push([left > 0 ? "Entretien dans " + km(left) : "Entretien kilométrique dépassé de " + km(-left), left <= 0 ? "bad" : left <= 1500 ? "warn" : "ok"]);
      if (left <= 1500) alerts.push(left > 0 ? "entretien dans " + km(left) : "entretien dépassé (km)");
    }
    if (d.serviceDate) {
      const left = daysUntil(d.serviceDate);
      lines.push([left >= 0 ? `Entretien avant le ${frDate(d.serviceDate)} : ${left} jours restants` : `Entretien en retard de ${-left} jours`, left < 0 ? "bad" : left <= 30 ? "warn" : "ok"]);
      if (left <= 30) alerts.push(left >= 0 ? `entretien dans ${left} jours` : "entretien en retard");
      if (left > 30) links.push(calendarLink("Rappel entretien", "Entretien dans 30 jours : " + d.name, d.serviceDate));
    }
  }
  return { end, lines, alerts, links };
}

function renderEquipment(alerts) {
  const list = $("equipmentList");
  list.replaceChildren();
  const items = all("equipment").map(d => ({ d, state: equipmentState(d) })).sort((a, b) => a.state.end.localeCompare(b.state.end));
  if (!items.length) list.append(el("p", "Aucun équipement enregistré.", "mute"));
  for (const { d, state } of items) {
    state.alerts.forEach(text => alerts.push(`${d.name} : ${text}`));
    const card = el("article", "", "card");
    card.append(el("h2", d.name), ...state.lines.map(([text, cls]) => el("p", text, cls)));
    if (state.links.length) card.append(row(...state.links));
    const actions = row(button("Modifier", () => editEquipment(d)));
    if (d.invoice && /^[\w-]+$/.test(d.invoice.id)) {
      const url = window.blobUrl(d.invoice.id);
      if (String(d.invoice.type).startsWith("image/")) {
        actions.prepend(button("Voir la facture", () => { $("viewerImage").src = url; $("viewer").showModal(); }));
      } else {
        const link = el("a", "Ouvrir la facture");
        link.href = url; link.target = "_blank"; link.rel = "noopener";
        actions.prepend(link);
      }
    }
    card.append(actions);
    list.append(card);
  }
}

// Réglage partagé par le foyer : à partir de ce jour, on passe au mois suivant (0 = désactivé).
const switchDay = () => {
  const day = docs.get("meta-settings")?.switchDay;
  return Number.isInteger(day) && day >= 1 && day <= 31 ? day : 0;
};
const budgetMonthOf = date => {
  const day = switchDay(), month = date.slice(0, 7);
  if (!day) return month;
  const last = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).getUTCDate();
  return Number(date.slice(8)) >= Math.min(day, last) ? addMonths(month + "-01", 1).slice(0, 7) : month;
};
const currentMonth = () => budgetMonthOf(todayIso());

// Une semaine (lundi à dimanche) compte pour le mois de son dimanche : à cheval sur deux mois,
// elle devient la première semaine du nouveau mois.
const mondayOf = iso => {
  const day = parseIso(iso);
  return isoOf(new Date(+day - ((day.getUTCDay() + 6) % 7) * DAY));
};
const sundayOf = monday => isoOf(new Date(+parseIso(monday) + 6 * DAY));
const weekOf = e => e.week ?? mondayOf(e.date);

function range(kind, shift) {
  const today = parseIso(todayIso());
  if (kind === "week") {
    const start = new Date(+today - ((today.getUTCDay() + 6) % 7) * DAY + shift * 7 * DAY);
    return [isoOf(start), isoOf(new Date(+start + 6 * DAY))];
  }
  const current = currentMonth();
  const y = Number(current.slice(0, 4)), m = Number(current.slice(5)) - 1 + shift;
  return [isoOf(new Date(Date.UTC(y, m, 1))), isoOf(new Date(Date.UTC(y, m + 1, 0)))];
}

const convert = (cents, from, to) => from === to ? cents : Math.round(from === "week" ? cents * 52 / 12 : cents * 12 / 52);

function categoryTree() {
  const list = all("category").sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const roots = list.filter(c => !c.parentId || !docs.has(c.parentId));
  return roots.map(c => ({ category: c, children: list.filter(x => x.parentId === c.id) }));
}

const monthOf = e => e.month ?? e.date.slice(0, 7);
const monthName = month => parseIso(month + "-01").toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });

const shiftMonth = (month, n) => addMonths(month + "-01", n).slice(0, 7);
const monthsBetween = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5)) - Number(a.slice(5));
function lastMonth(f) {
  const ends = [f.count ? shiftMonth(f.start, f.count - 1) : null, f.end].filter(Boolean).sort();
  return ends[0] ?? null;
}
const debitName = f => f.product || docs.get(f.categoryId)?.name || "Prélèvement";

function debitsFor(month) {
  return all("fixed")
    .filter(f => month >= f.start && (!lastMonth(f) || month <= lastMonth(f)))
    .map(f => ({
      id: f.id + ":" + month, fixedId: f.id, categoryId: f.categoryId, amount: f.amount, month, payer: f.payer,
      date: addMonths(f.start + "-" + String(f.day).padStart(2, "0"), monthsBetween(f.start, month)),
      note: [f.product, f.organism, f.count ? `${monthsBetween(f.start, month) + 1}/${f.count}` : "fixe"].filter(Boolean).join(" · ")
    }));
}

const expensesWith = months => [...all("expense"), ...[...new Set(months)].flatMap(debitsFor)];

function expensesIn(view, shift) {
  const [from, to] = range(view, shift);
  return expensesWith([from.slice(0, 7), to.slice(0, 7)]).filter(e => view === "month" ? monthOf(e) === from.slice(0, 7) : weekOf(e) === from);
}

function weekLabel(monday) {
  const sunday = sundayOf(monday);
  const month = parseIso(sunday).toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
  return `Semaine ${Math.ceil(Number(sunday.slice(8)) / 7)} de ${month} (${dayMonth(monday)} au ${dayMonth(sunday)})`;
}

function fillWeeks(selected) {
  const base = mondayOf($("expenseDate").value || todayIso());
  const weeks = new Set(Array.from({ length: 17 }, (_, i) => isoOf(new Date(+parseIso(base) + (i - 8) * 7 * DAY))));
  weeks.add(selected);
  $("expenseWeek").replaceChildren(...[...weeks].sort().map(w => new Option(weekLabel(w), w)));
  $("expenseWeek").value = selected;
}

function budgetOf(c, view) {
  const month = c.budgetMonth ?? (c.period === "month" ? c.budget : 0);
  const week = c.budgetWeek ?? (c.period === "week" ? c.budget : 0);
  return view === "month" ? month || convert(week, "week", "month") : week || convert(month, "month", "week");
}
const groupBudget = (category, children, view) => budgetOf(category, view) || children.reduce((s, c) => s + budgetOf(c, view), 0);

function totals(view, shift) {
  const expenses = expensesIn(view, shift);
  const own = id => expenses.filter(e => e.categoryId === id).reduce((s, e) => s + e.amount, 0);
  return categoryTree().map(({ category, children }) => {
    const subs = children.map(c => ({ category: c, spent: own(c.id), budget: budgetOf(c, view) }));
    return { category, budget: groupBudget(category, children, view), spent: own(category.id) + subs.reduce((s, x) => s + x.spent, 0), subs };
  });
}

const percent = line => line.budget > 0 ? Math.round(line.spent * 100 / line.budget) : null;
const level = line => {
  const p = percent(line);
  return p === null ? "mute" : p > 100 ? "bad" : p >= line.category.threshold ? "warn" : "ok";
};

// Budgets du mois et de la semaine en cours qui atteignent leur seuil d'alerte.
function watchedBudgets() {
  const month = currentMonth(), [from, to] = range("week", 0);
  return ["month", "week"].flatMap(view => {
    const bought = expensesIn(view, 0).filter(e => !e.fixedId).map(e => e.categoryId);
    return totals(view, 0).flatMap(root => [root, ...root.subs].filter(line => {
    const c = line.category;
    const ids = [c.id, ...(line === root ? root.subs.map(s => s.category.id) : [])];
    const explicit = view === "month"
      ? (c.budgetMonth ?? (c.period === "month" ? c.budget : 0)) > 0 || (line === root && !budgetOf(c, "week") && line.budget > 0)
      : (c.budgetWeek ?? (c.period === "week" ? c.budget : 0)) > 0;
    const p = percent(line);
    // Un prélèvement égal au budget (loyer...) n'est pas à surveiller.
    return explicit && p !== null && p >= c.threshold && (p > 100 || ids.some(id => bought.includes(id)));
  }).map(line => ({ ...line, view, month, week: { from, to } })));
  }).sort((x, y) => percent(y) - percent(x));
}

function renderHome(alerts) {
  const box = $("alerts");
  box.classList.toggle("alerting", alerts.length > 0);
  box.replaceChildren(...(alerts.length ? alerts.map(text => el("p", text, "bad")) : [el("p", "Aucune alerte.", "mute")]));
  $("alertsSum").textContent = alerts.length ? String(alerts.length) : "";

  const today = todayIso(), limit = isoOf(new Date(+parseIso(today) + 7 * DAY));
  const next = debitsFor(today.slice(0, 7)).concat(debitsFor(shiftMonth(today.slice(0, 7), 1)))
    .filter(d => d.date >= today && d.date <= limit).sort((x, y) => x.date.localeCompare(y.date));
  $("upcomingSum").textContent = next.length ? euro(sumAmounts(next)) : "";
  $("upcoming").replaceChildren(...(next.length ? next.map(d => {
    const fixed = docs.get(d.fixedId);
    const node = button("", () => editDebit(fixed));
    node.className = "tap";
    const top = el("span", "", "between");
    const days = daysUntil(d.date);
    top.append(el("span", debitName(fixed)), el("strong", euro(d.amount), "num"));
    node.append(top, el("small", `${days === 0 ? "Aujourd'hui" : days === 1 ? "Demain" : `Dans ${days} jours`} · ${frDate(d.date)}`, "mute"));
    return node;
  }) : [el("p", "Aucun prélèvement dans les 7 jours.", "mute")]));

  const watched = watchedBudgets();
  $("watchSum").textContent = watched.length ? String(watched.length) : "";
  $("watch").replaceChildren(...(watched.length ? watched.map(line => {
    const node = button("", () => openDetail(line.category.id, line.month, line.view === "week" ? line.week : null));
    node.className = "tap";
    const top = el("span", "", "between");
    top.append(el("span", `${iconOf(line.category)} ${line.category.name}`), el("strong", percent(line) + " %", "num " + level(line)));
    node.append(top, progress(line), el("small", `${line.view === "month" ? "Ce mois" : "Cette semaine"} : ${euro(line.spent)} sur ${euro(line.budget)}`, "mute"));
    return node;
  }) : [el("p", "Tous les budgets sont sous leur seuil.", "mute")]));
}

function svg(tag, attributes) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  Object.entries(attributes).forEach(([k, v]) => node.setAttribute(k, v));
  return node;
}

const COLORS = ["#4d9164", "#5283c8", "#c98443", "#8870c9", "#c1668f", "#4c9a9a", "#a5923e", "#c36b5e", "#6678cc", "#9c7b5b"];

function renderDonut(lines) {
  const chips = $("chips");
  chips.replaceChildren();
  lines.forEach((line, i) => {
    const chip = el("label", "", "chip");
    const box = el("input");
    box.type = "checkbox";
    box.checked = !prefs.hidden.includes(line.category.id);
    box.addEventListener("change", () => {
      const others = prefs.hidden.filter(id => id !== line.category.id);
      savePrefs({ hidden: box.checked ? others : [...others, line.category.id] });
      render();
    });
    const dot = el("span", "", "dot");
    dot.style.background = COLORS[i % COLORS.length];
    chip.append(box, dot, `${iconOf(line.category)} ${line.category.name}`);
    chips.append(chip);
  });
  const slices = lines
    .map((line, i) => ({ name: line.category.name, id: line.category.id, value: line.spent, color: COLORS[i % COLORS.length] }))
    .filter(x => x.value > 0 && !prefs.hidden.includes(x.id));
  const total = slices.reduce((sum, x) => sum + x.value, 0);
  $("donutTotal").textContent = euro(total);
  const pie = $("pie");
  pie.replaceChildren();
  const length = 2 * Math.PI * .84;
  const ring = (color, share, start) => {
    const circle = svg("circle", { r: .84, fill: "none", "stroke-width": .32, transform: "rotate(-90)" });
    circle.style.stroke = color;
    const gap = share < 1 && share > .01 ? .006 : 0;
    circle.setAttribute("stroke-dasharray", `${(share - gap) * length} ${(1 - share + gap) * length}`);
    circle.setAttribute("stroke-dashoffset", String(-start * length));
    pie.append(circle);
    return circle;
  };
  if (!total) { ring("var(--line)", 1, 0); return; }
  let start = 0;
  for (const slice of slices) {
    const share = slice.value / total;
    const title = svg("title", {});
    title.textContent = `${slice.name} : ${euro(slice.value)} (${Math.round(share * 100)} %)`;
    ring(slice.color, share, start).append(title);
    start += share;
  }
}

function weekColumn() {
  const [from, to] = range(period, offset);
  if (period === "week") {
    const month = offset === 0 ? currentMonth() : to.slice(0, 7);
    return { month, from, to };
  }
  if (offset !== 0) return null;
  const [start, end] = range("week", 0);
  return { month: from.slice(0, 7), from: start, to: end };
}

let detail = null;

function openDetail(id, month, week) {
  detail = { id, month, week };
  $("detailBox").showModal();
  renderDetail();
  $("detailBox").scrollTop = 0;
}

function renderDetail() {
  const box = $("detailBox");
  if (!box.open) return;
  const category = docs.get(detail.id);
  if (!category) { box.close(); return; }
  const ids = [category.id, ...all("category").filter(c => c.parentId === category.id).map(c => c.id)];
  const items = expensesWith([detail.month])
    .filter(e => ids.includes(e.categoryId) && monthOf(e) === detail.month)
    .sort((a, b) => b.date.localeCompare(a.date));
  const total = list => list.reduce((sum, e) => sum + e.amount, 0);
  $("detailTitle").textContent = `${iconOf(category)} ${category.name}`;
  const info = [monthName(detail.month), `${items.length} achat${items.length > 1 ? "s" : ""}`, euro(total(items))];
  if (detail.week) info.push("dont semaine : " + euro(total(items.filter(e => weekOf(e) === detail.week.from))));
  $("detailInfo").textContent = info.join(" · ");
  const rows = items.map(e => {
    const row = button("", () => e.fixedId ? editDebit(docs.get(e.fixedId)) : editExpense(e));
    row.className = "tap";
    const top = el("span", "", "between");
    top.append(el("span", e.note || "Achat du " + frDate(e.date)), el("strong", euro(e.amount) + " ✎", "num"));
    const info = [frDate(e.date), e.categoryId === category.id ? "" : docs.get(e.categoryId)?.name, e.payer, e.fixedId ? "prélèvement" : ""];
    row.append(top, el("small", info.filter(Boolean).join(" · "), "mute"));
    return row;
  });
  $("detailList").replaceChildren(...(rows.length ? rows : [el("p", "Aucun achat ce mois.", "mute")]));
}

$("detailClose").addEventListener("click", () => $("detailBox").close());
$("detailBudget").addEventListener("click", () => editCategory(docs.get(detail.id)));

function renderRecap(tree) {
  const column = weekColumn();
  const month = column?.month ?? range("month", offset)[0].slice(0, 7);
  const expenses = expensesWith([month, column?.from.slice(0, 7) ?? month, column?.to.slice(0, 7) ?? month]);
  const sum = (ids, test) => expenses.filter(e => ids.includes(e.categoryId) && test(e)).reduce((s, e) => s + e.amount, 0);
  const inMonth = e => monthOf(e) === month;
  const inWeek = e => weekOf(e) === column.from;
  const cols = column ? "cols" : "cols two";
  const short = iso => parseIso(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
  const box = $("recap");
  box.replaceChildren();
  const head = el("div", "", cols + " head");
  head.append(el("span", "Catégorie"));
  const allIds = tree.flatMap(({ category, children }) => [category.id, ...children.map(c => c.id)]);
  const heading = (label, amount) => {
    const node = el("span", "", "sumhead");
    node.append(el("span", label), el("strong", euro(amount), "num"));
    return node;
  };
  if (column) head.append(heading(column.from.slice(0, 7) === column.to.slice(0, 7) ? `${parseIso(column.from).getUTCDate()}-${short(column.to)}` : `${short(column.from)} - ${short(column.to)}`, sum(allIds, inWeek)));
  head.append(heading("Mois", sum(allIds, inMonth)), el("span", "Utilisé"));
  box.append(head);

  const entry = (category, ids, budget, color) => {
    const spentMonth = sum(ids, inMonth);
    const spentWeek = column ? sum(ids, inWeek) : 0;
    const ratioSpent = period === "week" ? spentWeek : spentMonth;
    const limit = budget;
    const line = { category, spent: ratioSpent, budget: limit };
    const p = percent(line);
    const node = button("", () => openDetail(category.id, month, column));
    node.className = "tap";
    const values = el("span", "", cols);
    const name = el("span", "", "name");
    name.append(badge(category, color), el(color ? "strong" : "span", category.name));
    values.append(name);
    if (column) values.append(el("span", euro(spentWeek)));
    values.append(el("strong", euro(spentMonth)), el("strong", p === null ? "-" : p + " %", p === null ? "mute" : level(line) === "ok" ? "" : level(line)));
    node.append(values);
    if (p !== null) {
      node.append(progress(line), el("small", `Budget de ${euro(limit)}${p > 100 ? " : dépassé" : ""}`, "mute"));
    }
    return node;
  };

  tree.forEach(({ category, children }, i) => {
    const color = COLORS[i % COLORS.length];
    const budget = groupBudget(category, children, period);
    const group = el("div", "", "group");
    const ids = [category.id, ...children.map(c => c.id)];
    group.append(entry(category, ids, budget, color));
    if (children.length) {
      const more = el("details");
      more.open = openGroups.has("recap-" + category.id);
      more.addEventListener("toggle", () => more.open ? openGroups.add("recap-" + category.id) : openGroups.delete("recap-" + category.id));
      more.append(el("summary", children.length === 1 ? "Afficher la sous-catégorie" : `Afficher les ${children.length} sous-catégories`), ...children.map(c => entry(c, [c.id], budgetOf(c, period))));
      group.append(more);
    }
    box.append(group);
  });
}

function badge(category, color) {
  const node = el("span", iconOf(category), "ico");
  node.setAttribute("aria-hidden", "true");
  node.style.background = (color ?? "#7d8f89") + "26";
  return node;
}

const rootOf = id => {
  const category = docs.get(id);
  return docs.get(category?.parentId) ?? category;
};

function grouped(items) {
  const groups = new Map();
  for (const item of items) {
    const root = rootOf(item.categoryId);
    const key = root?.id ?? "";
    if (!groups.has(key)) groups.set(key, { category: root, items: [], total: 0 });
    const group = groups.get(key);
    group.items.push(item);
    group.total += item.amount;
  }
  return [...groups.values()].sort((a, b) => b.total - a.total);
}

function fold(key, defaultOpen, className, header, content) {
  const node = el("details", "", className);
  node.open = defaultOpen !== openGroups.has(key);
  node.addEventListener("toggle", () => node.open === defaultOpen ? openGroups.delete(key) : openGroups.add(key));
  const summary = el("summary");
  summary.append(...header);
  node.append(summary, ...content);
  return node;
}

function groupNode(prefix, group, renderItem) {
  const rootId = group.category?.id;
  const direct = group.items.filter(item => item.categoryId === rootId || !docs.has(item.categoryId));
  const children = all("category").filter(c => rootId && c.parentId === rootId);
  const subgroups = children
    .map(category => ({ category, items: group.items.filter(item => item.categoryId === category.id) }))
    .filter(sub => sub.items.length)
    .map(sub => ({ ...sub, total: sub.items.reduce((sum, item) => sum + item.amount, 0) }))
    .sort((a, b) => b.total - a.total);
  const header = (category, amount) => [badge(category), el("span", category?.name ?? "Sans catégorie", "grow"), el("strong", euro(amount), "num")];
  return fold(`${prefix}-${rootId}`, false, "catfold", header(group.category, group.total), [
    ...direct.map(renderItem),
    ...subgroups.map(sub => fold(`${prefix}-${sub.category.id}`, false, "subfold", header(sub.category, sub.total), sub.items.map(renderItem)))
  ]);
}

const dueDate = (f, index) => addMonths(f.start + "-" + String(f.day).padStart(2, "0"), index);
// Prélèvements réellement passés : leur date est arrivée.
function paidCount(f, today) {
  const end = lastMonth(f);
  let n = Math.max(0, monthsBetween(f.start, today.slice(0, 7)) + 1);
  if (end) n = Math.min(n, Math.max(0, monthsBetween(f.start, end) + 1));
  return n && dueDate(f, n - 1) > today ? n - 1 : n;
}

function renderDebits() {
  const month = currentMonth();
  const list = all("fixed").filter(f => !lastMonth(f) || lastMonth(f) >= month).sort((a, b) => a.day - b.day);
  const box = $("fixedList");
  box.replaceChildren();
  if (!list.length) { box.append(el("p", "Aucun prélèvement. Choisissez « Fixe » ou « Échéances » en ajoutant une dépense.", "mute")); return; }
  const shown = currentMonth();
  const today = todayIso();
  const due = debitsFor(shown);
  $("debitsSum").textContent = euro(sumAmounts(due));
  const total = items => items.reduce((s, d) => s + d.amount, 0);
  box.append(el("p", `${monthName(shown)} : ${euro(total(due))}`, "mute"),
    el("p", `Déjà prélevé : ${euro(total(due.filter(d => d.date <= today)))} · À venir : ${euro(total(due.filter(d => d.date > today)))}`, "mute"));
  const renderItem = f => {
    const node = button("", () => editDebit(f));
    node.className = "tap";
    const top = el("span", "", "line");
    top.append(el("span", debitName(f)), el("strong", euro(f.amount), "num"));
    top.className = "between";
    node.append(top);
    const details = [f.organism, `le ${f.day} du mois`];
    if (f.count) {
      const paid = paidCount(f, today);
      const left = monthsBetween(f.start, lastMonth(f)) + 1 - paid;
      details.push(`${paid}/${f.count} prélevés, reste ${left} (${euro(left * f.amount)})`, "fin " + monthName(lastMonth(f)));
      const bar = el("div", "", "bar ok");
      const fill = el("i");
      fill.style.width = (paid * 100 / f.count) + "%";
      bar.append(fill);
      node.append(bar);
    } else details.push(f.end ? "jusqu'en " + monthName(f.end) : "sans fin");
    const next = paidCount(f, today);
    if (!lastMonth(f) || next <= monthsBetween(f.start, lastMonth(f))) details.push("prochain le " + frDate(dueDate(f, next)));
    node.append(el("small", details.filter(Boolean).join(" · "), "mute"));
    return node;
  };
  box.append(...grouped(list).map(group => groupNode("debit", group, renderItem)));
}

function progress(line) {
  const p = percent(line);
  const bar = el("div", "", "bar " + level(line));
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-valuenow", String(p ?? 0));
  const fill = el("i");
  fill.style.width = Math.min(p ?? 0, 100) + "%";
  bar.append(fill);
  return bar;
}

const openGroups = new Set();
const ownBudget = (c, view) => (view === "month" ? c.budgetMonth : c.budgetWeek) ?? (c.period === view ? c.budget : 0);
const activeDebits = () => {
  const month = currentMonth();
  return all("fixed").filter(f => !lastMonth(f) || lastMonth(f) >= month).sort((a, b) => b.amount - a.amount);
};

function editButton(category) {
  const node = button("", () => editCategory(category));
  node.className = "edit";
  node.setAttribute("aria-label", "Modifier la catégorie " + category.name);
  const icon = svg("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" });
  icon.append(svg("path", { d: "M12 20h9" }), svg("path", { d: "M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" }));
  node.append(icon);
  return node;
}

// En-tête : toucher le nom réduit ou déplie, le bouton crayon modifie (nom, icône, budget).
function budgetBlock(category, debits, childrenBudget, children = [], childDebits = [], content = []) {
  const month = ownBudget(category, "month"), week = ownBudget(category, "week");
  const members = [category, ...children], every = [...debits, ...childDebits];
  const tags = [members.some(c => ownBudget(c, "month")) && "Par mois", members.some(c => ownBudget(c, "week")) && "Par semaine", every.some(f => !f.count) && "Prélèvement", every.some(f => f.count) && "Échéance"].filter(Boolean);
  const closed = !prefs.opened.includes(category.id);
  const head = el("div", "", "budhead");
  const toggle = button("", () => {
    savePrefs({ opened: closed ? [...prefs.opened, category.id] : prefs.opened.filter(id => id !== category.id) });
    renderSummary();
  });
  toggle.className = "toggle";
  toggle.setAttribute("aria-expanded", String(!closed));
  // Montant prévu du mois : le budget, ou les prélèvements s'ils sont plus élevés.
  const due = debitsFor(currentMonth());
  const dueOf = c => due.filter(d => d.categoryId === c.id).reduce((s, d) => s + d.amount, 0);
  const planned = Math.max(budgetOf(category, "month"), dueOf(category) + children.reduce((s, c) => s + Math.max(budgetOf(c, "month"), dueOf(c)), 0));
  const chevron = el("span", closed ? "▸" : "▾", "chev");
  toggle.append(chevron, badge(category), el("span", category.name, "name2"), el("small", closed && planned ? euro(planned) : "", "num mute"));
  head.append(toggle, editButton(category));
  if (closed) return [head];

  const list = el("span", "", "tags");
  list.append(...(tags.length ? tags : ["Sans budget"]).map(t => el("span", t, "tag")));
  const body = [list];
  const amount = (label, value) => {
    const line = el("span", "", "between");
    line.append(el("small", label, "mute"), el("strong", euro(value), "num"));
    body.push(line);
  };
  if (month) amount("Budget par mois", month);
  if (week) amount("Budget par semaine", week);
  if (!month && !week && childrenBudget) amount("Budget par mois (sous-catégories)", childrenBudget);
  const sumOf = list => list.reduce((s, f) => s + f.amount, 0);
  const debitTotal = sumOf(childDebits.filter(f => !f.count)), planTotal = sumOf(childDebits.filter(f => f.count));
  if (debitTotal) amount("Prélèvements des sous-catégories", debitTotal);
  if (planTotal) amount("Échéances des sous-catégories", planTotal);
  const rows = debits.map(f => {
    const item = button("", () => editDebit(f));
    item.className = "tap debit";
    const line = el("span", "", "between");
    line.append(el("small", `${f.count ? "Échéance" : "Prélèvement"} : ${debitName(f)}`), el("strong", euro(f.amount) + " ›", "num"));
    const end = lastMonth(f);
    item.append(line, el("small", [`le ${f.day} du mois`, f.start > currentMonth() ? "début " + monthName(f.start) : "", end ? "fin " + monthName(end) : ""].filter(Boolean).join(" · "), "mute"));
    return item;
  });
  return [head, ...body, ...rows, ...content];
}

function renderSummary() {
  const box = $("summary");
  box.replaceChildren();
  const tree = categoryTree(), debits = activeDebits();
  $("foldAll").hidden = !tree.length;
  $("foldAll").textContent = tree.some(t => prefs.opened.includes(t.category.id)) ? "Tout réduire" : "Tout déplier";
  if (!tree.length) { box.append(el("p", "Aucune catégorie.", "mute")); return; }
  const of = id => debits.filter(f => f.categoryId === id);
  for (const { category, children } of tree) {
    const card = el("section", "", "card");
    const content = [];
    if (children.length) {
      const group = el("details");
      group.open = openGroups.has(category.id);
      group.addEventListener("toggle", () => group.open ? openGroups.add(category.id) : openGroups.delete(category.id));
      group.append(el("summary", `Sous-catégories (${children.length})`), ...children.map(c => {
        const node = el("div", "", "sub");
        node.append(...budgetBlock(c, of(c.id), 0));
        return node;
      }));
      content.push(group);
    }
    card.append(...budgetBlock(category, of(category.id), children.reduce((s, c) => s + budgetOf(c, "month"), 0), children, children.flatMap(c => of(c.id)), content));
    box.append(card);
  }
}

$("foldAll").addEventListener("click", () => {
  const roots = categoryTree().map(t => t.category.id);
  // « Tout réduire » replie aussi les sous-catégories.
  savePrefs({ opened: roots.some(id => prefs.opened.includes(id)) ? [] : roots });
  renderSummary();
});

function renderExpenses() {
  const [from, to] = range(period, offset);
  $("periodLabel").textContent = period === "week"
    ? `Semaine du ${frDate(from)} au ${frDate(to)}`
    : parseIso(from).toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
  const lines = totals(period, offset);
  renderSummary();
  renderDonut(lines);
  $("chartSum").textContent = euro(lines.reduce((s, l) => s + l.spent, 0));
  renderRecap(categoryTree());
  renderDebits();
  const list = $("expenseList");
  list.replaceChildren();
  const expenses = expensesIn(period, offset).sort((a, b) => b.date.localeCompare(a.date));
  $("lastSum").textContent = expenses.length ? String(expenses.length) : "";
  if (!expenses.length) list.append(el("p", "Aucune dépense. Touchez « + Dépense » pour commencer.", "mute"));
  const renderItem = e => {
    const item = button("", () => e.fixedId ? editDebit(docs.get(e.fixedId)) : editExpense(e));
    item.className = "tap";
    const top = el("span", "", "between");
    top.append(el("span", e.note || "Dépense du " + frDate(e.date)), el("span", euro(e.amount), "num"));
    item.append(top, el("small", [e.note ? frDate(e.date) : "", monthOf(e) === e.date.slice(0, 7) ? "" : "pour " + monthName(monthOf(e)), e.payer].filter(Boolean).join(" · "), "mute"));
    return item;
  };
  list.append(...grouped(expenses).map(group => groupNode("expense", group, renderItem)));
}

function render() {
  const alerts = [];
  renderEquipment(alerts);
  renderExpenses();
  renderDetail();
  renderLeftover();
  renderQuick();
  renderSearch();
  renderTrips();
  renderReport();
  renderHome(alerts);
}

const mode = () => document.querySelector('input[name="mode"]:checked').value;
function applyMode() {
  const value = mode(), debit = value !== "once", plan = value === "installments";
  $("weekLabel").hidden = debit;
  $("tripLabel").hidden = debit || !all("trip").length;
  $("debitFields").hidden = !debit;
  $("countLabel").hidden = !plan;
  $("amountText").textContent = debit ? "Montant de chaque prélèvement (€)" : "Montant (€)";
  $("dateText").textContent = debit ? "Premier prélèvement" : "Date";
  $("productText").textContent = plan ? "Produit financé" : "Libellé (facultatif)";
  $("organismText").textContent = plan ? "Organisme de prélèvement" : "Organisme (facultatif)";
}

function editDebit(f) {
  editExpense({ id: f.id, categoryId: f.categoryId, amount: f.amount, date: f.start + "-" + String(f.day).padStart(2, "0"), payer: f.payer, debit: f });
}

function editExpense(e) {
  if (!all("category").length) { say("Créez d'abord une catégorie."); return; }
  openForm("expense", e?.id ?? null);
  const options = [];
  for (const { category, children } of categoryTree()) {
    if (!children.length) { options.push(new Option(category.name, category.id)); continue; }
    const group = document.createElement("optgroup");
    group.label = category.name;
    group.append(...children.map(c => new Option(c.name, c.id)));
    if (all("expense").some(x => x.id === e?.id && x.categoryId === category.id)) group.prepend(new Option(category.name, category.id));
    options.push(group);
  }
  $("expenseCategory").replaceChildren(...options);
  const payer = prefs.payer, last = prefs.category;
  const categoryId = e?.categoryId ?? last;
  if ([...$("expenseCategory").options].some(o => o.value === categoryId)) $("expenseCategory").value = categoryId;
  $("amount").value = e ? (e.amount / 100).toFixed(2) : "";
  $("expenseDate").value = e?.date ?? todayIso();
  fillWeeks(e ? weekOf(e) : mondayOf(todayIso()));
  weekChosen = false;
  $("payer").value = e ? e.payer ?? "" : payer;
  $("note").value = e?.note ?? "";
  // Une nouvelle dépense saisie pendant un séjour lui est rattachée par défaut.
  const today = todayIso(), trips = all("trip").sort((a, b) => b.start.localeCompare(a.start));
  $("expenseTrip").replaceChildren(new Option("Aucune", ""), ...trips.map(t => new Option(t.name, t.id)));
  const tripId = e ? e.tripId : trips.find(t => t.start <= today && today <= t.end)?.id;
  $("expenseTrip").value = trips.some(t => t.id === tripId) ? tripId : "";
  const debit = e?.debit;
  if (debit) $("expenseDate").value = addMonths(debit.start + "-" + String(debit.day).padStart(2, "0"), 0);
  const value = debit ? debit.count ? "installments" : "fixed" : "once";
  document.querySelectorAll('input[name="mode"]').forEach(r => { r.checked = r.value === value; });
  $("modes").hidden = false;
  document.querySelector('input[name="mode"][value="once"]').disabled = !!debit;
  $("product").value = debit?.product ?? "";
  $("organism").value = debit?.organism ?? "";
  $("count").value = debit?.count ?? "";
  $("stopFixed").hidden = !debit || (!!lastMonth(debit) && lastMonth(debit) <= currentMonth());
  applyMode();
}

function editCategory(c) {
  openForm("category", c?.id ?? null);
  const parents = categoryTree().filter(t => t.category.id !== c?.id).map(t => new Option(t.category.name, t.category.id));
  $("parent").replaceChildren(new Option("Aucune", ""), ...parents);
  $("icon").replaceChildren(...ICONS.map((icon, i) => new Option(`${icon}  ${ICON_NAMES[i]}`, icon)));
  $("icon").value = c && ICONS.includes(iconOf(c)) ? iconOf(c) : "🏷️";
  if (!c) return;
  $("categoryName").value = c.name;
  $("parent").value = c.parentId ?? "";
  const month = c.budgetMonth ?? (c.period === "month" ? c.budget : 0);
  const week = c.budgetWeek ?? (c.period === "week" ? c.budget : 0);
  $("budgetMonth").value = month ? (month / 100).toFixed(2) : "";
  $("budgetWeek").value = week ? (week / 100).toFixed(2) : "";
  $("threshold").value = c.threshold;
}

async function saveDebit(plan) {
  const current = docs.get(editing.expense);
  const old = current?.kind === "fixed" ? current : undefined;
  const converted = current?.kind === "expense" ? current : undefined;
  const date = $("expenseDate").value;
  if (!date) { fail("expense", "Indiquez la date du premier prélèvement."); return; }
  const doc = {
    kind: "fixed", id: old?.id ?? newId(), categoryId: $("expenseCategory").value,
    amount: Math.round(Number($("amount").value) * 100), start: date.slice(0, 7), day: Number(date.slice(8)),
    count: plan ? Number($("count").value) : undefined, end: old?.end,
    product: $("product").value.trim(), organism: $("organism").value.trim(), payer: $("payer").value.trim()
  };
  if (plan && (!(doc.count >= 2) || !doc.product || !doc.organism)) { fail("expense", "Indiquez le nombre de prélèvements, le produit et l'organisme."); return; }
  if (!isDoc(doc)) { fail("expense", "Saisie incomplète ou invalide."); return; }
  const month = currentMonth();
  const changed = old && (old.amount !== doc.amount || old.categoryId !== doc.categoryId);
  const sameSchedule = old && old.start === doc.start && old.count === doc.count;
  if (changed && sameSchedule && old.start < month && (!lastMonth(old) || lastMonth(old) >= month)) {
    const paid = monthsBetween(old.start, month);
    const next = { ...doc, id: newId(), start: month, count: old.count ? old.count - paid : undefined };
    if (!isDoc(next)) { fail("expense", "Saisie incomplète ou invalide."); return; }
    $("expenseSubmit").disabled = true;
    try {
      await store.put(next);
      await store.put({ ...old, end: shiftMonth(month, -1) });
      closeForm("expense");
      say("Nouveau montant appliqué à partir de ce mois.");
    } catch { fail("expense", "Enregistrement refusé ou impossible."); $("expenseSubmit").disabled = false; }
    return;
  }
  await submit("expense", doc, converted && (async () => {
    try { await store.remove(converted.id); }
    catch { say("Prélèvement créé, mais l'ancienne dépense n'a pas été supprimée."); }
  }));
}

$("expenseForm").addEventListener("submit", event => {
  event.preventDefault();
  if (!docs.has($("expenseCategory").value)) { fail("expense", "Choisissez une catégorie."); return; }
  savePrefs({ payer: $("payer").value.trim(), category: $("expenseCategory").value });
  if (mode() !== "once") { saveDebit(mode() === "installments"); return; }
  // Une dépense existante garde son mois tant que sa date et sa semaine ne changent pas.
  const saved = docs.get(editing.expense);
  const date = $("expenseDate").value, week = $("expenseWeek").value;
  const unchanged = saved?.kind === "expense" && saved.date === date && week === weekOf(saved);
  submit("expense", {
    kind: "expense", id: editing.expense ?? newId(), categoryId: $("expenseCategory").value,
    amount: Math.round(Number($("amount").value) * 100), date, week, month: unchanged ? monthOf(saved) : sundayOf(week).slice(0, 7), payer: $("payer").value.trim(), note: $("note").value.trim(), tripId: $("expenseTrip").value || undefined
  });
});

$("categoryForm").addEventListener("submit", event => {
  event.preventDefault();
  const id = editing.category ?? newId();
  const parentId = $("parent").value;
  if (parentId && all("category").some(c => c.parentId === id)) { fail("category", "Une catégorie avec sous-catégories ne peut pas devenir sous-catégorie."); return; }
  submit("category", {
    kind: "category", id, parentId: parentId || null, name: $("categoryName").value.trim(),
    budget: 0, period: "month", icon: $("icon").value,
    budgetMonth: Math.round(Number($("budgetMonth").value) * 100), budgetWeek: Math.round(Number($("budgetWeek").value) * 100), threshold: Number($("threshold").value)
  });
});

async function removeDoc(kind, id) {
  const doc = docs.get(id);
  if (kind === "category" && (all("expense").some(e => e.categoryId === id) || all("fixed").some(e => e.categoryId === id) || all("category").some(c => c.parentId === id))) {
    fail(kind, "Supprimez d'abord ses dépenses et ses sous-catégories.");
    return;
  }
  await store.remove(id);
  closeForm(kind);
  if (kind === "equipment") await removeAsset(doc?.invoice);
}

for (const kind of ["equipment", "expense", "category", "income", "trip"]) {
  $(kind + "Delete").addEventListener("click", async () => {
    const node = $(kind + "Delete");
    if (node.textContent === "Supprimer") { node.textContent = "Confirmer la suppression"; return; }
    try { await removeDoc(kind, editing[kind]); } catch { fail(kind, "Suppression impossible."); }
  });
}
document.querySelectorAll('input[name="mode"]').forEach(r => r.addEventListener("change", () => {
  applyMode();
  if (mode() !== "once" && !$("product").value) $("product").value = $("note").value.trim().slice(0, 80);
}));
$("stopFixed").addEventListener("click", async () => {
  try {
    await store.put({ ...docs.get(editing.expense), end: currentMonth() });
    closeForm("expense");
    say("Prélèvement arrêté après ce mois.");
  } catch { fail("expense", "Enregistrement impossible."); }
});
document.querySelectorAll("[data-close]").forEach(node => node.addEventListener("click", () => closeForm(node.dataset.close)));
$("type").addEventListener("change", () => {
  toggleCar();
  if (!editing.equipment) $("months").value = $("type").value === "contrat" ? 2 : 24;
});
let weekChosen = false;
$("expenseWeek").addEventListener("change", () => { weekChosen = true; });
$("expenseDate").addEventListener("change", () => {
  const date = $("expenseDate").value;
  if (date) fillWeeks(weekChosen ? $("expenseWeek").value : mondayOf(date));
});

$("profileButton").addEventListener("click", () => { $("switchDay").value = switchDay() || ""; });
$("saveSwitchDay").addEventListener("click", async () => {
  const value = $("switchDay").value.trim(), day = value === "" ? 0 : Number(value);
  if (!store || !Number.isInteger(day) || day < 0 || day > 31) { say("Jour invalide : saisissez un nombre de 1 à 31."); return; }
  try {
    offset = 0;
    await store.put({ kind: "meta", id: "meta-settings", switchDay: day });
    say(day ? `Mois suivant affiché à partir du ${day} de chaque mois.` : "Passage anticipé au mois suivant désactivé.");
  } catch { say("Enregistrement refusé ou impossible."); }
});

const incomes = () => all("income").sort((a, b) => b.amount - a.amount);
const incomeFor = month => incomes()
  .filter(i => i.monthly ? month >= i.start && (!i.end || month <= i.end) : month === i.start)
  .reduce((sum, i) => sum + i.amount, 0);
const shortMonth = month => parseIso(month + "-01").toLocaleDateString("fr-FR", { month: "long", timeZone: "UTC" });

const openYearRows = new Set();
const dayMonth = iso => parseIso(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });

function renderIncomeList() {
  const rows = incomes().map(i => {
    const node = button("", () => editIncome(i));
    node.className = "tap";
    const top = el("span", "", "between");
    top.append(el("span", i.name), el("strong", (hideIncome() ? HIDDEN : euro(i.amount)) + " ✎", "num"));
    const when = !i.monthly ? "une fois en " + monthName(i.start)
      : "chaque mois depuis " + monthName(i.start) + (i.end ? " jusqu'en " + monthName(i.end) : "");
    node.append(top, el("small", when, "mute"));
    return node;
  });
  $("incomeList").replaceChildren(...(rows.length ? rows : [el("p", "Aucune ressource enregistrée.", "mute")]));
}

// null : on suit le mois affiché par défaut, comme l'onglet Dépenses.
let reportMonth = null;
const selectedReportMonth = () => reportMonth ?? currentMonth();
const HIDDEN = "•••• €";
const hideIncome = () => prefs.hideIncome;
const hideSaving = () => prefs.hideSaving;

function renderReport() {
  renderIncomeList();
  const current = currentMonth();
  const month = selectedReportMonth();
  const year = Number(month.slice(0, 4)), index = Number(month.slice(5));
  $("yearLabel").textContent = String(year);
  $("reportMonthLabel").textContent = monthName(month);
  $("previousMonth").disabled = index === 1;
  $("nextMonth").disabled = index === 12;
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`).filter(m => m <= current);
  const expenses = expensesWith(months).filter(e => months.includes(monthOf(e)));
  const total = list => list.reduce((sum, e) => sum + e.amount, 0);
  const monthExpenses = expensesWith([month]).filter(e => monthOf(e) === month);
  const income = incomeFor(month);
  renderCompare(month);
  renderOutlook(month);
  renderActual(income, total(monthExpenses), months.map(m => ({ month: m, income: incomeFor(m), spent: total(expenses.filter(e => monthOf(e) === m)) })).filter(r => r.income));
  renderForecast(income, monthExpenses);
  renderFamilies(expenses, total(expenses), month);
}

const amountLine = (label, value, className, masked) => {
  const node = el("p", "", "between");
  node.append(el("span", label), el("strong", masked ? HIDDEN : euro(value), "num " + (masked ? "" : className ?? "")));
  return node;
};

function savingHead(income, spent) {
  if (hideSaving()) {
    const masked = el("p");
    masked.append(el("strong", HIDDEN, "big"), el("span", " mis de côté"));
    return masked;
  }
  const rest = income - spent;
  const head = el("p", "", rest >= 0 ? "ok" : "bad");
  head.append(el("strong", euro(Math.abs(rest)), "big"), el("span", rest >= 0 ? ` mis de côté (${Math.round(rest * 100 / income)} %)` : " au-delà des ressources"));
  return head;
}

const noIncome = () => [el("p", "Aucune ressource sur ce mois.", "mute"), button("Ajouter une ressource", () => editIncome())];

function keepOpen(node, key) {
  node.open = openYearRows.has(key);
  node.addEventListener("toggle", () => node.open ? openYearRows.add(key) : openYearRows.delete(key));
  return node;
}

function renderActual(income, spent, known) {
  const nodes = income
    ? [savingHead(income, spent), amountLine("Ressources", income, "", hideIncome()), amountLine("Dépenses enregistrées", spent)]
    : noIncome();
  if (known.length) {
    const table = keepOpen(el("details"), "months");
    const cumul = known.reduce((s, r) => s + r.income - r.spent, 0);
    table.append(el("summary", "Cumul de l'année"), amountLine(`Sur ${known.length} mois`, cumul, cumul >= 0 ? "ok" : "bad", hideSaving()),
      ...known.slice().reverse().map(r => amountLine(shortMonth(r.month), r.income - r.spent, r.income >= r.spent ? "ok" : "bad", hideSaving())));
    nodes.push(table);
  }
  $("saving").replaceChildren(...nodes);
}

// Par catégorie : le budget, ou la dépense réelle (prélèvements inclus) si elle le dépasse.
function forecast(expenses) {
  const spentOn = id => expenses.filter(e => e.categoryId === id).reduce((s, e) => s + e.amount, 0);
  return categoryTree().map(({ category, children }) => {
    const spent = spentOn(category.id) + children.reduce((s, c) => s + spentOn(c.id), 0);
    const parts = spentOn(category.id) + children.reduce((s, c) => s + Math.max(budgetOf(c, "month"), spentOn(c.id)), 0);
    const own = budgetOf(category, "month");
    const planned = Math.max(own, parts);
    const budget = own || children.reduce((s, c) => s + budgetOf(c, "month"), 0);
    return { category, planned, budget, spent };
  }).filter(f => f.planned).sort((a, b) => b.planned - a.planned);
}

function renderForecast(income, expenses) {
  const rows = forecast(expenses);
  const planned = rows.reduce((s, r) => s + r.planned, 0);
  const nodes = income
    ? [savingHead(income, planned), amountLine("Ressources", income, "", hideIncome()), amountLine("Dépenses prévues", planned)]
    : [...noIncome(), amountLine("Dépenses prévues", planned)];
  if (rows.length) {
    const detail = keepOpen(el("details"), "forecast");
    detail.append(el("summary", "Détail par famille"), ...rows.map(r => {
      const node = amountLine(`${iconOf(r.category)} ${r.category.name}`, r.planned, r.budget && r.spent > r.budget ? "bad" : "");
      if (r.budget && r.spent > r.budget) node.firstChild.append(el("small", " dépassé", "bad"));
      return node;
    }));
    nodes.push(detail);
  }
  nodes.push(el("small", "Pour chaque catégorie : le budget du mois, ou le réel (prélèvements et échéances inclus) s'il est plus élevé.", "mute"));
  $("forecast").replaceChildren(...nodes);
}

function renderFamilies(expenses, yearTotal, month) {
  $("yearTotal").textContent = "Total dépensé : " + euro(yearTotal);
  const unit = prefs.unit;
  document.querySelectorAll("[data-unit]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.unit === unit)));
  const spentIn = (list, ids) => list.filter(e => ids.includes(e.categoryId)).reduce((s, e) => s + e.amount, 0);
  const monthList = expensesWith([month]).filter(e => monthOf(e) === month);
  const [from, to] = range("week", 0);
  const weekList = month === currentMonth() ? expensesWith([from.slice(0, 7), to.slice(0, 7)]).filter(e => weekOf(e) === from) : null;

  // Budget saisi sur la catégorie, sinon somme de ceux des sous-catégories.
  const budgetFor = (category, children, view) => ownBudget(category, view) || children.reduce((s, c) => s + ownBudget(c, view), 0);
  const entry = (category, ids, children) => ({
    category, spent: spentIn(expenses, ids),
    periods: [
      { label: shortMonth(month), budget: budgetFor(category, children, "month"), used: spentIn(monthList, ids) },
      ...(weekList ? [{ label: `semaine du ${dayMonth(from)} au ${dayMonth(to)}`, budget: budgetFor(category, children, "week"), used: spentIn(weekList, ids) }] : [])
    ].filter(p => p.budget)
  });
  const families = categoryTree().map(({ category, children }) => {
    const family = entry(category, [category.id, ...children.map(c => c.id)], children);
    family.subs = children.map(c => entry(c, [c.id], []));
    if (children.length && spentIn(expenses, [category.id])) {
      family.subs.push({ category: { name: "Sans sous-catégorie", icon: iconOf(category) }, spent: spentIn(expenses, [category.id]), periods: [] });
    }
    family.subs = family.subs.filter(x => x.spent || x.periods.length).sort((a, b) => b.spent - a.spent);
    return family;
  }).filter(f => f.spent || f.periods.length).sort((a, b) => b.spent - a.spent);

  const line = ({ category, spent, periods }) => {
    const node = el("div", "", "tap");
    const top = el("span", "", "line");
    top.append(badge(category), el("span", category.name), el("strong", euro(spent), "num"));
    node.append(top);
    for (const p of periods) {
      const rest = p.budget - p.used;
      const percentUsed = Math.round(p.used * 100 / p.budget);
      const value = unit === "percent" ? `${percentUsed} % utilisé` : rest >= 0 ? `reste ${euro(rest)}` : `dépassé de ${euro(-rest)}`;
      const state = rest < 0 ? "bad" : percentUsed >= (category.threshold ?? 80) ? "warn" : "ok";
      const row = el("span", "", "between");
      row.append(el("small", `${p.label[0].toUpperCase() + p.label.slice(1)} : ${euro(p.used)} sur ${euro(p.budget)}`, "mute"), el("small", value, "num " + state));
      const bar = el("div", "", "bar " + state);
      const fill = el("i");
      fill.style.width = Math.min(percentUsed, 100) + "%";
      bar.append(fill);
      node.append(row, bar);
    }
    return node;
  };
  const cards = families.map(family => {
    const card = el("section", "", "card");
    card.append(line(family));
    if (family.subs.length) {
      const more = keepOpen(el("details"), family.category.id);
      more.append(el("summary", `Sous-catégories (${family.subs.length})`), ...family.subs.map(line));
      card.append(more);
    }
    return card;
  });
  $("families").replaceChildren(...(cards.length ? cards : [el("p", "Aucune dépense cette année.", "mute")]));
}

function fillIncomeMonths() {
  const now = currentMonth() + "-01";
  const months = Array.from({ length: 61 }, (_, i) => addMonths(now, i - 48).slice(0, 7));
  const options = () => months.map(m => new Option(monthName(m), m));
  $("incomeStart").replaceChildren(...options());
  $("incomeEnd").replaceChildren(new Option("Sans fin", ""), ...options());
}

function editIncome(i) {
  openForm("income", i?.id ?? null);
  syncPrivacy();
  fillIncomeMonths();
  $("incomeName").value = i?.name ?? "";
  $("incomeAmount").value = i ? (i.amount / 100).toFixed(2) : "";
  $("incomeMonthly").value = i && !i.monthly ? "once" : "monthly";
  $("incomeStart").value = i?.start ?? currentMonth();
  $("incomeEnd").value = i?.end ?? "";
  $("incomeEndLabel").hidden = $("incomeMonthly").value === "once";
}

$("incomeMonthly").addEventListener("change", () => { $("incomeEndLabel").hidden = $("incomeMonthly").value === "once"; });
$("incomeForm").addEventListener("submit", event => {
  event.preventDefault();
  const monthly = $("incomeMonthly").value === "monthly";
  const start = $("incomeStart").value, end = monthly ? $("incomeEnd").value : "";
  if (end && end < start) { fail("income", "La fin doit suivre le début."); return; }
  submit("income", {
    kind: "income", id: editing.income ?? newId(), name: $("incomeName").value.trim(),
    amount: Math.round(Number($("incomeAmount").value.replace(",", ".")) * 100), start, monthly, end: end || undefined
  });
});
$("incomes").addEventListener("click", () => { renderIncomeList(); $("incomeListBox").showModal(); });
$("incomeListClose").addEventListener("click", () => $("incomeListBox").close());
$("incomeAdd").addEventListener("click", () => editIncome());
$("previousMonth").addEventListener("click", () => { reportMonth = shiftMonth(selectedReportMonth(), -1); render(); });
$("nextMonth").addEventListener("click", () => { reportMonth = shiftMonth(selectedReportMonth(), 1); render(); });
$("previousYear").addEventListener("click", () => { reportMonth = shiftMonth(selectedReportMonth(), -12); render(); });
$("nextYear").addEventListener("click", () => { reportMonth = shiftMonth(selectedReportMonth(), 12); render(); });
document.querySelectorAll("[data-unit]").forEach(node => node.addEventListener("click", () => { savePrefs({ unit: node.dataset.unit }); render(); }));
const PRIVACY = { hideIncome: "hideIncome", hideIncomeForm: "hideIncome", hideSaving: "hideSaving" };
const syncPrivacy = () => {
  for (const [id, key] of Object.entries(PRIVACY)) $(id).checked = prefs[key];
  $("incomeAmount").type = hideIncome() ? "password" : "number";
};
for (const [id, key] of Object.entries(PRIVACY)) {
  $(id).addEventListener("change", () => { savePrefs({ [key]: $(id).checked }); syncPrivacy(); render(); });
}
syncPrivacy();

// Dernier jour du mois budgétaire : la veille du jour de bascule s'il est réglé.
function monthEnd(month) {
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate(), day = switchDay();
  return isoOf(new Date(Date.UTC(y, m - 1, day ? Math.min(day, last) - 1 : last)));
}

const sumAmounts = list => list.reduce((s, e) => s + e.amount, 0);

// Reste à vivre : ressources, moins les dépenses, moins les prélèvements encore à venir.
function renderLeftover() {
  const month = currentMonth();
  const today = todayIso(), income = incomeFor(month);
  const list = expensesWith([month]).filter(e => monthOf(e) === month);
  const upcoming = list.filter(e => e.fixedId && e.date > today);
  const done = list.filter(e => !upcoming.includes(e));
  const box = $("leftover");
  box.replaceChildren(el("h3", "Reste à vivre · " + monthName(month)));
  if (!income) { box.append(...noIncome()); return; }
  const rest = income - sumAmounts(list), masked = hideIncome() || hideSaving();
  box.append(el("p", masked ? HIDDEN : euro(rest), "big " + (masked ? "" : rest >= 0 ? "ok" : "bad")));
  const days = month === currentMonth() ? daysUntil(monthEnd(month)) + 1 : 0;
  if (!masked && days > 0 && rest > 0) box.append(el("p", `soit ${euro(Math.floor(rest / days))} par jour jusqu'au ${frDate(monthEnd(month))}`, "mute"));
  box.append(amountLine("Ressources", income, "", hideIncome()), amountLine("Déjà dépensé", sumAmounts(done)), amountLine("Prélèvements à venir", sumAmounts(upcoming)));
}

// Saisie rapide : les achats les plus fréquents, il ne reste que le montant à taper.
function renderQuick() {
  const groups = new Map();
  for (const e of all("expense").sort((a, b) => b.date.localeCompare(a.date))) {
    if (!docs.has(e.categoryId)) continue;
    const key = e.categoryId + "|" + (e.note ?? "").trim().toLowerCase();
    const group = groups.get(key) ?? { categoryId: e.categoryId, note: (e.note ?? "").trim(), count: 0 };
    group.count++;
    groups.set(key, group);
  }
  const frequent = [...groups.values()].filter(g => g.count > 1).sort((a, b) => b.count - a.count).slice(0, 4);
  $("quick").hidden = !frequent.length;
  $("quick").style.gap = "8px";
  $("quick").replaceChildren(...frequent.map(g => {
    const category = docs.get(g.categoryId);
    return button(`${iconOf(category)} ${g.note || category.name}`, () => {
      editExpense();
      $("expenseCategory").value = g.categoryId;
      $("note").value = g.note;
      $("amount").focus();
    });
  }));
}

const plain = text => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function renderSearch() {
  const words = plain($("search").value.trim()).split(/\s+/).filter(Boolean);
  const box = $("results");
  box.hidden = !words.length;
  if (!words.length) return;
  const found = [...all("expense"), ...all("fixed")].filter(d => {
    const category = docs.get(d.categoryId);
    const text = plain([d.note, d.payer, d.product, d.organism, category?.name, docs.get(category?.parentId)?.name,
      (d.amount / 100).toFixed(2), (d.amount / 100).toFixed(2).replace(".", ","), d.date ? frDate(d.date) : ""].filter(Boolean).join(" "));
    return words.every(word => text.includes(word));
  }).sort((a, b) => (b.date ?? b.start).localeCompare(a.date ?? a.start));
  const rows = found.slice(0, 30).map(d => {
    const debit = d.kind === "fixed";
    const item = button("", () => debit ? editDebit(d) : editExpense(d));
    item.className = "tap";
    const top = el("span", "", "between");
    top.append(el("span", (debit ? debitName(d) : d.note) || docs.get(d.categoryId)?.name || "Dépense"), el("strong", euro(d.amount) + " ✎", "num"));
    const info = [debit ? `prélèvement le ${d.day} depuis ${monthName(d.start)}` : frDate(d.date), docs.get(d.categoryId)?.name, d.payer];
    item.append(top, el("small", info.filter(Boolean).join(" · "), "mute"));
    return item;
  });
  const count = `${found.length} résultat${found.length > 1 ? "s" : ""}${found.length > 30 ? " (30 affichés, précisez la recherche)" : ""}`;
  box.replaceChildren(el("p", count, "mute"), ...rows);
}
$("search").addEventListener("input", renderSearch);

// Mois choisi face au mois précédent et au même mois de l'an dernier.
// Pour le mois en cours, les trois sont arrêtés à la même date.
function renderCompare(month) {
  const today = todayIso(), partial = month === currentMonth();
  const columns = [0, -1, -12].map(shift => {
    const m = shiftMonth(month, shift), limit = partial ? addMonths(today, shift) : "9999-12-31";
    return { month: m, list: expensesWith([m]).filter(e => monthOf(e) === m && e.date <= limit) };
  });
  const short = m => parseIso(m + "-01").toLocaleDateString("fr-FR", { month: "short", year: "2-digit", timeZone: "UTC" });
  const line = (label, ids, cls) => {
    const values = columns.map(c => {
      const list = ids ? c.list.filter(e => ids.includes(e.categoryId)) : c.list;
      return c.list.length ? sumAmounts(list) : null;
    });
    const node = el("div", "", "cmp" + (cls ? " " + cls : ""));
    node.append(el("span", label));
    values.forEach((value, i) => {
      const cell = el(cls ? "strong" : "span", value === null ? "—" : euro(value), "num");
      if (i && value !== null && values[0] !== null && values[0] !== value) {
        const gap = values[0] - value;
        cell.append(el("small", (gap > 0 ? "+" : "−") + euro(Math.abs(gap)), gap > 0 ? "bad" : "ok"));
      }
      node.append(cell);
    });
    return { node, values };
  };
  const head = el("div", "", "cmp head mute");
  head.append(el("span", "Catégorie"), ...columns.map(c => el("span", short(c.month))));
  const rows = categoryTree()
    .map(({ category, children }) => line(`${iconOf(category)} ${category.name}`, [category.id, ...children.map(c => c.id)]))
    .filter(r => r.values.some(Boolean)).sort((a, b) => (b.values[0] ?? 0) - (a.values[0] ?? 0));
  $("compare").replaceChildren(head, line("Total", null, "total").node, ...rows.map(r => r.node),
    el("small", (partial ? `Mois en cours : les trois colonnes sont arrêtées au ${dayMonth(today)}. ` : "") + "L'écart indique ce que le mois choisi a coûté en plus (+) ou en moins (−).", "mute"));
}

// Les 3 mois qui suivent le mois choisi : un mois par colonne, puis les prélèvements qui se terminent.
const wholeEuro = cents => (cents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

function renderOutlook(selected) {
  const columns = [1, 2, 3].map(n => {
    const month = shiftMonth(selected, n), income = incomeFor(month);
    const list = expensesWith([month]).filter(e => monthOf(e) === month);
    const debits = sumAmounts(list.filter(e => e.fixedId));
    const planned = forecast(list).reduce((s, r) => s + r.planned, 0);
    // Ce qui est déjà dépensé pour un séjour est compté dans son mois, on n'ajoute que le reste.
    const holidays = all("trip").filter(t => t.start.slice(0, 7) === month)
      .reduce((s, t) => s + Math.max(0, tripSum(t.lines, tripDays(t.start, t.end)) - sumAmounts(tripExpenses(t.id))), 0);
    return { month, income, debits, other: planned - debits, holidays, rest: income - planned - holidays };
  });
  const short = month => {
    const text = parseIso(month + "-01").toLocaleDateString("fr-FR", { month: "short", year: "2-digit", timeZone: "UTC" });
    return text[0].toUpperCase() + text.slice(1);
  };
  const line = (label, value, className) => {
    const node = el("div", "", "cmp" + (className ? " " + className : ""));
    node.append(el("span", label), ...columns.map(value));
    return node;
  };
  const amount = cents => el("span", wholeEuro(cents), "num");
  const head = line("", c => el("span", short(c.month)), "head mute");
  const rows = [
    line("Ressources", c => !c.income ? el("span", "—") : hideIncome() ? el("span", "••••") : amount(c.income)),
    line("Prélèvements", c => amount(c.debits)),
    line("Autres budgets", c => amount(c.other)),
    ...(columns.some(c => c.holidays) ? [line("Vacances", c => amount(c.holidays))] : []),
    line("Reste", c => !c.income ? el("strong", "—") : hideSaving() || hideIncome() ? el("strong", "••••")
      : el("strong", wholeEuro(c.rest), "num " + (c.rest < 0 ? "bad" : "ok")), "rest")
  ];
  const ends = all("fixed").filter(f => lastMonth(f) && lastMonth(f) >= f.start && lastMonth(f) >= selected && lastMonth(f) <= shiftMonth(selected, 2))
    .sort((a, b) => lastMonth(a).localeCompare(lastMonth(b)))
    .map(f => {
      const node = el("div", "", "between ending");
      const name = el("span", debitName(f));
      name.append(el("small", "Dernier en " + monthName(lastMonth(f)), "mute"));
      node.append(name, el("strong", `+ ${euro(f.amount)} / mois`, "num ok"));
      return node;
    });
  $("outlook").replaceChildren(head, ...rows,
    ...(ends.length ? [el("h3", "Prélèvements qui se terminent"), ...ends] : []),
    el("small", "Reste : ressources moins prélèvements, budgets et vacances du mois.", "mute"));
}

// Vacances : le budget global est la somme des postes, ceux « par jour » multipliés par la durée.
const tripDays = (start, end) => Math.round((parseIso(end) - parseIso(start)) / DAY) + 1;
const lineTotal = (line, days) => line.daily ? line.amount * days : line.amount;
const tripSum = (lines, days) => lines.reduce((s, l) => s + lineTotal(l, days), 0);
const tripExpenses = id => all("expense").filter(e => e.tripId === id).sort((a, b) => b.date.localeCompare(a.date));
const TRIP_LINES = [["Dépenses par jour", true], ["Essence voiture", false], ["Péages", false], ["Hébergement", false], ["Activités", false]];

function renderTrips() {
  const today = todayIso();
  const trips = all("trip").sort((a, b) => (a.end < today) - (b.end < today) || a.start.localeCompare(b.start));
  const cards = trips.map(t => {
    const days = tripDays(t.start, t.end), total = tripSum(t.lines, days);
    const card = el("article", "", "card");
    card.append(el("h3", t.name), el("p", `${frDate(t.start)} au ${frDate(t.end)} · ${days} jour${days > 1 ? "s" : ""}${t.end < today ? " · terminées" : ""}`, "mute"),
      el("p", euro(total), "big"),
      ...t.lines.map(l => amountLine(l.daily ? `${l.label} (${euro(l.amount)} × ${days} j)` : l.label, lineTotal(l, days))));
    const months = monthsBetween(today.slice(0, 7), t.start.slice(0, 7));
    if (t.start > today && months > 0) card.append(el("p", `À mettre de côté : ${euro(Math.ceil(total / months))} par mois d'ici le départ.`, "mute"));
    const linked = tripExpenses(t.id);
    if (linked.length) {
      const spent = sumAmounts(linked), rest = total - spent;
      card.append(amountLine("Déjà dépensé", spent), amountLine(rest >= 0 ? "Reste sur le budget" : "Dépassement", Math.abs(rest), rest >= 0 ? "ok" : "bad"));
      const bar = el("div", "", "bar " + (rest >= 0 ? "ok" : "bad")), fill = el("i");
      fill.style.width = (total ? Math.min(spent * 100 / total, 100) : 100) + "%";
      bar.append(fill);
      const list = keepOpen(el("details"), "trip-" + t.id);
      list.append(el("summary", `Dépenses rattachées (${linked.length})`), ...linked.map(e => {
        const item = button("", () => editExpense(e));
        item.className = "tap";
        const top = el("span", "", "between");
        top.append(el("span", e.note || docs.get(e.categoryId)?.name || "Dépense"), el("strong", euro(e.amount) + " ✎", "num"));
        item.append(top, el("small", frDate(e.date), "mute"));
        return item;
      }));
      card.append(bar, list);
    }
    card.append(row(button("Modifier", () => editTrip(t))));
    return card;
  });
  $("tripList").replaceChildren(...(cards.length ? cards : [el("p", "Aucunes vacances prévues. Touchez « + Vacances ».", "mute")]));
}

const tripRows = () => [...$("tripLines").children];
const readTripLines = () => tripRows().map(node => ({
  label: node.querySelector("input[type=text]").value.trim(),
  amount: Math.round(Number(node.querySelector("input[type=number]").value) * 100),
  daily: node.querySelector("select").value === "day"
}));

function updateTripTotal() {
  const start = $("tripStart").value, end = $("tripEnd").value;
  const days = start && end && end >= start ? tripDays(start, end) : 1;
  $("tripTotal").textContent = euro(tripSum(readTripLines(), days));
}

function addTripLine(label = "", amount = 0, daily = false) {
  const node = el("div", "", "tripline");
  const name = el("input"), value = el("input"), kind = el("select");
  name.type = "text"; name.maxLength = 60; name.value = label; name.placeholder = "Poste"; name.setAttribute("aria-label", "Nom du poste");
  value.type = "number"; value.min = "0"; value.step = "0.01"; value.inputMode = "decimal"; value.placeholder = "€";
  value.value = amount ? (amount / 100).toFixed(2) : ""; value.setAttribute("aria-label", "Montant en euros");
  kind.append(new Option("Montant total", "total"), new Option("Par jour (× durée)", "day"));
  kind.value = daily ? "day" : "total"; kind.setAttribute("aria-label", "Calcul du poste");
  const remove = button("✕", () => { node.remove(); updateTripTotal(); });
  remove.setAttribute("aria-label", "Retirer le poste");
  node.append(name, value, remove, kind);
  $("tripLines").append(node);
  return node;
}

function editTrip(t) {
  openForm("trip", t?.id ?? null);
  $("tripName").value = t?.name ?? "";
  $("tripStart").value = t?.start ?? "";
  $("tripEnd").value = t?.end ?? "";
  $("tripLines").replaceChildren();
  if (t) t.lines.forEach(l => addTripLine(l.label, l.amount, l.daily));
  else TRIP_LINES.forEach(([label, daily]) => addTripLine(label, 0, daily));
  updateTripTotal();
}

$("tripAddLine").addEventListener("click", () => addTripLine());
$("tripForm").addEventListener("input", updateTripTotal);
$("fuelApply").addEventListener("click", () => {
  const cost = Number($("fuelKm").value) * Number($("fuelUse").value) / 100 * Number($("fuelPrice").value);
  if (!(cost > 0)) { fail("trip", "Indiquez la distance, la consommation et le prix du litre."); return; }
  fail("trip", "");
  const node = tripRows().find(n => n.querySelector("input[type=text]").value.trim() === "Essence voiture") ?? addTripLine("Essence voiture");
  node.querySelector("input[type=number]").value = cost.toFixed(2);
  node.querySelector("select").value = "total";
  updateTripTotal();
});
$("tripForm").addEventListener("submit", event => {
  event.preventDefault();
  const name = $("tripName").value.trim(), start = $("tripStart").value, end = $("tripEnd").value;
  if (!name || !start || !end || end < start) { fail("trip", "Indiquez un nom, un départ et un retour (après le départ)."); return; }
  const lines = readTripLines().filter(l => l.amount);
  if (lines.some(l => !l.label)) { fail("trip", "Donnez un nom à chaque poste chiffré."); return; }
  submit("trip", { kind: "trip", id: editing.trip ?? newId(), name, start, end, lines });
});

// Sauvegarde : toutes les données dans un fichier. La restauration ne fait qu'ajouter ce qui manque.
$("backup").addEventListener("click", async () => {
  const name = `carnet-sauvegarde-${todayIso()}.json`;
  const content = JSON.stringify({ app: "carnet-maison", date: todayIso(), docs: [...docs.values()] });
  const file = new File([content], name, { type: "application/json" });
  try {
    // Sur téléphone, le menu de partage permet « Enregistrer dans Fichiers ».
    if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else {
      const link = el("a");
      link.href = URL.createObjectURL(file);
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    }
    say("Sauvegarde créée. Gardez ce fichier en lieu sûr.");
  } catch (error) {
    if (error.name !== "AbortError") say("Sauvegarde impossible sur ce navigateur.");
  }
});
$("restore").addEventListener("click", () => { $("restoreFile").value = ""; $("restoreFile").click(); });
$("restoreFile").addEventListener("change", async () => {
  const file = $("restoreFile").files[0];
  if (!file || !store) return;
  let saved;
  try { saved = JSON.parse(await file.text()); } catch {}
  if (saved?.app !== "carnet-maison" || !Array.isArray(saved.docs)) { say("Ce fichier n'est pas une sauvegarde du Carnet."); return; }
  const order = ["category", "trip", "income", "fixed", "expense", "equipment", "meta"];
  const missing = saved.docs.filter(d => isDoc(d) && !docs.has(d.id)).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  if (!missing.length) { say("Rien à restaurer : tout est déjà présent."); return; }
  const LABELS = { category: "catégorie(s)", trip: "séjour(s)", income: "ressource(s)", fixed: "prélèvement(s)", expense: "dépense(s)", equipment: "équipement(s)", meta: "réglage(s)" };
  const summary = order.map(kind => [missing.filter(d => d.kind === kind).length, LABELS[kind]]).filter(([n]) => n).map(([n, label]) => `${n} ${label}`).join(", ");
  if (!confirm(`Sauvegarde du ${isDate(saved.date) ? frDate(saved.date) : "?"} : remettre ${summary} absent(s) aujourd'hui ? Ce que vous avez supprimé depuis reviendra. Rien n'est écrasé.`)) return;
  let done = 0;
  try {
    for (const d of missing) {
      // La photo de facture d'un équipement supprimé n'existe plus.
      await store.put(clean({ ...d, invoice: undefined }));
      done++;
      say(`Restauration : ${done}/${missing.length}`);
    }
    say(`${done} élément(s) restauré(s).`);
  } catch { say(`Restauration interrompue après ${done} élément(s). Relancez-la.`); }
});

let tab = prefs.tab;
const ADD = { home: ["+ Dépense", () => editExpense()], money: ["+ Dépense", () => editExpense()], budgets: ["+ Catégorie", () => editCategory()], care: ["+ Équipement", () => editEquipment()], report: ["+ Ressource", () => editIncome()], trips: ["+ Vacances", () => editTrip()] };
$("add").addEventListener("click", () => ADD[tab][1]());

function showTab(name) {
  tab = name;
  document.querySelectorAll("[data-tab]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.tab === name)));
  for (const id of Object.keys(ADD)) $(id).hidden = id !== name;
  $("add").textContent = ADD[name][0];
}
function showPeriod(name) {
  period = name;
  offset = 0;
  document.querySelectorAll("[data-period]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.period === name)));
}
// Blocs réductibles : seuls les écarts avec l'état par défaut sont enregistrés.
const blocks = document.querySelectorAll("details[data-block]");
const applyBlocks = () => blocks.forEach(node => { node.open = node.hasAttribute("data-open") !== prefs.blocks.includes(node.dataset.block); });
blocks.forEach(node => node.addEventListener("toggle", () => {
  const id = node.dataset.block, flipped = node.open !== node.hasAttribute("data-open");
  if (flipped === prefs.blocks.includes(id)) return;
  savePrefs({ blocks: flipped ? [...prefs.blocks, id] : prefs.blocks.filter(x => x !== id) });
}));
function applyPrefs() {
  applyBlocks();
  showTab(prefs.tab);
  showPeriod(prefs.period);
  syncPrivacy();
  render();
}
document.querySelectorAll("[data-tab]").forEach(node => node.addEventListener("click", () => {
  showTab(node.dataset.tab);
  savePrefs({ tab: node.dataset.tab });
  scrollTo(0, 0);
}));
document.querySelectorAll("[data-period]").forEach(node => node.addEventListener("click", () => {
  showPeriod(node.dataset.period);
  savePrefs({ period: node.dataset.period });
  render();
}));
$("previous").addEventListener("click", () => { offset--; render(); });
$("next").addEventListener("click", () => { offset++; render(); });

document.addEventListener("visibilitychange", () => { if (!document.hidden) render(); });
applyPrefs();
connect().catch(() => ready(localStore(), "Mode local : non synchronisé entre téléphones."));
