"use strict";
// Calculs sans accès à l'écran ni aux données enregistrées : partagés par l'application et les tests.
const DAY = 86400000;

const isoOf = date => date.toISOString().slice(0, 10);
const parseIso = iso => new Date(iso + "T00:00:00Z");
const addMonths = (iso, months) => {
  const [y, m, d] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return isoOf(new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))));
};
// Écart entre deux dates (from <= to) en toutes lettres : "1 an, 2 mois et 3 jours".
const durationText = (from, to) => {
  let months = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
  if (addMonths(from, months) > to) months--;
  const days = Math.round((parseIso(to) - parseIso(addMonths(from, months))) / DAY), years = Math.floor(months / 12), rest = months % 12;
  const parts = [years && `${years} an${years > 1 ? "s" : ""}`, rest && `${rest} mois`, days && `${days} jour${days > 1 ? "s" : ""}`].filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1).join(", ") + " et " + parts.at(-1) : parts[0] ?? "0 jour";
};
const lastDayOf = month => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
const shiftMonth = (month, n) => addMonths(month + "-01", n).slice(0, 7);
const monthsBetween = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5)) - Number(a.slice(5));
const monthOf = e => e.month ?? e.date.slice(0, 7);

// Mois budgétaire d'une date : à partir du jour de bascule (0 = aucun), on passe au mois suivant.
const budgetMonth = (date, switchDay) => {
  const month = date.slice(0, 7);
  return switchDay && Number(date.slice(8)) >= Math.min(switchDay, lastDayOf(month)) ? shiftMonth(month, 1) : month;
};
// Dernier jour du mois budgétaire.
const periodEnd = (month, switchDay) => {
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5)), last = lastDayOf(month);
  return isoOf(new Date(Date.UTC(y, m - 1, switchDay ? Math.min(switchDay, last) - 1 : last)));
};

// Une semaine (lundi à dimanche) compte pour le mois de son dimanche : à cheval sur deux mois,
// elle devient la première semaine du nouveau mois.
const mondayOf = iso => {
  const day = parseIso(iso);
  return isoOf(new Date(+day - ((day.getUTCDay() + 6) % 7) * DAY));
};
const sundayOf = monday => isoOf(new Date(+parseIso(monday) + 6 * DAY));
const weekOf = e => e.week ?? mondayOf(e.date);
const weekNumber = monday => Math.ceil(Number(sundayOf(monday).slice(8)) / 7);

// Prélèvements et échéances.
const lastMonth = f => [f.count ? shiftMonth(f.start, f.count - 1) : null, f.end].filter(Boolean).sort()[0] ?? null;
const dueDate = (f, index) => addMonths(f.start + "-" + String(f.day).padStart(2, "0"), index);
// Prélèvements réellement passés : leur date est arrivée.
const paidCount = (f, today) => {
  const end = lastMonth(f);
  let n = Math.max(0, monthsBetween(f.start, today.slice(0, 7)) + 1);
  if (end) n = Math.min(n, Math.max(0, monthsBetween(f.start, end) + 1));
  return n && dueDate(f, n - 1) > today ? n - 1 : n;
};
const debitsOf = (fixed, month) => fixed
  .filter(f => month >= f.start && (!lastMonth(f) || month <= lastMonth(f)))
  .map(f => ({
    id: f.id + ":" + month, fixedId: f.id, categoryId: f.categoryId, amount: f.amount, month, payer: f.payer,
    date: dueDate(f, monthsBetween(f.start, month)),
    note: [f.product, f.organism, f.count ? `${monthsBetween(f.start, month) + 1}/${f.count}` : "fixe"].filter(Boolean).join(" · ")
  }));

// Budgets : un montant saisi seulement par semaine (ou par mois) est converti vers l'autre période.
const convert = (cents, from, to) => from === to ? cents : Math.round(from === "week" ? cents * 52 / 12 : cents * 12 / 52);
const budgetOf = (c, view) => {
  const month = c.budgetMonth ?? (c.period === "month" ? c.budget : 0);
  const week = c.budgetWeek ?? (c.period === "week" ? c.budget : 0);
  return view === "month" ? month || convert(week, "week", "month") : week || convert(month, "month", "week");
};
const groupBudget = (category, children, view) => budgetOf(category, view) || children.reduce((s, c) => s + budgetOf(c, view), 0);

const sumAmounts = list => list.reduce((s, e) => s + e.amount, 0);

// Vacances : les postes « par jour » sont multipliés par la durée.
const tripDays = (start, end) => Math.round((parseIso(end) - parseIso(start)) / DAY) + 1;
const lineTotal = (line, days) => line.daily ? line.amount * days : line.amount;
const tripSum = (lines, days) => lines.reduce((s, l) => s + lineTotal(l, days), 0);

if (typeof module !== "undefined") {
  module.exports = {
    addMonths, durationText, shiftMonth, monthsBetween, monthOf, budgetMonth, periodEnd, mondayOf, sundayOf, weekOf, weekNumber,
    lastMonth, dueDate, paidCount, debitsOf, convert, budgetOf, groupBudget, sumAmounts, tripDays, lineTotal, tripSum
  };
}
