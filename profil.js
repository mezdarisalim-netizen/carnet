"use strict";
// Menu Profil : réglages et sauvegarde.
// Affichage : thème et taille du texte, propres à chaque utilisateur.
function applyDisplay() {
  const root = document.documentElement;
  if (prefs.theme === "auto") delete root.dataset.theme;
  else root.dataset.theme = prefs.theme;
  root.classList.toggle("large", prefs.largeText);
  $("theme").value = prefs.theme;
  $("largeText").checked = prefs.largeText;
}
$("theme").addEventListener("change", () => { savePrefs({ theme: $("theme").value }); applyDisplay(); });
$("largeText").addEventListener("change", () => { savePrefs({ largeText: $("largeText").checked }); applyDisplay(); });
$("profileButton").addEventListener("click", () => { $("switchDay").value = switchDay() || ""; });
$("saveSwitchDay").addEventListener("click", async () => {
  const value = $("switchDay").value.trim(), day = value === "" ? 0 : Number(value);
  if (!store || !Number.isInteger(day) || day < 0 || day > 31) { say("Jour invalide : saisissez un nombre de 1 à 31."); return; }
  try {
    offset = 0;
    await store.put({ kind: "meta", id: "meta-settings", switchDay: day });
    say(day ? `Mois suivant affiché à partir du ${day} de chaque mois.` : "Passage anticipé au mois suivant désactivé.");
  } catch { say("Enregistrement refusé ou impossible."); }
});

// Sauvegarde : toutes les données dans un fichier. La restauration ne fait qu'ajouter ce qui manque.
$("backup").addEventListener("click", async () => {
  const name = `carnet-sauvegarde-${todayIso()}.json`;
  const content = JSON.stringify({ app: "carnet-maison", date: todayIso(), docs: [...docs.values()] });
  const file = new File([content], name, { type: "application/json" });
  try {
    // Sur téléphone, le menu de partage permet « Enregistrer dans Fichiers ».
    if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else {
      const link = el("a");
      link.href = URL.createObjectURL(file);
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    }
    say("Sauvegarde créée. Gardez ce fichier en lieu sûr.");
  } catch (error) {
    if (error.name !== "AbortError") say("Sauvegarde impossible sur ce navigateur.");
  }
});
$("restore").addEventListener("click", () => { $("restoreFile").value = ""; $("restoreFile").click(); });
$("restoreFile").addEventListener("change", async () => {
  const file = $("restoreFile").files[0];
  if (!file || !store) return;
  let saved;
  try { saved = JSON.parse(await file.text()); } catch {}
  if (saved?.app !== "carnet-maison" || !Array.isArray(saved.docs)) { say("Ce fichier n'est pas une sauvegarde du Carnet."); return; }
  const order = ["category", "trip", "income", "fixed", "expense", "equipment", "meta"];
  const missing = saved.docs.filter(d => isDoc(d) && !docs.has(d.id)).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  if (!missing.length) { say("Rien à restaurer : tout est déjà présent."); return; }
  const LABELS = { category: "catégorie(s)", trip: "séjour(s)", income: "ressource(s)", fixed: "prélèvement(s)", expense: "dépense(s)", equipment: "équipement(s)", meta: "réglage(s)" };
  const summary = order.map(kind => [missing.filter(d => d.kind === kind).length, LABELS[kind]]).filter(([n]) => n).map(([n, label]) => `${n} ${label}`).join(", ");
  if (!confirm(`Sauvegarde du ${isDate(saved.date) ? frDate(saved.date) : "?"} : remettre ${summary} absent(s) aujourd'hui ? Ce que vous avez supprimé depuis reviendra. Rien n'est écrasé.`)) return;
  let done = 0;
  try {
    for (const d of missing) {
      // La photo de facture d'un équipement supprimé n'existe plus.
      await store.put(clean({ ...d, invoice: undefined }));
      done++;
      say(`Restauration : ${done}/${missing.length}`);
    }
    say(`${done} élément(s) restauré(s).`);
  } catch { say(`Restauration interrompue après ${done} élément(s). Relancez-la.`); }
});
