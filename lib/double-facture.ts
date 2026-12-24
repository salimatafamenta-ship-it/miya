// Jamais deux factures pour un dossier : une nouvelle mission de facturation (« Confier une tâche », la conversation,
// la Nouvelle vente, une étape lancée depuis la fiche) sur un dossier qui a déjà une facture émise non annulée est
// refusée, avec le même message que pour les ventes sans tiers payant. Une seule exception : la facture est faite dans
// le logiciel et Miya doit encore l'ENVOYER à la mutuelle (émise, en retard ou payée en partie par le client, envoi
// « à faire » par Miya, pas sur un portail où l'opticien facture lui-même) ; la mission part alors avec la consigne de
// ne faire que l'envoi. Une facture déjà envoyée (`envoi_mutuelle` « envoyee ») n'est jamais redéposée. Fonctions pures.
import { factureParPortailOpticien } from "./facture-logiciel";
import { MESSAGE_FACTURE_EMISE } from "./facture-emission";
import { STATUTS_A_DEPOSER } from "./classement-portail";

export type FactureGardee = { numero?: string | null; statut: string; details?: unknown };

export type DecisionDoubleFacture =
  | { genre: "libre" }
  | { genre: "envoi_seul"; numero: string; consigne: string }
  | { genre: "refus"; message: string };

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** La fin des refus d'une nouvelle mission ; une reprise refusée la remplace par la sienne (lib/envoi-par-miya-serveur.ts). */
export const FIN_DOUBLE_FACTURE = "Aucune nouvelle mission de facturation n’a été lancée.";

/** Le message de refus : celui des ventes sans tiers payant, avec le n° de la facture quand il est connu. */
export function messageDoubleFacture(numero: string | null | undefined): string {
  const n = String(numero ?? "").trim();
  return `${n ? MESSAGE_FACTURE_EMISE.replace("pour ce dossier", `pour ce dossier (n° ${n})`) : MESSAGE_FACTURE_EMISE} ${FIN_DOUBLE_FACTURE}`;
}

export const MESSAGE_FACTURES_ILLISIBLES = "Je n’ai pas pu vérifier si ce dossier a déjà une facture : aucune mission de facturation n’a été lancée. Réessayez dans un instant.";

/** Le début de la consigne d'envoi seul : sert à ne pas l'écrire deux fois dans les instructions (lib/envoi-par-miya.ts). */
export const DEBUT_ENVOI_SEUL = "IMPORTANT — La facture n° ";

/** La consigne en tête d'une mission de facturation lancée pour une facture déjà faite dans le logiciel (envoi à faire). */
export const consigneEnvoiSeul = (numero: string) =>
  `${DEBUT_ENVOI_SEUL}${numero} de ce dossier est déjà faite dans le logiciel du magasin : ne refais jamais de facture, `
  + "ni dans le logiciel ni ailleurs. Reprends seulement ce qui reste à faire pour cette facture, comme son envoi à la mutuelle.";

/**
 * La mission à créer refait-elle une facture ? Son opération principale est « Facturer le dossier » (parcours
 * « Facturation », tâche du magasin réglée sur le départ « À facturer », étape d'un parcours de facturation), ou son
 * titre commence par « Facturation ». Une autre opération principale (PEC, commande…) ou un suivi : non.
 */
export function refaitUneFacture(o: { principale: string | null | undefined; titre: string | null | undefined }): boolean {
  if (o.principale === "auto.facture") return true;
  if (o.principale) return false;
  return /^facturation\b/i.test(String(o.titre ?? "").trim());
}

/**
 * La facture est-elle encore à envoyer par Miya ? Émise, en retard ou payée en partie par le client (STATUTS_A_DEPOSER,
 * la même liste que le classement et « À envoyer par Miya »), envoi « à faire », pas sur un portail où l'opticien facture
 * lui-même. Payée en totalité, envoyée, ou envoi déjà fait (`envoi_mutuelle` « envoyee ») : non.
 */
export const factureAEnvoyerParMiya = (f: FactureGardee) =>
  STATUTS_A_DEPOSER.includes(f.statut) && objet(f.details).envoi_mutuelle === "a_faire" && !factureParPortailOpticien(f.details);

/**
 * La décision pour une nouvelle mission de facturation, d'après les factures du dossier (`null` : lecture impossible,
 * refus : jamais de facture à l'aveugle). Brouillons et factures annulées ne comptent pas.
 */
export function decisionDoubleFacture(factures: readonly FactureGardee[] | null): DecisionDoubleFacture {
  if (!factures) return { genre: "refus", message: MESSAGE_FACTURES_ILLISIBLES };
  const emises = factures.filter((f) => !["brouillon", "annulee"].includes(f.statut));
  if (!emises.length) return { genre: "libre" };
  if (emises.every(factureAEnvoyerParMiya)) {
    const numero = String(emises[0].numero ?? "").trim();
    if (numero) return { genre: "envoi_seul", numero, consigne: consigneEnvoiSeul(numero) };
  }
  // Facture à facturer par l'opticien lui-même sur un portail : c'est son étape, Miya ne la fait jamais
  const portail = emises.find((f) => objet(f.details).envoi_mutuelle === "a_faire" && factureParPortailOpticien(f.details));
  const plateforme = portail ? String(objet(objet(portail.details).portail).plateforme ?? "").trim() : "";
  return { genre: "refus", message: `${messageDoubleFacture((portail ?? emises[0]).numero)}${portail
    ? ` Il reste à la facturer vous-même sur ${plateforme || "la plateforme"} : « À facturer sur les plateformes ».` : ""}` };
}
