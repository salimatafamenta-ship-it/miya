// « C'est réglé » : l'opticien (ou une facture entièrement faite) règle ce qu'une mission arrêtée devait faire.
// Une seule écriture pour la fiche, les boutons de facture et la conversation du dossier : `donnees.reglee` fusionné
// (aucune autre clé touchée, statut de la mission INCHANGÉ : un échec reste un échec), tâches de la mission fermées.
// La règle « mission réglée » elle-même est dans lib/fiche-dossier.ts (missionReglee).
// Toute lecture et toute écriture sont limitées au magasin (owner_id) et au dossier donné.
import type { SupabaseClient } from "@supabase/supabase-js";
import { STATUTS_ARRETES, factureFaitePour, type FactureReelle } from "./fiche-dossier";
import { estMissionFacturation } from "./facture-logiciel";
import { fermerTachesDeMission } from "./taches-ecriture";

/** Ce qui est écrit dans `donnees.reglee`. */
export type RegleeEcrite = { par: "opticien"; le: string } | { par: "facture"; le: string; facture: string };

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** `donnees` avec `reglee` ajouté, toutes les autres clés gardées telles quelles. */
export const donneesAvecReglee = (donnees: unknown, reglee: RegleeEcrite): Record<string, unknown> => ({ ...objet(donnees), reglee });

/** `donnees` sans `reglee` (mission relancée : elle n'est plus réglée), ou null s'il n'y avait rien à retirer. */
export function donneesSansReglee(donnees: unknown): Record<string, unknown> | null {
  const d = objet(donnees);
  if (!("reglee" in d)) return null;
  const { reglee: _retiree, ...reste } = d;
  return reste;
}

/** La note écrite dans la conversation du dossier. */
export const noteReglee = (titre: string) => `Vous avez indiqué avoir réglé vous-même « ${titre.trim()} ».`;

export type IssueReglee = { ok: true; titre: string } | { ok: false; message: string };

/**
 * « C'est réglé » sur une mission arrêtée de ce dossier et de ce magasin : `donnees.reglee = { par: "opticien", le }`
 * par fusion, statut inchangé (revérifié au moment d'écrire), tâches de la mission fermées (« Réglé par vous »), note
 * dans la conversation du dossier. Refuse une mission qui tourne, attend son tour ou une validation, ou est finie.
 */
export async function marquerMissionReglee(db: SupabaseClient, ownerId: string, dossierId: string, missionId: string, quand = new Date()): Promise<IssueReglee> {
  const { data: m } = await db.from("missions").select("id, titre, statut, donnees, dossier_id")
    .eq("id", missionId).eq("owner_id", ownerId).eq("dossier_id", dossierId).maybeSingle();
  if (!m) return { ok: false, message: "Cette mission n’est pas accessible." };
  if (!(STATUTS_ARRETES as readonly string[]).includes(m.statut as string)) {
    return { ok: false, message: "Cette mission n’est pas arrêtée : rechargez la page pour voir son état." };
  }
  const titre = String(m.titre ?? "cette mission");
  if (objet(m.donnees).reglee) return { ok: true, titre };
  const { data: faite, error } = await db.from("missions")
    .update({ donnees: donneesAvecReglee(m.donnees, { par: "opticien", le: quand.toISOString() }) })
    .eq("id", missionId).eq("owner_id", ownerId).eq("statut", m.statut as string).select("id");
  if (error || !faite?.length) return { ok: false, message: "La mission n’a pas pu être marquée réglée : rechargez la page pour voir son état." };
  await fermerTachesDeMission(db, ownerId, missionId, "Réglé par vous");
  await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte: noteReglee(titre) });
  return { ok: true, titre };
}

/**
 * Après un bouton de facture de la fiche : les missions de facturation arrêtées du dossier dont une facture est
 * maintenant entièrement faite (même règle que la fiche : factureFaitePour) sont marquées réglées
 * (`donnees.reglee = { par: "facture", le, facture }`) et leurs tâches fermées. Jamais une mission en cours ou en
 * attente. Une erreur de lecture ne marque rien. Rend le nombre de missions marquées.
 */
export async function reglerMissionsFacturation(db: SupabaseClient, ownerId: string, dossierId: string, quand = new Date()): Promise<number> {
  try {
    const [{ data: missions, error: em }, { data: factures, error: ef }] = await Promise.all([
      db.from("missions").select("id, type, titre, statut, donnees, created_at")
        .eq("owner_id", ownerId).eq("dossier_id", dossierId).in("statut", [...STATUTS_ARRETES]),
      db.from("factures").select("numero, statut, details, created_at").eq("owner_id", ownerId).eq("dossier_id", dossierId),
    ]);
    if (em || ef || !missions?.length) return 0;
    let marquees = 0;
    for (const m of missions as { id: string; type: string; titre: string; statut: string; donnees: unknown; created_at: string }[]) {
      if (objet(m.donnees).reglee || !estMissionFacturation(m)) continue;
      const f = factureFaitePour(m, (factures ?? []) as FactureReelle[]);
      if (!f) continue;
      const { data: faite } = await db.from("missions")
        .update({ donnees: donneesAvecReglee(m.donnees, { par: "facture", le: quand.toISOString(), facture: f.numero }) })
        .eq("id", m.id).eq("owner_id", ownerId).eq("statut", m.statut).select("id");
      if (!faite?.length) continue;
      marquees++;
      await fermerTachesDeMission(db, ownerId, m.id, `Facture n° ${f.numero} enregistrée`);
    }
    return marquees;
  } catch {
    return 0;
  }
}
