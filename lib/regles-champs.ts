// Règles sans code : dans l'éditeur des règles d'une action (espace créateur), la créatrice choisit un champ de la
// fiche du dossier (« Noter dans le champ… ») et Miya reçoit une règle qui nomme le champ ET sa clé, la même que celle
// de l'outil noter_dossier du robot (lib/robot-champs.ts). Fonctions pures, testées dans tests/regles-champs.test.ts.
import { SECTIONS_CHAMP, cleReservee, type ChampDossier } from "./champs-dossier";

export type ChampPropose = Pick<ChampDossier, "cle" | "nom" | "section" | "consigne">;

/** Les champs proposés : actifs, jamais une clé réservée, rangés par rubrique puis dans l'ordre de la fiche. */
export function champsProposes(champs: readonly ChampDossier[]): ChampPropose[] {
  const rubriques = Object.keys(SECTIONS_CHAMP);
  return champs.filter((c) => c.actif && !cleReservee(c.cle))
    .map((c, i) => ({ c, i }))
    .sort((a, b) => rubriques.indexOf(a.c.section) - rubriques.indexOf(b.c.section) || a.i - b.i)
    .map(({ c }) => ({ cle: c.cle, nom: c.nom, section: c.section, consigne: c.consigne }));
}

/** Le début de la règle, que la créatrice complète : « Noter dans le champ « N° de vente » (numero_vente) : ». */
export const regleNoterChamp = (c: Pick<ChampPropose, "cle" | "nom">) => `Noter dans le champ « ${c.nom} » (${c.cle}) : `;

/** Le texte d'un sujet avec une ligne de plus à la fin (une règle par ligne, sans ligne vide en trop). */
export function ajouterLigne(texte: string, ligne: string): string {
  const avant = texte.replace(/\s+$/, "");
  return avant ? `${avant}\n${ligne}` : ligne;
}

/** Les champs que ces règles citent, par leur clé entre parenthèses ou par leur nom entre guillemets. */
export function champsCites(texte: string, champs: readonly ChampPropose[]): ChampPropose[] {
  return champs.filter((c) => texte.includes(`(${c.cle})`) || texte.includes(`« ${c.nom} »`));
}
