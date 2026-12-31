// Calcul des rappels, sans acces au reseau (testable avec Node).
const DAY = 86400000;
const parseIso = (iso) => Date.parse(iso + "T00:00:00Z");
const isoOf = (date) => date.toISOString().slice(0, 10);
const addDays = (iso, n) => isoOf(new Date(parseIso(iso) + n * DAY));
const addMonths = (iso, months) => {
  const [y, m, d] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return isoOf(new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))));
};
const shiftMonth = (month, n) => addMonths(month + "-01", n).slice(0, 7);
const monthsBetween = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5)) - Number(a.slice(5));
const mondayOf = (iso) => addDays(iso, -((new Date(parseIso(iso)).getUTCDay() + 6) % 7));
const frDate = (iso) => iso.split("-").reverse().join("/");
const euro = (cents) => (cents / 100).toFixed(2).replace(".", ",") + " €";
const when = (days) => days === 0 ? "aujourd'hui" : days === 1 ? "demain" : `dans ${days} jours`;

// Garanties et entretiens : une cle par echeance et par palier.
export function reminders(id, d, now) {
  const list = [];
  const add = (key, body) => list.push({ key: `${id}:${key}`, title: d.name, body });
  const daysUntil = (iso) => Math.round((parseIso(iso) - parseIso(now)) / DAY);

  if (d.type === "contrat") {
    let end = d.date, limit = addMonths(end, -d.months);
    for (let year = 1; limit < now && year < 200; year++) {
      end = addMonths(d.date, 12 * year);
      limit = addMonths(end, -d.months);
    }
    const days = daysUntil(limit);
    if (days <= 30) add(`resiliation:${limit}:${days <= 7 ? 7 : 30}`, `Dernier jour pour résilier ${when(days)} (${frDate(limit)}).`);
    return list;
  }
  if (d.type !== "voiture") {
    const end = addMonths(d.date, d.months);
    const days = daysUntil(end);
    if (days >= 0 && days <= 30) add(`garantie:${end}:${days <= 7 ? 7 : 30}`, `Fin de garantie ${when(days)} (${frDate(end)}).`);
    return list;
  }
  if (d.serviceDate) {
    const days = daysUntil(d.serviceDate);
    if (days <= 30) add(`entretien:${d.serviceDate}:${days < 0 ? "retard" : days <= 7 ? 7 : 30}`,
      days < 0 ? `Entretien en retard (prévu le ${frDate(d.serviceDate)}).` : `Entretien à faire ${when(days)} (${frDate(d.serviceDate)}).`);
  }
  if (d.kmService !== undefined) {
    const left = d.kmService - d.km;
    if (left <= 1500) add(`km:${d.kmService}:${left <= 0 ? "retard" : "proche"}`,
      left > 0 ? `Entretien dans ${left} km.` : `Entretien dépassé de ${-left} km.`);
  }
  return list;
}

// Memes regles que l'application (calcul.js).
const lastMonth = (f) => [f.count ? shiftMonth(f.start, f.count - 1) : null, f.end].filter(Boolean).sort()[0] ?? null;
function debitsFor(fixed, month) {
  return fixed.filter((f) => month >= f.start && (!lastMonth(f) || month <= lastMonth(f))).map((f) => ({
    fixed: f, categoryId: f.categoryId, amount: f.amount, month,
    date: addMonths(f.start + "-" + String(f.day).padStart(2, "0"), monthsBetween(f.start, month)),
  }));
}

// Prelevements d'aujourd'hui et de demain : un message par jour, une cle par prelevement.
export function debitReminders(docs, now, done) {
  const fixed = docs.filter((d) => d.kind === "fixed");
  const names = new Map(docs.filter((d) => d.kind === "category").map((c) => [c.id, c.name]));
  const months = [now.slice(0, 7), shiftMonth(now.slice(0, 7), 1)];
  const all = months.flatMap((m) => debitsFor(fixed, m));
  return [0, 1].flatMap((offset) => {
    const date = addDays(now, offset);
    const due = all.filter((d) => d.date === date).map((d) => ({ ...d, key: `debit:${d.fixed.id}:${date}` })).filter((d) => !done.has(d.key));
    if (!due.length) return [];
    const labels = due.map((d) => `${d.fixed.product || names.get(d.categoryId) || "Prélèvement"} ${euro(d.amount)}`);
    const total = due.reduce((s, d) => s + d.amount, 0);
    return [{
      keys: due.map((d) => d.key),
      title: due.length > 1 ? `${due.length} prélèvements ${when(offset)} : ${euro(total)}` : `Prélèvement ${when(offset)}`,
      body: labels.slice(0, 4).join(", ") + (labels.length > 4 ? ` et ${labels.length - 4} autres` : "") + ` (${frDate(date)})`,
    }];
  });
}

// Budgets depasses du mois budgetaire et de la semaine en cours.
export function budgetReminders(docs, now, done) {
  const categories = docs.filter((d) => d.kind === "category");
  const byId = new Map(categories.map((c) => [c.id, c]));
  const switchDay = docs.find((d) => d.id === "meta-settings")?.switchDay ?? 0;
  let month = now.slice(0, 7);
  if (switchDay >= 1 && switchDay <= 31) {
    const last = new Date(Date.UTC(Number(now.slice(0, 4)), Number(now.slice(5, 7)), 0)).getUTCDate();
    if (Number(now.slice(8)) >= Math.min(switchDay, last)) month = shiftMonth(month, 1);
  }
  const week = mondayOf(now);
  const expenses = docs.filter((d) => d.kind === "expense");
  const fixed = docs.filter((d) => d.kind === "fixed");
  const views = {
    month: [...expenses, ...debitsFor(fixed, month)].filter((e) => (e.month ?? e.date.slice(0, 7)) === month),
    week: [...expenses, ...[...new Set([week.slice(0, 7), addDays(week, 6).slice(0, 7)])].flatMap((m) => debitsFor(fixed, m))]
      .filter((e) => (e.week ?? mondayOf(e.date)) === week),
  };
  const set = (c, view) => (view === "month" ? c.budgetMonth : c.budgetWeek) ?? (c.period === view ? c.budget : 0);
  const any = (c, view) => set(c, view) || Math.round(set(c, view === "month" ? "week" : "month") * (view === "month" ? 52 / 12 : 12 / 52));
  const result = [];
  for (const c of categories) {
    const isRoot = !c.parentId || !byId.has(c.parentId);
    const children = isRoot ? categories.filter((x) => x.parentId === c.id) : [];
    const ids = new Set([c.id, ...children.map((x) => x.id)]);
    for (const view of ["month", "week"]) {
      const fromChildren = view === "month" && isRoot && !set(c, "month") && !set(c, "week")
        ? children.reduce((s, x) => s + any(x, "month"), 0) : 0;
      const budget = set(c, view) || fromChildren;
      if (!budget) continue;
      const spent = views[view].filter((e) => ids.has(e.categoryId)).reduce((s, e) => s + e.amount, 0);
      const key = `budget:${c.id}:${view === "month" ? month : week}`;
      if (spent <= budget || done.has(key)) continue;
      result.push({
        keys: [key], title: `Budget dépassé : ${c.name}`,
        body: `${euro(spent)} sur ${euro(budget)} ${view === "month" ? "ce mois" : "cette semaine"}.`,
      });
    }
  }
  return result;
}
