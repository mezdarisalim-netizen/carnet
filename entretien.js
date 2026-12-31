"use strict";
// Onglet Entretien.
const CATEGORIES = { voiture: ["🚗", "Voitures", "Voiture"], appareil: ["🔌", "Électroménager", "Appareil"], contrat: ["📄", "Contrats et résiliation", "Contrat"] };
const GROUPS = {
  appareil: ["Cuisine", "Lavage", "Multimédia", "Objets connectés", "Chauffage et eau", "Bricolage", "Autre"],
  contrat: ["Assurance", "Internet et mobile", "Énergie", "Abonnement", "Autre"]
};
const groupOf = d => d.group ?? (d.type === "contrat" && /assur/i.test(d.name) ? "Assurance" : "Autre");

// Affiche les champs propres à la catégorie choisie.
function toggleType() {
  const type = $("type").value, car = type === "voiture", contract = type === "contrat";
  $("plateFields").hidden = $("vehicleFields").hidden = $("carFields").hidden = !car;
  $("itemFields").hidden = $("groupLabel").hidden = $("monthsLabel").hidden = car;
  $("serialLabel").hidden = contract;
  $("nameText").textContent = car ? "Nom de la voiture" : "Nom";
  $("makerText").textContent = contract ? "Fournisseur (facultatif)" : "Marque (facultatif)";
  $("refText").textContent = contract ? "Numéro de contrat (facultatif)" : "Modèle (facultatif)";
  $("dateLabel").textContent = contract ? "Date d'échéance du contrat" : car ? "Date d'achat (vide = 1re mise en circulation)" : "Date d'achat";
  $("monthsText").textContent = contract ? "Préavis (mois)" : "Durée de garantie (mois)";
  const groups = GROUPS[type] ?? [];
  const current = $("group").value;
  $("group").replaceChildren(...groups.map(g => new Option(g, g)));
  $("group").value = groups.includes(current) ? current : "Autre";
}

$("plateSearch").addEventListener("click", async () => {
  const status = $("plateStatus");
  if (!window.carnetPlate) { status.textContent = "Recherche disponible uniquement avec la base partagée."; return; }
  $("plateSearch").disabled = true;
  status.textContent = "Recherche…";
  try {
    const vehicle = await window.carnetPlate($("plate").value);
    for (const key of ["name", "firstReg", "engine", "vin"]) if (vehicle[key]) $(key).value = vehicle[key];
    status.textContent = "Informations remplies : vérifiez avec la carte grise.";
  } catch (error) {
    status.textContent = error.message + " Saisie manuelle possible.";
  }
  $("plateSearch").disabled = false;
});

