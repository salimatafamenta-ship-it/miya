import { NextResponse } from "next/server";
import { z } from "zod";
import { estRefus, robotDepuisRequete } from "@/lib/robot-miya";
import { createAdminClient } from "@/lib/supabase/admin";

const headers = { "Cache-Control": "no-store" };
const schema = z.strictObject({ nom: z.string().trim().min(1).max(60).nullable().optional(), revoquer: z.boolean().optional() });

export async function POST(req: Request) {
  const d = schema.safeParse(await req.json().catch(() => null));
  if (!d.success) return NextResponse.json({ erreur: "Demande invalide." }, { status: 400, headers });
  const robot = await robotDepuisRequete(req, false);
  if (estRefus(robot)) return NextResponse.json({ erreur: robot.erreur }, { status: robot.statut, headers });
  const db = createAdminClient();
  const { nom, revoquer } = d.data;
  if (revoquer || nom) {
    const { error } = await db.from("robots_magasin")
      .update(revoquer ? { revoque_le: new Date().toISOString() } : { nom })
      .eq("id", robot.robotId).eq("owner_id", robot.ownerId).is("revoque_le", null);
    if (error) return NextResponse.json({ erreur: "Modification du poste impossible." }, { status: 503, headers });
  }
  if (revoquer) return new NextResponse(null, { status: 204, headers });
  const [{ data: poste }, { data: magasin }] = await Promise.all([
    db.from("robots_magasin").select("nom").eq("id", robot.robotId).eq("owner_id", robot.ownerId).is("revoque_le", null).maybeSingle(),
    db.from("magasins").select("nom").eq("owner_id", robot.ownerId).maybeSingle(),
  ]);
  if (!poste) return NextResponse.json({ erreur: "Poste indisponible." }, { status: 503, headers });
  return NextResponse.json({ robot_id: robot.robotId, nom: poste.nom, magasin: magasin?.nom ?? "" }, { headers });
}
