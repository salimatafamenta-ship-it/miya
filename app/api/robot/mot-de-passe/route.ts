import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { dechiffrer } from "@/lib/crypto";
import { estRefus, robotDepuisRequete } from "@/lib/robot-miya";

/** Mot de passe du coffre-fort pour un accès du magasin du robot (jamais celui d'un autre magasin). */
export async function POST(req: Request) {
  const robot = await robotDepuisRequete(req);
  if (estRefus(robot)) return NextResponse.json({ erreur: robot.erreur }, { status: robot.statut });
  const { acces_id } = (await req.json().catch(() => ({}))) as { acces_id?: string };
  const { data: a } = await createAdminClient().from("acces").select("mot_de_passe_chiffre")
    .eq("id", acces_id ?? "").eq("owner_id", robot.ownerId).maybeSingle();
  let mot_de_passe = "";
  try { mot_de_passe = a?.mot_de_passe_chiffre ? dechiffrer(a.mot_de_passe_chiffre) : ""; } catch { /* clé changée : vide */ }
  return NextResponse.json({ mot_de_passe }, { headers: { "cache-control": "no-store" } });
}
