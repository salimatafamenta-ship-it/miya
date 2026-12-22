// Priorité des tâches de « À traiter » : trois niveaux simples, calculés à l'affichage (rien n'est écrit en base).
// - « Urgent » : Miya attend votre main sur une mission qui attend encore, ou le service est bloqué ;
// - « À faire » : ce que l'opticien doit faire sur un dossier (dernier essai d'une mission, accès, document…) ;
// - « Pour information » : synthèses, seuils de budget non bloquants, suggestions de la conversation.
// Module pur, sans dépendance : il est aussi lu par le robot (worker/robot.ts) et par lib/taches-fermeture.ts.

export type NiveauTache = "urgent" | "a_faire" | "information";

export const NIVEAUX_TACHE: readonly { id: NiveauTache; libelle: string; aide: string }[] = [
  { id: "urgent", libelle: "Urgent", aide: "Miya attend votre main, ou le service est bloqué." },
  { id: "a_faire", libelle: "À faire", aide: "Ce que vous devez faire sur un dossier." },
  { id: "information", libelle: "Pour information", aide: "Synthèses, alertes de budget et suggestions de Miya : rien ne presse." },
];

/** Une tâche telle que lue dans la table taches (colonnes utiles au tri). */
export type TacheTri = {
  id: string; titre: string; type: string; created_at: string;
  detail?: string | null; source?: string | null; lien?: unknown; dossier_id?: string | null; statut?: string | null;
  facture_id?: string | null;
};

/** Une mission telle que lue dans la table missions (colonnes utiles au tri). */
export type MissionTri = {
  id: string; statut: string; dossier_id?: string | null; titre?: string | null; created_at?: string | null; updated_at?: string | null;
};

/** Statuts où une mission attend l'opticien (prise en main, aide demandée). */
export const ATTEND_LA_MAIN = ["prise_en_main", "besoin_humain"] as const;

/** Le lien d'une tâche, toujours un objet (null et valeurs inattendues donnent {}). */
export function lienDe(t: { lien?: unknown }): Record<string, unknown> {
  return t.lien && typeof t.lien === "object" && !Array.isArray(t.lien) ? t.lien as Record<string, unknown> : {};
}

/** La mission d'une tâche (lien.mission_id), ou null. */
export function missionDeTache(t: { lien?: unknown }): string | null {
  const id = lienDe(t).mission_id;
  return typeof id === "string" && id ? id : null;
}

