// Ce que le magasin a confié à Miya, opération par opération (« Mes habitudes et autorisations » de l'inscription).
// Fonctions pures : lues par le site au moment de créer une mission, et par le robot avant un geste qui engage.
import { AUTONOMIE, OPERATIONS, objet } from "./inscription";

export type Decision = "seule" | "valider" | "jamais";
export type IdOperation = (typeof OPERATIONS)[number]["id"];
type Parametres = Record<string, unknown> | null | undefined;

/** Magasin inscrit avec le formulaire en trois onglets dès sa première connexion. */
export function magasinNouveau(parametres: Parametres): boolean {
  const i = objet(parametres?.inscription);
  return Number(i.version) >= 2 && i.nouveau === true;
}

/** Réponse donnée par l'opticien pour une opération ("" s'il n'a pas répondu). */
export function reponseOperation(parametres: Parametres, operation: string): string {
  const v = objet(objet(parametres?.connaissances)[operation]).valeur;
  return typeof v === "string" ? v : "";
}

/**
 * Ce que Miya a le droit de faire pour une opération.
 * - La réponse de l'opticien l'emporte toujours.
 * - Sans réponse, un magasin inscrit avec le nouveau formulaire n'a donné aucune autorisation : Miya prépare et demande.
 * - Sans réponse, un ancien compte garde son réglage général (« validation » : valider ; sinon seule).
 */
export function decisionPour(operation: string, parametres: Parametres, autonomieGlobale?: string | null): Decision {
  const v = reponseOperation(parametres, operation);
  if (v === AUTONOMIE[0].valeur) return "seule";
  if (v === AUTONOMIE[1].valeur) return "valider";
  if (v === AUTONOMIE[2].valeur) return "jamais";
  if (magasinNouveau(parametres)) return "valider";
  return autonomieGlobale === "validation" ? "valider" : "seule";
}

export const libelleOperation = (operation: string): string =>
  OPERATIONS.find((o) => o.id === operation)?.label ?? operation;

/** La consigne écrite pour le robot, pour une opération et sa décision. */
export function consigneDecision(operation: string, decision: Decision): string {
  const nom = libelleOperation(operation);
  if (decision === "seule") return `${nom} : autorisé, Miya le fait seule.`;
  if (decision === "valider")
    return `${nom} : prépare tout jusqu'au dernier écran, n'envoie et ne valide rien, puis demande la validation de l'opticien.`;
  return `${nom} : interdit, l'opticien s'en occupe lui-même. Ne le fais jamais ; préviens-le quand le dossier est prêt pour cette étape.`;
}

/** Les décisions pour une liste d'opérations, la plus prudente en premier (jamais, puis valider, puis seule). */
export function decisionsPour(operations: readonly string[], parametres: Parametres, autonomieGlobale?: string | null) {
  const ordre: Record<Decision, number> = { jamais: 0, valider: 1, seule: 2 };
  return operations
    .map((operation) => ({ operation, decision: decisionPour(operation, parametres, autonomieGlobale) }))
    .sort((a, b) => ordre[a.decision] - ordre[b.decision]);
}
