import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Après un envoi qui a échoué, l'écran demande si la connexion à Miya est encore valable, pour dire à l'opticien de
 * se reconnecter plutôt que de recliquer en vain. Rend seulement oui ou non, jamais qui est connecté.
 */
export async function GET() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return NextResponse.json({ connecte: !!data.user }, { headers: { "Cache-Control": "no-store" } });
}
