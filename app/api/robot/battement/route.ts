import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { abonnementActif, estRefus, robotDepuisRequete } from "@/lib/robot-miya";

/**
 * Signal de vie du robot (toutes les quelques secondes) : la plateforme sait qu'il tourne.
 * Répond aussi aux demandes de l'opticien pour ce PC (ex. reconnecter le compte Google).
 */
export async function POST(req: Request) {
  const robot = await robotDepuisRequete(req, false);
  if (estRefus(robot)) return NextResponse.json({ erreur: robot.erreur }, { status: robot.statut });
  const db = createAdminClient();
  await db.from("robots_actifs").upsert({
    cle: `robot:${robot.robotId}`, mode: "local", owner_id: robot.ownerId, vu_le: new Date().toISOString(),
  });
  const { data: m } = await db.from("magasins").select("parametres").eq("owner_id", robot.ownerId).maybeSingle();
  const p = (m?.parametres ?? {}) as Record<string, unknown>;
  const demandeGoogle = p.robot_reconnecter_google === robot.robotId;
  if (demandeGoogle) {
    // La demande est consommée : le robot ouvre la fenêtre Chrome une fois
    const { robot_reconnecter_google: _r, ...reste } = p;
    await db.from("magasins").update({ parametres: reste }).eq("owner_id", robot.ownerId);
  }
  return NextResponse.json({ abonnement_actif: await abonnementActif(robot.ownerId), reconnecter_google: demandeGoogle });
}
