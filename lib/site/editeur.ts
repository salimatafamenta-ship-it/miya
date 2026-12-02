import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/** Coordonnées publiques de l'éditeur (Admin › Paramètres › Émetteur des factures), sans l'IBAN. */
export async function editeur() {
  // Sans clé serveur (ex. pendant la construction du site), on affiche les valeurs par défaut
  const { data } = process.env.SUPABASE_SECRET_KEY
    ? await createAdminClient().from("plateforme_parametres").select("emetteur").eq("id", 1).maybeSingle()
    : { data: null };
  const e = (data?.emetteur ?? {}) as Record<string, string>;
  const manque = "[à compléter dans Admin › Paramètres]";
  return {
    raison_sociale: e.raison_sociale || "Sola Santé",
    adresse: e.adresse || manque,
    siret: e.siret || manque,
    tva: e.tva || "",
    email: e.email || manque,
  };
}
