// Écriture des tâches « À faire », en un seul endroit : création avec anti-doublon et remplacement de l'état d'une
// mission, fermeture des tâches d'une mission relancée ou arrêtée, nettoyage léger de « À traiter ».
// Toute lecture et toute écriture sont limitées au magasin (owner_id), y compris avec le client administrateur.
// Aucune dépendance au serveur Next (pas de « server-only ») : le robot (worker/robot.ts) l'utilise aussi.
import type { SupabaseClient } from "@supabase/supabase-js";
import { TYPES_MISSION, fermeturesAutomatiques, lienFerme, miseAJourDoublon, tacheIdentique, tachesDeMissionAFermer, type Fermeture } from "./taches-fermeture";
import { genreTacheMission, missionDeTache, type MissionTri, type TacheTri } from "./taches-priorite";

type Db = SupabaseClient;
const COLONNES = "id, titre, detail, type, source, lien, facture_id, created_at, dossier_id, statut";

/** Une tâche à créer. type : mission, prise_en_main, acces, autre, blocage, relance, email, stock, synthese, pec… */
export type NouvelleTache = {
  titre: string; type: string; source: "agent" | "opticien" | "planifie" | "email";
  detail?: string | null; dossier_id?: string | null; facture_id?: string | null; lien?: Record<string, unknown> | null;
};

/** Ferme des tâches (statut « fait », lien.ferme_auto et lien.raison), une à une, seulement si encore à faire. */
export async function appliquerFermetures(db: Db, ownerId: string, taches: readonly TacheTri[], fermetures: readonly Fermeture[], quand = new Date()): Promise<number> {
  const parId = new Map(taches.map((t) => [t.id, t]));
  const instant = quand.toISOString();
  const faits = await Promise.all(fermetures.map(async (f) => {
    const t = parId.get(f.id);
    if (!t || t.source === "opticien") return 0;
    const { data, error } = await db.from("taches").update({ statut: "fait", lien: lienFerme(t.lien, f.raison, instant) })
      .eq("id", f.id).eq("owner_id", ownerId).eq("statut", "a_faire").neq("source", "opticien").select("id");
    return !error && data?.length ? 1 : 0;
  }));
  return faits.reduce<number>((n, x) => n + x, 0);
}

/**
 * Ferme les tâches ouvertes d'une mission : « tout » quand elle est relancée ou arrêtée (tâches d'état et de prise
 * en main ; un résultat comme « envoi à vérifier » reste ouvert), « verifie » quand l'opticien a vérifié l'envoi
 * incertain (les mêmes, plus « envoi à vérifier »), « etat » quand un nouvel état la remplace (tâches d'état
 * seulement), « main » pour une nouvelle prise en main (les précédentes). Rend le nombre de tâches fermées ; une
 * erreur de lecture ne ferme rien.
 */
export async function fermerTachesDeMission(db: Db, ownerId: string, missionId: string, raison: string, portee: "tout" | "etat" | "main" | "verifie" = "tout"): Promise<number> {
  try {
    const { data, error } = await db.from("taches").select(COLONNES).eq("owner_id", ownerId).eq("statut", "a_faire")
      .in("type", [...TYPES_MISSION]).contains("lien", { mission_id: missionId }).limit(200);
    if (error || !data?.length) return 0;
    const lues = data as TacheTri[];
    const cibles = portee === "main"
      ? tachesDeMissionAFermer(lues, missionId, "tout").filter((t) => t.type === "prise_en_main")
      : tachesDeMissionAFermer(lues, missionId, portee);
    return await appliquerFermetures(db, ownerId, lues, cibles.map((t) => ({ id: t.id, raison })));
  } catch {
    return 0;
  }
}

/**
 * Crée une tâche pour le magasin, sauf si une tâche ouverte identique existe déjà (même dossier, même titre
 * normalisé, même objet : mission, e-mail, document, bon de livraison… ; voir tacheIdentique) : rend alors
 * celle-ci, mise à jour avec le nouveau détail et le nouveau lien (le brouillon ou le montant le plus récent),
 * sauf « garder » ou si c'est une tâche de l'opticien. Une tâche saisie par l'opticien n'est écartée que si la
 * même (titre et détail) vient d'être ajoutée. « remplacerEtat » : une nouvelle tâche d'état d'une mission ferme
 * les précédentes de cette mission (une nouvelle prise en main, les précédentes prises en main). Rend l'id (null
 * si l'écriture a échoué) et si la tâche existait déjà.
 */
