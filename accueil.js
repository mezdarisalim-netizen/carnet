"use strict";
// Onglet Accueil.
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
    if (!docs.has(e.categoryId) || e.equipmentId) continue;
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
