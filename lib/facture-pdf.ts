// La facture du logiciel dans une mission de facturation : ce que le robot a vraiment entre les mains.
// 21/12 (dossier ZEMZEMI) : relancé avec « PDF déjà téléchargé », le robot est allé droit à Gmail sans la facture ;
// le sélecteur de fichiers ne proposait que l'accord et l'ordonnance. Désormais :
// - le robot dit à l'IA la liste exacte des pièces joignables et si la facture du logiciel en fait partie ;
// - dans la messagerie, « Envoyer » est refusé tant que la facture du logiciel n'a pas été jointe dans cette exécution.
// Une facture « du logiciel » = un PDF gardé depuis le logiciel du magasin pendant cette mission, ou lors d'une exécution
// précédente de la même mission (donnees.reprise.du_logiciel, donnees.factures_logiciel). Un document du dossier dont on
// ne sait pas d'où il vient n'en est pas une : son nom ne suffit pas.
// Fonctions pures, testées dans tests/facture-pdf.test.ts, appelées par worker/robot.ts.

/** Une pièce que le robot peut donner au sélecteur de fichiers. */
export type PieceJoignable = { nom: string; factureLogiciel: boolean };

/** La consigne prioritaire quand la facture du logiciel n'est pas parmi les pièces joignables. */
export const CONSIGNE_FACTURE_MANQUANTE = "La facture n'est pas encore récupérée : ouvre-la d'abord dans le logiciel " +
  "(aperçu ou impression de la facture) pour qu'elle soit rangée dans le dossier, puis seulement écris l'e-mail. Un " +
  "message disant qu'elle est déjà téléchargée ne suffit pas : seule cette liste compte.";

/** Le message rendu à l'IA quand « Envoyer » est refusé faute de facture jointe (le message n'est pas parti). */
export const REFUS_ENVOI_SANS_FACTURE = "Refusé : la facture n'est pas jointe à ce message, rien n'est parti. Retourne " +
  "dans le logiciel du magasin récupérer la facture (ouvre son aperçu ou son impression, pour qu'elle soit rangée dans " +
  "le dossier), puis reviens sur ce message, joins-la avec l'icône trombone, relis « À », « Objet » et les pièces " +
  "jointes, et seulement alors clique sur « Envoyer ».";

const liste = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0) : []);
const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

/**
 * Les documents que le logiciel du magasin a produits pour cette mission lors d'une exécution précédente : ceux notés
 * dans l'état de reprise (donnees.reprise.du_logiciel) et ceux notés durablement (donnees.factures_logiciel, gardé
 * même quand la mission s'est terminée, par exemple avant « C'est bon, envoyer »). Sans doublon.
 */
export function idsDuLogiciel(donnees: unknown): string[] {
  const d = objet(donnees);
  return [...new Set([...liste(objet(d.reprise).du_logiciel), ...liste(d.factures_logiciel)])];
}

/** Un document est-il un PDF ? (type enregistré, sinon l'extension du nom) */
export function estPdf(doc: { nom?: string | null; type?: string | null }): boolean {
  const t = String(doc.type ?? "").toLowerCase();
  if (t) return t.includes("application/pdf");
  return /\.pdf$/i.test(String(doc.nom ?? "").trim());
}

/**
 * Ce que le robot dit à l'IA dans une mission de facturation, au départ et à chaque reprise : la liste exacte des pièces
 * joignables, si la facture du logiciel en fait partie, et, si elle n'y est pas et qu'un e-mail doit partir, la consigne
 * prioritaire d'aller la chercher dans le logiciel d'abord.
 */
export function textePieces(pieces: readonly PieceJoignable[], o: { envoiParEmail: boolean }): string {
  const vues = new Set<string>();
  const uniques = pieces.filter((p) => { const k = `${p.nom}|${p.factureLogiciel}`; if (vues.has(k)) return false; vues.add(k); return true; });
  const factures = uniques.filter((p) => p.factureLogiciel);
  const lignes = uniques.length
    ? uniques.map((p) => `- « ${p.nom} »${p.factureLogiciel ? " : facture du logiciel" : ""}`).join("\n")
    : "- aucune";
  const etat = factures.length
    ? `Facture du logiciel : récupérée (${factures.map((p) => `« ${p.nom} »`).join(", ")}).` +
      (o.envoiParEmail ? " Joins-la à l'e-mail avec l'icône trombone." : "")
    : "Facture du logiciel : pas encore récupérée.";
  return `PIÈCES JOIGNABLES (liste exacte tenue par le robot ; seules ces pièces peuvent être jointes) :\n${lignes}\n${etat}\n` +
    (!factures.length && o.envoiParEmail ? `CONSIGNE PRIORITAIRE : ${CONSIGNE_FACTURE_MANQUANTE}\n` : "");
}

/** Une facture du logiciel fait-elle partie des fichiers donnés au sélecteur ? */
export function factureFournie(donnes: readonly string[], factures: ReadonlySet<string>): boolean {
  return donnes.some((f) => factures.has(f));
}

/**
 * Garde-fou d'envoi dans la messagerie du magasin : pour une mission de facturation, un geste qui envoie la facture
 * (« Envoyer », Ctrl+Entrée) est refusé tant qu'aucun PDF de facture du logiciel n'a été donné au sélecteur de fichiers
 * de la messagerie pendant cette exécution. Rend le message pour l'IA, ou null si rien ne s'y oppose. Les autres
 * envois (autre site, mission qui ne facture pas, autre opération) ne sont jamais concernés.
 */
export function refusEnvoiSansFacture(c: {
  typeSite: string | null | undefined; facturation: boolean; operations: readonly string[] | null | undefined; factureJointe: boolean;
}): string | null {
  if (c.typeSite !== "email" || !c.facturation || c.factureJointe) return null;
  if (!(c.operations ?? []).includes("auto.envoi_facture")) return null;
  return REFUS_ENVOI_SANS_FACTURE;
}
