"use strict";
// État partagé, validation, stockage et outils communs.
const $ = id => document.getElementById(id);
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
  theme: ["light", "dark"].includes(p?.theme) ? p.theme : "auto",
  largeText: p?.largeText === true,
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
const editing = { equipment: null, expense: null, category: null, income: null, trip: null, service: null };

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

const todayIso = () => {
  const n = new Date();
  return isoOf(new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())));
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
    && (d.type !== "voiture" || d.km !== undefined)
    && [["plate", 12], ["engine", 80], ["vin", 20], ["group", 40], ["maker", 60], ["ref", 60], ["serial", 60]].every(([key, max]) => isOptional(d[key], v => typeof v === "string" && v.length <= max))
    && isOptional(d.firstReg, isDate),
  category: d => isText(d.name) && isCount(d.budget, 1e11) && isCount(d.threshold, 200) && ["week", "month"].includes(d.period)
    && isOptional(d.budgetMonth, v => isCount(v, 1e11)) && isOptional(d.budgetWeek, v => isCount(v, 1e11)) && isOptional(d.icon, v => ICONS.includes(v)),
  fixed: d => isText(d.categoryId) && isCount(d.amount, 1e11) && d.amount > 0 && isMonth(d.start) && isCount(d.day, 31) && d.day > 0
    && isOptional(d.count, v => isCount(v, 600) && v > 0) && isOptional(d.end, isMonth)
    && isOptional(d.product, isShort) && isOptional(d.organism, isShort) && isOptional(d.payer, isShort),
  meta: () => true,
  trip: d => isText(d.name) && isDate(d.start) && isDate(d.end) && d.end >= d.start && Array.isArray(d.lines) && d.lines.length <= 30
    && d.lines.every(l => !!l && isText(l.label) && isCount(l.amount, 1e11) && typeof l.daily === "boolean"),
  income: d => isText(d.name) && isCount(d.amount, 1e11) && d.amount > 0 && isMonth(d.start) && typeof d.monthly === "boolean" && isOptional(d.end, isMonth),
  expense: d => isOptional(d.tripId, isText) && isOptional(d.week, isDate) && isOptional(d.payer, v => typeof v === "string" && v.length <= 30) && isOptional(d.month, v => /^\d{4}-(0[1-9]|1[0-2])$/.test(v)) && isText(d.categoryId) && isCount(d.amount, 1e11) && (d.amount > 0 || !!d.equipmentId) && isDate(d.date)
    && isOptional(d.equipmentId, isText) && isOptional(d.parts, v => typeof v === "string" && v.length <= 300)
    && isOptional(d.repair, v => isCount(v, 1e11)) && isOptional(d.atKm, v => isCount(v, 2000000)) && isOptional(d.nextKm, v => isCount(v, 2500000))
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

const TITLES = { expense: ["Nouvelle dépense", "Modifier la dépense"], category: ["Nouvelle catégorie", "Modifier la catégorie"], equipment: ["Nouvel équipement", "Modifier l'équipement"], income: ["Nouvelle ressource", "Modifier la ressource"], trip: ["Nouvelles vacances", "Modifier les vacances"], service: ["Nouvelle intervention", "Modifier l'intervention"] };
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

const optionalNumber = id => $(id).value === "" ? undefined : Number($(id).value);

async function removeAsset(invoice) {
  if (invoice && assets) try { await assets.delete(invoice.id); } catch { say("Ancienne facture non supprimée."); }
}

// Réglage partagé par le foyer : à partir de ce jour, on passe au mois suivant (0 = désactivé).
const switchDay = () => {
  const day = docs.get("meta-settings")?.switchDay;
  return Number.isInteger(day) && day >= 1 && day <= 31 ? day : 0;
};
const budgetMonthOf = date => budgetMonth(date, switchDay());
const currentMonth = () => budgetMonthOf(todayIso());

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

function categoryTree() {
  const list = all("category").sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const roots = list.filter(c => !c.parentId || !docs.has(c.parentId));
  return roots.map(c => ({ category: c, children: list.filter(x => x.parentId === c.id) }));
}

const monthName = month => parseIso(month + "-01").toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });

const debitName = f => f.product || docs.get(f.categoryId)?.name || "Prélèvement";

const debitsFor = month => debitsOf(all("fixed"), month);
const expensesWith = months => [...all("expense"), ...[...new Set(months)].flatMap(debitsFor)];

function expensesIn(view, shift) {
  const [from, to] = range(view, shift);
  return expensesWith([from.slice(0, 7), to.slice(0, 7)]).filter(e => view === "month" ? monthOf(e) === from.slice(0, 7) : weekOf(e) === from);
}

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

function svg(tag, attributes) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  Object.entries(attributes).forEach(([k, v]) => node.setAttribute(k, v));
  return node;
}

const COLORS = ["#4d9164", "#5283c8", "#c98443", "#8870c9", "#c1668f", "#4c9a9a", "#a5923e", "#c36b5e", "#6678cc", "#9c7b5b"];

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
const incomes = () => all("income").sort((a, b) => b.amount - a.amount);
const incomeFor = month => incomes()
  .filter(i => i.monthly ? month >= i.start && (!i.end || month <= i.end) : month === i.start)
  .reduce((sum, i) => sum + i.amount, 0);
const shortMonth = month => parseIso(month + "-01").toLocaleDateString("fr-FR", { month: "long", timeZone: "UTC" });

const openYearRows = new Set();
const dayMonth = iso => parseIso(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });

const HIDDEN = "•••• €";
const hideIncome = () => prefs.hideIncome;
const hideSaving = () => prefs.hideSaving;

const amountLine = (label, value, className, masked) => {
  const node = el("p", "", "between");
  node.append(el("span", label), el("strong", masked ? HIDDEN : euro(value), "num " + (masked ? "" : className ?? "")));
  return node;
};

const noIncome = () => [el("p", "Aucune ressource sur ce mois.", "mute"), button("Ajouter une ressource", () => editIncome())];

function keepOpen(node, key) {
  node.open = openYearRows.has(key);
  node.addEventListener("toggle", () => node.open ? openYearRows.add(key) : openYearRows.delete(key));
  return node;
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

// Dernier jour du mois budgétaire : la veille du jour de bascule s'il est réglé.
const monthEnd = month => periodEnd(month, switchDay());
// Les 3 mois qui suivent le mois choisi : un mois par colonne, puis les prélèvements qui se terminent.
const wholeEuro = cents => (cents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

const tripExpenses = id => all("expense").filter(e => e.tripId === id).sort((a, b) => b.date.localeCompare(a.date));
