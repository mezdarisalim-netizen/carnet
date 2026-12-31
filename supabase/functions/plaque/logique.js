// Lecture de la plaque et de la réponse du fournisseur (sans dépendance, testable avec node).
export const normalisePlate = value => String(value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export const isPlate = plate => /^[A-Z]{2}\d{3}[A-Z]{2}$/.test(plate) || /^\d{1,4}[A-Z]{1,3}(\d{2}|2[AB]|97\d)$/.test(plate);

const text = (data, keys, max) => {
  for (const key of keys) {
    const value = data?.[key];
    if ((typeof value === "string" && value.trim()) || (typeof value === "number" && value > 0)) return String(value).trim().slice(0, max);
  }
  return undefined;
};

export const isoDate = value => {
  const s = String(value ?? "").trim();
  const iso = /^((?:19|20)\d{2})-?(\d{2})-?(\d{2})/.exec(s), fr = /^(\d{2})[-/]?(\d{2})[-/]?(\d{4})$/.exec(s);
  const parts = iso ? [iso[1], iso[2], iso[3]] : fr ? [fr[3], fr[2], fr[1]] : null;
  if (!parts) return undefined;
  const result = parts.join("-"), date = new Date(result + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(result) && parts[0] >= "1900" ? result : undefined;
};

export function toVehicle(payload) {
  const data = payload?.data ?? payload;
  if (!data || data.erreur) return null;
  const make = text(data, ["marque"], 40), model = text(data, ["modele", "model"], 40);
  if (!make && !model) return null;
  const power = text(data, ["puisFiscReel", "puissance_ch"], 12);
  const fiscal = text(data, ["puisFisc", "puissance_fiscale"], 8);
  const engine = [
    text(data, ["energieNGC", "energie_libelle", "energie"], 30)?.replace(/^\d+$/, ""),
    power && (/^\d+$/.test(power) ? power + " ch" : power),
    fiscal && (/^\d+$/.test(fiscal) ? fiscal + " CV fiscaux" : fiscal),
    text(data, ["code_moteur", "codeMoteur", "code_moteur_1"], 20)
  ].filter(Boolean).join(" · ").slice(0, 80);
  return {
    name: [make, model].filter(Boolean).join(" ").slice(0, 80),
    firstReg: isoDate(text(data, ["date1erCir_us", "date1erCir_fr", "datePremiereMiseCirculation", "date_mise_en_circulation"], 20)),
    engine: engine || undefined,
    vin: text(data, ["vin"], 20)
  };
}
