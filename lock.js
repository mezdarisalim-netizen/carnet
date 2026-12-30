"use strict";
(() => {
  const KEY = "carnet-lock";
  const IDLE = 60000;
  const $ = id => document.getElementById(id);
  let mode = "unlock";
  let failures = 0;
  let blockedUntil = 0;
  let hiddenAt = 0;

  const read = () => {
    try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
  };
  const toHex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");

  async function derive(pin, salt) {
    const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 200000 }, material, 256);
    return toHex(bits);
  }

  const TEXTS = {
    unlock: ["Application verrouillée", "Déverrouiller"],
    create: ["Choisissez un code de 4 à 8 chiffres", "Activer"],
    remove: ["Saisissez le code pour le désactiver", "Désactiver"]
  };

  function show(next) {
    mode = next;
    document.querySelectorAll("dialog[open]").forEach(d => d.close());
    $("lockForm").reset();
    $("lockTitle").textContent = TEXTS[mode][0];
    $("lockSubmit").textContent = TEXTS[mode][1];
    $("lockConfirmLabel").hidden = mode !== "create";
    $("lockCancel").hidden = mode === "unlock";
    $("lockError").textContent = "";
    document.body.classList.add("locked");
    $("lock").hidden = false;
    $("pin").focus();
  }

  function hide() {
    $("lock").hidden = true;
    document.body.classList.remove("locked");
    $("lockButton").textContent = read() ? "Retirer le code" : "Activer un code";
  }

  $("lockForm").addEventListener("submit", async event => {
    event.preventDefault();
    const fail = text => { $("lockError").textContent = text; };
    const pin = $("pin").value;
    if (!/^\d{4,8}$/.test(pin)) return fail("Le code doit contenir 4 à 8 chiffres.");
    if (Date.now() < blockedUntil) return fail("Trop d'essais. Patientez 30 secondes.");
    $("lockSubmit").disabled = true;
    try {
      if (mode === "create") {
        if (pin !== $("pinConfirm").value) return fail("Les deux codes sont différents.");
        const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
        localStorage.setItem(KEY, JSON.stringify({ salt, hash: await derive(pin, salt) }));
        return hide();
      }
      const saved = read();
      if (saved && await derive(pin, saved.salt) !== saved.hash) {
        if (++failures >= 5) { failures = 0; blockedUntil = Date.now() + 30000; }
        $("pin").value = "";
        return fail("Code incorrect.");
      }
      failures = 0;
      if (mode === "remove") localStorage.removeItem(KEY);
      hide();
    } catch {
      fail("Verrouillage indisponible sur ce navigateur.");
    } finally {
      $("lockSubmit").disabled = false;
    }
  });

  $("lockCancel").addEventListener("click", hide);
  $("lockButton").addEventListener("click", () => show(read() ? "remove" : "create"));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (read() && hiddenAt && Date.now() - hiddenAt > IDLE) show("unlock");
  });

  if (read()) show("unlock");
  else hide();
})();
