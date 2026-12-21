"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { appliquerEmission, emissionParOpticien, MISSIONS_ARRETEES, type FactureBrouillon } from "@/lib/facture-emission";
import type { RetourActionProtegee } from "@/components/FormulaireActionProtegee";
import { enregistrerFactureLogiciel, envoiEnregistre, jourParis, montantSaisi } from "@/lib/facture-logiciel";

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

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * « Facture déjà faite dans le logiciel » : l'opticien enregistre dans Miya une facture qu'il (ou le robot) a créée
 * dans le logiciel du magasin. Même enregistrement que la facture retrouvée automatiquement (lib/facture-logiciel.ts) :
 * dossier du compte seulement, numéro déjà connu dans le dossier refusé, aucun montant deviné.
 */
export async function enregistrerFactureDejaFaite(dossierId: string, form: FormData): Promise<RetourActionProtegee> {
  const { supabase, user } = await requireUser();
  if (!z.uuid().safeParse(dossierId).success) return { ok: false, message: "Dossier invalide." };
  const { data: dossier } = await supabase.from("dossiers").select("id").eq("id", dossierId).eq("owner_id", user.id).maybeSingle();
  if (!dossier) return { ok: false, message: "Ce dossier n’est pas accessible." };
  const aujourdhui = jourParis(new Date());
  const date = String(form.get("date") ?? "").trim() || aujourdhui;
  if (!DATE.test(date) || Number.isNaN(new Date(`${date}T00:00:00Z`).getTime())) return { ok: false, message: "Vérifiez la date de la facture." };
  if (date > aujourdhui) return { ok: false, message: "La date de la facture ne peut pas être dans le futur." };
  const montantTtc = montantSaisi(form.get("montant_ttc"));
  const partMutuelle = montantSaisi(form.get("part_mutuelle"));
  if (Number.isNaN(montantTtc) || Number.isNaN(partMutuelle)) return { ok: false, message: "Écrivez les montants en euros, par exemple 420 ou 420,50 (ou laissez-les vides)." };
  if (montantTtc != null && partMutuelle != null && partMutuelle > montantTtc) return { ok: false, message: "La part mutuelle ne peut pas dépasser le montant TTC." };
  const r = await enregistrerFactureLogiciel(supabase, user.id, {
    dossierId, numero: String(form.get("numero") ?? ""), date, montantTtc, partMutuelle, par: "opticien",
    // Déjà envoyée à la mutuelle : le délai de paiement part de la date de la facture
    envoyeeLe: form.get("envoyee") === "oui" ? date : null,
  });
  if (!r.ok) return r;
  revalidatePath(`/espace/dossiers/${dossierId}`);
  revalidatePath("/espace/factures");
  return { ok: true, message: "Facture enregistrée dans Miya." };
}

/**
 * « Envoyée à la mutuelle » : l'opticien indique la date d'envoi d'une facture enregistrée depuis le logiciel. Le
 * délai de paiement (échéance, retard, relances) part de cette date ; une note l'écrit dans la conversation.
 */
export async function marquerFactureEnvoyee(dossierId: string, factureId: string, form: FormData): Promise<RetourActionProtegee> {
  const { supabase, user } = await requireUser();
  if (!z.uuid().safeParse(dossierId).success || !z.uuid().safeParse(factureId).success) return { ok: false, message: "Facture invalide." };
  const aujourdhui = jourParis(new Date());
  const date = String(form.get("envoyee_le") ?? "").trim() || aujourdhui;
  if (!DATE.test(date) || Number.isNaN(new Date(`${date}T00:00:00Z`).getTime()) || date > aujourdhui) return { ok: false, message: "Vérifiez la date d’envoi (aujourd’hui ou avant)." };
  const { data: f } = await supabase.from("factures").select("id, numero, statut, details")
    .eq("id", factureId).eq("owner_id", user.id).eq("dossier_id", dossierId).maybeSingle();
  if (!f) return { ok: false, message: "Cette facture n’est pas accessible." };
  const maj = envoiEnregistre(f as { statut: string; details?: unknown }, date);
  if ("erreur" in maj) return { ok: false, message: maj.erreur };
  const { data: faite } = await supabase.from("factures").update(maj).eq("id", factureId).eq("owner_id", user.id)
    .eq("details->>envoi_mutuelle", "a_faire").select("id");
  if (!faite?.length) return { ok: false, message: "La facture n’a pas pu être mise à jour : rechargez la page pour voir son état." };
  await supabase.from("observations").insert({ owner_id: user.id, dossier_id: dossierId, auteur: "ia", agent_id: "robot",
    texte: `Facture n°${f.numero} envoyée à la mutuelle le ${date.split("-").reverse().join("/")} (indiqué par l'opticien).` });
  revalidatePath(`/espace/dossiers/${dossierId}`);
  revalidatePath("/espace/factures");
  return { ok: true, message: "Envoi enregistré." };
}
