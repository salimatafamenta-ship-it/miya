import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Nombre de dossiers montrés par la recherche « Dossier existant » ; un de plus est lu pour savoir s'il y en a d'autres. */
export const RESULTATS_RECHERCHE = 8;
export const nettoyerRecherche = (s: string) => s.replace(/[%_,()*"\\]/g, "").trim();

/**
 * « Dossier existant » : la même recherche que le tableau de bord, parmi les dossiers du magasin (nom du client ou
 * n° de PEC), les plus récents d'abord. Le client du compte connecté ne lit que les dossiers de son magasin.
 */
export async function chercherDossiers(supabase: SupabaseClient, texte: string) {
  const recherche = nettoyerRecherche(texte);
  if (recherche.length < 2) return { recherche, trouves: null, erreur: false };
  const { data, error } = await supabase.from("dossiers").select("id, titre, type, etape, parent_id, updated_at")
    .or(`titre.ilike.%${recherche}%,champs->>numero_pec.ilike.%${recherche}%`)
    .order("updated_at", { ascending: false }).limit(RESULTATS_RECHERCHE + 1);
  return { recherche, trouves: data as { id: string; titre: string; type: string | null; etape: string; parent_id: string | null; updated_at: string }[] | null, erreur: !!error };
}
