"use server";
// « C'est bon, envoyer » (components/EnvoyerApresPreparation.tsx) : l'opticien accorde l'envoi d'une mission préparée
// sans envoyer. Tout est revérifié côté serveur et limité au magasin du compte connecté (lib/envoi-apres-preparation.ts).
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { accorderEnvoi, type IssueEnvoi } from "@/lib/envoi-apres-preparation";

export async function envoyerApresPreparation(missionId: string): Promise<IssueEnvoi> {
  const { supabase, user } = await requireUser();
  if (typeof missionId !== "string" || !missionId || missionId.length > 64) return { ok: false, message: "Cette mission est introuvable dans votre magasin." };
  const r = await accorderEnvoi(supabase, user.id, user.id, missionId);
  revalidatePath("/espace/missions");
  revalidatePath(`/espace/missions/${missionId}`);
  if (r.ok && r.dossierId) revalidatePath(`/espace/dossiers/${r.dossierId}`);
  return r;
}
