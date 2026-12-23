// Les sites d'une mission qui repart, relus au moment où elle repart : ceux qu'elle avait, plus ceux que sa tâche
// donne aujourd'hui au magasin (site complémentaire ajouté depuis), plus la messagerie d'une facturation
// (autresALaReprise, lib/savoirs.ts). Rien n'est retiré, sauf le portail d'une mutuelle qui n'accepte pas les robots
// quand l'opticien y facture lui-même (autresSansPortail). Utilisé par chaque chemin de reprise, comme relancerMission :
// départ d'une mission prévue (demarrerPrevue), relance d'une étape du parcours (processus-actions), « C'est bon,
// envoyer » après une préparation (lib/envoi-apres-preparation.ts).
// Le robot lit missions.autres_acces_ids à chaque démarrage : la colonne suffit, sans redéploiement.
// Testé dans tests/sites-reprise.test.ts.
import type { SupabaseClient } from "@supabase/supabase-js";

/** Ce qu'il faut de la mission pour relire ses sites. */
export type MissionSites = {
  type?: unknown; titre?: unknown; donnees?: unknown; dossier_id?: unknown; acces_id?: unknown; autres_acces_ids?: unknown;
};
type Calcul = (db: SupabaseClient, ownerId: string, m: {
  type: string; titre: string; donnees?: unknown; dossier_id?: string | null; acces_id?: string | null; autres_acces_ids?: readonly string[] | null;
}) => Promise<string[]>;

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x) : []);
const texteOuNul = (v: unknown) => (typeof v === "string" && v ? v : null);

/** La colonne à écrire quand les sites ont changé (même ordre compris), sinon rien. */
export function changementDeSites(avant: readonly string[], apres: readonly string[]): { autres_acces_ids: string[] } | Record<string, never> {
  return apres.join() !== avant.join() ? { autres_acces_ids: [...apres] } : {};
}

/**
 * La colonne `autres_acces_ids` à ajouter à la mise à jour qui fait repartir la mission, ou rien (sites inchangés,
 * lecture impossible). Toutes les lectures sont limitées au magasin `ownerId`.
 */
export async function sitesAJourALaReprise(db: SupabaseClient, ownerId: string, m: MissionSites, calcul?: Calcul): Promise<{ autres_acces_ids: string[] } | Record<string, never>> {
  const avant = ids(m.autres_acces_ids);
  try {
    const calculer = calcul ?? (await import("./savoirs")).autresALaReprise;
    const apres = await calculer(db, ownerId, {
      type: typeof m.type === "string" ? m.type : "", titre: typeof m.titre === "string" ? m.titre : "", donnees: m.donnees,
      dossier_id: texteOuNul(m.dossier_id), acces_id: texteOuNul(m.acces_id), autres_acces_ids: avant,
    });
    return changementDeSites(avant, ids(apres));
  } catch {
    return {};
  }
}
