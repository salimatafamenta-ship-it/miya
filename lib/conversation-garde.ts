// Garde-fous de la conversation d'un dossier (cahier : « Conversation avec Miya ») :
// - annuler une prise en charge, annuler une commande ou modifier une facture déjà émise demande une
//   confirmation explicite de l'opticien, valable une seule fois ;
// - « Où en est ma PEC ? » affiche le dernier résultat connu, sans relancer la demande.
// Fonctions pures : aucune lecture de base ici.
import { etatEnvoi } from "./statut-demande";

export type OperationSensible = "annuler_pec" | "annuler_commande" | "modifier_facture";
const LIBELLE_SENSIBLE: Record<OperationSensible, string> = {
  annuler_pec: "annuler une prise en charge",
  annuler_commande: "annuler une commande",
  modifier_facture: "modifier une facture déjà émise",
};

/** Texte comparé sans majuscules ni accents. */
const simple = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’']/g, " ");

/** L'opération sensible qu'un texte demande, ou null. */
export function operationSensible(texte: string | null | undefined): OperationSensible | null {
  const t = simple(texte ?? "");
  const annule = /\bannul/.test(t);
  if (annule && /\b(pec|prise en charge|prises en charge|accord)\b/.test(t)) return "annuler_pec";
  if ((annule || /\b(stoppe|arrete|decommande)/.test(t)) && /\bcommande/.test(t)) return "annuler_commande";
  if (/\b(modifi|corrig|rectifi|refai|annul)/.test(t) && /\bfactur/.test(t)) return "modifier_facture";
  return null;
}

/** Ce que Miya a décidé de faire après avoir lu le message (le strict nécessaire pour juger). */
export type DecisionConversation = {
  action: string; agentId?: string | null; entrees?: Record<string, string>; consigne?: string | null;
  /** Titre de la tâche lancée (action « tache_miya ») ou type de la mission relancée. */
  tacheTitre?: string | null; typeMission?: string | null;
};

/**
 * L'opération sensible que la décision engagerait, ou null. « aucune » n'engage rien. Le message de l'opticien
 * compte autant que l'action choisie : une consigne « annule la PEC » envoyée au robot est aussi une annulation.
 */
export function sensibleDeLaDecision(commentaire: string, d: DecisionConversation): OperationSensible | null {
  if (d.action === "aucune") return null;
  if (d.action === "agent" && d.agentId === "prise_en_charge" && /annul/i.test(d.entrees?.operation ?? "")) return "annuler_pec";
  if (d.action === "relancer_mission" && d.typeMission === "annuler_pec") return "annuler_pec";
  return operationSensible(d.tacheTitre) ?? operationSensible(d.consigne) ?? operationSensible(commentaire);
}

/** Marque des messages de Miya qui demandent une confirmation (colonne agent_id du fil). */
export const AGENT_CONFIRMATION = "confirmation";

export function messageConfirmation(op: OperationSensible): string {
  return `Confirmation nécessaire : votre demande revient à ${LIBELLE_SENSIBLE[op]}. Je n'ai rien fait. ` +
    "Si c'est bien ce que vous voulez, répondez « Je confirme ». Cette confirmation ne vaudra que pour cette demande.";
}

export const estConfirmation = (texte: string) => /^\s*(oui\s*[,.!]?\s*)?je confirme\b/i.test(texte);

/**
 * La confirmation est valable si l'opticien écrit « Je confirme » juste après la demande de confirmation de Miya,
 * sans autre message entre les deux. Elle ne vaut qu'une fois : le message suivant ne la suit plus directement.
 * fil : les derniers messages du dossier, du plus récent au plus ancien, le message de l'opticien en premier.
 */
export function confirmationValide(commentaire: string, fil: readonly { auteur: string; agent_id?: string | null }[]): boolean {
  if (!estConfirmation(commentaire)) return false;
  const precedent = fil[1];
  return !!precedent && precedent.auteur === "ia" && precedent.agent_id === AGENT_CONFIRMATION;
}

/**
 * « Où en est ma PEC ? » : une vraie question sur la demande, sans rien demander de faire ni rien apporter.
 * Un message qui donne une information (« Statut : accord reçu, n° 45879 ») n'est pas une question : il suit le
 * chemin normal, qui enregistre ce qu'il apprend.
 */
