"use strict";
// Onglet Dépenses : liste, détail et saisie.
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
  // Une intervention d'entretien se modifie dans son propre formulaire.
  if (e?.equipmentId && !e.debit && docs.has(e.equipmentId)) { editService(docs.get(e.equipmentId), e); return; }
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
let weekChosen = false;
$("expenseWeek").addEventListener("change", () => { weekChosen = true; });
$("expenseDate").addEventListener("change", () => {
  const date = $("expenseDate").value;
  if (date) fillWeeks(weekChosen ? $("expenseWeek").value : mondayOf(date));
});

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
