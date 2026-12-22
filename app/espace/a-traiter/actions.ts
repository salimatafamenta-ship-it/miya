"use server";
// Actions de « À traiter » sur plusieurs tâches à la fois. Seules les tâches du magasin connecté sont touchées :
// les identifiants venus du navigateur sont filtrés (format, nombre) et chaque écriture est limitée à owner_id.
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { compteRendu, idsDeSelection } from "@/lib/taches-selection";
import { nettoyerTaches } from "@/lib/taches-ecriture";
import { fermerTachesMissionsReglees } from "@/lib/missions-reglees";

export type IssueSelection = { ok: boolean; nombre: number; message: string };

/** « Marquer comme fait » : les tâches sélectionnées encore à faire passent « fait » (rien n'est effacé). */
export async function terminerTaches(selection: string[]): Promise<IssueSelection> {
  const { supabase, user } = await requireUser();
  const ids = idsDeSelection(selection);
  if (!ids.length) return { ok: false, nombre: 0, message: "Aucune tâche sélectionnée." };
  const { data, error } = await supabase.from("taches").update({ statut: "fait" })
    .eq("owner_id", user.id).eq("statut", "a_faire").in("id", ids).select("id");
  if (error) return { ok: false, nombre: 0, message: "Les tâches n’ont pas pu être modifiées. Réessayez dans un instant." };
  revalidatePath("/espace", "layout");
  return { ok: true, nombre: data?.length ?? 0, message: compteRendu("fait", ids.length, data?.length ?? 0) };
}

/** « Supprimer » : les tâches sélectionnées sont effacées (après la confirmation qui donne leur nombre). */
export async function supprimerTaches(selection: string[]): Promise<IssueSelection> {
  const { supabase, user } = await requireUser();
  const ids = idsDeSelection(selection);
  if (!ids.length) return { ok: false, nombre: 0, message: "Aucune tâche sélectionnée." };
  const { data, error } = await supabase.from("taches").delete().eq("owner_id", user.id).in("id", ids).select("id");
  if (error) return { ok: false, nombre: 0, message: "Les tâches n’ont pas pu être supprimées. Réessayez dans un instant." };
  revalidatePath("/espace", "layout");
  return { ok: true, nombre: data?.length ?? 0, message: compteRendu("supprime", ids.length, data?.length ?? 0) };
}

/**
 * Nettoyage léger à l'ouverture de « À traiter » : les tâches du magasin connecté qui n'ont plus lieu d'être sont
 * fermées (mission relancée, terminée ou arrêtée, essai dépassé, doublon, service rétabli, mission réglée parce que
 * le dossier a avancé sans elle ou que l'opticien l'a réglée), jamais supprimées ; les tâches ajoutées par
 * l'opticien ne sont jamais touchées. Idempotent. Rend le nombre de tâches fermées.
 */
export async function nettoyerTachesDuMagasin(): Promise<number> {
  const { supabase, user } = await requireUser();
  const fermees = await nettoyerTaches(supabase, user.id);
  return fermees + await fermerTachesMissionsReglees(supabase, user.id);
}
