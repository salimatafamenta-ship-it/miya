// Fermeture automatique des tâches qui n'ont plus lieu d'être (sans rien supprimer : statut « fait », avec
// lien.ferme_auto = true et lien.raison en clair). Une tâche ajoutée par l'opticien n'est JAMAIS fermée ici.
// Module pur, sans dépendance : il sert au nettoyage de « À traiter », aux créations du site et au robot.
import {
  ATTEND_LA_MAIN, ENVOI_A_VERIFIER, SEUIL_BUDGET, essaisSuivants, genreTacheMission, lienDe, missionDeTache, serviceBloque, titreNormalise,
  type MissionTri, type TacheTri,
} from "./taches-priorite";

export type Fermeture = { id: string; raison: string };

/** Statuts d'une mission repartie (relancée, reprise) : son ancien état n'est plus d'actualité. */
const REPARTIE = ["en_attente", "en_cours", "prise_en_main"];
/** Alerte du créateur sur le plafond d'un AUTRE magasin : la réussite d'une mission du créateur ne la règle pas. */
const PLAFOND_MAGASIN = /plafond d.un magasin atteint/i;
/** Types de tâches qui suivent une mission (lien.mission_id). */
export const TYPES_MISSION = ["mission", "prise_en_main", "validation"] as const;

const temps = (s: string | null | undefined) => {
  const n = s ? Date.parse(s) : NaN;
  return Number.isFinite(n) ? n : 0;
};
const jour = (s: string) => new Date(s).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "Europe/Paris" });

/** Le lien d'une tâche fermée par Miya : le lien d'origine gardé, avec la raison en clair. */
export function lienFerme(lien: unknown, raison: string, quand: string): Record<string, unknown> {
  return { ...lienDe({ lien }), ferme_auto: true, raison, ferme_le: quand };
}

/** Une tâche qu'aucune règle automatique ne peut fermer : ajoutée par l'opticien, ou déjà faite. */
const intouchable = (t: TacheTri) => t.source === "opticien" || (t.statut != null && t.statut !== "a_faire");

/**
 * Ce qu'une mission rend inutile parmi ses tâches ouvertes, d'après son état actuel (ou son absence).
 * « missions » : celles du magasin lues pour ces tâches (et celles des mêmes dossiers, pour les essais suivants).
 */
function raisonMission(t: TacheTri, missions: ReadonlyMap<string, MissionTri>, missionsConnues: boolean): string | null {
  const id = missionDeTache(t);
  if (!id || !(TYPES_MISSION as readonly string[]).includes(t.type)) return null;
  const m = missions.get(id);
  if (!m) return missionsConnues ? "La mission liée n’existe plus." : null;
  // Un résultat (envoi à vérifier, prise en charge refusée, « À vous : … ») reste ouvert même si la mission est
  // arrêtée ou relancée : le robot le crée justement à l'arrêt, et l'opticien doit le lire
  if (t.type === "mission" && genreTacheMission(t.titre) === "resultat") return null;
  if (m.statut === "annulee") return "La mission a été arrêtée.";
  const etat = t.type !== "mission" || genreTacheMission(t.titre) === "etat";
  // Un essai plus récent de la même demande (même dossier, même titre) a abouti : l'échec ou l'aide d'avant est réglé
  const reussi = etat ? essaisSuivants(m, missions.values()).find((x) => x.statut === "terminee") : undefined;
  if (reussi) return `Un essai plus récent de « ${m.titre ?? "cette mission"} » a abouti.`;
  if (t.type === "prise_en_main") {
    if ((ATTEND_LA_MAIN as readonly string[]).includes(m.statut)) return null;
    return m.statut === "terminee" ? "La mission est terminée." : "Miya n’attend plus votre main sur cette mission.";
  }
  if (t.type === "validation") return ["en_cours", "prise_en_main"].includes(m.statut) ? null : "Miya n’attend plus votre validation sur cette mission.";
  if (REPARTIE.includes(m.statut)) return "La mission a été relancée.";
  if (m.statut === "terminee" && etat) return "La mission est terminée.";
  return null;
}

