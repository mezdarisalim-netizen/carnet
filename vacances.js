"use strict";
// Onglet Vacances.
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
