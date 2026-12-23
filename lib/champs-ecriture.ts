// Écrire dans `dossiers.champs` ce qui se calcule à partir des champs du dossier (lecture d'un document par un
// assistant, lib/agents/run.ts ; message de l'opticien, lib/agents/commentaire.ts), comme noter_dossier
// (lib/robot-champs.ts) et « Enregistrer » dans la fiche (app/espace/actions.ts, enregistrerChampsDossier) : le dossier
// est relu juste avant d'écrire, et l'écriture ne passe que s'il n'a pas bougé depuis (même `updated_at`). Sinon il est
// relu et le calcul refait, 3 essais au plus. Une saisie de l'opticien, une marque ou l'historique écrits entre-temps
// ne sont jamais perdus. Testé dans tests/champs-ecriture.test.ts avec un faux client.
import type { SupabaseClient } from "@supabase/supabase-js";

export type CalculChamps<T> = {
  /** Les colonnes du dossier à écrire (champs, étape…), ou null s'il n'y a rien à écrire. `updated_at` est ajouté. */
  maj: Record<string, unknown> | null;
  /** Ce que l'appelant garde du calcul (notes pour la conversation…). */
  resultat: T;
};
export type IssueEcriture<T> =
  | { ok: true; ecrit: boolean; resultat: T }
  /** absent : dossier introuvable dans ce magasin ; erreur : l'écriture a échoué ; occupe : le dossier changeait à chaque essai. */
  | { ok: false; raison: "absent" | "erreur" | "occupe"; resultat: T | null };

export const ESSAIS_ECRITURE = 3;

/** Dans la conversation, quand un assistant n'a pas pu écrire dans la fiche (lib/agents/run.ts). */
export const CHAMPS_NON_NOTES_ASSISTANT =
  "Je n'ai pas pu mettre à jour la fiche du dossier : elle changeait au même moment. Vérifiez les informations dans la fiche.";
/** Dans la conversation, quand le message de l'opticien n'a pas pu être noté (lib/agents/commentaire.ts). */
export const CHAMPS_NON_NOTES_MESSAGE =
  "Je n'ai pas pu noter votre message dans la fiche : le dossier changeait au même moment. Réécrivez-le dans un instant, ou saisissez la valeur dans la fiche.";

/**
 * Lit `champs` et `updated_at` du dossier (même magasin), calcule la mise à jour à partir de ces champs, puis l'écrit
 * seulement si `updated_at` n'a pas changé ; sinon relit et recalcule (3 essais au plus).
 */
export async function ecrireSurChampsRelus<T>(db: SupabaseClient, ownerId: string, dossierId: string,
  calculer: (champs: unknown) => CalculChamps<T>): Promise<IssueEcriture<T>> {
  let dernier: T | null = null;
  for (let essai = 0; essai < ESSAIS_ECRITURE; essai++) {
    const { data: d, error: lecture } = await db.from("dossiers").select("champs, updated_at").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle();
    if (lecture) return { ok: false, raison: "erreur", resultat: dernier };
    if (!d) return { ok: false, raison: "absent", resultat: dernier };
    const c = calculer(d.champs);
    dernier = c.resultat;
    if (!c.maj) return { ok: true, ecrit: false, resultat: c.resultat };
    const { data: maj, error } = await db.from("dossiers").update({ ...c.maj, updated_at: new Date().toISOString() })
      .eq("id", dossierId).eq("owner_id", ownerId).eq("updated_at", d.updated_at).select("id");
    if (error) return { ok: false, raison: "erreur", resultat: c.resultat };
    // Le dossier a changé entre la lecture et l'écriture (l'opticien, le robot ou un autre assistant) : relu, recalculé
    if (!maj?.length) continue;
    return { ok: true, ecrit: true, resultat: c.resultat };
  }
  return { ok: false, raison: "occupe", resultat: dernier };
}