$("equipmentForm").addEventListener("submit", async event => {
  event.preventDefault();
  const old = docs.get(editing.equipment);
  const doc = {
    kind: "equipment", id: editing.equipment ?? newId(), type: $("type").value,
    name: $("name").value.trim(), date: $("date").value || ($("type").value === "voiture" ? $("firstReg").value : ""), months: $("type").value === "voiture" ? undefined : optionalNumber("months"),
    invoice: old?.invoice
  };
  if (doc.type === "voiture") {
    Object.assign(doc, textFields(["engine", "vin"]), { plate: $("plate").value.trim().toUpperCase() || undefined, firstReg: $("firstReg").value || undefined });
    doc.km = optionalNumber("km");
    const inKm = optionalNumber("inKm");
    const inYears = optionalNumber("inYears");
    doc.kmService = inKm === undefined ? old?.kmService : doc.km + inKm;
    doc.serviceDate = inYears === undefined ? old?.serviceDate : addMonths(todayIso(), Math.round(inYears * 12));
  }
  else Object.assign(doc, textFields(doc.type === "contrat" ? ["maker", "ref"] : ["maker", "ref", "serial"]), { group: $("group").value });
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

const textFields = keys => Object.fromEntries(keys.map(key => [key, $(key).value.trim() || undefined]));

function editEquipment(d, type = "appareil") {
  openForm("equipment", d?.id ?? null);
  $("equipmentTitle").textContent = `${d ? "Fiche" : "Nouvelle fiche"} : ${CATEGORIES[d?.type ?? type][2].toLowerCase()}`;
  $("type").value = d?.type ?? type;
  $("plateStatus").textContent = "";
  $("plateSearch").disabled = false;
  $("inKm").placeholder = d?.kmService !== undefined ? "Vide = garder " + km(d.kmService) : "";
  $("inYears").placeholder = d?.serviceDate ? "Vide = garder " + frDate(d.serviceDate) : "";
  if (d) {
    for (const f of ["name", "date", "km", "plate", "firstReg", "engine", "vin", "maker", "ref", "serial"]) $(f).value = d[f] ?? "";
    $("months").value = d.months ?? 24;
  } else {
    $("months").value = type === "contrat" ? 2 : 24;
  }
  toggleType();
  if (d && d.type !== "voiture") $("group").value = groupOf(d);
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
  const lines = [[`Échéance le ${frDate(end)} (préavis ${d.months} mois)`, "mute"], [`Résiliez avant le ${frDate(limit)} : ${days ? "reste " + durationText(todayIso(), limit) : "c'est aujourd'hui"}`, days <= 30 ? "warn" : "ok"]];
  return { end: limit, lines, alerts: days <= 30 ? [`à résilier avant le ${frDate(limit)}`] : [], links: days > 30 ? [calendarLink("Rappel résiliation", "Résiliation possible dans 30 jours : " + d.name, limit)] : [] };
}

function equipmentState(d) {
  if (d.type === "contrat") return contractState(d);
  const car = d.type === "voiture";
  const end = car ? d.serviceDate ?? "9999-12-31" : addMonths(d.date, d.months);
  const lines = [], alerts = [], links = [];
  if (!car) {
    const days = daysUntil(end);
    const expired = days < 0;
    lines.push([expired ? `Garantie expirée (échéance ${frDate(end)})` : `Garantie jusqu'au ${frDate(end)} : ${days ? "reste " + durationText(todayIso(), end) : "c'est aujourd'hui"}`, expired ? "bad" : days <= 30 ? "warn" : "ok"]);
    if (expired) alerts.push("garantie expirée"); else if (days <= 30) alerts.push(`garantie : ${days} jours restants`);
    if (days > 30) links.push(calendarLink("Rappel garantie", "Fin de garantie dans 30 jours : " + d.name, end));
  }
  if (car) {
    if (d.kmService !== undefined) {
      const left = d.kmService - d.km;
      lines.push([left > 0 ? "Entretien dans " + km(left) : "Entretien kilométrique dépassé de " + km(-left), left <= 0 ? "bad" : left <= 1500 ? "warn" : "ok"]);
      if (left <= 1500) alerts.push(left > 0 ? "entretien dans " + km(left) : "entretien dépassé (km)");
    }
    if (d.serviceDate) {
      const left = daysUntil(d.serviceDate);
      lines.push([left >= 0 ? `Entretien avant le ${frDate(d.serviceDate)} : ${left ? "reste " + durationText(todayIso(), d.serviceDate) : "c'est aujourd'hui"}` : `Entretien en retard de ${durationText(d.serviceDate, todayIso())}`, left < 0 ? "bad" : left <= 30 ? "warn" : "ok"]);
      if (left <= 30) alerts.push(left >= 0 ? `entretien dans ${left} jours` : "entretien en retard");
      if (left > 30) links.push(calendarLink("Rappel entretien", "Entretien dans 30 jours : " + d.name, d.serviceDate));
    }
  }
  return { end, lines, alerts, links };
}

// Fiche d'identité : chaque catégorie montre ses propres informations.
function identity(d) {
  const facts = d.type === "voiture" ? [
    ["Immatriculation", d.plate], ["1re mise en circulation", d.firstReg && frDate(d.firstReg)], ["Moteur", d.engine], ["VIN", d.vin],
    ["Compteur", km(d.km)], ["Achetée le", frDate(d.date)]
  ] : d.type === "contrat" ? [
    ["Fournisseur", d.maker], ["N° de contrat", d.ref]
  ] : [
    ["Marque", d.maker], ["Modèle", d.ref], ["N° de série", d.serial], ["Acheté le", frDate(d.date)]
  ];
  const list = el("dl", "", "facts");
  for (const [label, value] of facts) if (value) list.append(el("dt", label), el("dd", value));
  return list;
}

function fiche(d, state) {
  const actions = row(button("Modifier", () => editEquipment(d)));
  if (d.type !== "contrat") actions.prepend(button(d.type === "voiture" ? "+ Entretien" : "+ Réparation", () => editService(d)));
  if (d.invoice && /^[\w-]+$/.test(d.invoice.id)) actions.prepend(invoiceAction(d.invoice));
  const title = [el("span", d.plate ? `${d.name} · ${d.plate}` : d.name, "grow")];
  if (state.alerts.length) {
    const mark = el("span", "⚠️", "warn");
    mark.setAttribute("aria-label", "À traiter");
    title.push(mark);
  }
  const content = [identity(d), ...state.lines.map(([text, cls]) => el("p", text, cls))];
  if (state.links.length) content.push(row(...state.links));
  content.push(actions);
  const history = serviceHistory(d);
  if (history) content.push(history);
  // Une fiche qui demande une action est dépliée d'office.
  return fold("fiche-" + d.id, state.alerts.length > 0, "card sheet", title, content);
}

const fiches = entries => {
  const node = el("div", "", "fiches");
  node.append(...entries.map(({ d, state }) => fiche(d, state)));
  return node;
};

function renderEquipment(alerts) {
  renderServiceYear();
  const items = all("equipment").map(d => ({ d, state: equipmentState(d) })).sort((a, b) => a.state.end.localeCompare(b.state.end));
  items.forEach(({ d, state }) => state.alerts.forEach(text => alerts.push(`${d.name} : ${text}`)));
  $("equipmentList").replaceChildren(...Object.entries(CATEGORIES).map(([type, [icon, label, single]]) => {
    const own = items.filter(x => (CATEGORIES[x.d.type] ? x.d.type : "appareil") === type);
    const content = type === "voiture" ? [fiches(own)] : GROUPS[type]
      .map(group => ({ group, entries: own.filter(x => (GROUPS[type].includes(groupOf(x.d)) ? groupOf(x.d) : "Autre") === group) }))
      .filter(g => g.entries.length)
      .map(g => fold(`care-${type}-${g.group}`, true, "subfold", [el("span", g.group, "grow"), el("strong", String(g.entries.length), "num")], [fiches(g.entries)]));
    const add = row(button("+ " + single, () => editEquipment(null, type)));
    return fold("care-" + type, true, "catfold", [el("span", icon), el("span", label, "grow"), el("strong", String(own.length), "num")], [...content, add]);
  }));
}

$("type").addEventListener("change", () => {
  toggleType();
  const type = $("type").value;
  $("equipmentTitle").textContent = `${editing.equipment ? "Fiche" : "Nouvelle fiche"} : ${CATEGORIES[type][2].toLowerCase()}`;
  if (!editing.equipment) $("months").value = type === "contrat" ? 2 : 24;
});

// Interventions : chacune est une dépense (catégorie et semaine) rattachée à un équipement.
const CAR_PARTS = ["Huile", "Filtre à huile", "Filtre à air", "Filtre habitacle", "Filtre carburant", "Plaquettes de frein", "Disques de frein", "Pneus", "Batterie", "Bougies", "Courroie de distribution", "Amortisseurs", "Essuie-glaces"];
const services = id => all("expense").filter(e => e.equipmentId && (!id || e.equipmentId === id)).sort((a, b) => b.date.localeCompare(a.date));
const cents = id => Math.round(Number($(id).value || 0) * 100);
let serviceEquipment = null;

function invoiceAction(invoice) {
  const url = window.blobUrl(invoice.id);
  if (String(invoice.type).startsWith("image/")) return button("Voir la facture", () => { $("viewerImage").src = url; $("viewer").showModal(); });
  const link = el("a", "Ouvrir la facture");
  link.href = url; link.target = "_blank"; link.rel = "noopener";
  return link;
}

function serviceHistory(d) {
  const list = services(d.id);
  if (!list.length) return null;
  const node = keepOpen(el("details"), "service-" + d.id);
  node.append(el("summary", `Historique (${list.length}) · ${euro(sumAmounts(list))}`), ...list.map(e => {
    const item = button("", () => editService(d, e));
    item.className = "tap";
    const top = el("span", "", "between");
    top.append(el("span", e.parts || "Intervention"), el("strong", euro(e.amount) + " ›", "num"));
    item.append(top, el("small", [frDate(e.date), e.atKm !== undefined ? "à " + km(e.atKm) : "", e.nextKm !== undefined ? "prochain à " + km(e.nextKm) : "", docs.get(e.categoryId)?.name].filter(Boolean).join(" · "), "mute"));
    if (!e.invoice || !/^[\w-]+$/.test(e.invoice.id)) return item;
    const wrap = el("div");
    wrap.append(item, row(invoiceAction(e.invoice)));
    return wrap;
  }));
  return node;
}

let serviceYear = null;
function renderServiceYear() {
  const year = serviceYear ?? Number(todayIso().slice(0, 4));
  // Seules les fiches existantes : les dépenses d'une fiche supprimée restent dans l'onglet Dépenses.
  const linked = services().filter(e => docs.get(e.equipmentId)?.kind === "equipment");
  const list = linked.filter(e => e.date.startsWith(String(year)));
  $("serviceYearBox").hidden = !linked.length;
  $("serviceYearLabel").textContent = String(year);
  const table = el("table", "", "recap");
  const line = (cells, tag, cls) => {
    const tr = el("tr", "", cls);
    tr.append(...cells.map(text => el(tag, text)));
    table.append(tr);
  };
  line(["Équipement", "Nb", "Montant"], "th");
  const ids = [...new Set(list.map(e => e.equipmentId))];
  ids.map(id => ({ id, items: list.filter(e => e.equipmentId === id) }))
    .sort((a, b) => sumAmounts(b.items) - sumAmounts(a.items))
    .forEach(g => line([docs.get(g.id).name, String(g.items.length), euro(sumAmounts(g.items))], "td"));
  line(["Total", String(list.length), euro(sumAmounts(list))], "td", "total");
  $("serviceRecap").replaceChildren(list.length ? table : el("p", "Aucune dépense d'entretien cette année.", "mute"));
}
$("servicePrevious").addEventListener("click", () => { serviceYear = (serviceYear ?? Number(todayIso().slice(0, 4))) - 1; renderServiceYear(); });
$("serviceNext").addEventListener("click", () => { serviceYear = (serviceYear ?? Number(todayIso().slice(0, 4))) + 1; renderServiceYear(); });

function fillServiceWeeks(selected) {
  const base = mondayOf($("serviceDate").value || todayIso());
  const weeks = new Set(Array.from({ length: 17 }, (_, i) => isoOf(new Date(+parseIso(base) + (i - 8) * 7 * DAY))));
  weeks.add(selected);
  $("serviceWeek").replaceChildren(...[...weeks].sort().map(w => new Option(weekLabel(w), w)));
  $("serviceWeek").value = selected;
}

function updateService() {
  const at = optionalNumber("serviceKm"), every = optionalNumber("serviceEvery");
  $("serviceNextKm").textContent = at !== undefined && every > 0 ? "Prochain compteur : " + km(at + every) : "";
  $("serviceTotal").textContent = euro(cents("serviceAmount") + cents("serviceRepair"));
}

function editService(equipment, e) {
  if (!all("category").length) { say("Créez d'abord une catégorie."); return; }
  serviceEquipment = equipment.id;
  openForm("service", e?.id ?? null);
  const car = equipment.type === "voiture";
  $("serviceSubject").textContent = equipment.name;
  $("serviceCar").hidden = !car;
  $("servicePartsText").textContent = car ? "Autres pièces ou travaux" : "Réparation effectuée";
  const parts = (e?.parts ?? "").split(", ").filter(Boolean);
  $("serviceChecks").replaceChildren(...CAR_PARTS.map(name => {
    const label = el("label", "", "check");
    const box = el("input");
    box.type = "checkbox"; box.value = name; box.checked = car && parts.includes(name);
    label.append(box, name);
    return label;
  }));
  $("serviceParts").value = parts.filter(p => !car || !CAR_PARTS.includes(p)).join(", ");
  $("serviceDate").value = e?.date ?? todayIso();
  $("serviceKm").value = e?.atKm ?? (car ? equipment.km : "");
  $("serviceEvery").value = e?.nextKm !== undefined && e.atKm !== undefined ? e.nextKm - e.atKm : "";
  $("serviceAmount").value = e ? ((e.amount - (e.repair ?? 0)) / 100).toFixed(2) : "";
  $("serviceRepair").value = e?.repair ? (e.repair / 100).toFixed(2) : "";
  const options = categoryTree().flatMap(({ category, children }) => children.length
    ? [category, ...children].map(c => new Option(c === category ? c.name : `   ${c.name}`, c.id))
    : [new Option(category.name, category.id)]);
  $("serviceCategory").replaceChildren(new Option("Choisir…", ""), ...options);
  // Catégorie proposée : celle de la dernière intervention, sinon « Entretien véhicule ».
  const usual = services(equipment.id)[0]?.categoryId ?? (car ? all("category").find(c => /entretien.*(v[ée]hicule|voiture|auto)/i.test(c.name))?.id : undefined);
  $("serviceCategory").value = docs.has(e?.categoryId ?? usual) ? e?.categoryId ?? usual : "";
  fillServiceWeeks(e ? weekOf(e) : mondayOf(todayIso()));
  $("serviceInvoiceLabel").hidden = !assets;
  updateService();
}

$("serviceForm").addEventListener("input", updateService);
$("serviceDate").addEventListener("change", () => { if ($("serviceDate").value) fillServiceWeeks(mondayOf($("serviceDate").value)); });
$("serviceForm").addEventListener("submit", async event => {
  event.preventDefault();
  const equipment = docs.get(serviceEquipment), old = docs.get(editing.service);
  if (!equipment) return;
  const car = equipment.type === "voiture";
  const checked = car ? [...$("serviceChecks").querySelectorAll("input:checked")].map(box => box.value) : [];
  const parts = [...checked, $("serviceParts").value.trim()].filter(Boolean).join(", ").slice(0, 300);
  const date = $("serviceDate").value, week = $("serviceWeek").value, categoryId = $("serviceCategory").value;
  const atKm = car ? optionalNumber("serviceKm") : undefined, every = car ? optionalNumber("serviceEvery") : undefined;
  const years = car ? optionalNumber("serviceYears") : undefined;
  if (!parts) { fail("service", car ? "Cochez ou indiquez les pièces changées." : "Décrivez la réparation."); return; }
  if (!date || !docs.has(categoryId)) { fail("service", "Indiquez la date et la catégorie."); return; }
  const repair = cents("serviceRepair");
  const unchanged = old && old.date === date && week === weekOf(old);
  const doc = {
    kind: "expense", id: editing.service ?? newId(), equipmentId: equipment.id, categoryId, date, week,
    month: unchanged ? monthOf(old) : sundayOf(week).slice(0, 7), amount: cents("serviceAmount") + repair, repair: repair || undefined,
    parts, atKm, nextKm: atKm !== undefined && every > 0 ? atKm + every : undefined,
    note: `${equipment.name} : ${parts}`.slice(0, 120), payer: old?.payer, tripId: old?.tripId, invoice: old?.invoice
  };
  if (!isDoc(doc)) { fail("service", "Saisie incomplète ou invalide."); return; }
  const file = $("serviceInvoice").files[0];
  let uploaded = false;
  if (file && assets) {
    $("serviceSubmit").disabled = true;
    fail("service", "Envoi de la facture...");
    try {
      const result = await assets.upload(file);
      doc.invoice = { id: result.id, type: result.contentType };
      uploaded = true;
    } catch (error) {
      fail("service", "Facture refusée : " + (error?.message ?? "format non pris en charge"));
      $("serviceSubmit").disabled = false;
      return;
    }
  }
  await submit("service", doc, async () => {
    if (uploaded) await removeAsset(old?.invoice);
    if (!car) return;
    // La fiche de la voiture suit la dernière intervention : compteur et prochaine échéance.
    const next = { ...docs.get(equipment.id) };
    if (atKm > next.km) next.km = atKm;
    if (services(equipment.id).every(e => e.date <= date)) {
      if (doc.nextKm !== undefined) next.kmService = doc.nextKm;
      if (years > 0) next.serviceDate = addMonths(date, Math.round(years * 12));
    }
    try { await store.put(clean(next)); } catch { say("Intervention enregistrée, mais la fiche n'a pas été mise à jour."); }
  });
});
