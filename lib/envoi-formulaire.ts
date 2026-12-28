// Envoi d'un formulaire à Miya (Nouvelle vente, Changer de tâche, Plusieurs dossiers, Confier une tâche) : un clic sur
// « Confier à Miya » crée le dossier et la mission, ou dit en clair ce qui l'en empêche et où le corriger. Jamais un
// clic qui ne fait rien, jamais une page d'erreur technique. Fonctions pures, partagées par les écrans et les tests.
import { pieceRangee } from "./vente";

/**
 * L'hébergeur du site refuse, avant même qu'il n'arrive à Miya, tout envoi de plus de 4,5 Mo environ : rien n'est lu
 * ni créé. Au-delà de 4 Mo, les documents les plus lourds partent à part (lib/envoi-direct.ts), le reste du formulaire
 * comme d'habitude (même seuil que l'allègement des photos).
 */
export const LIMITE_ENVOI = 4 * 1024 * 1024;

type ValeurEnvoyee = string | { size: number };

/** Poids d'un envoi : les fichiers et le texte (en octets). */
export function poidsEnvoi(valeurs: Iterable<[string, ValeurEnvoyee]>): number {
  let total = 0;
  for (const [cle, v] of valeurs) total += cle.length + (typeof v === "string" ? new TextEncoder().encode(v).length : v.size);
  return total;
}

export const envoiTropLourd = (octets: number) => octets > LIMITE_ENVOI;

/** « 6,1 Mo », « 726 Ko » (écriture française). */
export function tailleEnClair(octets: number): string {
  if (octets >= 1024 * 1024) return `${(octets / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`;
  return `${Math.max(1, Math.round(octets / 1024))} Ko`;
}

/**
 * Documents trop lourds pour un seul envoi, quand ils n'ont pas pu partir à part : ce qu'ils pèsent, que rien n'est
 * parti, et quoi faire (la fiche du dossier envoie elle aussi à part les documents lourds).
 */
export function messageTropLourd(octets: number): string {
  return `Vos documents pèsent ${tailleEnClair(octets)} : c’est trop pour un seul envoi (${tailleEnClair(LIMITE_ENVOI)} au plus). `
    + "Rien n’a été envoyé. Cliquez de nouveau sur le bouton ; si cela recommence, retirez le PDF le plus lourd et ajoutez-le ensuite "
    + "depuis le dossier, onglet « Documents ».";
}

/** L'hébergeur a refusé l'envoi parce qu'il était trop lourd (le poids exact n'est pas connu de l'écran). */
export const MESSAGE_REFUSE_TROP_LOURD =
  "L’envoi a été refusé parce que les documents sont trop lourds : rien n’a été créé. Cliquez de nouveau sur le bouton ; si cela recommence, "
  + "retirez le PDF le plus lourd et ajoutez-le ensuite depuis le dossier, onglet « Documents ».";

/**
 * La connexion à Miya a expiré pendant la saisie : le site a renvoyé l'envoi vers la page de connexion, rien n'est
 * arrivé. Un nouveau clic échouerait pareil : il faut se reconnecter, sans quitter la page (la saisie y est gardée).
 */
export const MESSAGE_SESSION_EXPIREE =
  "Votre connexion à Miya a expiré : rien n’a été envoyé. Votre saisie est gardée sur cette page. Cliquez sur « Se reconnecter » "
  + "ci-dessous (un nouvel onglet s’ouvre), connectez-vous, puis revenez sur cet onglet et cliquez de nouveau sur le bouton.";

/** Connexion coupée, serveur trop lent, mise à jour du site pendant la saisie. Un second envoi ne crée rien en double. */
export const MESSAGE_ENVOI_INTERROMPU =
  "L’envoi n’a pas abouti : la connexion a été coupée ou le serveur a mis trop de temps à répondre. Votre saisie est gardée. "
  + "Cliquez de nouveau sur le bouton : ce qui aurait déjà été créé ne le sera pas une seconde fois. Si cela recommence, rechargez la page.";

/**
 * Message pour un envoi qui a échoué avant toute réponse de Miya (refus de l'hébergeur, coupure, délai dépassé),
 * d'après l'erreur reçue par le navigateur et le poids de l'envoi.
 */
export function messageEchecEnvoi(erreur: unknown, octets: number): string {
  if (envoiTropLourd(octets)) return messageTropLourd(octets);
  const texte = erreur instanceof Error ? erreur.message : typeof erreur === "string" ? erreur : "";
  if (/payload[\s_-]*too[\s_-]*large|entity[\s_-]*too[\s_-]*large|\b413\b/i.test(texte)) return MESSAGE_REFUSE_TROP_LOURD;
  return MESSAGE_ENVOI_INTERROMPU;
}

