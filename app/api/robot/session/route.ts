import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { estRefus, robotDepuisRequete } from "@/lib/robot-miya";

/**
 * Ouvre au robot une session aux droits du magasin (RLS) : il ne voit que ses propres données.
 * Le robot la redemande toutes les 50 minutes ; abonnement arrêté ou robot révoqué = plus de session.
 */
export async function POST(req: Request) {
  const robot = await robotDepuisRequete(req);
  if (estRefus(robot)) return NextResponse.json({ erreur: robot.erreur }, { status: robot.statut });
  const db = createAdminClient();
  // Lien de connexion à usage unique, jamais envoyé par email : le robot l'échange aussitôt contre une session
  const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email: robot.email });
  if (error || !data.properties?.hashed_token) return NextResponse.json({ erreur: "Session indisponible, réessayez." }, { status: 500 });
  const { data: m } = await db.from("magasins").select("nom").eq("owner_id", robot.ownerId).maybeSingle();
  return NextResponse.json({
    token_hash: data.properties.hashed_token, owner_id: robot.ownerId, magasin: m?.nom ?? "",
    supabase_url: process.env.NEXT_PUBLIC_SUPABASE_URL, supabase_cle: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
}
