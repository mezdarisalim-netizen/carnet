// Edge Function "rappels" : prelevements, depassements de budget, garanties et entretiens.
// Desactiver "Verify JWT" : l'acces est protege par l'en-tete x-cron-secret.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3";
import { budgetReminders, debitReminders, reminders } from "./logique.js";

const env = (name: string) => Deno.env.get(name) ?? "";
const secretKey = () => env("SUPABASE_SECRET_KEYS")
  ? JSON.parse(env("SUPABASE_SECRET_KEYS")).default
  : env("SUPABASE_SERVICE_ROLE_KEY");

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());

// Seuls les services de notification des navigateurs sont appeles.
const trusted = (endpoint: string) => /^(fcm\.googleapis\.com|.+\.push\.apple\.com|.+\.push\.services\.mozilla\.com|.+\.notify\.windows\.com)$/
  .test(new URL(endpoint).hostname);

Deno.serve(async (req: Request) => {
  const secret = env("CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) return new Response("Refusé", { status: 401 });
  const { test } = await req.json().catch(() => ({}));

  webpush.setVapidDetails(env("VAPID_SUBJECT"), env("VAPID_PUBLIC_KEY"), env("VAPID_PRIVATE_KEY"));
  const db = createClient(env("SUPABASE_URL"), secretKey(), { auth: { persistSession: false } });
  const check = ({ data, error }: any) => { if (error) throw new Error(error.message); return data; };
  // L'API renvoie 1000 lignes au maximum par requete.
  const every = async (query: () => any) => {
    const rows: any[] = [];
    for (let from = 0; ; from += 1000) {
      const page = check(await query().range(from, from + 999));
      rows.push(...page);
      if (page.length < 1000) return rows;
    }
  };

  const subscriptions = check(await db.from("push_subscriptions").select("*"));
  const now = today();
  let sent = 0;
  const errors: string[] = [];

  for (const sub of subscriptions) {
    try {
      if (!trusted(sub.endpoint)) continue;
      let list: { keys: string[]; title: string; body: string }[] = [{ keys: ["test"], title: "Carnet Maison", body: "Les notifications fonctionnent." }];
      if (!test) {
        const rows = await every(() => db.from("items").select("id,data").eq("household_id", sub.household_id).order("id"));
        const docs = rows.map((r: any) => ({ ...r.data, id: r.id }));
        const done = new Set<string>((await every(() => db.from("push_sent").select("key").eq("endpoint", sub.endpoint).order("key"))).map((r: any) => r.key));
        // Une donnee abimee ne doit pas bloquer les autres rappels.
        const safe = (build: () => any[]) => { try { return build(); } catch (error: any) { errors.push(error.message); return []; } };
        list = [
          ...docs.filter((d: any) => d.kind === "equipment")
            .flatMap((d: any) => safe(() => reminders(d.id, d, now)))
            .filter((r: any) => !done.has(r.key)).map((r: any) => ({ keys: [r.key], title: r.title, body: r.body })),
          ...safe(() => debitReminders(docs, now, done)),
          ...safe(() => budgetReminders(docs, now, done)),
        ];
      }
      for (const reminder of list) {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify({ title: reminder.title, body: reminder.body, tag: reminder.keys[0] }),
          { TTL: 86400 });
        sent++;
        if (!test) check(await db.from("push_sent").insert(reminder.keys.map((key) => ({ endpoint: sub.endpoint, key }))));
      }
    } catch (error: any) {
      // Abonnement expire : on le supprime.
      if (error.statusCode === 404 || error.statusCode === 410) await db.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
      else errors.push(String(error.statusCode ?? error.message));
    }
  }
  return Response.json({ subscriptions: subscriptions.length, sent, errors });
});
