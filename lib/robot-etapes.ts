// Limite d'étapes d'une exécution de mission (robot, worker/robot.ts). Module pur, sans lecture de base, testé dans
// tests/robot-etapes.test.ts.
//
// Une étape est un tour de travail de Miya : elle regarde l'écran, puis fait un ou plusieurs gestes. Arrivée au bout
// de la limite sans avoir fini (ni fin, ni question, ni validation, ni arrêt…), la mission ne finit plus « en échec » :
// elle se met en pause (« en_pause », lib/mission-pause.ts) avec ce qui est déjà fait, gardé comme pour les autres
// pauses (lib/ia/reprise.ts), et l'opticien la fait continuer avec « Reprendre ». Elle ne repart jamais d'elle-même.

/**
 * Nombre maximal d'étapes d'une exécution, pour toutes les missions (le dossier de prise en charge complet compris).
 * Une mission reprise (« Reprendre ») a de nouveau droit à ce nombre d'étapes ; le budget de la mission reste le garde-fou
 * de la dépense.
 */
export const MAX_ETAPES_PAR_EXECUTION = 160;

/** Marque de cette pause (donnees.pause_par et resultat.pause), à côté de « page » et « poste » (lib/mission-pause.ts). */
export const PAUSE_ETAPES = "etapes";

/** Ce que l'opticien lit : raison de la mission, carte de la fiche du dossier, vue en direct (une seule phrase). */
export const RAISON_PAUSE_ETAPES =
  `Miya a fait ${MAX_ETAPES_PAR_EXECUTION} étapes sans finir : rien n'est perdu, cliquez sur « Reprendre » pour qu'elle continue là où elle en est.`;

/** La ligne du journal de la mission. */
export const JOURNAL_PAUSE_ETAPES =
  `Miya a fait ${MAX_ETAPES_PAR_EXECUTION} étapes sans finir : elle se met en pause. Ce qu'elle a déjà fait est gardé.`;

/** La raison gardée dans la mémoire de reprise (relue par Miya quand la mission repart). */
export const REPRISE_PAUSE_ETAPES = `limite de ${MAX_ETAPES_PAR_EXECUTION} étapes atteinte sans finir`;

/** La note écrite dans la conversation du dossier. */
export const noteDePauseEtapes = (titre: string) =>
  `Mission « ${titre} » en pause : Miya a fait ${MAX_ETAPES_PAR_EXECUTION} étapes sans finir. ` +
  "Rien n'est perdu : cliquez sur « Reprendre » pour qu'elle continue là où elle en est.";

/** La tâche « à reprendre » pour l'opticien (fermée d'elle-même quand la mission repart). */
export const tacheDePauseEtapes = (titre: string) => ({
  titre: `${titre} : à reprendre`,
  detail: `Miya a fait ${MAX_ETAPES_PAR_EXECUTION} étapes sans finir cette mission. Rien n'est perdu : ce qu'elle a déjà fait est gardé. ` +
    "Cliquez sur « Reprendre » (page Missions ou fiche du dossier) pour qu'elle continue là où elle en est. " +
    "Elle ne repart pas d'elle-même.",
});

/** Comment la boucle de travail du robot s'est arrêtée, et le statut que la fin habituelle de la mission retiendrait. */
export type FinDeBoucle = {
  /** Toutes les étapes de l'exécution ont été faites. */
  limiteAtteinte: boolean;
  /** Statut retenu par la fin habituelle de la mission (« echec » quand rien d'autre ne s'est passé). */
  statut: string;
  /** Compte rendu de fin (terminer_mission, mission « préparée », accès manquant…). */
  fin: boolean;
  /** Aide demandée à l'opticien (prise en main, blocage technique…). */
  humain: boolean;
  /** Document manquant. */
  manquant: boolean;
  /** Geste à valider par l'opticien. */
  aValider: boolean;
  /** Question à l'opticien restée sans réponse. */
  question: boolean;
  /** Arrêt par les garde-fous (gestes refusés). */
  arretGarde: boolean;
  /** Arrêt demandé par l'opticien. */
  arrete: boolean;
  /** Pause demandée (page de la mission, Miya Desktop) ou redémarrage du robot. */
  arretPoint: boolean;
  /** Pause du budget. */
  pauseBudget: boolean;
  /** Réponse de Miya coupée faute de budget. */
  sortieTronquee: boolean;
};

/**
 * La mission s'est-elle arrêtée UNIQUEMENT parce que toutes ses étapes sont faites ? Alors elle se met en pause au
 * lieu de finir « en échec ». Toute autre fin (terminée, préparée, question, validation, document manquant, aide
 * demandée, arrêt, pause, budget, réponse coupée) garde son chemin habituel.
 */
export function finAuBoutDesEtapes(e: FinDeBoucle): boolean {
  if (!e.limiteAtteinte || e.statut !== "echec") return false;
  return !e.fin && !e.humain && !e.manquant && !e.aValider && !e.question && !e.arretGarde && !e.arrete
    && !e.arretPoint && !e.pauseBudget && !e.sortieTronquee;
}