export function questionSuiviPec(texte: string): boolean {
  const t = simple(texte).trim();
  const question = /\b(ou en est|ou en sont|ou ca en est|statut|etat|des nouvelles|avancement|on en est ou|ca en est ou)\b/.test(t);
  const sujet = /\b(pec|prise en charge|demande|accord|mutuelle)\b/.test(t);
  const ordre = /\b(relance|renvoie|renvoyer|envoie|envoyer|refai|refaire|annul|lance|lancer|fais|faire|recommence|modifi|corrig)/.test(t);
  // Forme de question : un point d'interrogation final, ou une tournure interrogative en tête
  const forme = /\?\s*$/.test(t) || /^(ou en|ou ca en|on en est|ca en est|des nouvelles\s*$)/.test(t);
  // Une information apportée : un chiffre, deux-points, ou une réponse déjà reçue
  const information = /\d|:|\b(recue?|accordee?s?|refusee?s?|arrivee?)\b/.test(t);
  return question && sujet && !ordre && forme && !information;
}

export type PecSuivie = {
  statut: string; numero_pec?: string | null; organisme?: string | null; plateforme?: string | null;
  montant_demande?: number | string | null; montant_accorde?: number | string | null; date_validite?: string | null;
  motif?: string | null; details?: unknown; updated_at?: string | null;
};
export type MissionSuivie = { statut: string; resultat?: unknown; donnees?: unknown };

const STATUT_PEC: Record<string, string> = {
  a_envoyer: "à envoyer", envoyee: "notée envoyée", accordee: "accordée", refusee: "refusée",
  annulation_demandee: "annulation demandée", annulee: "annulée",
};
const STATUT_MISSION: Record<string, string> = {
  a_valider: "attend votre validation", en_attente: "en attente du robot", en_cours: "en cours", prise_en_main: "en prise en main",
  terminee: "terminée", echec: "arrêtée en échec", besoin_humain: "attend votre réponse", attente_document: "attend un document",
  annulee: "annulée", pause_budget: "en pause (budget)", en_pause: "en pause",
};
const jour = (d?: string | null) => (d ? new Date(d).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" }) : "");

/** La réponse à « Où en est ma PEC ? » : le dernier résultat enregistré, et la phrase qui dit que rien n'est relancé. */
export function reponseSuiviPec(pec: PecSuivie | null, mission: MissionSuivie | null): string {
  if (!pec) {
    return "Aucune demande de prise en charge n'est enregistrée sur ce dossier. Je ne lance rien : " +
      "si vous voulez que je la fasse, demandez-le-moi.";
  }
  const repriseAVerifier = !!(mission?.donnees && typeof mission.donnees === "object" &&
    (mission.donnees as { reprise?: { attente_verification?: unknown } }).reprise?.attente_verification);
  const bilan = etatEnvoi({ statut: pec.statut, details: pec.details }, mission ? { statut: mission.statut, repriseAVerifier } : null);
  const raison = mission?.resultat && typeof mission.resultat === "object"
    ? String((mission.resultat as { resume?: unknown; raison?: unknown }).resume ?? (mission.resultat as { raison?: unknown }).raison ?? "").trim() : "";
  const morceaux = [
    `Dernier résultat enregistré pour la demande de prise en charge${pec.organisme ? ` ${pec.organisme}` : ""}${pec.plateforme ? ` (${pec.plateforme})` : ""} : ` +
      `${STATUT_PEC[pec.statut] ?? pec.statut}${bilan.libelle ? ` · ${bilan.libelle}` : ""}` +
      `${pec.numero_pec ? ` · n° ${pec.numero_pec}` : ""}` +
      `${pec.montant_demande != null && pec.montant_demande !== "" ? ` · demandé ${pec.montant_demande} €` : ""}` +
      `${pec.montant_accorde != null && pec.montant_accorde !== "" ? ` · accordé ${pec.montant_accorde} €` : ""}` +
      `${pec.date_validite ? ` · valable jusqu'au ${jour(pec.date_validite)}` : ""}` +
      `${pec.motif ? ` · motif : ${pec.motif}` : ""}` +
      `${pec.updated_at ? ` (mis à jour le ${jour(pec.updated_at)})` : ""}.`,
    bilan.explication,
    mission ? `Mission de Miya : ${STATUT_MISSION[mission.statut] ?? mission.statut}${raison ? ` — ${raison.slice(0, 300)}` : ""}.` : "",
    "Je n'ai rien relancé.",
  ];
  return morceaux.filter(Boolean).join(" ");
}
