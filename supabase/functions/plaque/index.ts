// Edge Function "plaque" : identification d'un véhicule. La clé du fournisseur reste côté serveur.
// Secret à créer : PLATE_TOKEN (compte apiplaqueimmatriculation.com). Laisser "Verify JWT" activé.
import { createClient } from "npm:@supabase/supabase-js@2";
import { isPlate, normalisePlate, toVehicle } from "./logique.js";

const env = (name: string) => Deno.env.get(name) ?? "";
const publicKey = () => env("SUPABASE_PUBLISHABLE_KEYS")
  ? JSON.parse(env("SUPABASE_PUBLISHABLE_KEYS")).default
  : env("SUPABASE_ANON_KEY");

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply({ error: "Méthode non autorisée." }, 405);

  // Seul un membre d'un foyer peut consommer des recherches.
  const user = createClient(env("SUPABASE_URL"), publicKey(), {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false }
  });
  const { data: homes, error } = await user.rpc("my_household");
  if (error || !homes?.length) return reply({ error: "Accès refusé." }, 401);

  const body = await req.json().catch(() => null);
  const plate = normalisePlate(body?.plate);
  if (!isPlate(plate)) return reply({ error: "Plaque invalide (ex. : AB-123-CD)." }, 400);

  const token = env("PLATE_TOKEN");
  if (!token) return reply({ error: "Recherche non configurée : ajoutez le secret PLATE_TOKEN dans Supabase." }, 503);

  try {
    const url = "https://api.apiplaqueimmatriculation.com/plaque?" + new URLSearchParams({ immatriculation: plate, pays: "FR", token });
    const response = await fetch(url, { method: "POST", headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) return reply({ error: "Service de recherche indisponible ou quota épuisé." }, 502);
    const vehicle = toVehicle(await response.json());
    return vehicle ? reply({ vehicle }) : reply({ error: "Véhicule introuvable." }, 404);
  } catch {
    return reply({ error: "Service de recherche injoignable." }, 502);
  }
});
