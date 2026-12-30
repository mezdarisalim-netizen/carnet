"use strict";
(() => {
  const button = document.getElementById("notify");
  const say = text => { document.getElementById("status").textContent = text; };
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let client = null, active = false;

  const menu = document.getElementById("profileBox");
  document.getElementById("profileButton").addEventListener("click", () => menu.showModal());
  menu.addEventListener("click", event => { if (event.target.closest("button")) menu.close(); });

  const subscription = async () => (await navigator.serviceWorker.ready).pushManager.getSubscription();
  const keyBytes = text => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  const show = value => {
    active = value;
    button.textContent = value ? "Désactiver les notifications" : "Activer les notifications";
  };

  const save = async sub => {
    const { endpoint, keys } = sub.toJSON();
    const { error } = await client.from("push_subscriptions").upsert({ endpoint, p256dh: keys.p256dh, auth: keys.auth });
    if (error) throw new Error(error.message);
  };

  const enable = async () => {
    // La demande d'autorisation doit suivre directement le clic (iPhone).
    if (await Notification.requestPermission() !== "granted") {
      say("Notifications refusées : autorisez-les dans les réglages du téléphone.");
      return;
    }
    const registration = await navigator.serviceWorker.ready;
    const sub = await registration.pushManager.getSubscription()
      ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(window.CARNET_CONFIG.vapidPublicKey) });
    await save(sub);
    show(true);
    say("Notifications activées sur ce téléphone.");
  };

  const stop = async () => {
    if (!supported || !client) return;
    const sub = await subscription();
    if (!sub) return;
    await client.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
    await sub.unsubscribe();
    show(false);
  };

  button.addEventListener("click", async () => {
    if (!supported) {
      say(ios ? "Sur iPhone : Partager > Sur l'écran d'accueil, puis ouvrez l'application depuis son icône." : "Ce navigateur ne gère pas les notifications.");
      return;
    }
    button.disabled = true;
    try {
      if (active) { await stop(); say("Notifications désactivées sur ce téléphone."); }
      else await enable();
    } catch (error) {
      say("Notifications impossibles : " + error.message);
    }
    button.disabled = false;
  });

  const start = async supabaseClient => {
    client = supabaseClient;
    button.hidden = false;
    if (!supported || Notification.permission !== "granted") return;
    try {
      const sub = await subscription();
      if (sub) { await save(sub); show(true); }
    } catch {}
  };

  window.carnetPush = { start, stop };
})();
