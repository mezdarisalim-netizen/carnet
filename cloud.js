"use strict";
(() => {
  const PAGE = 1000, PERIOD = 5000, URL_LIFE = 3600, CACHE_KEY = "carnet-cloud-cache", EMAIL_KEY = "carnet-email", OUTBOX_KEY = "carnet-cloud-outbox";
  // A lire avant la création du client, qui efface ces informations de l'adresse.
  const link = new URLSearchParams(location.hash.slice(1));
  const recovering = link.get("type") === "recovery", linkFailed = !!link.get("error_code");
  // Réseau faible : une requête de données sans réponse est abandonnée au bout de 8 secondes (les factures ne sont pas concernées).
  const timedFetch = (url, options = {}) => fetch(url, String(url).includes("/rest/") && AbortSignal.timeout ? { ...options, signal: options.signal ?? AbortSignal.timeout(8000) } : options);
  const client = window.supabase.createClient(window.CARNET_CONFIG.url, window.CARNET_CONFIG.key, { global: { fetch: timedFetch } });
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

  // Saisies en attente d'envoi : une seule par élément, la plus récente.
  const outbox = () => { try { return JSON.parse(localStorage.getItem(OUTBOX_KEY)) ?? []; } catch { return []; } };
  const keepOutbox = list => list.length ? localStorage.setItem(OUTBOX_KEY, JSON.stringify(list)) : localStorage.removeItem(OUTBOX_KEY);
  const overlay = target => {
    for (const op of outbox()) op.data ? (target[op.id] = op.data) : delete target[op.id];
    return target;
  };
  const showSync = refused => {
    const count = outbox().length, node = byId("sync");
    const waiting = count ? `${count} saisie${count > 1 ? "s" : ""} en attente d'envoi` : "";
    node.textContent = [!navigator.onLine ? "📴 Hors connexion" : "", waiting, refused ? `⚠️ ${refused} saisie(s) refusée(s) par le serveur` : ""].filter(Boolean).join(" · ");
    node.hidden = !node.textContent;
  };
  const hasSession = async () => !!(await client.auth.getSession()).data.session;
  // Rien de personnel ne doit rester pour le compte suivant sur le même appareil (le code de verrouillage reste).
  const forgetUser = () => {
    forget();
    const keys = [OUTBOX_KEY, "carnet-prefs", "carnet-prefs-dirty", "carnet-unit", "carnet-hide-income", "carnet-hide-saving", "carnet-hidden", "carnet-payer", "carnet-category"];
    if (localStorage.getItem("carnet-migrated")) keys.push("carnet-v2", "carnet-maison");
    keys.forEach(key => localStorage.removeItem(key));
  };
  const strong = password => password.length >= 12 && /[a-zA-Z]/.test(password) && /\d/.test(password);
  const RULE = "Saisissez deux fois le même mot de passe : 12 caractères minimum, avec lettres et chiffres.";

  const readHousehold = async () => {
    const cached = () => JSON.parse(localStorage.getItem(HOME_KEY) ?? "null");
    if (!navigator.onLine) return cached();
    let home;
    try {
      if (!await hasSession()) throw new Error("Session indisponible");
      home = check(await client.rpc("my_household"))[0] ?? null;
    } catch (error) {
      if (cached()) return cached();
      throw error;
    }
    if (home) localStorage.setItem(HOME_KEY, JSON.stringify(home));
    else forget();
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

    const help = byId("recoveryHelp");
    const tell = text => { help.textContent = text; help.hidden = !text; };
    byId("email").value = localStorage.getItem(EMAIL_KEY) ?? "";

    const askPassword = () => {
      byId("profileBox").close();
      byId("passwordForm").reset();
      byId("passwordError").textContent = "";
      screen.hidden = false;
      form.hidden = true;
      homeForm.hidden = true;
      byId("passwordForm").hidden = false;
    };

    byId("forgotPassword").addEventListener("click", async () => {
      const email = byId("email").value.trim();
      if (!email) { tell("Saisissez votre adresse e-mail ci-dessus, puis touchez à nouveau « Mot de passe oublié ? »."); return; }
      byId("forgotPassword").disabled = true;
      tell("Envoi en cours...");
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
      tell(error
        ? "Envoi impossible : " + error.message
        : "Si un compte existe pour " + email + ", un e-mail vient d'être envoyé. 1) Ouvrez-le (vérifiez les indésirables). 2) Touchez le lien. 3) Choisissez un nouveau mot de passe. 4) Reconnectez-vous ici.");
      byId("forgotPassword").disabled = false;
    });
    byId("forgotEmail").addEventListener("click", () => tell(
      "Pour retrouver votre adresse : 1) cherchez « Supabase » ou « Carnet » dans vos boîtes e-mail ; 2) sur un appareil resté connecté, ouvrez « Profil » ; 3) sinon, demandez au créateur du foyer : il la trouve dans Supabase > Authentication > Users."));

    byId("changePassword").addEventListener("click", askPassword);
    byId("passwordCancel").addEventListener("click", () => {
      if (recovering) signOut().catch(() => {});
      else { byId("passwordForm").hidden = true; screen.hidden = true; }
    });
    byId("passwordForm").addEventListener("submit", async event => {
      event.preventDefault();
      const password = byId("newPassword").value, error = byId("passwordError");
      if (!strong(password) || password !== byId("newConfirm").value) {
        error.textContent = RULE;
        return;
      }
      byId("passwordSubmit").disabled = true;
      const result = await client.auth.updateUser({ password });
      if (result.error) error.textContent = "Changement refusé : " + result.error.message;
      else {
        alert("Mot de passe modifié.");
        location.replace(location.pathname);
        return;
      }
      byId("passwordSubmit").disabled = false;
    });

    const enter = async () => {
      const email = navigator.onLine ? (await client.auth.getSession()).data.session?.user.email : localStorage.getItem(EMAIL_KEY);
      const previous = localStorage.getItem(EMAIL_KEY);
      if (email && previous && previous !== email) forgetUser();
      household = await readHousehold();
      const code = localStorage.getItem(INVITE_KEY);
      if (!household && code && confirm("Rejoindre le foyer de cette invitation ? N'acceptez que si elle vient d'un proche.")) {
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
      byId("people").hidden = false;
      byId("invite").hidden = !household.is_owner;
      if (email) {
        localStorage.setItem(EMAIL_KEY, email);
        byId("profileEmail").textContent = email;
      }
      byId("profileHome").textContent = "Foyer : " + (household.name ?? "");
      byId("changePassword").hidden = false;
      resolve();
      window.carnetPush?.start(client);
    };

    const fail = target => error => { target.textContent = "Connexion au serveur impossible : " + error.message; };

    byId("loginSwitch").addEventListener("click", () => { creating = !creating; showMode(); tell(""); });

    form.addEventListener("submit", async event => {
      event.preventDefault();
      const email = byId("email").value.trim(), password = byId("password").value;
      if (creating && (!strong(password) || password !== byId("confirm").value)) {
        message.textContent = RULE;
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
      if (error && !creating) tell("Adresse ou mot de passe incorrect ? Utilisez les liens ci-dessous.");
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
      if (outbox().length && !confirm("Des saisies n'ont pas encore été envoyées et seront perdues. Se déconnecter quand même ?")) return;
      // Sans service worker actif, l'arrêt des notifications ne doit pas bloquer la déconnexion.
      await Promise.race([window.carnetPush?.stop().catch(() => {}), new Promise(done => setTimeout(done, 3000))]);
      await client.auth.signOut({ scope: "local" });
      forgetUser();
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
    const showPeople = async () => {
      const list = byId("peopleList"), error = byId("peopleError");
      error.textContent = "";
      list.replaceChildren();
      const result = await client.rpc("household_people");
      if (result.error) { error.textContent = "Liste indisponible : " + result.error.message; return; }
      for (const person of result.data) {
        const row = document.createElement("p"), name = document.createElement("span");
        row.className = "between";
        name.textContent = person.email + (person.is_owner ? " (créateur)" : "") + (person.is_me ? " - vous" : "");
        row.append(name);
        if (household.is_owner && !person.is_me) {
          const remove = document.createElement("button");
          remove.type = "button";
          remove.className = "bad";
          remove.textContent = "Retirer";
          remove.addEventListener("click", async () => {
            if (!confirm("Retirer " + person.email + " du foyer ?")) return;
            const { error: refused } = await client.rpc("remove_member", { member: person.user_id });
            await showPeople();
            if (refused) error.textContent = refused.message;
          });
          row.append(remove);
        }
        list.append(row);
      }
    };
    byId("people").addEventListener("click", () => { byId("peopleBox").showModal(); showPeople(); });
    byId("peopleClose").addEventListener("click", () => byId("peopleBox").close());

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
    const offlineEntry = () => enter().catch(error => { screen.hidden = false; fail(message)(error); });
    // Sans réseau, on ouvre le foyer déjà connu sur cet appareil ; les saisies partiront plus tard.
    if (!navigator.onLine && localStorage.getItem(HOME_KEY) && !recovering) offlineEntry();
    else client.auth.getSession().then(({ data, error: sessionError }) => {
      if (recovering && data.session) return askPassword();
      if (linkFailed) {
        history.replaceState(null, "", location.pathname);
        tell("Ce lien n'est plus valable. Demandez-en un nouveau avec « Mot de passe oublié ? ».");
      }
      if (data.session) return offlineEntry();
      if (sessionError?.name === "AuthRetryableFetchError" && localStorage.getItem(HOME_KEY)) return offlineEntry();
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

  const publish = () => {
    const next = JSON.stringify(items);
    localStorage.setItem(CACHE_KEY, next);
    if (next !== shown) { shown = next; emit(); }
  };

  let refusedCount = 0;
  // Envoie la file d'attente dans l'ordre. Renvoie les éléments que le serveur a refusés.
  const flush = async () => {
    const refused = new Map();
    if (!navigator.onLine || !outbox().length || !await hasSession()) return refused;
    for (const op of outbox()) {
      const request = op.data ? client.from("items").upsert({ id: op.id, data: op.data }) : client.from("items").delete().eq("id", op.id);
      const { error, status } = await request;
      // Panne de réseau ou du serveur, session expirée : on garde la saisie pour plus tard.
      if (error && (!status || status >= 500 || [401, 408, 429].includes(status))) break;
      if (error) { refused.set(op.id, error.message); refusedCount++; }
      keepOutbox(outbox().filter(x => x.seq !== op.seq));
    }
    return refused;
  };

  const serial = task => {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  };

  const sync = async () => {
    try {
      await flush();
      if (!await hasSession()) throw new Error("Session indisponible");
      items = overlay(await fetchAll());
      const signed = await signInvoices();
      const next = JSON.stringify(items);
      localStorage.setItem(CACHE_KEY, next);
      if (next !== shown || signed || offline) { shown = next; offline = false; emit(); }
    } catch {
      if (!offline) {
        offline = true;
        const cached = localStorage.getItem(CACHE_KEY);
        if (!shown && cached) { items = overlay(JSON.parse(cached)); shown = JSON.stringify(items); emit(); }
        if (navigator.onLine) onError?.();
      }
    }
    showSync(refusedCount);
  };
  const refresh = () => serial(sync);
  window.carnetPlate = async plate => {
    const { data, error } = await client.functions.invoke("plaque", { body: { plate } });
    if (!error && data?.vehicle) return data.vehicle;
    const detail = await error?.context?.json?.().catch(() => null);
    throw new Error(detail?.error ?? "Recherche indisponible.");
  };
  window.carnetRefresh = () => refresh().then(() => navigator.onLine && !offline);

  // Toute écriture passe par la file : appliquée tout de suite à l'écran, envoyée dès que possible.
  const write = (id, data) => serial(async () => {
    const seq = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    keepOutbox([...outbox().filter(x => x.id !== id), { id, data, seq }]);
    const before = items[id];
    data ? (items[id] = data) : delete items[id];
    const refused = await flush().catch(() => new Map());
    if (refused.has(id)) {
      before ? (items[id] = before) : delete items[id];
      refusedCount--;
      showSync(refusedCount);
      throw new Error(refused.get(id));
    }
    publish();
    showSync(refusedCount);
  });

  const shared = {
    doc: id => ({
      set: data => write(id, data),
      delete: () => write(id, null)
    }),
    onSnapshot: (next, error) => {
      listener = next;
      onError = error;
      const poll = async () => {
        if (!document.hidden) await refresh();
        setTimeout(poll, PERIOD);
      };
      window.addEventListener("online", refresh);
      window.addEventListener("offline", () => showSync(refusedCount));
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

  const userSettings = {
    load: async () => check(await client.from("user_settings").select("data").maybeSingle())?.data ?? null,
    save: async data => { check(await client.from("user_settings").upsert({ data, updated_at: new Date().toISOString() })); }
  };

  const capabilities = { settings: userSettings, db: { collection: name => name === "items" ? shared : empty }, user: { id: async () => "cloud" }, assets };

  window.claude = { use: async name => { await session; return capabilities[name] ?? null; } };
})();
