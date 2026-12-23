// Recherche du dossier d'un client par son nom pour « Faire une facture » (lib/agents/run.ts) : les dossiers clos sont
// aussi lus, pour ne pas créer un second dossier du même nom (et une seconde facture) à côté d'un dossier clos dont la
// facture est encore en cours. Lectures limitées au magasin `ownerId`.
import type { SupabaseClient } from "@supabase/supabase-js";
import { factureEnCours, refusDossierClos, type FactureDuDossier } from "./dossier-clos-garde";

export type DossierDuClient = { id: string | null; refus: string | null; erreur: boolean };

/** Un nom tel quel pour un « ilike » sans joker (les caractères spéciaux de la recherche sont neutralisés). */
const exact = (nom: string) => nom.trim().replace(/[\\%_]/g, "\\$&");

/**
 * Le dossier du client `nom` (dossier principal, hors corbeille), comme avant : le plus récent qui n'est pas clos.
 * Sans lui, les dossiers clos du même nom : si l'un a une facture en cours (émise, pas payée), `refus` le dit.
 * `erreur` : lecture impossible (l'appelant refuse plutôt que de facturer à l'aveugle).
 */
export async function dossierDuClient(db: SupabaseClient, ownerId: string, nom: string): Promise<DossierDuClient> {
  if (!nom.trim()) return { id: null, refus: null, erreur: false };
  const { data, error } = await db.from("dossiers").select("id, titre, etape").eq("owner_id", ownerId)
    .ilike("titre", exact(nom)).is("parent_id", null).is("supprime_le", null).order("updated_at", { ascending: false }).limit(20);
  if (error) return { id: null, refus: null, erreur: true };
  const lus = (data ?? []) as { id: string; titre: string; etape: string }[];
  const ouvert = lus.find((d) => d.etape !== "clos");
  if (ouvert) return { id: ouvert.id, refus: null, erreur: false };
  const clos = lus.filter((d) => d.etape === "clos");
  if (!clos.length) return { id: null, refus: null, erreur: false };
  const { data: factures, error: e } = await db.from("factures").select("dossier_id, numero, statut, details, created_at")
    .eq("owner_id", ownerId).in("dossier_id", clos.map((d) => d.id));
  if (e) return { id: null, refus: null, erreur: true };
  for (const d of clos) {
    const f = factureEnCours(((factures ?? []) as (FactureDuDossier & { dossier_id: string })[]).filter((x) => x.dossier_id === d.id));
    if (f) return { id: null, refus: refusDossierClos(d.titre, f), erreur: false };
  }
  return { id: null, refus: null, erreur: false };
}