/**
 * Les tâches ouvertes à fermer, avec leur raison (une seule raison par tâche, idempotent : une tâche fermée n'est
 * plus relue). Règles :
 * - une mission arrêtée, relancée, terminée (tâches d'état seulement), supprimée, ou dont un essai plus récent du
 *   même dossier et du même titre a abouti : ses tâches d'échec, d'aide et de prise en main sont fermées ;
 * - une seule tâche d'état ouverte par mission, et une seule prise en main : la plus récente reste ;
 * - un résultat de mission (envoi à vérifier, refus…) n'est fermé que si la mission n'existe plus ;
 * - doublons : même dossier, même titre normalisé et même objet (mission, e-mail, bon, document…), la plus récente reste ;
 * - une seule synthèse et un seul seuil de budget ouverts : le plus récent reste ;
 * - alerte « service bloqué » du magasin (IA indisponible, budget atteint…), sans mission : fermée quand une mission
 *   du magasin a abouti depuis (jamais l'alerte « plafond d'un magasin atteint », qui concerne un autre magasin).
 * « missionsConnues » : la lecture des missions liées a réussi (sinon une mission absente n'est pas dite supprimée).
 * « derniereReussite » : date de la dernière mission terminée du magasin, ou null.
 */
export function fermeturesAutomatiques(
  taches: readonly TacheTri[], missions: ReadonlyMap<string, MissionTri>,
  o: { missionsConnues: boolean; derniereReussite?: string | null },
): Fermeture[] {
  const fermees = new Map<string, string>();
  const ouvertes = () => taches.filter((t) => !intouchable(t) && !fermees.has(t.id));
  const fermer = (t: TacheTri, raison: string) => { if (!fermees.has(t.id)) fermees.set(t.id, raison); };

  for (const t of ouvertes()) {
    const raison = raisonMission(t, missions, o.missionsConnues);
    if (raison) fermer(t, raison);
  }

  // Une seule par clé : la plus récente reste, les autres sont fermées avec la raison donnée
  const garderLaPlusRecente = (cle: (t: TacheTri) => string | null, raison: string) => {
    const vues = new Set<string>();
    for (const t of [...ouvertes()].sort((a, b) => temps(b.created_at) - temps(a.created_at))) {
      const k = cle(t);
      if (k === null) continue;
      if (vues.has(k)) fermer(t, raison); else vues.add(k);
    }
  };
  garderLaPlusRecente((t) => t.type === "mission" && missionDeTache(t) && genreTacheMission(t.titre) === "etat" ? `etat:${missionDeTache(t)}` : null,
    "Remplacée par un état plus récent de la même mission.");
  garderLaPlusRecente((t) => t.type === "prise_en_main" && missionDeTache(t) ? `main:${missionDeTache(t)}` : null,
    "Remplacée par une demande plus récente sur la même mission.");
  garderLaPlusRecente(cleDoublon, "Doublon : la même tâche est déjà ouverte.");
  garderLaPlusRecente((t) => t.type === "synthese" ? "synthese" : null, "Une synthèse plus récente la remplace.");
  garderLaPlusRecente((t) => SEUIL_BUDGET.test(titreNormalise(t.titre)) ? "seuil" : null, "Un seuil de budget plus récent la remplace.");

  if (o.derniereReussite) {
    for (const t of ouvertes()) {
      if (t.type === "blocage" && !missionDeTache(t) && !PLAFOND_MAGASIN.test(titreNormalise(t.titre)) && serviceBloque(t)
        && temps(t.created_at) < temps(o.derniereReussite)) {
        fermer(t, `Le service a refonctionné depuis : une mission s’est terminée le ${jour(o.derniereReussite)}.`);
      }
    }
  }
  return [...fermees].map(([id, raison]) => ({ id, raison }));
}

/**
 * Les tâches ouvertes de missions réglées (le dossier a avancé sans elles, ou l'opticien a dit « C'est réglé ») :
 * leurs tâches d'état (échec, besoin de vous, document attendu…) et de prise en main sont fermées, avec la raison du
 * réglage. Jamais une tâche de l'opticien, ni un résultat (envoi à vérifier, prise en charge refusée…).
 * « reglees » : mission → raison, calculé par l'appelant avec la règle de la fiche du dossier (lib/fiche-dossier.ts,
 * missionReglee) ; ce module reste sans dépendance.
 */
export function fermeturesMissionsReglees(taches: readonly TacheTri[], reglees: ReadonlyMap<string, string>): Fermeture[] {
  return taches.flatMap((t) => {
    const id = missionDeTache(t);
    const raison = id ? reglees.get(id) : undefined;
    if (!raison || intouchable(t) || !(TYPES_MISSION as readonly string[]).includes(t.type)) return [];
    if (t.type === "mission" && genreTacheMission(t.titre) !== "etat") return [];
    return [{ id: t.id, raison }];
  });
}

/**
 * Les tâches d'une mission à fermer quand elle est relancée ou arrêtée par l'opticien (« tout » : ses tâches d'état
 * et de prise en main, jamais un résultat comme « envoi à vérifier » ou « prise en charge refusée »), quand
 * l'opticien a vérifié l'envoi incertain (« verifie » : les mêmes, plus « envoi à vérifier »), ou quand une nouvelle
 * tâche d'état arrive (« etat » : seulement ses tâches d'état).
 */