/** Le titre sans emoji, sans majuscules ni espaces en trop : deux tâches au même titre normalisé sont identiques. */
export function titreNormalise(titre: string | null | undefined): string {
  return (titre ?? "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, " ")
    .normalize("NFC").toLowerCase().replace(/[’`]/g, "'")
    .replace(/\s+/g, " ").trim().replace(/[\s.!…]+$/u, "");
}

/** Le service Miya est bloqué : IA indisponible, appels bloqués par le budget, plafond d'un magasin atteint. */
export const SERVICE_BLOQUE = /ia indisponible|momentanément indisponible|appels bloqués|plafond d.un magasin atteint|budget ia atteint/i;
/** Types de tâches où un titre « service bloqué » vient bien de Miya (pas d'un e-mail ou d'une conversation, au titre libre). */
export const TYPES_SERVICE = ["blocage", "mission"] as const;
/** Une alerte de service bloqué : titre reconnu, sur une tâche d'alerte ou de mission seulement. */
export const serviceBloque = (t: { type: string; titre: string }) =>
  (TYPES_SERVICE as readonly string[]).includes(t.type) && SERVICE_BLOQUE.test(titreNormalise(t.titre));
/** Seuil de budget franchi (50 %, 80 %…) : rien n'est bloqué. */
export const SEUIL_BUDGET = /budget ia\s*:\s*\d+\s*%\s*atteint/i;
/** Tâches de résultat d'une mission (à garder quand la mission se termine) ; les autres décrivent son état. */
const RESULTAT_MISSION = /prise en charge refusée|envoi à vérifier|document de la plateforme non récupéré|^à vous\s*:/i;
/** Envoi au résultat incertain : seule la vérification de l'opticien (« J'ai vérifié, reprendre ») le règle. */
export const ENVOI_A_VERIFIER = /envoi à vérifier/i;
/** Tâches « autre » qui ne viennent pas de la conversation du dossier. */
const AUTRE_UTILE = /à faire par vous|relance j\+|ordonnance à scanner|préparer la suite/i;

/**
 * Genre d'une tâche de mission : « etat » (échec, aide demandée, à valider, en pause, document manquant…) décrit où
 * en est la mission et n'a plus lieu d'être quand elle repart ou aboutit ; « resultat » (prise en charge refusée,
 * envoi à vérifier, document non récupéré, « À vous : … ») reste utile après la fin de la mission.
 */
export function genreTacheMission(titre: string): "etat" | "resultat" {
  return RESULTAT_MISSION.test(titreNormalise(titre)) ? "resultat" : "etat";
}

const temps = (s: string | null | undefined) => {
  const n = s ? Date.parse(s) : NaN;
  return Number.isFinite(n) ? n : 0;
};

/** Même genre de mission : même dossier et même titre (essais successifs d'une même demande). */
export function memeGenre(a: MissionTri, b: MissionTri): boolean {
  return !!a.dossier_id && a.dossier_id === b.dossier_id && titreNormalise(a.titre) === titreNormalise(b.titre);
}

/** Les missions plus récentes du même dossier et du même titre que m (essais suivants), la plus récente d'abord. */
export function essaisSuivants(m: MissionTri, missions: Iterable<MissionTri>): MissionTri[] {
  const suivants: MissionTri[] = [];
  for (const x of missions) if (x.id !== m.id && memeGenre(m, x) && temps(x.created_at) > temps(m.created_at)) suivants.push(x);
  return suivants.sort((a, b) => temps(b.created_at) - temps(a.created_at));
}

/** Ancienne tâche de la conversation du dossier (avant lien.origine) : créée par Miya, sans détail ni lien. */
function suggestionAncienne(t: TacheTri): boolean {
  return t.type === "autre" && (t.source ?? "agent") === "agent" && !(t.detail ?? "").trim()
    && !Object.keys(lienDe(t)).length && !AUTRE_UTILE.test(titreNormalise(t.titre));
}

/**
 * Le niveau d'une tâche ouverte et la raison, en mots simples. « missions » : les missions du magasin lues pour
 * ces tâches (celles des liens et celles des mêmes dossiers, pour savoir quel essai est le dernier).
 */
export function niveauTache(t: TacheTri, missions: ReadonlyMap<string, MissionTri>): { niveau: NiveauTache; raison: string } {
  const titre = titreNormalise(t.titre);
  if (t.source === "opticien") return { niveau: "a_faire", raison: "Tâche que vous avez ajoutée" };
  if (t.type === "synthese") return { niveau: "information", raison: "Synthèse" };
  if (SEUIL_BUDGET.test(titre)) return { niveau: "information", raison: "Seuil de budget : rien n'est bloqué" };
  if (serviceBloque(t)) return { niveau: "urgent", raison: "Le service Miya est bloqué" };
  const idMission = missionDeTache(t);
  const m = idMission ? missions.get(idMission) : undefined;
  if (t.type === "prise_en_main" || t.type === "validation") {
    const attend = t.type === "validation" ? ["en_cours", "prise_en_main"] : ATTEND_LA_MAIN as readonly string[];
    return m && attend.includes(m.statut)
      ? { niveau: "urgent", raison: "Miya attend votre main" }
      : { niveau: "information", raison: "Miya n'attend plus votre main sur cette mission" };
  }
  if (t.type === "mission") {
    // Un essai plus récent rend l'état d'avant caduc ; un résultat (envoi à vérifier, refus…) reste à faire
    if (m && genreTacheMission(t.titre) === "etat" && essaisSuivants(m, missions.values()).length) {
      return { niveau: "information", raison: "Un essai plus récent de cette mission existe" };
    }
    if (m && ["terminee", "annulee"].includes(m.statut) && genreTacheMission(t.titre) === "etat") {
      return { niveau: "information", raison: m.statut === "terminee" ? "La mission est terminée" : "La mission a été arrêtée" };
    }
    return { niveau: "a_faire", raison: genreTacheMission(t.titre) === "resultat" ? "Résultat d'une mission à vérifier" : "Miya a besoin de vous sur cette mission" };
  }
  if (t.type === "autre") {
    const lien = lienDe(t);
    if (lien.origine === "conversation") {
      return lien.rappel === true ? { niveau: "a_faire", raison: "Rappel demandé dans la conversation" } : { niveau: "information", raison: "Suggestion de la conversation" };
    }
    if (suggestionAncienne(t)) return { niveau: "information", raison: "Suggestion de la conversation" };
  }
  if (t.type === "acces") return { niveau: "a_faire", raison: "Accès à vérifier" };
  if (t.type === "blocage") return { niveau: "a_faire", raison: "Miya n'a pas pu terminer" };
  return { niveau: "a_faire", raison: "À faire" };
}

export type TacheClassee<T extends TacheTri> = T & { niveau: NiveauTache; raison: string };
export type BlocDossier<T extends TacheTri> = { dossierId: string | null; taches: TacheClassee<T>[] };
export type GroupeTaches<T extends TacheTri> = { niveau: NiveauTache; libelle: string; aide: string; total: number; blocs: BlocDossier<T>[] };

/**
 * Les trois groupes, dans l'ordre « Urgent », « À faire », « Pour information » (un groupe vide est gardé, avec 0).
 * Dans un groupe, les tâches sont regroupées par dossier (les tâches sans dossier ensemble) ; le dossier à la tâche
 * la plus récente d'abord, et dans un dossier la plus récente d'abord.
 */
export function grouperTaches<T extends TacheTri>(taches: readonly T[], missions: ReadonlyMap<string, MissionTri>): GroupeTaches<T>[] {
  return NIVEAUX_TACHE.map(({ id, libelle, aide }) => {
    const classees = taches.map((t) => ({ ...t, ...niveauTache(t, missions) })).filter((t) => t.niveau === id)
      .sort((a, b) => temps(b.created_at) - temps(a.created_at));
    const blocs = new Map<string, BlocDossier<T>>();
    for (const t of classees) {
      const cle = t.dossier_id ?? "";
      const bloc = blocs.get(cle) ?? { dossierId: t.dossier_id ?? null, taches: [] };
      bloc.taches.push(t);
      blocs.set(cle, bloc);
    }
    // Les blocs gardent l'ordre de leur tâche la plus récente (ordre d'insertion de la Map)
    return { niveau: id, libelle, aide, total: classees.length, blocs: [...blocs.values()] };
  });
}
