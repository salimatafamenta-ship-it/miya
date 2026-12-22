// Lecture de « À facturer sur les plateformes » : strictement limitée au magasin connecté (owner_id).
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { plateformeAFacturer, TRANSMISSION_PORTAIL_OPTICIEN } from "./facture-logiciel";
import { groupesAFacturer, type DossierLu, type FactureLue, type GroupeAFacturer } from "./liste-facturer-plateformes";

/** Au plus ce nombre de factures est lu (bien au-delà d'une journée de travail). */
export const LIMITE_A_FACTURER = 500;

/**
 * Les factures du magasin `ownerId` à facturer par l'opticien sur une plateforme, regroupées par plateforme.
 * null si la lecture échoue (l'écran le dit, au lieu d'afficher une liste vide trompeuse).
 */
export async function lireAFacturer(db: SupabaseClient, ownerId: string): Promise<GroupeAFacturer[] | null> {
  const { data: factures, error } = await db.from("factures")
    .select("id, dossier_id, numero, statut, date_emission, montant_ttc, part_mutuelle, client_nom, details")
    .eq("owner_id", ownerId).eq("details->>transmission", TRANSMISSION_PORTAIL_OPTICIEN).eq("details->>envoi_mutuelle", "a_faire")
    .not("statut", "in", "(brouillon,annulee)")
    .order("date_emission", { ascending: true }).limit(LIMITE_A_FACTURER);
  if (error) return null;
  const ids = [...new Set(((factures ?? []) as FactureLue[]).map((f) => f.dossier_id).filter((x): x is string => !!x))];
  const dossiers: DossierLu[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error: e } = await db.from("dossiers").select("id, titre, champs").eq("owner_id", ownerId).in("id", ids.slice(i, i + 200));
    if (e) return null;
    dossiers.push(...((data ?? []) as DossierLu[]));
  }
  return groupesAFacturer((factures ?? []) as FactureLue[], dossiers);
}

/**
 * Nombre de dossiers du magasin `ownerId` à facturer par l'opticien sur une plateforme (pastille de la barre
 * latérale). 0 si la lecture échoue : l'entrée n'apparaît pas, rien d'autre ne change.
 */
export async function compterAFacturer(db: SupabaseClient, ownerId: string): Promise<number> {
  const { data, error } = await db.from("factures").select("dossier_id, statut, details")
    .eq("owner_id", ownerId).eq("details->>transmission", TRANSMISSION_PORTAIL_OPTICIEN).eq("details->>envoi_mutuelle", "a_faire")
    .limit(LIMITE_A_FACTURER);
  if (error) return 0;
  const lignes = (data ?? []) as { dossier_id: string | null; statut: string; details?: unknown }[];
  return new Set(lignes.filter((f) => f.dossier_id && plateformeAFacturer(f)).map((f) => f.dossier_id)).size;
}