/** Ce que le navigateur sait d'un champ qui bloque l'envoi (ValidityState). */
export type Validite = Partial<Pick<ValidityState, "valueMissing" | "typeMismatch" | "badInput" | "rangeOverflow" | "rangeUnderflow"
  | "stepMismatch" | "tooLong" | "tooShort" | "patternMismatch" | "customError">>;

/**
 * Pourquoi un champ bloque l'envoi, en clair. `messagePerso` : le message posé par l'écran lui-même
 * (setCustomValidity, par exemple « Choisissez la plateforme : ce point de départ en a besoin. »).
 */
export function raisonChampInvalide(v: Validite, type = "text", messagePerso = ""): string {
  if (v.customError && messagePerso.trim()) return messagePerso.trim().replace(/\.$/, "");
  if (v.valueMissing) return ["checkbox", "radio", "select-one", "select-multiple", "file"].includes(type) ? "aucun choix n’est fait" : "il n’est pas rempli";
  if (v.badInput) return type.startsWith("date") || type === "time" ? "la date n’est pas complète" : "la valeur n’est pas lisible";
  if (v.typeMismatch) return type === "email" ? "l’adresse e-mail n’est pas complète" : "la valeur n’a pas la bonne forme";
  if (v.rangeUnderflow) return type.startsWith("date") ? "la date est trop tôt" : "le nombre est trop petit";
  if (v.rangeOverflow) return type.startsWith("date") ? "la date est trop loin" : "le nombre est trop grand";
  if (v.stepMismatch) return "le nombre doit être entier";
  if (v.tooLong) return "le texte est trop long";
  if (v.tooShort) return "le texte est trop court";
  return "la valeur n’est pas acceptée";
}

/**
 * Le message d'un champ qui bloque l'envoi : lequel, où il est, pourquoi, et comment repartir.
 * `retour` : la page où sont les boutons, quand le champ est sur une autre page.
 */
export function messageChampBloquant(o: { libelle: string; ou: string; manque: boolean; raison: string; bouton: string; retour?: string | null }): string {
  const libelle = o.libelle.trim() || "un champ";
  const debut = o.manque ? `Il manque « ${libelle} » dans « ${o.ou} »` : `Vérifiez « ${libelle} » dans « ${o.ou} » : ${o.raison}`;
  const suite = o.retour ? `revenez à « ${o.retour} » et cliquez de nouveau sur « ${o.bouton} »` : `cliquez de nouveau sur « ${o.bouton} »`;
  return `${debut}. ${o.manque ? "Complétez ce champ" : "Corrigez ce champ"} (il est encadré), puis ${suite}.`;
}

/** Pièces exigées par le point de départ et pas encore déposées. */
export function messageDocumentsManquants(noms: readonly string[], ou: string, bouton: string): string {
  const liste = noms.map((n) => `« ${n} »`).join(", ");
  return `Il manque ${noms.length > 1 ? "les pièces" : "la pièce"} ${liste}, demandée${noms.length > 1 ? "s" : ""} pour ce point de départ. `
    + `Déposez-la dans « ${ou} » et choisissez ce type dans la liste, puis cliquez de nouveau sur « ${bouton} ».`;
}

/**
 * Les types des pièces telles que le serveur les rangera (même règle que la création de la vente) : les pièces de
 * « Documents » selon le type choisi, et, pour des lunettes avec lentilles, l'« Ordonnance lunettes » déposée dans son
 * propre champ, qui compte comme une ordonnance. (L'ordonnance lentilles ne rejoint ce dossier que pour une demande
 * mixte, décidée par le serveur : elle n'est pas comptée ici, le serveur dira s'il manque quelque chose.)
 */
export function typesPiecesEnvoyees(f: Pick<FormData, "getAll" | "get">): string[] {
  const types = f.getAll("pieces_type").map(String);
  const rempli = (x: FormDataEntryValue | null) => !!x && typeof x !== "string" && x.size > 0;
  const pieces = f.getAll("pieces").flatMap((x, i) => (rempli(x) ? [pieceRangee(types[i] || "Autre").type] : []));
  const avecLentilles = String(f.get("type") ?? "") === "Lunettes" && f.get("avec_lentilles") === "on";
  if (avecLentilles && rempli(f.get("ordonnance_lunettes"))) pieces.push(pieceRangee("Ordonnance lunettes").type);
  return pieces;
}
