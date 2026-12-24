// « Supprimer cette tâche » (la corbeille d'une tâche, supprimerTache dans app/espace/actions.ts) : la ligne est effacée,
// sauf pour une tâche du suivi des factures que Miya doit envoyer elle-même (« Vérifier sur X que la facture n° … est
// bien déposée », « Ajouter l'accès X dans Sites & accès » : lien.envoi_miya, lib/envoi-par-miya-serveur.ts). Celle-là
// passe « fait », fermée par l'opticien (sans la marque d'une fermeture automatique) : effacée, le passage horaire
// suivant la recréerait faute de trace ; fermée par lui, elle ne revient pas tant que rien n'a changé (même mission à
// la même exécution, mêmes factures). Toujours limité au magasin connecté. Testé dans tests/envoi-miya-fin.test.ts.
import type { SupabaseClient } from "@supabase/supabase-js";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** Les tâches du suivi « À envoyer par Miya » que le passage horaire recrée si elles disparaissent. */
export const TACHES_SUIVI_ENVOI = ["verification", "acces"];

/** Cette tâche se garde-t-elle « fait » au lieu d'être effacée ? */
export const gardeeALaSuppression = (lien: unknown): boolean => {
  const genre = objet(lien).envoi_miya;
  return typeof genre === "string" && TACHES_SUIVI_ENVOI.includes(genre);
};

/** Le lien d'une tâche fermée par l'opticien : tout est gardé, sauf la marque d'une fermeture automatique. */
export function lienFermeParVous(lien: unknown): Record<string, unknown> {
  const reste = { ...objet(lien) };
  for (const cle of ["ferme_auto", "raison", "ferme_le"]) delete reste[cle];
  return reste;
}

/**
 * Supprime une tâche du magasin, ou la ferme (« fait ») si c'est une tâche du suivi « À envoyer par Miya ». Rend
 * « effacee », « faite », ou null (tâche introuvable dans ce magasin, lecture impossible : rien n'est touché).
 */
export async function supprimerTacheDuMagasin(db: SupabaseClient, ownerId: string, id: string): Promise<"effacee" | "faite" | null> {
  const { data: t, error } = await db.from("taches").select("id, owner_id, lien").eq("id", id).eq("owner_id", ownerId).maybeSingle();
  if (error || !t || (t.owner_id && t.owner_id !== ownerId)) return null;
  if (gardeeALaSuppression(t.lien)) {
    const { data } = await db.from("taches").update({ statut: "fait", lien: lienFermeParVous(t.lien) }).eq("id", id).eq("owner_id", ownerId).select("id");
    return data?.length ? "faite" : null;
  }
  await db.from("taches").delete().eq("id", id).eq("owner_id", ownerId);
  return "effacee";
}
