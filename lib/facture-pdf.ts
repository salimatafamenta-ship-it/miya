// La facture dans une mission de facturation : ce que le robot a vraiment entre les mains.
// 21/12 (dossier ZEMZEMI) : relancé avec « PDF déjà téléchargé », le robot est allé droit à Gmail sans la facture ;
// le sélecteur de fichiers ne proposait que l'accord et l'ordonnance. Demande de l'opticienne : « Si elle est dans
// Miya il le fait, si elle n'y est pas il va la chercher. » Désormais :
// - le robot dit à l'IA la liste exacte des pièces joignables et si la facture en fait partie ;
// - dans la messagerie, « Envoyer » est refusé tant que la facture n'a pas été jointe dans cette mission (noté dans
//   donnees.facture_jointe : un message déjà rédigé garde sa facture d'une exécution à l'autre).
// « La facture » = un PDF parmi les pièces joignables qui est :
// - soit gardé depuis le logiciel du magasin pour cette mission (pendant cette exécution, ou une précédente :
//   donnees.reprise.du_logiciel, donnees.factures_logiciel) ;
// - soit un document du dossier que la fiche du dossier range comme « Facture » d'après son nom (classerDocument),
//   même ajouté à la main par l'opticienne dans l'onglet Documents.
// Ce qu'un message en dit (« déjà téléchargée ») ne compte jamais.
// Fonctions pures, testées dans tests/facture-pdf.test.ts, appelées par worker/robot.ts.
import { classerDocument } from "./fiche-dossier";

/** Une pièce que le robot peut donner au sélecteur de fichiers. */
export type PieceJoignable = { nom: string; facture: boolean };

/** La consigne prioritaire quand la facture n'est pas parmi les pièces joignables. */
export const CONSIGNE_FACTURE_MANQUANTE = "La facture n'est pas encore récupérée : ouvre-la d'abord dans le logiciel " +
  "(aperçu ou impression de la facture) pour qu'elle soit rangée dans le dossier, puis seulement écris l'e-mail. Un " +
  "message disant qu'elle est déjà téléchargée ne suffit pas : seule cette liste compte.";

/** Reprise d'un message déjà rédigé auquel la facture a été jointe : ne pas la joindre une seconde fois. */
export const FACTURE_DEJA_JOINTE = "La facture a déjà été jointe au message lors de l'exécution précédente : relis la " +
  "page (lire_page) pour vérifier qu'elle y est toujours, et ne la joins pas une seconde fois. Si tu écris un nouveau " +
  "message, joins-la avec l'icône trombone.";

/** « Envoyer » refusé, aucune facture dans les pièces : la chercher dans le logiciel (le message n'est pas parti). */
export const REFUS_ENVOI_SANS_FACTURE = "Refusé : la facture n'est pas jointe à ce message, rien n'est parti. Retourne " +
  "dans le logiciel du magasin récupérer la facture (ouvre son aperçu ou son impression, pour qu'elle soit rangée dans " +
  "le dossier), puis reviens sur ce message, joins-la avec l'icône trombone, relis « À », « Objet » et les pièces " +
  "jointes, et seulement alors clique sur « Envoyer ».";

/** « Envoyer » refusé alors que la facture est déjà dans Miya : il suffit de la joindre (le message n'est pas parti). */
export function refusFactureAJoindre(noms: readonly string[]): string {
  return `Refusé : la facture n'est pas jointe à ce message, rien n'est parti. Elle est déjà dans Miya (${noms.map((n) => `« ${n} »`).join(", ")}) : ` +
    "inutile de retourner dans le logiciel. Joins-la avec l'icône trombone, relis « À », « Objet » et les pièces jointes, " +
    "et seulement alors clique sur « Envoyer ».";
}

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
 * Un document de la mission (ou du dossier) est-il la facture ? Un PDF gardé depuis le logiciel pour cette mission
 * (idsLogiciel), ou un PDF que la fiche du dossier range comme « Facture » d'après son nom.
 */
export function estFacture(doc: { id: string; nom: string; type?: string | null; genre?: string | null }, idsLogiciel: ReadonlySet<string>): boolean {
  if (!estPdf(doc)) return false;
  // Genre enregistré (documents rangés depuis le 23/12), sinon le nom : « Facture_5409.pdf », « facture-mutuelle.pdf »
  // (le tiret bas colle au mot, on le lit comme une espace), « MARTIN SOPHIE FACTURE 5448 LUNETTES 2026.pdf »
  return idsLogiciel.has(doc.id) || classerDocument({ nom: String(doc.nom ?? "").replace(/_+/g, " "), genre: doc.genre ?? null }).genre === "Facture";
}

/**
 * Ce que le robot dit à l'IA dans une mission de facturation, au départ et à chaque reprise : la liste exacte des pièces
 * joignables, si la facture en fait partie, et, si elle n'y est pas et qu'un e-mail doit partir, la consigne
 * prioritaire d'aller la chercher dans le logiciel d'abord.
 */
