"use strict";
// Lancer depuis le dossier du projet : node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const c = require("../calcul.js");

test("addMonths borne le jour à la fin du mois", () => {
  assert.equal(c.addMonths("2027-01-31", 1), "2027-02-28");
  assert.equal(c.addMonths("2028-01-31", 1), "2028-02-29");
  assert.equal(c.addMonths("2026-12-15", 1), "2027-01-15");
  assert.equal(c.addMonths("2027-03-31", -1), "2027-02-28");
});

test("mois : décalage et écart à travers les années", () => {
  assert.equal(c.shiftMonth("2026-12", 1), "2027-01");
  assert.equal(c.shiftMonth("2027-01", -13), "2025-12");
  assert.equal(c.monthsBetween("2026-11", "2027-02"), 3);
});

test("mois budgétaire avec jour de bascule", () => {
  assert.equal(c.budgetMonth("2026-12-25", 26), "2026-12");
  assert.equal(c.budgetMonth("2026-12-26", 26), "2027-01");
  assert.equal(c.budgetMonth("2026-12-31", 0), "2026-12");
  // Bascule au 31 : en février elle a lieu le dernier jour.
  assert.equal(c.budgetMonth("2027-02-28", 31), "2027-03");
  assert.equal(c.budgetMonth("2027-02-27", 31), "2027-02");
});

test("fin de la période budgétaire", () => {
  assert.equal(c.periodEnd("2027-02", 0), "2027-02-28");
  assert.equal(c.periodEnd("2027-01", 26), "2027-01-25");
  assert.equal(c.periodEnd("2027-01", 1), "2026-12-31");
});

test("la fin d'une période est la veille du changement de mois", () => {
  for (const day of [0, 1, 15, 26, 29, 30, 31]) {
    for (let n = 0; n < 24; n++) {
      const month = c.shiftMonth("2027-01", n), end = c.periodEnd(month, day);
      const next = new Date(Date.parse(end + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
      assert.equal(c.budgetMonth(end, day), month, `fin ${month}, bascule ${day}`);
      assert.equal(c.budgetMonth(next, day), c.shiftMonth(month, 1), `lendemain ${month}, bascule ${day}`);
    }
  }
});

test("semaine : du lundi au dimanche", () => {
  assert.equal(c.mondayOf("2026-12-28"), "2026-12-28");
  assert.equal(c.mondayOf("2027-01-03"), "2026-12-28");
  assert.equal(c.sundayOf("2026-12-28"), "2027-01-03");
});

test("semaine à cheval : première semaine du nouveau mois", () => {
  assert.equal(c.sundayOf("2026-12-28").slice(0, 7), "2027-01");
  assert.equal(c.weekNumber("2026-12-28"), 1);
  assert.equal(c.weekNumber("2027-01-25"), 5);
});

test("la semaine choisie prime sur la date", () => {
  assert.equal(c.weekOf({ date: "2026-12-26", week: "2026-12-28" }), "2026-12-28");
  assert.equal(c.weekOf({ date: "2026-12-26" }), "2026-12-21");
  assert.equal(c.monthOf({ date: "2026-12-26", month: "2027-01" }), "2027-01");
});

const plan = { id: "p", categoryId: "c", amount: 10000, start: "2026-11", day: 5, count: 4 };

test("échéances : dernier mois, avec ou sans arrêt anticipé", () => {
  assert.equal(c.lastMonth(plan), "2027-02");
  assert.equal(c.lastMonth({ ...plan, end: "2026-12" }), "2026-12");
  assert.equal(c.lastMonth({ start: "2026-11" }), null);
});

test("un prélèvement n'est payé qu'à sa date", () => {
  assert.equal(c.paidCount(plan, "2026-11-04"), 0);
  assert.equal(c.paidCount(plan, "2026-11-05"), 1);
  assert.equal(c.paidCount(plan, "2027-01-04"), 2);
  assert.equal(c.paidCount(plan, "2030-01-01"), 4);
});

test("prélèvements d'un mois : présents entre le début et la fin seulement", () => {
  assert.equal(c.debitsOf([plan], "2026-10").length, 0);
  assert.equal(c.debitsOf([plan], "2027-03").length, 0);
  const [debit] = c.debitsOf([plan], "2027-01");
  assert.equal(debit.date, "2027-01-05");
  assert.equal(debit.note, "3/4");
  assert.equal(c.debitsOf([{ ...plan, count: undefined, day: 31 }], "2027-02")[0].date, "2027-02-28");
});

test("budgets : conversion semaine et mois, somme des sous-catégories", () => {
  assert.equal(c.budgetOf({ budgetWeek: 30000, budgetMonth: 0 }, "month"), 130000);
  assert.equal(c.budgetOf({ period: "week", budget: 30000 }, "month"), 130000);
  assert.equal(c.budgetOf({ budgetMonth: 130000 }, "week"), 30000);
  const child = { budgetMonth: 5000, budgetWeek: 1000 };
  assert.equal(c.groupBudget({ period: "month", budget: 0 }, [child, child], "month"), 10000);
});

test("vacances : les postes par jour suivent la durée", () => {
  assert.equal(c.tripDays("2027-07-01", "2027-07-14"), 14);
  assert.equal(c.tripSum([{ amount: 5000, daily: true }, { amount: 20000, daily: false }], 14), 90000);
});

test("les rappels du serveur donnent les mêmes dates de prélèvement", async () => {
  const { debitReminders } = await import("../supabase/functions/rappels/logique.js");
  const docs = [{ ...plan, kind: "fixed", day: 31, start: "2026-12" }];
  for (const month of ["2026-12", "2027-01", "2027-02", "2027-03"]) {
    const [{ date }] = c.debitsOf(docs, month);
    assert.equal(debitReminders(docs, date, new Set()).length, 1, date);
  }
});

test("durée en années, mois et jours", () => {
  assert.equal(c.durationText("2026-12-31", "2027-12-28"), "11 mois et 28 jours");
  assert.equal(c.durationText("2026-12-31", "2029-03-01"), "2 ans, 2 mois et 1 jour");
  assert.equal(c.durationText("2026-01-31", "2026-02-28"), "1 mois");
  assert.equal(c.durationText("2026-12-31", "2027-01-01"), "1 jour");
  assert.equal(c.durationText("2026-12-31", "2027-12-31"), "1 an");
});
