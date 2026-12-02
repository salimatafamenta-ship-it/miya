import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hacher, nouveauJeton } from "@/lib/robot-miya";

/** Le robot échange le code affiché dans Miya contre son jeton (le code ne sert qu'une fois). */
export async function POST(req: Request) {
  const { code, nom } = (await req.json().catch(() => ({}))) as { code?: string; nom?: string };
  const propre = String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (propre.length !== 8) return NextResponse.json({ erreur: "Code invalide : 8 caractères." }, { status: 400 });
  const db = createAdminClient();
  const { data: c } = await db.from("codes_jumelage").delete().eq("code_hash", hacher(propre)).select("owner_id, expire_le").maybeSingle();
  if (!c || c.expire_le < new Date().toISOString()) {
    return NextResponse.json({ erreur: "Code inconnu ou expiré : générez-en un nouveau dans Miya (Réglages › Robot du magasin)." }, { status: 400 });
  }
  const jeton = nouveauJeton();
  const { data: r, error } = await db.from("robots_magasin")
    .insert({ owner_id: c.owner_id, nom: String(nom ?? "").slice(0, 60) || "PC du magasin", jeton_hash: hacher(jeton) })
    .select("id").single();
  if (error || !r) return NextResponse.json({ erreur: "Jumelage impossible, réessayez." }, { status: 500 });
  const { data: m } = await db.from("magasins").select("nom").eq("owner_id", c.owner_id).maybeSingle();
  // Le magasin passe en mode « PC du magasin » : ses missions iront à ce robot
  await db.from("magasins").update({ robot: "local" }).eq("owner_id", c.owner_id);
  return NextResponse.json({ jeton, robot_id: r.id, magasin: m?.nom ?? "" });
}
