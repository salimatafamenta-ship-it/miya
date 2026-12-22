"use server";

import { requireUser } from "@/lib/supabase/server";
import { compterAFacturer } from "@/lib/liste-facturer-plateformes-serveur";

/**
 * Pastille de « À facturer sur les plateformes » dans la barre latérale du magasin : le nombre de dossiers dont la
 * facture est faite dans le logiciel et reste à facturer par l'opticien sur la plateforme. Magasin connecté seulement ;
 * 0 pour le compte créateur (l'entrée n'existe que pour les magasins).
 */
export async function nombreAFacturerPlateformes(): Promise<number> {
  const { supabase, user } = await requireUser();
  if (user.app_metadata?.role === "admin") return 0;
  return compterAFacturer(supabase, user.id);
}
