"use strict";
// Tirer la page vers le bas depuis le haut recharge les données (absent de l'application installée sur iPhone).
(() => {
  const TRIGGER = 90;
  const badge = document.getElementById("pull");
  const login = document.getElementById("login"), lock = document.getElementById("lock");
  let start = null, distance = 0, busy = false;

  const blocked = () => busy || !login.hidden || !lock.hidden || !!document.querySelector("dialog[open]");
  const show = (text, offset) => {
    badge.textContent = text;
    badge.style.transform = `translate(-50%, ${offset}px)`;
    badge.hidden = false;
  };
  const reset = () => { start = null; distance = 0; if (!busy) badge.hidden = true; };

  const run = async () => {
    busy = true;
    show("⟳ Actualisation...", 0);
    navigator.serviceWorker?.getRegistration().then(registration => registration?.update()).catch(() => {});
    let done = false;
    try {
      if (window.carnetRefresh) done = await window.carnetRefresh();
      else { location.reload(); return; }
    } catch {}
    show(done ? "✓ Données à jour" : "Actualisation impossible", 0);
    setTimeout(() => { busy = false; badge.hidden = true; }, 1500);
  };

  addEventListener("touchstart", event => {
    start = event.touches.length === 1 && scrollY <= 0 && !blocked()
      ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
    distance = 0;
  }, { passive: true });

  addEventListener("touchmove", event => {
    if (!start) return;
    const dx = event.touches[0].clientX - start.x, dy = event.touches[0].clientY - start.y;
    if (event.touches.length > 1 || scrollY > 0 || dy <= 0 || (!distance && Math.abs(dx) > dy)) { reset(); return; }
    distance = dy;
    if (event.cancelable) event.preventDefault();
    show(dy >= TRIGGER ? "↑ Relâchez pour actualiser" : "↓ Tirez pour actualiser", Math.min(dy, TRIGGER) / 3);
  }, { passive: false });

  addEventListener("touchend", () => {
    const fire = distance >= TRIGGER;
    start = null;
    distance = 0;
    if (fire) run();
    else reset();
  });
  addEventListener("touchcancel", reset);
})();
