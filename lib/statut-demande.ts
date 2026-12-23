// État de l'envoi d'une demande de prise en charge, tel qu'il s'affiche dans la fiche dossier.
// Fonctions pures : aucune lecture en base, aucune écriture. La règle centrale du cahier :
// sans preuve de dépôt, un envoi n'est jamais affiché « Envoyé ».
//
// Convention commune aux lots (sans changer la base) dans `prises_en_charge.details` :
//   details.etat_envoi = "prepare" | "attente_verification" | "envoi_a_verifier" | "envoye"
//   details.preuve     = { type: "numero" | "capture" | "document", valeur, date }

export const ETATS_ENVOI = ["prepare", "attente_verification", "envoi_a_verifier", "envoye", "accord_recu"] as const;
export type EtatEnvoi = (typeof ETATS_ENVOI)[number];

/** Les cinq libellés du cahier, mot pour mot. */
export const LIBELLE_ETAT_ENVOI: Record<EtatEnvoi, string> = {
  prepare: "Préparé",
  attente_verification: "En attente de vérification",
  envoi_a_verifier: "Envoi à vérifier",
  envoye: "Envoyé",
  accord_recu: "Accord reçu",
};

export type PreuveDepot = { type: "numero" | "capture" | "document"; valeur: string; date: string | null };

const TYPES_PREUVE = ["numero", "capture", "document"] as const;
export const LIBELLE_PREUVE: Record<PreuveDepot["type"], string> = {
  numero: "Numéro de dépôt", capture: "Capture d’écran", document: "Document",
};

const objet = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** Preuve de dépôt enregistrée avec la demande. Une preuve sans type connu ou sans valeur ne compte pas. */
export function lirePreuve(details: unknown): PreuveDepot | null {
  const p = objet(objet(details).preuve);
  const type = TYPES_PREUVE.find((t) => t === p.type);
  const valeur = typeof p.valeur === "string" ? p.valeur.trim() : typeof p.valeur === "number" ? String(p.valeur) : "";
  if (!type || !valeur) return null;
  return { type, valeur, date: typeof p.date === "string" && p.date.trim() ? p.date : null };
}

/** État écrit par le site dans `details.etat_envoi` (null si absent ou inconnu). */
export function etatEnvoiDeclare(details: unknown): Exclude<EtatEnvoi, "accord_recu"> | null {
  const v = objet(details).etat_envoi;
  return v === "prepare" || v === "attente_verification" || v === "envoi_a_verifier" || v === "envoye" ? v : null;
}

export type DemandeEnvoi = { statut: string; details?: unknown };
/** Dernière mission du robot reliée à la demande (`missions.pec_id`), s'il y en a une. */
export type MissionEnvoi = { statut: string; repriseAVerifier?: boolean };

export type BilanEnvoi = {
  /** null : la demande est refusée ou annulée, les cinq états d'envoi ne s'appliquent plus. */
  etat: EtatEnvoi | null;
  libelle: string | null;
  /** Couleur de la pastille (classes existantes de `.chip`). */
  ton: "" | "attention" | "succes";
  /** Phrase simple qui dit pourquoi cet état est affiché et quoi faire. */
  explication: string;
  preuve: PreuveDepot | null;
};

// La mission s'est arrêtée sans que l'on sache si le dépôt a eu lieu
const MISSION_ARRETEE = ["terminee", "echec", "annulee"];
// La mission attend l'opticien avant d'aller plus loin
const MISSION_ATTEND = ["a_valider", "besoin_humain", "prise_en_main", "attente_document", "pause_budget"];

/**
 * L'état d'envoi affiché pour une demande, à partir de ce qui est enregistré : statut de la demande,
 * `details.etat_envoi`, `details.preuve` et état de la mission liée.
 *
 * Ordre des règles :
 *  1. « accordee » → « Accord reçu ».
 *  2. refusée ou annulée → aucun état d'envoi (le statut de la demande suffit).
 *  3. envoi déclaré (statut « envoyee » ou etat_envoi « envoye ») → « Envoyé » seulement avec une preuve,
 *     sinon « Envoi à vérifier ».
 *  4. état écrit par le site (« envoi_a_verifier », « attente_verification », « prepare »).
 *  5. sinon, déduit de la mission liée : arrêtée sans preuve → « Envoi à vérifier » ;
 *     en attente de l'opticien → « En attente de vérification » ; sinon « Préparé ».
 */
export function etatEnvoi(demande: DemandeEnvoi, mission?: MissionEnvoi | null): BilanEnvoi {
  const preuve = lirePreuve(demande.details);
  const rendre = (etat: EtatEnvoi, explication: string): BilanEnvoi => ({
    etat, libelle: LIBELLE_ETAT_ENVOI[etat], explication, preuve,
    ton: etat === "accord_recu" || etat === "envoye" ? "succes" : etat === "prepare" ? "" : "attention",
  });

  if (demande.statut === "accordee") return rendre("accord_recu", "La réponse de l’organisme est enregistrée.");
  if (["refusee", "annulation_demandee", "annulee"].includes(demande.statut)) {
    return { etat: null, libelle: null, ton: "", explication: "", preuve };
  }

  const declare = etatEnvoiDeclare(demande.details);
  if (demande.statut === "envoyee" || declare === "envoye") {
    return preuve
      ? rendre("envoye", "Le dépôt est prouvé. La réponse de l’organisme est attendue.")
      : rendre("envoi_a_verifier", "L’envoi est noté, mais aucune preuve de dépôt n’est enregistrée. Vérifiez sur la plateforme avant tout nouvel envoi.");
  }
  if (declare === "envoi_a_verifier" || mission?.repriseAVerifier) {
    return rendre("envoi_a_verifier", "Miya ne sait pas si la demande est bien partie. Vérifiez sur la plateforme avant tout nouvel envoi.");
  }
  if (declare === "attente_verification") {
    return rendre("attente_verification", "La demande est prête. Elle attend votre vérification avant de partir.");
  }
  if (declare === "prepare") return rendre("prepare", "La demande est prête. Rien n’est encore parti.");

  if (mission && MISSION_ARRETEE.includes(mission.statut)) {
    return rendre("envoi_a_verifier", "La mission de Miya s’est arrêtée sans preuve de dépôt. Vérifiez sur la plateforme avant tout nouvel envoi.");
  }
  // Mission en pause (lib/mission-pause.ts) : elle a peut-être commencé, rien n'est noté comme envoyé
  if (mission?.statut === "en_pause") {
    return rendre("attente_verification", "La mission de Miya est en pause. Rien n’est noté comme envoyé : cliquez sur « Reprendre » pour qu’elle continue.");
  }
  if (mission && MISSION_ATTEND.includes(mission.statut)) {
    return rendre("attente_verification", mission.statut === "a_valider"
      ? "La mission attend votre validation avant de partir."
      : "Miya s’est arrêtée et attend votre réponse. Rien n’est noté comme envoyé.");
  }
  return rendre("prepare", mission ? "Miya s’en occupe. Rien n’est encore noté comme envoyé." : "La demande est prête. Rien n’est encore parti.");
}
