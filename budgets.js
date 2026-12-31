"use strict";
// Onglet Budgets et catégories.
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
