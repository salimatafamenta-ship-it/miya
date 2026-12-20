"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { facturationPreparee, garantieConfirmee, lireMontantCentimes, type SuiviVente } from "@/lib/vente-suivi";
import { RESPONSABLES_VERRES, type ChoixVente } from "@/lib/vente";
import { etapeCommandee } from "@/lib/accord-pec";

export async function actualiserSuiviVente(id: string, operation: "garanties" | "indisponibles" | "autoriser" | "commande", form: FormData) {
  if (!z.uuid().safeParse(id).success) return { ok: false, message: "Dossier invalide." };
  const { supabase, user } = await requireUser();
  const { data: dossier } = await supabase.from("dossiers").select("etape, champs, updated_at").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (!dossier) return { ok: false, message: "Ce dossier n’est pas accessible." };
  const champs = (dossier.champs ?? {}) as { vente?: ChoixVente; vente_suivi?: SuiviVente } & Record<string, unknown>;
  const vente = champs.vente;
  if (!vente) return { ok: false, message: "La vente n’a pas d’instructions enregistrées." };
  const suivi = { ...champs.vente_suivi };
  if (operation === "garanties" && vente.garanties) {
    const bilan = garantieConfirmee.safeParse({
      document: form.get("document"), remboursementCentimes: lireMontantCentimes(form.get("remboursement")),
      resteCentimes: lireMontantCentimes(form.get("reste")), factureEligible: form.get("confirme") === "on",
    });
    if (!bilan.success) return { ok: false, message: "Renseignez le justificatif, les montants confirmés et le contrôle de facturation." };
    const { data: preuve } = await supabase.from("documents").select("id").eq("id", bilan.data.document).eq("owner_id", user.id)
      .eq("dossier_id", id).maybeSingle();
    if (!preuve) return { ok: false, message: "Le justificatif doit appartenir à ce dossier." };
    suivi.garanties = bilan.data;
    suivi.autorisationFacturation = false;
  } else if (operation === "indisponibles" && vente.garanties) {
    suivi.garanties = { indisponibles: true };
    suivi.autorisationFacturation = false;
  } else if (operation === "autoriser" && vente.garanties?.apres === "validation" && form.get("confirme") === "on") {
    if (!facturationPreparee("directe", suivi)) return { ok: false, message: "Les garanties et les conditions de facturation doivent être vérifiées." };
    suivi.autorisationFacturation = true;
  } else if (operation === "commande" && vente.commande?.responsable === RESPONSABLES_VERRES[0]) {
    const n = z.coerce.number().int().min(1).max(vente.commande.paires.length).safeParse(form.get("paire"));
    const reference = z.string().trim().min(1).max(100).safeParse(form.get("reference_externe"));
    if (!n.success || !reference.success || form.get("confirme") !== "on") return { ok: false, message: "Confirmez la commande réellement passée et sa référence." };
    if (suivi.commandes?.[n.data]) return { ok: false, message: "Cette paire a déjà été confirmée." };
    suivi.commandes = { ...suivi.commandes, [n.data]: { reference: reference.data, confirmeeLe: new Date().toISOString() } };
  } else {
    return { ok: false, message: "Cette action n’est pas prévue par les choix de la vente." };
  }
  const { data: maj } = await supabase.from("dossiers").update({ champs: { ...champs, vente_suivi: suivi }, updated_at: new Date().toISOString() })
    .eq("id", id).eq("owner_id", user.id).eq("updated_at", dossier.updated_at).select("id").maybeSingle();
  if (!maj) return { ok: false, message: "Le dossier a changé. Rechargez-le avant de réessayer." };
  // Une commande réellement passée, avec sa référence : c'est la preuve qui fait passer le dossier du devis à « Commandé »
  const commandee = operation === "commande" ? etapeCommandee(dossier.etape as string | null, { ...champs, vente_suivi: suivi }) : null;
  if (commandee) {
    const { data: passe } = await supabase.from("dossiers").update({ etape: commandee }).eq("id", id).eq("owner_id", user.id).eq("etape", "devis").select("id").maybeSingle();
    if (passe) await supabase.from("observations").insert({ dossier_id: id, auteur: "opticien",
      texte: "Commande confirmée avec sa référence dans le suivi de la vente : le dossier passe à « Commandé »." });
  }
  revalidatePath(`/espace/dossiers/${id}`);
  return { ok: true, message: "Suivi de la vente enregistré." };
}
