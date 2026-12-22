"use server";
// « C'est réglé, je l'ai fait moi-même » sur la carte d'une mission arrêtée de la fiche du dossier.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import type { RetourActionProtegee } from "@/components/FormulaireActionProtegee";
import { marquerMissionReglee } from "@/lib/missions-reglees";

/**
 * L'opticien a fait lui-même ce que la mission devait faire : la carte disparaît, rien n'est relancé. Mission de ce
 * dossier et du compte connecté seulement, et seulement arrêtée (échec, besoin de vous, document attendu, pause
 * budget) ; son statut ne change pas.
 */
export async function reglerMission(dossierId: string, missionId: string): Promise<RetourActionProtegee> {
  if (!z.uuid().safeParse(dossierId).success || !z.uuid().safeParse(missionId).success) return { ok: false, message: "Mission invalide." };
  const { supabase, user } = await requireUser();
  const r = await marquerMissionReglee(supabase, user.id, dossierId, missionId);
  if (!r.ok) return r;
  revalidatePath(`/espace/dossiers/${dossierId}`);
  revalidatePath("/espace/missions");
  revalidatePath(`/espace/missions/${missionId}`);
  revalidatePath("/espace/a-traiter");
  return { ok: true, message: `C’est noté : « ${r.titre} » est réglée. Rien n’est relancé.` };
}
