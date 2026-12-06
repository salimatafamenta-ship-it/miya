import { NextResponse } from "next/server";
import { z } from "zod";
import { estRefus, robotDepuisRequete } from "@/lib/robot-miya";
import { entrainementAutorise } from "@/lib/procedures/entrainement";
import { createAdminClient } from "@/lib/supabase/admin";

const demande = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("prendre") }),
  z.strictObject({ action: z.literal("liberer"), mission: z.uuid(), bail: z.uuid() }),
]);

export async function POST(req: Request) {
  const lu = demande.safeParse(await req.json().catch(() => null));
  if (!lu.success) return NextResponse.json({ erreur: "Commande de file invalide." }, { status: 400 });
  const action = lu.data;
  const robot = await robotDepuisRequete(req, action.action === "prendre");
  if (estRefus(robot)) return NextResponse.json({ erreur: robot.erreur }, { status: robot.statut });
  const db = createAdminClient();
  const resultat = action.action === "prendre"
    ? await db.rpc("robot_prendre_mission", { p_owner: robot.ownerId, p_robot: robot.robotId, p_mode: "local" })
    : await db.rpc("robot_liberer_mission", { p_mission: action.mission, p_bail: action.bail, p_robot: robot.robotId });
  if (resultat.error?.code === "PGRST202" || resultat.error?.code === "42883") {
    return NextResponse.json({ disponible: false, resultat: null });
  }
  if (resultat.error) return NextResponse.json({ erreur: "File de missions temporairement indisponible." }, { status: 503 });
  return NextResponse.json({
    disponible: true,
    resultat: resultat.data,
    ...(action.action === "prendre" && resultat.data
      ? { entrainementAutorise: entrainementAutorise(robot.ownerId) }
      : {}),
  });
}
