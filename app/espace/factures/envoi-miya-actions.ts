"use server";
// Les boutons des factures que Miya doit envoyer elle-même (lib/envoi-par-miya-serveur.ts) : « Relancer l'envoi »,
// « C'est déposé » / « Pas déposée » après « Miya dit l'avoir déposée ». « Envoyer » d'une facture préparée est le
// bouton existant de la mission (components/EnvoyerApresPreparation.tsx).
// Toujours le magasin connecté ; jamais de nouvelle facture, jamais deux missions.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import type { RetourActionProtegee } from "@/components/FormulaireActionProtegee";
import { etatDeLaFacture, noterPasDeposee, relancerEnvoiFacture, suivreEnvoisMiya } from "@/lib/envoi-par-miya-serveur";
import { enregistrerEnvoiFacture } from "@/lib/facturer-chaine-serveur";
import { jourParis } from "@/lib/facture-logiciel";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Les pages qui montrent l'état de la facture. */
function rafraichir(dossierId: string | null | undefined, missionId?: string | null) {
  revalidatePath("/espace/factures");
  revalidatePath("/espace/missions");
  revalidatePath("/espace/a-traiter");
  if (dossierId) revalidatePath(`/espace/dossiers/${dossierId}`);
  if (missionId) revalidatePath(`/espace/missions/${missionId}`);
}

/** « Relancer l'envoi » : la mission arrêtée repart pour déposer la facture (ou une nouvelle, pour l'envoi seulement). */
export async function relancerEnvoi(factureId: string): Promise<RetourActionProtegee> {
  if (!z.uuid().safeParse(factureId).success) return { ok: false, message: "Facture invalide." };
  const { supabase, user } = await requireUser();
  const r = await relancerEnvoiFacture(supabase, user.id, factureId);
  rafraichir(r.dossierId, r.missionId);
  return { ok: r.ok, message: r.message };
}

/**
 * Après « Miya dit l'avoir déposée » : « C'est déposé » enregistre l'envoi à la date donnée (le suivi du paiement
 * démarre), « Pas déposée » rend la facture à Miya (rien n'est redéposé d'office).
 */
export async function verifierDepot(factureId: string, form: FormData): Promise<RetourActionProtegee> {
  if (!z.uuid().safeParse(factureId).success) return { ok: false, message: "Facture invalide." };
  const { supabase, user } = await requireUser();
  const choix = String(form.get("choix") ?? "");
  if (choix === "pas_deposee") {
    const r = await noterPasDeposee(supabase, user.id, factureId);
    rafraichir(r.dossierId);
    return { ok: r.ok, message: r.message };
  }
  if (choix !== "deposee") return { ok: false, message: "Choisissez « C'est déposé » ou « Pas déposée »." };
  const aujourdhui = jourParis(new Date());
  const date = String(form.get("deposee_le") ?? "").trim() || aujourdhui;
  if (!DATE.test(date) || Number.isNaN(new Date(`${date}T00:00:00Z`).getTime()) || date > aujourdhui) {
    return { ok: false, message: "Vérifiez la date du dépôt (aujourd’hui ou avant)." };
  }
  const lu = await etatDeLaFacture(supabase, user.id, factureId);
  if (!lu?.f.dossier_id) return { ok: false, message: "Cette facture est introuvable dans votre magasin." };
  if (lu.etat?.cas !== "a_verifier") return { ok: false, message: "Cette facture n'est plus à vérifier : rechargez la page pour voir son état." };
  // Même enregistrement que « Envoyée à la mutuelle » : échéance à partir du dépôt, note, missions arrêtées réglées
  const r = await enregistrerEnvoiFacture(supabase, user.id, { dossierId: lu.f.dossier_id, factureId, date, attendu: "email" });
  if (r.ok) await suivreEnvoisMiya(supabase, user.id, { dossierId: lu.f.dossier_id });
  rafraichir(lu.f.dossier_id);
  return { ok: r.ok, message: r.ok ? "Noté : la facture est déposée, le suivi du paiement commence." : r.message };
}
