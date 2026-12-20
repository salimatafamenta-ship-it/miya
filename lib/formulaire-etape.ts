// Formulaire de l'étape suivante sur la fiche dossier : ce que l'opticien lit selon le magasin.
// Fonction pure : aucune lecture de base ici.

export type FormulaireEtape = {
  bouton: string;
  /** Champ « Référence à rechercher » ; null pour une étape que l'opticien confirme lui-même. */
  reference: { libelle: string; requise: boolean } | null;
};

/**
 * - Étape sans action : l'opticien la confirme (« Confirmer l’étape »).
 * - Magasin pilote : rejeu surveillé de la méthode montrée, la référence est obligatoire (inchangé).
 * - Tout autre magasin : la mission ordinaire de l'action (« Lancer l’étape »), la référence est facultative.
 */
export function formulaireEtape(etape: { methode?: unknown }, pilote: boolean): FormulaireEtape {
  if (!etape.methode) return { bouton: "Confirmer l’étape", reference: null };
  return pilote
    ? { bouton: "Lancer le rejeu surveillé", reference: { libelle: "Référence à rechercher", requise: true } }
    : { bouton: "Lancer l’étape", reference: { libelle: "Référence à rechercher (facultatif)", requise: false } };
}
