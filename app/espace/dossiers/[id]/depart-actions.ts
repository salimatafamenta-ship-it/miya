"use server";
// Pendant le « Délai avant que Miya commence » : annuler la mission (rien n'a été fait) ou la faire partir tout de
// suite. Toujours sur une mission du magasin connecté, et seulement tant que le robot ne l'a pas prise : une mission
// déjà commencée n'est jamais annulée à la place de l'opticien (il l'arrête depuis la vue en direct).

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { fermerTachesDeMission } from "@/lib/taches-ecriture";
import { MISSIONS_NON_COMMENCEES, pasAvantPendantModification } from "@/lib/changer-tache";

export type EtatDepart = { ok: boolean; message: string };
const DEJA_PARTIE = "Miya a déjà commencé : arrêtez-la depuis la vue en direct si elle ne doit pas continuer.";

/** « Annuler » : la mission passe « annulée » avant que Miya commence ; ses tâches sont fermées. */
export async function annulerAvantDepart(missionId: string): Promise<EtatDepart> {
  const { supabase, user } = await requireUser();
  const { data: m } = await supabase.from("missions").select("id, titre, dossier_id").eq("id", missionId).eq("owner_id", user.id).maybeSingle();
  if (!m) return { ok: false, message: "Mission introuvable." };
  const { data: fait } = await supabase.from("missions")
    .update({ statut: "annulee", resultat: { raison: "Annulée par l’opticien avant que Miya commence : rien n’a été fait." }, updated_at: new Date().toISOString() })
    .eq("id", missionId).eq("owner_id", user.id).in("statut", [...MISSIONS_NON_COMMENCEES]).select("id").maybeSingle();
  if (!fait) return { ok: false, message: DEJA_PARTIE };
  await fermerTachesDeMission(supabase, user.id, missionId, "Mission annulée avant que Miya commence.");
  if (m.dossier_id) {
    await supabase.from("observations").insert({ dossier_id: m.dossier_id, auteur: "opticien", texte: `Mission « ${m.titre} » annulée avant que Miya commence : rien n’a été fait.` });
    revalidatePath(`/espace/dossiers/${m.dossier_id}`);
  }
  revalidatePath("/espace/missions");
  return { ok: true, message: "Mission annulée : rien n’a été fait." };
}

/** « Partir maintenant » : le délai est retiré (donnees.pas_avant), le robot peut la prendre tout de suite. */
export async function partirMaintenant(missionId: string): Promise<EtatDepart> {
  const { supabase, user } = await requireUser();
  const { data: m } = await supabase.from("missions").select("id, donnees, dossier_id").eq("id", missionId).eq("owner_id", user.id).eq("statut", "en_attente").maybeSingle();
  if (!m) return { ok: false, message: DEJA_PARTIE };
  const donnees = { ...((m.donnees as Record<string, unknown> | null) ?? {}) };
  delete donnees.pas_avant;
  const { data: fait } = await supabase.from("missions").update({ donnees, updated_at: new Date().toISOString() })
    .eq("id", missionId).eq("owner_id", user.id).eq("statut", "en_attente").select("id").maybeSingle();
  if (!fait) return { ok: false, message: DEJA_PARTIE };
  if (m.dossier_id) revalidatePath(`/espace/dossiers/${m.dossier_id}`);
  return { ok: true, message: "C’est parti : Miya commence dès que le robot est libre." };
}

/**
 * « Changer de tâche » ou « Modifier » pendant le délai : avant d'ouvrir la vente, la mission (encore en attente, avec
 * un délai) est retenue 30 minutes de plus, pour que Miya ne commence pas l'ancienne tâche pendant la saisie. La page
 * de la vente le dit, avec « Reprendre l'envoi ». Rien n'est fait si le robot l'a déjà prise.
 */
export async function retenirPendantModification(missionId: string): Promise<EtatDepart> {
  const { supabase, user } = await requireUser();
  const { data: m } = await supabase.from("missions").select("id, donnees, dossier_id").eq("id", missionId).eq("owner_id", user.id).eq("statut", "en_attente").maybeSingle();
  const donnees = (m?.donnees as Record<string, unknown> | null) ?? {};
  if (!m || !donnees.pas_avant) return { ok: false, message: DEJA_PARTIE };
  const { data: fait } = await supabase.from("missions")
    .update({ donnees: { ...donnees, pas_avant: pasAvantPendantModification(donnees.pas_avant, new Date()) }, updated_at: new Date().toISOString() })
    .eq("id", missionId).eq("owner_id", user.id).eq("statut", "en_attente").select("id").maybeSingle();
  if (!fait) return { ok: false, message: DEJA_PARTIE };
  if (m.dossier_id) revalidatePath(`/espace/dossiers/${m.dossier_id}`);
  return { ok: true, message: "Miya attend pendant votre modification." };
}
