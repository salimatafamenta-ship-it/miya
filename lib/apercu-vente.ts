// « Voir comme l'opticien » de la créatrice (Points de départ) : ce que le robot recevrait des questions ajoutées au
// formulaire « Nouvelle vente », avant toute réponse. Mêmes lignes que creerVente (lignesQuestionsAjoutees), la
// réponse de l'opticien étant remplacée par un repère. Fonction pure : aucune lecture de base ici.
import { lignesQuestionsAjoutees, pagesDeLaVente, type VenteReglee } from "./formulaire-vente";

/** Le repère mis à la place de la réponse, qui n'existe pas encore dans l'aperçu. */
export const REPONSE_A_VENIR = "[réponse de l’opticien]";

/**
 * Les questions ajoutées (version publiée, avec leurs consignes) des pages que « Nouvelle vente » propose pour ce
 * choix, comme le robot les lirait. Une question qui ne s'affiche que selon une autre réponse le dit. null : aucune.
 */
export function lignesQuestionsApercu(reglee: VenteReglee | null | undefined, choix: string): string | null {
  const pages = pagesDeLaVente(choix);
  const questions = (reglee?.questions ?? []).filter((q) => pages.includes(q.page));
  return lignesQuestionsAjoutees(questions.map((q) => {
    const parent = q.condition ? reglee!.questions.find((x) => x.id === q.condition!.champ) : undefined;
    const si = q.condition ? ` (seulement si « ${parent?.label ?? "une autre question"} » vaut « ${q.condition.valeur} »)` : "";
    return { id: q.id, libelle: q.label, valeur: `${REPONSE_A_VENIR}${si}`, rubrique: "", onglet: "", ...(q.consigne ? { consigne: q.consigne } : {}) };
  }));
}
