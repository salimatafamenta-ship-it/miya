import { z } from "zod";

export const garantieConfirmee = z.object({
  document: z.uuid(),
  remboursementCentimes: z.number().int().min(0).max(10_000_000),
  resteCentimes: z.number().int().min(0).max(10_000_000),
  factureEligible: z.literal(true),
});

export function lireMontantCentimes(valeur: FormDataEntryValue | null) {
  const match = /^(\d{1,5})(?:[,.](\d{1,2}))?$/.exec(String(valeur ?? "").trim());
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : undefined;
}

export type SuiviVente = {
  garanties?: z.infer<typeof garantieConfirmee> | { indisponibles: true };
  autorisationFacturation?: boolean;
  commandes?: Record<string, { reference: string; confirmeeLe: string }>;
};

export function facturationPreparee(apres: "directe" | "validation" | undefined, suivi: SuiviVente) {
  return !!apres && garantieConfirmee.safeParse(suivi.garanties).success
    && (apres === "directe" || suivi.autorisationFacturation === true);
}

export function clePaire(id: unknown, numero: number) {
  return typeof id === "string" && /^[a-zA-Z0-9-]{1,60}$/.test(id) ? id : String(numero);
}

export function commandeDeLaPaire(suivi: SuiviVente, id: unknown, numero: number) {
  return suivi.commandes?.[clePaire(id, numero)] ?? suivi.commandes?.[numero];
}

export type OperationAgentVente = "facturation" | "commande_verres";
type ContexteGardeVente = {
  vente?: { garanties?: { apres?: unknown } | null; commande?: { responsable?: string } | null };
  vente_suivi?: SuiviVente;
};

export function gardeVente(operation: OperationAgentVente, champs: ContexteGardeVente | null | undefined) {
  if (operation === "commande_verres") {
    const responsable = champs?.vente?.commande?.responsable;
    if (responsable && responsable !== "Commande en attente") {
      return { erreur: "Utilisez le suivi des paires et le responsable de commande enregistrés sur cette vente." } as const;
    }
  } else if (champs?.vente?.garanties) {
    const suivi = champs.vente_suivi ?? {};
    const apres = champs.vente.garanties.apres;
    const bilan = garantieConfirmee.safeParse(suivi.garanties);
    if ((apres !== "directe" && apres !== "validation") || !bilan.success || !facturationPreparee(apres, suivi)) {
      return { erreur: "La facture attend un justificatif de garanties vérifié et l’autorisation requise." } as const;
    }
    return { garanties: bilan.data } as const;
  }
  return {} as { erreur?: never; garanties?: never };
}

const centimes = (v: unknown) => {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 100_000) return undefined;
  const n = Math.round(v * 100);
  return Math.abs(n - v * 100) < 0.00001 ? n : undefined;
};

export function valideFactureSansTiersPayant(
  resultat: Record<string, unknown>, garanties: z.infer<typeof garantieConfirmee>,
) {
  const total = centimes(resultat.total_ttc);
  return total !== undefined && total > 0
    && total === garanties.remboursementCentimes + garanties.resteCentimes
    && resultat.tiers_payant === "aucun"
    && centimes(resultat.part_mutuelle) === 0 && centimes(resultat.part_secu) === 0
    && centimes(resultat.reste_a_charge) === total;
}
