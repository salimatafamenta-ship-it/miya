"use server";
// « Je valide ? » des anciennes missions (lib/robot-confirmation.ts) : Miya ne pose plus cette question, mais une mission
// qui l'attend encore reçoit toujours la réponse de l'opticien, « Valider » ou « Ne pas valider » (commentaire facultatif),
// depuis la vue en direct, la page de la mission ou le dossier. La réponse est écrite dans missions.donnees.confirmation.
// Toujours avec le client du compte connecté et limité à son magasin (owner_id).
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { confirmationDe, donneesAvecReponse, raisonNonValidee, reponsePossible, type Confirmation } from "@/lib/robot-confirmation";
import { fermerTachesDeMission } from "@/lib/taches-ecriture";
import { reprendreMission } from "@/app/espace/actions";

const ACTIF = ["en_attente", "en_cours", "prise_en_main"];

/** Ce que l'écran affiche : la demande en attente, ou la dernière réponse donnée. Rien pour une autre mission, ni pour une mission arrêtée ou finie. */
export async function lireConfirmation(id: string): Promise<Pick<Confirmation, "etat" | "envoi" | "site" | "demandee_le" | "commentaire"> | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const { supabase, user } = await requireUser();
  const { data: m } = await supabase.from("missions").select("statut, confirmation:donnees->confirmation").eq("id", id).eq("owner_id", user.id).maybeSingle();
  const lue = m as { statut?: string; confirmation?: unknown } | null;
  if (!lue || !reponsePossible(lue.statut)) return null;
  const c = confirmationDe({ confirmation: lue.confirmation });
  return c ? { etat: c.etat, envoi: c.envoi, site: c.site, demandee_le: c.demandee_le, ...(c.commentaire ? { commentaire: c.commentaire } : {}) } : null;
}

/**
 * « Valider » ou « Ne pas valider ». Si Miya a déjà libéré la file (mission « Miya a besoin de vous »), « Valider »
 * relance la mission, qui fait le dernier clic une seule fois. « Ne pas valider » arrête toujours la mission, même en
 * cours : le robot ne relit plus cette réponse pendant qu'il travaille, il s'arrête sur le statut « annulee ».
 */
export async function repondreConfirmation(id: string, valide: boolean, commentaire: string, demandeeLe?: string): Promise<{ ok: boolean; message: string }> {
  if (!z.uuid().safeParse(id).success) return { ok: false, message: "Mission inconnue." };
  const { supabase, user } = await requireUser();
  const { data: m } = await supabase.from("missions").select("statut, donnees, dossier_id, titre, type").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (!m) return { ok: false, message: "Mission inconnue." };
  if (!reponsePossible(m.statut as string)) return { ok: false, message: "Cette mission est arrêtée ou finie : il n’y a plus rien à valider." };
  // La réponse vaut pour la question affichée, pas pour une question posée depuis (onglet resté ouvert)
  const posee = confirmationDe(m.donnees);
  if (posee && typeof demandeeLe === "string" && demandeeLe && posee.demandee_le !== demandeeLe) {
    return { ok: false, message: "Miya a posé une autre question depuis. Rechargez la page pour la lire." };
  }
  const maintenant = new Date().toISOString();
  const r = donneesAvecReponse(m.donnees, valide, typeof commentaire === "string" ? commentaire : "", maintenant);
  if ("erreur" in r) return { ok: false, message: r.erreur };
  const actif = ACTIF.includes(String(m.statut));
  const arret = !valide;
  // « Valider » relancera la mission : la même garde que « Reprendre » (facture que Miya dit avoir déposée, accès
  // manquant, facture déjà envoyée…), vérifiée AVANT d'écrire la réponse. Refus : rien n'est écrit, la question reste.
  if (valide && !actif) {
    const { repriseEnvoiFacture } = await import("@/lib/envoi-par-miya-serveur");
    const envoi = await repriseEnvoiFacture(supabase, user.id, { id, type: String(m.type ?? ""), titre: m.titre as string | null, donnees: m.donnees, dossier_id: (m.dossier_id as string | null) ?? null });
    if (envoi.genre === "refus") return { ok: false, message: envoi.message };
  }
  // Écrite seulement si la question est toujours en attente : deux réponses en même temps, la seconde est refusée
  const { data: ecrite, error } = await supabase.from("missions").update({
    donnees: r.donnees, updated_at: maintenant,
    ...(arret ? { statut: "annulee", resultat: { raison: raisonNonValidee(r.confirmation, { enCours: actif }) } } : {}),
  }).eq("id", id).eq("owner_id", user.id).eq("statut", m.statut)
    .eq("donnees->confirmation->>etat", "attente").eq("donnees->confirmation->>demandee_le", r.confirmation.demandee_le)
    .select("id").maybeSingle();
  if (error || !ecrite) return { ok: false, message: "La réponse n’a pas été enregistrée. Rechargez la page et réessayez." };
  if (m.dossier_id) {
    await supabase.from("observations").insert({ owner_id: user.id, dossier_id: m.dossier_id, auteur: "opticien",
      texte: valide ? `Je valide : ${r.confirmation.envoi}${r.confirmation.commentaire ? ` (${r.confirmation.commentaire})` : ""}`
        : `Je ne valide pas : ${r.confirmation.envoi}${r.confirmation.commentaire ? ` (${r.confirmation.commentaire})` : ""}` });
  }
  if (arret) await fermerTachesDeMission(supabase, user.id, id, actif ? "Envoi non validé : Miya s’arrête." : "Envoi non validé : rien n’est parti.");
  // Miya avait libéré la file en attendant : « Valider » la relance, elle reprend sur ce dernier écran (un refus arrivé
  // entre-temps, le dossier ayant changé, est dit tel quel : la mission reste arrêtée)
  const refus = valide && !actif ? await reprendreMission(id) : undefined;
  revalidatePath(`/espace/missions/${id}`);
  if (m.dossier_id) revalidatePath(`/espace/dossiers/${m.dossier_id}`);
  if (refus) return { ok: false, message: `Votre réponse est notée, mais Miya ne reprend pas la mission : ${refus.message}` };
  // Miya avait déjà cliqué un bouton qui engage avant la pause : à la reprise, elle demande d'abord une vérification
  const reprise = (m.donnees as { reprise?: { question?: unknown; gestes?: unknown[]; verifiee?: unknown } } | null)?.reprise;
  const verifier = !actif && !!reprise?.question && !reprise.verifiee && Array.isArray(reprise.gestes) && reprise.gestes.length > 0;
  return { ok: true, message: valide
    ? (actif ? "Validé : Miya fait le dernier clic, une seule fois."
      : verifier ? "Validé. Miya avait déjà agi sur le site avant votre réponse : elle vous demandera d’abord de vérifier ce qui est fait (« J’ai vérifié, reprendre »), puis fera le dernier clic, une seule fois."
        : "Validé : Miya reprend la mission et fera le dernier clic, une seule fois.")
    : actif ? "Non validé : Miya s’arrête à l’étape suivante. Vérifiez sur le site qu’aucun envoi n’est déjà parti."
      : "Non validé : rien n’est parti, Miya s’arrête." };
}
