import { NextResponse } from "next/server";
import { z } from "zod";
import { hacher, nouveauJeton } from "@/lib/robot-miya";
import { createAdminClient } from "@/lib/supabase/admin";

const schema = z.strictObject({ verifier: z.string().regex(/^[0-9a-f]{64}$/) });
const headers = { "Cache-Control": "no-store" };

/** Le canal natif connaît le vérificateur secret, absent de l’URL affichée dans Miya. */
export async function POST(req: Request) {
  const d = schema.safeParse(await req.json().catch(() => null));
  if (!d.success) return NextResponse.json({ erreur: "Demande invalide." }, { status: 400, headers });
  const jeton = nouveauJeton();
  const { data, error } = await createAdminClient().rpc("retirer_jumelage_desktop", {
    p_preuve: hacher(d.data.verifier), p_jeton_hash: hacher(jeton),
  }).maybeSingle();
  if (error) return NextResponse.json({ erreur: "Jumelage indisponible." }, { status: 503, headers });
  if (!data) return new NextResponse(null, { status: 204, headers });
  return NextResponse.json({ ...(data as object), jeton }, { headers });
}
