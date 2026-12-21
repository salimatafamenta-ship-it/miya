import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { gardeVente, type OperationAgentVente } from "@/lib/vente-suivi";
import { factureEnAttente } from "@/lib/facture-emission";

/** Refus de « facturation » quand une facture préparée par Miya attend encore sa création dans le logiciel. */
export const MESSAGE_FACTURE_PREPAREE = "Une facture est déjà préparée pour ce dossier : confirmez-la dans le logiciel avant d’en créer une autre.";

export async function verifierOperationVente(db: SupabaseClient, ownerId: string, dossierId: string, operation: OperationAgentVente) {
  const { data: dossier, error } = await db.from("dossiers").select("champs")
    .eq("owner_id", ownerId).eq("id", dossierId).maybeSingle();
  if (error || !dossier) return { erreur: "Impossible de vérifier ce dossier avant de lancer l’opération." } as const;
  const garde = gardeVente(operation, dossier.champs as Parameters<typeof gardeVente>[1]);
  if (garde.erreur) return garde;
  // Une facture « brouillon » dont la mission « Facturer et télétransmettre » existe encore (non annulée) : une seconde
  // facture ferait un doublon dans le logiciel. Vérifié avant l'appel au modèle, pas seulement après (preparerFacture).
  if (operation === "facturation") {
    const [{ data: brouillons, error: erreurBrouillons }, { data: missions, error: erreurMissions }] = await Promise.all([
      db.from("factures").select("numero").eq("owner_id", ownerId).eq("dossier_id", dossierId).eq("statut", "brouillon"),
      db.from("missions").select("statut, numero:donnees->>numero").eq("owner_id", ownerId).eq("dossier_id", dossierId)
        .eq("type", "facturer_logiciel").neq("statut", "annulee"),
    ]);
    if (erreurBrouillons || erreurMissions) return { erreur: "Impossible de vérifier si une facture est déjà préparée pour ce dossier." } as const;
    if (factureEnAttente((brouillons ?? []) as { numero: string }[], (missions ?? []) as { statut: string; numero: string | null }[])) {
      return { erreur: MESSAGE_FACTURE_PREPAREE } as const;
    }
  }
  if (!garde.garanties) return garde;
  const [{ data: preuve }, { count, error: erreurFactures }] = await Promise.all([
    db.from("documents").select("id").eq("owner_id", ownerId).eq("dossier_id", dossierId).eq("id", garde.garanties.document).maybeSingle(),
    db.from("factures").select("id", { count: "exact", head: true }).eq("owner_id", ownerId).eq("dossier_id", dossierId)
      .not("statut", "in", "(brouillon,annulee)"),
  ]);
  if (!preuve) return { erreur: "Le justificatif des garanties n’est plus disponible dans ce dossier." } as const;
  if (erreurFactures) return { erreur: "Impossible de vérifier si ce dossier a déjà été facturé." } as const;
  if (count) return { erreur: "Une facture a déjà été émise pour ce dossier. Vérifiez son état dans Miya Finance." } as const;
  return garde;
}
