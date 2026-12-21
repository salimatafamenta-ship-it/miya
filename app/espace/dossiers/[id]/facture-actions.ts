"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { appliquerEmission, emissionParOpticien, MISSIONS_ARRETEES, type FactureBrouillon } from "@/lib/facture-emission";
import type { RetourActionProtegee } from "@/components/FormulaireActionProtegee";

/**
 * « J'ai vérifié, la facture existe dans le logiciel » : l'opticien donne le numéro du logiciel d'une facture préparée
 * que le robot n'a pas confirmée. Même mise à jour que la confirmation automatique (lib/facture-emission.ts).
 */
export async function confirmerFactureDansLogiciel(dossierId: string, factureId: string, form: FormData): Promise<RetourActionProtegee> {
  if (!z.uuid().safeParse(dossierId).success || !z.uuid().safeParse(factureId).success) return { ok: false, message: "Facture invalide." };
  if (form.get("confirme") !== "on") return { ok: false, message: "Cochez la case pour confirmer que la facture existe dans le logiciel du magasin." };
  const { supabase, user } = await requireUser();
  const { data: f } = await supabase.from("factures").select("id, owner_id, numero, dossier_id, date_emission, echeance, details, statut")
    .eq("id", factureId).eq("owner_id", user.id).eq("dossier_id", dossierId).maybeSingle();
  if (!f) return { ok: false, message: "Cette facture n’est pas accessible." };
  if (f.statut !== "brouillon") return { ok: false, message: "Cette facture n’est plus à confirmer : rechargez la page pour voir son état." };
  // Le robot travaille encore sur cette facture : il donnera lui-même le numéro
  const { data: missions } = await supabase.from("missions").select("statut, numero:donnees->>numero")
    .eq("owner_id", user.id).eq("dossier_id", dossierId).eq("type", "facturer_logiciel");
  if ((missions ?? []).some((m) => m.numero === f.numero && !MISSIONS_ARRETEES.includes(m.statut as string))) {
    return { ok: false, message: "La mission « Facturer et télétransmettre » est en cours : attendez sa fin avant de confirmer la facture." };
  }
  const e = emissionParOpticien(f as FactureBrouillon, String(form.get("numero_logiciel") ?? ""), new Date().toISOString().slice(0, 10));
  if ("erreur" in e) return { ok: false, message: e.erreur };
  if (!(await appliquerEmission(supabase, e, user.id))) return { ok: false, message: "La facture n’a pas pu être confirmée : rechargez la page pour voir son état." };
  revalidatePath(`/espace/dossiers/${dossierId}`);
  return { ok: true, message: "Facture confirmée : elle est maintenant émise." };
}
