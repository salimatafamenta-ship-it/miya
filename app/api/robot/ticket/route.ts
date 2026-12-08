import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { estRefus, robotDepuisRequete } from "@/lib/robot-miya";
import { ouvrirTicketBlocage } from "@/lib/tickets-robot";

/** Robot du magasin bloqué techniquement : ticket pour l'équipe Miya (jamais pour un autre magasin). */
export async function POST(req: Request) {
  const robot = await robotDepuisRequete(req);
  if (estRefus(robot)) return NextResponse.json({ erreur: robot.erreur }, { status: robot.statut });
  const corps = (await req.json().catch(() => ({}))) as { mission_id?: string; raison?: string; site?: string };
  const db = createAdminClient();
  const { data: m } = await db.from("missions").select("id, titre, dossier_id")
    .eq("id", corps.mission_id ?? "").eq("owner_id", robot.ownerId).maybeSingle();
  if (!m) return NextResponse.json({ erreur: "Mission inconnue." }, { status: 404 });
  const numero = await ouvrirTicketBlocage(db, {
    ownerId: robot.ownerId, missionId: m.id, dossierId: m.dossier_id, titreMission: m.titre,
    site: String(corps.site ?? "").slice(0, 120), raison: String(corps.raison ?? ""),
  });
  return NextResponse.json({ numero });
}
