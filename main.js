"use strict";
// Démarrage, onglets et rendu général.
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
document.querySelectorAll("[data-close]").forEach(node => node.addEventListener("click", () => closeForm(node.dataset.close)));
const PRIVACY = { hideIncome: "hideIncome", hideIncomeForm: "hideIncome", hideSaving: "hideSaving" };
const syncPrivacy = () => {
  for (const [id, key] of Object.entries(PRIVACY)) $(id).checked = prefs[key];
  $("incomeAmount").type = hideIncome() ? "password" : "number";
};
for (const [id, key] of Object.entries(PRIVACY)) {
  $(id).addEventListener("change", () => { savePrefs({ [key]: $(id).checked }); syncPrivacy(); render(); });
}
syncPrivacy();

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
  applyDisplay();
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
