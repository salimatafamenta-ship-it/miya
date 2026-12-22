// Fermeture automatique des tâches qui n'ont plus lieu d'être (sans rien supprimer : statut « fait », avec
// lien.ferme_auto = true et lien.raison en clair). Une tâche ajoutée par l'opticien n'est JAMAIS fermée ici.
// Module pur, sans dépendance : il sert au nettoyage de « À traiter », aux créations du site et au robot.
import {
  ATTEND_LA_MAIN, SEUIL_BUDGET, SERVICE_BLOQUE, essaisSuivants, genreTacheMission, lienDe, missionDeTache, titreNormalise,
  type MissionTri, type TacheTri,
} from "./taches-priorite";

export type Fermeture = { id: string; raison: string };

/** Statuts d'une mission repartie (relancée, reprise) : son ancien état n'est plus d'actualité. */
const REPARTIE = ["en_attente", "en_cours", "prise_en_main"];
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
 * - doublons : même dossier et même titre normalisé, la plus récente reste ;
 * - une seule synthèse et un seul seuil de budget ouverts : le plus récent reste ;
 * - service bloqué (IA indisponible, budget atteint…) : fermé quand une mission du magasin a abouti depuis.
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
  garderLaPlusRecente((t) => `${t.dossier_id ?? ""}|${titreNormalise(t.titre)}`, "Doublon : la même tâche est déjà ouverte.");
  garderLaPlusRecente((t) => t.type === "synthese" ? "synthese" : null, "Une synthèse plus récente la remplace.");
  garderLaPlusRecente((t) => SEUIL_BUDGET.test(titreNormalise(t.titre)) ? "seuil" : null, "Un seuil de budget plus récent la remplace.");

  if (o.derniereReussite) {
    for (const t of ouvertes()) {
      if (SERVICE_BLOQUE.test(titreNormalise(t.titre)) && temps(t.created_at) < temps(o.derniereReussite)) {
        fermer(t, `Le service a refonctionné depuis : une mission s’est terminée le ${jour(o.derniereReussite)}.`);
      }
    }
  }
  return [...fermees].map(([id, raison]) => ({ id, raison }));
}

/**
 * Les tâches d'une mission à fermer quand elle est relancée ou arrêtée par l'opticien (toutes ses tâches de mission
 * et de prise en main), ou quand une nouvelle tâche d'état arrive (« etat » : seulement ses tâches d'état).
 */
export function tachesDeMissionAFermer(taches: readonly TacheTri[], missionId: string, portee: "tout" | "etat"): TacheTri[] {
  return taches.filter((t) => !intouchable(t) && missionDeTache(t) === missionId && (TYPES_MISSION as readonly string[]).includes(t.type)
    && (portee === "tout" || (t.type === "mission" && genreTacheMission(t.titre) === "etat")));
}

/**
 * Une tâche ouverte identique (même dossier, même titre normalisé) existe-t-elle déjà ? Rend son id, ou null.
 * Pour une tâche de mission, seule une tâche de la même mission compte : le nouvel essai d'une demande garde sa tâche.
 */
export function doublonOuvert(taches: readonly TacheTri[], nouvelle: { titre: string; dossier_id?: string | null; lien?: unknown }): string | null {
  const titre = titreNormalise(nouvelle.titre);
  const mission = missionDeTache(nouvelle);
  const t = taches.find((x) => (x.statut == null || x.statut === "a_faire") && (x.dossier_id ?? null) === (nouvelle.dossier_id ?? null)
    && titreNormalise(x.titre) === titre && (!mission || missionDeTache(x) === mission));
  return t?.id ?? null;
}
