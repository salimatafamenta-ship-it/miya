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
  // Version envoyée par le robot (absente sur les robots d'avant l'indicateur) : texte court contrôlé
  const corps = (await req.json().catch(() => ({}))) as { version?: unknown; demarre_le?: unknown; construit_le?: unknown; occupe?: unknown; version_desktop?: unknown };
  const court = (v: unknown, re: RegExp) => (typeof v === "string" && re.test(v) ? v : null);
  const version = court(corps.version, /^[\w.-]{1,64}$/);
  const date = (v: unknown) => { const d = court(v, /^[\d:.TZ+-]{10,40}$/); return d && !Number.isNaN(Date.parse(d)) ? d : null; };
  const desktop = court(corps.version_desktop, /^\d{1,8}(?:\.\d{1,8}){1,3}$/);
  const demarrage = date(corps.demarre_le);
  const ligne = { cle: `robot:${robot.robotId}`, mode: "local", owner_id: robot.ownerId, vu_le: new Date().toISOString() };
  const { error } = await db.from("robots_actifs").upsert({ ...ligne, version, demarre_le: demarrage, construit_le: date(corps.construit_le) });
  if (error) await db.from("robots_actifs").upsert(ligne); // base pas encore à jour : signal de vie seul
  // Avant la migration, cette opération facultative laisse le signal de vie historique intact.
  await db.rpc("robot_noter_connexion", {
    p_robot: robot.robotId, p_owner: robot.ownerId, p_demarre: demarrage, p_version_robot: version, p_version_desktop: desktop,
  });
  const { data: m } = await db.from("magasins").select("parametres").eq("owner_id", robot.ownerId).maybeSingle();
  const p = (m?.parametres ?? {}) as Record<string, unknown>;
  const { data: poste } = await db.from("robots_magasin").select("pause_demandee").eq("id", robot.robotId).maybeSingle();
  let reconnexionPoste = false;
  if (corps.occupe !== true) {
    const { data: demande } = await db.from("robots_magasin").update({ reconnexion_demandee: false })
      .eq("id", robot.robotId).eq("reconnexion_demandee", true).is("revoque_le", null).select("id").maybeSingle();
    reconnexionPoste = !!demande;
  }
  const demandeGoogleHistorique = corps.occupe !== true && p.robot_reconnecter_google === robot.robotId;
  if (demandeGoogleHistorique) {
    // La demande est consommée : le robot ouvre la fenêtre Chrome une fois
    const { robot_reconnecter_google: _r, ...reste } = p;
    await db.from("magasins").update({ parametres: reste }).eq("owner_id", robot.ownerId);
  }
  return NextResponse.json({ abonnement_actif: await abonnementActif(robot.ownerId), reconnecter_google: reconnexionPoste || demandeGoogleHistorique, pause_demandee: poste?.pause_demandee === true });
}