export function tachesDeMissionAFermer(taches: readonly TacheTri[], missionId: string, portee: "tout" | "etat" | "verifie"): TacheTri[] {
  return taches.filter((t) => {
    if (intouchable(t) || missionDeTache(t) !== missionId || !(TYPES_MISSION as readonly string[]).includes(t.type)) return false;
    if (t.type !== "mission") return portee !== "etat";
    if (genreTacheMission(t.titre) === "etat") return true;
    return portee === "verifie" && ENVOI_A_VERIFIER.test(titreNormalise(t.titre));
  });
}

/**
 * Ce sur quoi porte une tâche, au-delà de son titre : sa mission, son e-mail, son document, son bon de livraison
 * ou sa vérification (run_id), sa facture. Deux tâches au même titre sur deux objets différents ne sont pas des
 * doublons (deux bons de 5 montures, deux e-mails au même objet, deux documents à scanner).
 * La demande de prise en charge (pec_id) n'en fait pas partie : refaite pour le même organisme et le même client,
 * elle remplace la précédente dans la même tâche (voir miseAJourDoublon).
 */
export function objetDeTache(t: { type: string; lien?: unknown; facture_id?: string | null }): string {
  const l = lienDe(t);
  const id = (k: string) => (typeof l[k] === "string" ? l[k] as string : "");
  const run = t.type === "stock" || t.type === "verification" || l.stock != null ? id("run_id") : "";
  return [id("mission_id"), id("email_id"), id("document_id"), run, t.facture_id ?? ""].join("|");
}

/** L'identité d'une tâche ouverte pour l'anti-doublon : dossier, titre normalisé et objet. */
export function cleDoublon(t: { titre: string; type: string; dossier_id?: string | null; lien?: unknown; facture_id?: string | null }): string {
  return `${t.dossier_id ?? ""}|${titreNormalise(t.titre)}|${objetDeTache(t)}`;
}

/**
 * La tâche ouverte identique à une nouvelle, ou null : même dossier, même titre normalisé, même objet.
 * Une tâche ajoutée à la main par l'opticien n'est un doublon que d'une tâche à lui au même titre ET au même détail
 * (double clic) : sinon elle est créée, même si Miya a une tâche au même titre.
 */
export function tacheIdentique<T extends TacheTri>(taches: readonly T[], nouvelle: { titre: string; type?: string; source?: string; detail?: string | null; dossier_id?: string | null; lien?: unknown; facture_id?: string | null }): T | null {
  const cle = cleDoublon({ ...nouvelle, type: nouvelle.type ?? "" });
  const opticien = nouvelle.source === "opticien";
  return taches.find((x) => (x.statut == null || x.statut === "a_faire") && cleDoublon(x) === cle
    && (!opticien || (x.source === "opticien" && (x.detail ?? "").trim() === (nouvelle.detail ?? "").trim()))) ?? null;
}

/** L'id de la tâche ouverte identique à une nouvelle (voir tacheIdentique), ou null. */
export function doublonOuvert(taches: readonly TacheTri[], nouvelle: Parameters<typeof tacheIdentique>[1]): string | null {
  return tacheIdentique(taches, nouvelle)?.id ?? null;
}

/**
 * Ce qu'il faut écrire sur la tâche déjà ouverte quand Miya en crée une identique, ou null s'il n'y a rien à
 * changer : le nouveau détail (le brouillon, le montant ou le motif le plus récent) et le lien complété par le
 * nouveau (pec_id, brouillon…). « garder » : la tâche ouverte reste telle quelle. Une tâche de l'opticien n'est
 * jamais modifiée.
 */
export function miseAJourDoublon(
  existante: TacheTri, nouvelle: { detail?: string | null; lien?: Record<string, unknown> | null },
  garder = false,
): Record<string, unknown> | null {
  if (garder || existante.source === "opticien") return null;
  const maj: Record<string, unknown> = {};
  const neuf = (nouvelle.detail ?? "").trim();
  if (neuf && neuf !== (existante.detail ?? "").trim()) maj.detail = neuf;
  if (nouvelle.lien && Object.keys(nouvelle.lien).length) {
    const lien = { ...lienDe(existante), ...nouvelle.lien };
    if (JSON.stringify(lien) !== JSON.stringify(lienDe(existante))) maj.lien = lien;
  }
  return Object.keys(maj).length ? maj : null;
}