export async function creerTache(db: Db, ownerId: string, nouvelle: NouvelleTache, o: { remplacerEtat?: boolean; garder?: boolean } = {}): Promise<{ id: string | null; existante: boolean }> {
  const dossierId = nouvelle.dossier_id ?? null;
  const missionId = missionDeTache(nouvelle);
  if (o.remplacerEtat && missionId) {
    if (nouvelle.type === "prise_en_main") await fermerTachesDeMission(db, ownerId, missionId, "Remplacée par une demande plus récente sur la même mission.", "main");
    else if (nouvelle.type === "mission" && genreTacheMission(nouvelle.titre) === "etat") {
      await fermerTachesDeMission(db, ownerId, missionId, "Remplacée par un état plus récent de la même mission.", "etat");
    }
  }
  try {
    let lecture = db.from("taches").select(COLONNES).eq("owner_id", ownerId).eq("statut", "a_faire");
    lecture = dossierId ? lecture.eq("dossier_id", dossierId) : lecture.is("dossier_id", null);
    const { data: ouvertes, error } = await lecture.order("created_at", { ascending: false }).limit(500);
    const deja = !error ? tacheIdentique((ouvertes ?? []) as TacheTri[], nouvelle) : null;
    if (deja) {
      const maj = nouvelle.source === "opticien" ? null : miseAJourDoublon(deja, nouvelle, o.garder);
      if (maj) {
        await db.from("taches").update(maj).eq("id", deja.id).eq("owner_id", ownerId).eq("statut", "a_faire").neq("source", "opticien");
      }
      return { id: deja.id, existante: true };
    }
  } catch { /* lecture impossible : la tâche est créée, mieux vaut un doublon qu'une tâche perdue */ }
  const ligne: Record<string, unknown> = {
    owner_id: ownerId, titre: nouvelle.titre, detail: nouvelle.detail ?? "", type: nouvelle.type, source: nouvelle.source, dossier_id: dossierId,
  };
  if (nouvelle.facture_id) ligne.facture_id = nouvelle.facture_id;
  if (nouvelle.lien && Object.keys(nouvelle.lien).length) ligne.lien = nouvelle.lien;
  const { data, error } = await db.from("taches").insert(ligne).select("id").single();
  return { id: error ? null : (data?.id as string | undefined) ?? null, existante: false };
}

/**
 * Nettoyage léger de « À traiter », pour un magasin : les tâches ouvertes qui n'ont plus lieu d'être sont fermées
 * (règles de lib/taches-fermeture.ts). Idempotent ; les tâches de l'opticien ne sont jamais touchées. Une erreur
 * de lecture ne ferme rien. Rend le nombre de tâches fermées.
 */
export async function nettoyerTaches(db: Db, ownerId: string, quand = new Date()): Promise<number> {
  try {
    const { data, error } = await db.from("taches").select(COLONNES).eq("owner_id", ownerId).eq("statut", "a_faire")
      .order("created_at", { ascending: false }).limit(300);
    if (error || !data?.length) return 0;
    const taches = (data as TacheTri[]).filter((t) => t.source !== "opticien");
    const idsMissions = [...new Set(taches.map(missionDeTache).filter((x): x is string => !!x))];
    const idsDossiers = [...new Set(taches.map((t) => t.dossier_id).filter((x): x is string => !!x))];
    const vide = Promise.resolve({ data: [] as MissionTri[], error: null });
    const colonnes = "id, statut, dossier_id, titre, created_at, updated_at";
    const [liees, duDossier, reussie] = await Promise.all([
      idsMissions.length ? db.from("missions").select(colonnes).eq("owner_id", ownerId).in("id", idsMissions) : vide,
      idsDossiers.length ? db.from("missions").select(colonnes).eq("owner_id", ownerId).in("dossier_id", idsDossiers).order("created_at", { ascending: false }).limit(1000) : vide,
      db.from("missions").select("updated_at").eq("owner_id", ownerId).eq("statut", "terminee").order("updated_at", { ascending: false }).limit(1),
    ]);
    if (duDossier.error) return 0;
    const missions = new Map<string, MissionTri>([...(duDossier.data ?? []), ...(liees.data ?? [])].map((m) => [m.id as string, m as MissionTri]));
    const fermetures = fermeturesAutomatiques(taches, missions, {
      missionsConnues: !liees.error,
      derniereReussite: reussie.error ? null : ((reussie.data?.[0]?.updated_at as string | undefined) ?? null),
    });
    return fermetures.length ? await appliquerFermetures(db, ownerId, taches, fermetures, quand) : 0;
  } catch {
    return 0;
  }
}
