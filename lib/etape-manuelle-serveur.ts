import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { facturesAvecPaiements, type PaiementLu } from "./etape-manuelle";
import type { DemandeFait, FactureFait } from "./etape-suivie";

/**
 * Les demandes de prise en charge et les factures du dossier (avec la date de leur dernier paiement), lues comme le
 * suivi de l'étape les lit (lib/robot-champs.ts, suivreEtapeDossier), pour ce magasin seulement. null si une lecture
 * échoue : rien n'est conclu.
 */
export async function faitsPourEtapeManuelle(db: SupabaseClient, ownerId: string, dossierId: string): Promise<{ pecs: DemandeFait[]; factures: FactureFait[] } | null> {
  // La table `factures` n'a que `created_at` pour date (ni `updated_at` ni `payee_le`) : une colonne inconnue ferait
  // échouer toute la lecture
  const [lp, lf] = await Promise.all([
    db.from("prises_en_charge").select("id, statut, numero_pec, details, updated_at").eq("dossier_id", dossierId).eq("owner_id", ownerId),
    db.from("factures").select("id, numero, statut, details, created_at").eq("dossier_id", dossierId).eq("owner_id", ownerId),
  ]);
  if (lp.error || lf.error) return null;
  const pecs = (lp.data ?? []) as DemandeFait[];
  const factures = (lf.data ?? []) as FactureFait[];
  const payees = factures.filter((f) => f.statut === "payee" && typeof f.id === "string" && f.id).map((f) => f.id as string);
  if (!payees.length) return { pecs, factures };
  const { data: paiements, error } = await db.from("paiements").select("facture_id, date_paiement, created_at").eq("owner_id", ownerId).in("facture_id", payees);
  if (error) return null;
  return { pecs, factures: facturesAvecPaiements(factures, (paiements ?? []) as PaiementLu[]) };
}
