// Reprise prudente d'une mission déjà commencée : avant toute nouvelle tentative, le robot consulte l'état réel
// sur le logiciel ou le site, et ne recommence jamais un dépôt dont le résultat est incertain.
// Fonctions pures : aucune lecture de base ici. Le texte part dans missions.instructions, que le robot en service lit tel quel.

/** Première ligne du bloc de reprise : sert aussi à ne pas l'ajouter deux fois. */
export const ENTETE_REPRISE = "REPRISE D'UNE MISSION DÉJÀ COMMENCÉE : à lire avant tout le reste.";

export const BLOC_REPRISE = [
  ENTETE_REPRISE,
  "1. Avant toute nouvelle tentative, consulte d'abord l'état réel sur le logiciel ou le site concerné : la demande, " +
    "le dépôt, la commande ou la facture existe-t-elle déjà ? Quel est son statut ? Quel numéro porte-t-elle ?",
  "2. Ne recommence jamais un envoi, un dépôt, une commande ou une validation dont le résultat est incertain. Si tu ne " +
    "peux pas voir à l'écran ce qui a déjà été fait, arrête-toi et appelle demander_prise_en_main en décrivant ce que tu vois.",
  "3. Une fois la situation établie, reprends à la première action qui reste à faire, sans refaire celles qui sont faites.",
].join("\n");

/** Les instructions d'une mission qui reprend : le bloc de reprise en tête, une seule fois. */
export function instructionsDeReprise(instructions: string | null | undefined): string {
  const texte = instructions ?? "";
  return texte.startsWith(ENTETE_REPRISE) ? texte : `${BLOC_REPRISE}\n\n${texte}`;
}

/** Statuts d'une mission qui s'est arrêtée en chemin. */
const ARRETEE_EN_CHEMIN = ["echec", "besoin_humain", "attente_document", "pause_budget", "prise_en_main", "en_cours"];

/**
 * La mission a-t-elle déjà commencé ? Oui si le robot a écrit dans son journal, s'il a laissé un état de reprise,
 * ou si elle s'est arrêtée en chemin. Une mission « à valider » jamais lancée n'est pas une reprise : c'est son départ.
 */
export function estUneReprise(m: { statut?: string | null; journal?: unknown; donnees?: unknown }): boolean {
  if (Array.isArray(m.journal) && m.journal.length > 0) return true;
  const donnees = m.donnees && typeof m.donnees === "object" ? (m.donnees as Record<string, unknown>) : {};
  if (donnees.reprise) return true;
  return ARRETEE_EN_CHEMIN.includes(String(m.statut ?? ""));
}
