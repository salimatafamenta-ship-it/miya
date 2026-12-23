"use server";
import { requireUser } from "@/lib/supabase/server";
import { partiesDeLEcran } from "@/lib/guide";
import type { EcranGuide } from "@/lib/guide/types";

/** Le guide de l'écran affiché. Un opticien ne reçoit jamais une partie de l'espace créateur. Lecture seule. */
export async function guideDeLEcran(chemin: string): Promise<EcranGuide[]> {
  const { user } = await requireUser();
  return partiesDeLEcran(String(chemin).slice(0, 300), user.app_metadata?.role === "admin" ? ["createur", "opticien"] : ["opticien"]);
}
