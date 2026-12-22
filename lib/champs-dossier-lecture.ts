import type { SupabaseClient } from "@supabase/supabase-js";
import { CHAMPS_SANS_TABLE, champDepuisLigne, trierChamps, type ChampDossier } from "./champs-dossier";

// Lecture de la liste des champs de la fiche du dossier (table `champs_dossier`, lisible par tout compte connecté).
// Sans « server-only » : le robot la lit aussi (worker/robot.ts), avec sa propre connexion. Le site passe par
// lib/champs-dossier-serveur.ts, qui reprend ces fonctions.
// Tout marche AVANT la migration : table absente ou lecture en échec = les 12 champs d'origine (lib/dossiers.ts,
// CHAMPS_SANS_TABLE).

export const COLONNES_CHAMPS_DOSSIER = "id, cle, nom, type, options, section, types_dossier, ordre, consigne, actif";

export type ListeChamps = {
  /** Tous les champs (masqués compris), rangés. */
  champs: ChampDossier[];
  /** false : la table manque ou ne répond pas ; la liste est celle d'origine et ne se règle pas encore. */
  depuisTable: boolean;
};

/** La liste des champs, masqués compris. `db` : le client du compte connecté, le client serveur, ou celui du robot. */
export async function lireChampsDossier(db: SupabaseClient): Promise<ListeChamps> {
  try {
    const { data, error } = await db.from("champs_dossier").select(COLONNES_CHAMPS_DOSSIER).order("ordre");
    if (error || !data?.length) return { champs: CHAMPS_SANS_TABLE, depuisTable: !error && !!data };
    const champs = (data as Record<string, unknown>[]).map(champDepuisLigne).filter((c): c is ChampDossier => !!c);
    return champs.length ? { champs: trierChamps(champs), depuisTable: true } : { champs: CHAMPS_SANS_TABLE, depuisTable: true };
  } catch {
    return { champs: CHAMPS_SANS_TABLE, depuisTable: false };
  }
}

/** Seulement les champs actifs (ceux que la fiche montre et que Miya remplit). */
export async function champsActifs(db: SupabaseClient): Promise<ChampDossier[]> {
  return (await lireChampsDossier(db)).champs.filter((c) => c.actif);
}
