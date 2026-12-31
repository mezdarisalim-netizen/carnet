"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

const load = () => import("../supabase/functions/plaque/logique.js");

test("formats de plaque", async () => {
  const { normalisePlate, isPlate } = await load();
  assert.equal(normalisePlate("ab-123 cd"), "AB123CD");
  for (const plate of ["AB123CD", "1234AB49", "12ABC2A"]) assert.ok(isPlate(plate), plate);
  for (const plate of ["", "AB12CD", "ABCDEFG", "AB123CD&x=1"]) assert.ok(!isPlate(plate), plate);
});

test("dates du fournisseur", async () => {
  const { isoDate } = await load();
  assert.equal(isoDate("2015-03-07"), "2015-03-07");
  assert.equal(isoDate("07-03-2015"), "2015-03-07");
  assert.equal(isoDate("07032015"), "2015-03-07");
  assert.equal(isoDate("31-02-2015"), undefined);
  assert.equal(isoDate(""), undefined);
});

test("réponse convertie en fiche, erreur ignorée", async () => {
  const { toVehicle } = await load();
  assert.deepEqual(toVehicle({ data: { erreur: "", marque: "FIAT", modele: "500", date1erCir_fr: "07-03-2015", energie: 1, energieNGC: "ESSENCE", puisFiscReel: "69" } }),
    { name: "FIAT 500", firstReg: "2015-03-07", engine: "ESSENCE · 69 ch", vin: undefined });
  assert.equal(toVehicle({ data: { erreur: "Plaque inconnue" } }), null);
  assert.equal(toVehicle({}), null);
});
