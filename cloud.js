"use strict";
(() => {
  const PAGE = 1000, PERIOD = 5000, URL_LIFE = 3600, CACHE_KEY = "carnet-cloud-cache";
  const client = window.supabase.createClient(window.CARNET_CONFIG.url, window.CARNET_CONFIG.key);
  const byId = id => document.getElementById(id);

  let items = {}, listener = null, onError = null, shown = "", queue = Promise.resolve(), offline = false;
  let urls = {}, signedAt = 0;
  window.blobUrl = id => urls[id] ?? "";

  const check = ({ data, error }) => {
    if (error) throw new Error(error.message);
    return data;
  };

  const HOME_KEY = "carnet-cloud-home", INVITE_KEY = "carnet-invitation";
  let household = null;

  const fragment = new URLSearchParams(location.hash.slice(1)).get("invitation");
  if (fragment) {
    localStorage.setItem(INVITE_KEY, fragment);
    history.replaceState(null, "", location.pathname + location.search);
  }

  const forget = () => [CACHE_KEY, HOME_KEY].forEach(key => localStorage.removeItem(key));

  const readHousehold = async () => {
    if (!navigator.onLine) return JSON.parse(localStorage.getItem(HOME_KEY) ?? "null");
    const home = check(await client.rpc("my_household"))[0] ?? null;
    if (home) localStorage.setItem(HOME_KEY, JSON.stringify(home));
    return home;
  };

  const session = new Promise(resolve => {
    const screen = byId("login"), form = byId("loginForm"), homeForm = byId("homeForm");
    const message = byId("loginError"), homeMessage = byId("homeError");
    let creating = !!localStorage.getItem(INVITE_KEY);

    const showMode = () => {
      byId("loginTitle").textContent = creating ? "Créer un compte" : "Connexion";
      byId("loginSubmit").textContent = creating ? "Créer mon compte" : "Se connecter";
      byId("loginSwitch").textContent = creating ? "J'ai déjà un compte" : "Créer un compte";
      byId("confirmLabel").hidden = !creating;
      byId("password").autocomplete = creating ? "new-password" : "current-password";
      message.textContent = "";
    };

    const enter = async () => {
      household = await readHousehold();
      const code = localStorage.getItem(INVITE_KEY);
      if (!household && code) {
        const { error } = await client.rpc("join_household", { invitation_code: code });
        localStorage.removeItem(INVITE_KEY);
        if (error) homeMessage.textContent = error.message;
        else household = await readHousehold();
      }
      form.hidden = true;
      if (!household) {
        screen.hidden = false;
        homeForm.hidden = false;
        return;
      }
      localStorage.removeItem(INVITE_KEY);
      screen.hidden = true;
      byId("logout").hidden = false;
      byId("invite").hidden = !household.is_owner;
      resolve();
      window.carnetPush?.start(client);
    };

    const fail = target => error => { target.textContent = "Connexion au serveur impossible : " + error.message; };

    byId("loginSwitch").addEventListener("click", () => { creating = !creating; showMode(); });

    form.addEventListener("submit", async event => {
      event.preventDefault();
      const email = byId("email").value.trim(), password = byId("password").value;
      if (creating && (password.length < 8 || password !== byId("confirm").value)) {
        message.textContent = "Saisissez deux fois le même mot de passe, 8 caractères minimum.";
        return;
      }
      byId("loginSubmit").disabled = true;
      message.textContent = "";
      const { data, error } = creating
        ? await client.auth.signUp({ email, password })
        : await client.auth.signInWithPassword({ email, password });
      if (error) message.textContent = creating ? "Inscription refusée : " + error.message : "Connexion refusée. Vérifiez l'adresse et le mot de passe.";
      else if (creating && !data.session) message.textContent = "Compte en attente de confirmation. Dans Supabase, désactivez « Confirm email ».";
      else await enter().catch(fail(message));
      byId("loginSubmit").disabled = false;
    });

    homeForm.addEventListener("submit", async event => {
      event.preventDefault();
      const code = byId("inviteCode").value.trim();
      const { error } = code
        ? await client.rpc("join_household", { invitation_code: code })
        : await client.rpc("create_household", { household_name: byId("homeName").value });
      if (error) homeMessage.textContent = error.message;
      else await enter().catch(fail(homeMessage));
    });

    const signOut = async () => {
      await window.carnetPush?.stop().catch(() => {});
      await client.auth.signOut({ scope: "local" });
      forget();
      location.reload();
    };
    byId("logout").addEventListener("click", signOut);
    byId("homeLogout").addEventListener("click", signOut);

    byId("invite").addEventListener("click", async () => {
      const { data, error } = await client.rpc("create_invitation");
      if (error) { byId("inviteText").textContent = error.message; byId("inviteLink").value = ""; }
      else {
        byId("inviteText").textContent = "Lien valable 7 jours, pour une seule personne.";
        byId("inviteLink").value = location.origin + location.pathname + "#invitation=" + data;
      }
      byId("inviteBox").showModal();
    });
    byId("inviteClose").addEventListener("click", () => byId("inviteBox").close());
    byId("inviteShare").addEventListener("click", async () => {
      const url = byId("inviteLink").value;
      if (!url) return;
      try {
        if (navigator.share) await navigator.share({ title: "Carnet Maison", text: "Rejoins notre foyer sur Carnet Maison", url });
        else {
          await navigator.clipboard.writeText(url);
          byId("inviteText").textContent = "Lien copié.";
        }
      } catch (error) {
        if (error.name !== "AbortError") byId("inviteText").textContent = "Partage impossible : copiez le lien.";
      }
    });

    showMode();
    client.auth.getSession().then(({ data }) => {
      if (data.session) return enter().catch(error => { screen.hidden = false; fail(message)(error); });
      screen.hidden = false;
    });
  });

  const fetchAll = async () => {
    const result = {};
    for (let from = 0; ; from += PAGE) {
      const rows = check(await client.from("items").select("id,data").order("id").range(from, from + PAGE - 1));
      rows.forEach(row => { result[row.id] = row.data; });
      if (rows.length < PAGE) return result;
    }
  };

  const filePath = id => household.household_id + "/" + id;

  const signInvoices = async () => {
    const ids = Object.values(items).map(d => d.invoice?.id).filter(Boolean);
    const renew = Date.now() - signedAt > URL_LIFE * 750;
    if (!ids.length || (!renew && ids.every(id => urls[id]))) return false;
    const signed = check(await client.storage.from("factures").createSignedUrls(ids.map(filePath), URL_LIFE));
    urls = Object.fromEntries(signed.filter(s => s.signedUrl).map(s => [s.path.split("/").pop(), s.signedUrl]));
    signedAt = Date.now();
    return true;
  };

  const emit = () => listener?.({
    docs: Object.entries(items).map(([id, data]) => ({ id, data: () => structuredClone(data) })),
    metadata: { fromCache: false }
  });

  const refresh = () => queue = queue.then(async () => {
    try {
      items = await fetchAll();
      const signed = await signInvoices();
      const next = JSON.stringify(items);
      localStorage.setItem(CACHE_KEY, next);
      if (next !== shown || signed || offline) { shown = next; offline = false; emit(); }
    } catch {
      if (offline) return;
      offline = true;
      const cached = localStorage.getItem(CACHE_KEY);
      if (!shown && cached) { items = JSON.parse(cached); shown = cached; emit(); }
      onError?.();
    }
  });

  const shared = {
    doc: id => ({
      set: async data => {
        check(await client.from("items").upsert({ id, data }));
        await refresh();
      },
      delete: async () => {
        check(await client.from("items").delete().eq("id", id));
        await refresh();
      }
    }),
    onSnapshot: (next, error) => {
      listener = next;
      onError = error;
      const poll = async () => {
        if (!document.hidden) await refresh();
        setTimeout(poll, PERIOD);
      };
      refresh().then(() => setTimeout(poll, PERIOD));
    }
  };

  const empty = { get: async () => ({ docs: [] }), doc: () => ({ delete: async () => {} }) };

  const assets = {
    upload: async file => {
      const id = crypto.randomUUID();
      check(await client.storage.from("factures").upload(filePath(id), file, { contentType: file.type }));
      return { id, contentType: file.type };
    },
    delete: async id => { check(await client.storage.from("factures").remove([filePath(id)])); }
  };

  const capabilities = { db: { collection: name => name === "items" ? shared : empty }, user: { id: async () => "cloud" }, assets };

  window.claude = { use: async name => { await session; return capabilities[name] ?? null; } };
})();
