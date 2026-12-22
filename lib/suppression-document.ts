// « Supprimer » un document d'un dossier (22/12 : l'opticienne veut pouvoir retirer un document qui n'est pas le bon).
// Le document disparaît du dossier et du stockage ; il n'est plus joint aux missions qui peuvent encore partir. Les
// missions terminées gardent leur historique : un document disparu n'y est simplement plus trouvé (le robot et les
// écrans lisent les documents par leur identifiant et ignorent ceux qui n'existent plus).
// Fonctions pures testées dans tests/suppression-document.test.ts ; l'écriture en base est à la fin.
import type { SupabaseClient } from "@supabase/supabase-js";

/** Une mission qui travaille en ce moment : aucun document de son dossier ne se supprime sous ses pieds. */
export const MISSIONS_EN_COURS = ["en_cours", "prise_en_main"];
/** Les missions qui gardent leurs pièces telles quelles (historique) : celles qui sont terminées. */
export const MISSIONS_HISTORIQUE = ["terminee"];

export type MissionDocument = { id: string; statut: string; dossier_id?: string | null; document_ids?: readonly string[] | null };

/**
 * Pourquoi la suppression est refusée, ou null. Refusée si une mission du dossier est en cours, ou si une mission en
 * cours (d'un autre dossier) a ce document parmi ses pièces.
 */
export function refusSuppression(missions: readonly MissionDocument[], dossierId: string, documentId: string): string | null {
  const enCours = missions.filter((m) => MISSIONS_EN_COURS.includes(m.statut));
  if (enCours.some((m) => m.dossier_id === dossierId || (m.document_ids ?? []).includes(documentId))) {
    return "Miya travaille en ce moment sur ce dossier : attendez la fin de la mission en cours (ou arrêtez-la) avant de supprimer un document.";
  }
  return null;
}

/** Les missions dont il faut retirer le document : toutes celles qui l'ont, sauf les terminées. */
export function missionsSansLeDocument(missions: readonly MissionDocument[], documentId: string): { id: string; document_ids: string[] }[] {
  return missions
    .filter((m) => !MISSIONS_HISTORIQUE.includes(m.statut) && (m.document_ids ?? []).includes(documentId))
    .map((m) => ({ id: m.id, document_ids: (m.document_ids ?? []).filter((x) => x !== documentId) }));
}

/** La note écrite dans la conversation du dossier. */
export const noteSuppression = (nom: string) => `Document supprimé : ${nom}`;

export type Suppression = { ok: true; nom: string } | { ok: false; message: string };

/**
 * Supprime le document `documentId` du dossier `dossierId`, dans le magasin `ownerId` seulement : vérifie qu'il lui
 * appartient et qu'aucune mission n'est en cours, supprime la ligne puis le fichier du stockage, retire le document
 * des missions qui ne sont pas terminées, et écrit « Document supprimé : <nom> » dans la conversation du dossier.
 */
export async function supprimerDocumentDuDossier(db: SupabaseClient, ownerId: string, dossierId: string, documentId: string): Promise<Suppression> {
  const { data: doc, error } = await db.from("documents").select("id, nom, chemin, dossier_id")
    .eq("id", documentId).eq("owner_id", ownerId).eq("dossier_id", dossierId).maybeSingle();
  if (error) return { ok: false, message: "Le document n’a pas pu être lu. Réessayez dans un instant." };
  if (!doc) return { ok: false, message: "Ce document n’est plus dans ce dossier : rechargez la page." };
  // Missions du dossier, et missions du magasin qui ont ce document parmi leurs pièces
  const [duDossier, avecLeDocument] = await Promise.all([
    db.from("missions").select("id, statut, dossier_id, document_ids").eq("owner_id", ownerId).eq("dossier_id", dossierId),
    db.from("missions").select("id, statut, dossier_id, document_ids").eq("owner_id", ownerId).contains("document_ids", [documentId]),
  ]);
  if (duDossier.error || avecLeDocument.error) return { ok: false, message: "Les missions du dossier n’ont pas pu être vérifiées. Réessayez dans un instant." };
  const missions = [...new Map([...(duDossier.data ?? []), ...(avecLeDocument.data ?? [])].map((m) => [m.id as string, m as MissionDocument])).values()];
  const refus = refusSuppression(missions, dossierId, documentId);
  if (refus) return { ok: false, message: refus };

  const { data: supprime, error: e } = await db.from("documents").delete().eq("id", documentId).eq("owner_id", ownerId).select("id");
  if (e || !supprime?.length) return { ok: false, message: "Le document n’a pas pu être supprimé. Rechargez la page pour voir son état." };
  // Le fichier : son chemin commence toujours par le magasin ; un échec laisse un fichier orphelin, jamais visible
  if (typeof doc.chemin === "string" && doc.chemin.startsWith(`${ownerId}/`)) {
    await db.storage.from("documents").remove([doc.chemin]).then(() => {}, () => {});
  }
  for (const m of missionsSansLeDocument(missions, documentId)) {
    await db.from("missions").update({ document_ids: m.document_ids }).eq("id", m.id).eq("owner_id", ownerId).then(() => {}, () => {});
  }
  await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte: noteSuppression(String(doc.nom)) });
  return { ok: true, nom: String(doc.nom) };
}
