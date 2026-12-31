"use strict";
// Onglet Entretien.
const toggleCar = () => {
  const car = $("type").value === "voiture";
  $("carFields").hidden = !car;
  $("monthsLabel").hidden = car;
  const contract = $("type").value === "contrat";
  $("dateLabel").textContent = contract ? "Date d'échéance du contrat" : "Date d'achat";
  $("monthsText").textContent = contract ? "Préavis (mois)" : "Durée de garantie (mois)";
};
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

$("type").addEventListener("change", () => {
  toggleCar();
  if (!editing.equipment) $("months").value = $("type").value === "contrat" ? 2 : 24;
});
