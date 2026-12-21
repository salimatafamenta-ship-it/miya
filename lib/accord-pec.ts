// Un accord de prise en charge ne vaut pas commande : le dossier ne passe de « Devis » à « Commandé » que sur une
// preuve de commande enregistrée dans le suivi de la vente. Fonctions pures : aucune lecture de base ici.

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * La preuve de commande du dossier : une commande du suivi de vente (« champs.vente_suivi.commandes ») avec une
 * référence enregistrée. Rend la première référence trouvée, ou null.
 */
export function preuveDeCommande(champs: unknown): string | null {
  const commandes = objet(objet(objet(champs).vente_suivi).commandes);
  for (const c of Object.values(commandes)) {
    const reference = objet(c).reference;
    if (typeof reference === "string" && reference.trim()) return reference.trim();
  }
  return null;
}

/**
 * L'étape où passe le dossier (après un accord, ou quand une commande est confirmée dans le suivi de la vente) :
 * « commande » seulement si le dossier était au devis et qu'une preuve de commande existe ; sinon null, l'étape ne bouge pas.
 */
export function etapeCommandee(etape: string | null | undefined, champs: unknown): string | null {
  return etape === "devis" && preuveDeCommande(champs) ? "commande" : null;
}

/** La ligne écrite dans la conversation du dossier quand l'accord arrive. */
export function ligneAccord(p: { organisme?: string | null; numero?: string; montant?: string }, passeACommande: boolean, etape: string | null | undefined): string {
  return `Accord reçu : prise en charge ${p.organisme ?? ""}`.trimEnd() +
    (p.numero ? ` — n° ${p.numero}` : "") + (p.montant ? ` — ${p.montant} € accordés` : "") + "." +
    (passeACommande ? " La commande est enregistrée dans le suivi de la vente : le dossier passe à « Commandé »."
      : etape === "devis" ? " Un accord ne vaut pas commande : le dossier reste au devis jusqu'à ce que la référence de la commande soit enregistrée dans le suivi de la vente." : "");
}
