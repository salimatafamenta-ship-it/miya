// Preuve de dépôt écrite par le site quand l'opticien note qu'une demande de prise en charge est envoyée.
// Suit la convention lue par lib/statut-demande.ts et lib/etat-dossier.ts (sans changer la base) :
//   details.etat_envoi = "envoye" ; details.preuve = { type: "numero", valeur, date } seulement avec un numéro.
// Sans numéro, aucune preuve n'est écrite : la fiche affiche « Envoi à vérifier », c'est voulu.
// Fonction pure : aucune lecture de base ici.

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * Les détails de la demande après « envoyée » : fusion, toutes les autres clés sont gardées.
 * Un numéro déjà enregistré comme preuve garde sa date d'origine.
 */
export function detailsApresEnvoi(details: unknown, numero: string | null | undefined, date: string): Record<string, unknown> {
  const avant = objet(details);
  const valeur = (numero ?? "").trim();
  const r: Record<string, unknown> = { ...avant, etat_envoi: "envoye" };
  if (valeur) {
    const ancienne = objet(avant.preuve);
    const meme = ancienne.type === "numero" && String(ancienne.valeur ?? "").trim() === valeur && typeof ancienne.date === "string";
    r.preuve = { type: "numero", valeur, date: meme ? ancienne.date : date };
  }
  return r;
}
