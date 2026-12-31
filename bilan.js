"use strict";
// Onglet Bilan et ressources du foyer.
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
