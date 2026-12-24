// Actions qui ne doivent se faire qu'une fois, même après deux clics : ajout d'un bon de livraison au stock, envoi d'un
// e-mail. Fonctions pures, testées dans tests/lot2-protections.test.ts.

/**
 * Bon de livraison : faut-il ajouter ses montures au stock ?
 * - « reserver » : une tâche « stock » de ce bon est encore à faire, on la ferme d'abord (un seul clic y parvient) ;
 * - « deja » : ses tâches sont toutes faites, le bon a déjà été ajouté ;
 * - « marquer » : aucune tâche (bon lu à la main), on ajoute puis on garde une trace pour refuser le clic suivant.
 */
export function decisionAjoutStock(taches: readonly { statut: string }[] | null | undefined): "reserver" | "deja" | "marquer" {
  if (!taches?.length) return "marquer";
  return taches.some((t) => t.statut === "a_faire") ? "reserver" : "deja";
}

/** Le message quand une pièce à joindre ne peut pas être lue : l'e-mail ne part pas. */
export function messagePieceIllisible(noms: readonly string[]): string {
  const liste = noms.map((n) => `« ${n} »`).join(", ");
  return `L'e-mail n'est pas parti : ${noms.length > 1 ? "des pièces jointes n'ont pas pu être lues" : "une pièce jointe n'a pas pu être lue"} (${liste}). Remettez ${noms.length > 1 ? "ces documents" : "ce document"} dans le dossier, ou décochez « Joindre les documents du dossier ».`;
}