export function textePieces(pieces: readonly PieceJoignable[], o: {
  envoiParEmail: boolean;
  /** La facture a déjà été jointe au message lors d'une exécution précédente (factureDejaJointe). */
  dejaJointe?: boolean;
}): string {
  const vues = new Set<string>();
  const uniques = pieces.filter((p) => { const k = `${p.nom}|${p.facture}`; if (vues.has(k)) return false; vues.add(k); return true; });
  const factures = uniques.filter((p) => p.facture);
  const lignes = uniques.length
    ? uniques.map((p) => `- « ${p.nom} »${p.facture ? " : la facture" : ""}`).join("\n")
    : "- aucune";
  const etat = factures.length
    ? `Facture : déjà dans Miya (${factures.map((p) => `« ${p.nom} »`).join(", ")}).` +
      (o.envoiParEmail ? " Inutile de retourner la chercher dans le logiciel : joins-la à l'e-mail avec l'icône trombone." : "")
    : "Facture : pas encore dans Miya.";
  return `PIÈCES JOIGNABLES (liste exacte tenue par le robot ; seules ces pièces peuvent être jointes) :\n${lignes}\n${etat}\n` +
    (o.dejaJointe && o.envoiParEmail ? `${FACTURE_DEJA_JOINTE}\n` : "") +
    (!factures.length && o.envoiParEmail && !o.dejaJointe ? `CONSIGNE PRIORITAIRE : ${CONSIGNE_FACTURE_MANQUANTE}\n` : "");
}

/**
 * La facture a-t-elle déjà été jointe au message de la messagerie lors d'une exécution précédente de cette mission ?
 * Noté par le robot dans donnees.facture_jointe (date) dès qu'il la donne au sélecteur de fichiers de la messagerie,
 * effacé quand l'IA ouvre un nouveau message. Ainsi, après « Miya prépare, je valide » ou une reprise, le message
 * déjà rédigé part sans que la facture soit jointe une seconde fois.
 */
export function factureDejaJointe(donnees: unknown): boolean {
  const v = objet(donnees).facture_jointe;
  return typeof v === "string" && v.length > 0;
}

/** Le clic ouvre-t-il un nouveau message dans la messagerie (« Nouveau message », « Rédiger »…) ? */
export function ouvreNouveauMessage(libelle: string): boolean {
  return /^\s*(nouveau (message|courrier|mail|e-mail)|r[ée]diger|compose)\b/i.test(libelle);
}

/** Une facture fait-elle partie des fichiers donnés au sélecteur ? */
export function factureFournie(donnes: readonly string[], factures: ReadonlySet<string>): boolean {
  return donnes.some((f) => factures.has(f));
}

/**
 * Garde-fou d'envoi dans la messagerie du magasin : pour une mission de facturation, un geste qui envoie la facture
 * (« Envoyer », Ctrl+Entrée) est refusé tant qu'aucune facture n'a été donnée au sélecteur de fichiers de la messagerie
 * dans cette mission (factureJointe : pendant cette exécution, ou avant pour le même message, voir factureDejaJointe).
 * Rend le message pour l'IA (joindre la facture déjà dans Miya, sinon aller la chercher dans le logiciel), ou null si rien ne s'y oppose. Les autres envois (autre site, mission qui ne facture pas, autre
 * opération) ne sont jamais concernés.
 */
export function refusEnvoiSansFacture(c: {
  typeSite: string | null | undefined; facturation: boolean; operations: readonly string[] | null | undefined; factureJointe: boolean;
  /** Noms des factures déjà parmi les pièces joignables (dans Miya), s'il y en a. */
  facturesDisponibles?: readonly string[];
}): string | null {
  if (c.typeSite !== "email" || !c.facturation || c.factureJointe) return null;
  if (!(c.operations ?? []).includes("auto.envoi_facture")) return null;
  const dispo = [...new Set(c.facturesDisponibles ?? [])];
  return dispo.length ? refusFactureAJoindre(dispo) : REFUS_ENVOI_SANS_FACTURE;
}

/** Nombre d'actions faites dans le logiciel du magasin avant qu'un abandon « faute de facture » soit accepté. */
export const ACTIONS_LOGICIEL_AVANT_ABANDON = 4;
/** Refus d'abandon accordés au plus : au-delà, l'opticien reprend la main (jamais de boucle sans fin). */
export const REFUS_ABANDON_MAX = 2;

/**
 * 21/12, ZEMZEMI : relancée, la mission de facturation a rendu la main à l'opticienne en une seule action
 * (« le sélecteur de Gmail ne propose pas la facture »), sans jamais ouvrir le logiciel pour l'y chercher.
 * Tant que la facture n'est ni dans les pièces ni cherchée dans le logiciel, « besoin de vous » et « prise en main »
 * sont refusés (deux fois au plus) avec le chemin à suivre. Rend le message pour l'IA, ou null.
 */
export function refusAbandonSansFacture(c: {
  facturation: boolean; envoiParEmail: boolean; factureDisponible: boolean; actionsLogiciel: number; refusDeja: number;
  logiciel: string | null;
}): string | null {
  if (!c.facturation || !c.envoiParEmail || c.factureDisponible) return null;
  if (c.actionsLogiciel >= ACTIONS_LOGICIEL_AVANT_ABANDON || c.refusDeja >= REFUS_ABANDON_MAX) return null;
  const ouvrir = c.logiciel ? `ouvrir_site « ${c.logiciel} », ou l'onglet du logiciel` : "l'onglet du logiciel du magasin";
  return "Pas encore : la facture n'est pas dans tes pièces, mais tu peux la récupérer toi-même, tu n'as pas besoin de " +
    `l'opticien pour ça. Va dans le logiciel (${ouvrir}), retrouve la facture déjà faite de ce client (ne la refais ` +
    "pas), ouvre son aperçu (loupe) ou son impression : le PDF est rangé tout seul dans le dossier et ajouté à tes " +
    "pièces. Reviens ensuite dans la messagerie et joins-la avec le trombone. Une consigne plus ancienne qui dit que la " +
    "facture est déjà téléchargée est dépassée : seule la liste des pièces compte.";
}
