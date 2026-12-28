// Documents trop lourds pour un envoi normal (l'hébergeur du site refuse tout envoi de plus de 4,5 Mo environ, avant
// même qu'il n'arrive à Miya) : le navigateur les dépose d'abord dans l'espace privé du magasin (stockage « documents »,
// sous-dossier « envoi »), puis le formulaire part sans eux, avec leur emplacement. Le serveur les reprend à leur place,
// comme s'ils étaient venus avec le formulaire, puis efface ce dépôt provisoire. Un scan de 5 Mo n'est donc plus une
// impasse. Fonctions pures, partagées par le navigateur, le serveur et les tests.
import { LIMITE_ENVOI, tailleEnClair } from "./envoi-formulaire";

/** Un seul document peut aller jusqu'à 20 Mo par cette voie (un scan d'ordonnance en couleur dépasse rarement 10 Mo). */
export const LIMITE_DOCUMENT = 20 * 1024 * 1024;
/** Au plus 12 documents envoyés à part dans un même envoi. */
export const NB_MAX_A_PART = 12;
/** Champ du formulaire qui porte la liste des documents envoyés à part. */
export const CHAMP_A_PART = "envoi_a_part";
/** Un dépôt provisoire plus ancien qu'une heure est effacé (envoi abandonné en cours de route). */
export const DUREE_DEPOT_PROVISOIRE_MS = 60 * 60 * 1000;

/** Un document déposé à part : sa place dans le formulaire (champ, rang dans ce champ) et son emplacement provisoire. */
export type DocumentAPart = { cle: string; index: number; chemin: string; nom: string; type: string };
/** Ce que le navigateur demande au serveur pour déposer un document. */
export type DemandeAPart = { nom: string; taille: number; type: string };
/** Un fichier du formulaire : sa place et son poids. */
export type PlaceFichier = { cle: string; index: number; taille: number };

/** Seules les photos et les PDF passent (comme les champs de dépôt de Miya). */
export function typeAccepte(type: string): boolean {
  return type === "application/pdf" || /^image\/[\w.+-]+$/.test(type);
}

/** Le type d'un fichier choisi ; un PDF ou une photo sans type déclaré (certains ordinateurs) est reconnu à son nom. */
export function typeDuFichier(f: { name: string; type: string }): string {
  if (f.type) return f.type;
  const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
  return ext === "pdf" ? "application/pdf" : ["jpg", "jpeg"].includes(ext) ? "image/jpeg" : ["png", "webp", "heic", "heif"].includes(ext) ? `image/${ext}` : "";
}

/**
 * Les fichiers à envoyer à part : les plus lourds d'abord, jusqu'à ce que le reste passe sous la limite d'un envoi.
 * Rien quand l'envoi passe tel quel : le chemin habituel reste celui de tous les jours.
 */
export function fichiersAEnvoyerAPart<T extends PlaceFichier>(fichiers: readonly T[], poidsTotal: number, limite = LIMITE_ENVOI): T[] {
  if (poidsTotal <= limite) return [];
  const choisis: T[] = [];
  let reste = poidsTotal;
  for (const f of [...fichiers].filter((x) => x.taille > 0).sort((a, b) => b.taille - a.taille)) {
    if (reste <= limite) break;
    choisis.push(f);
    reste -= f.taille;
  }
  return choisis;
}

/** Nom de fichier sans accent ni espace (comme les dépôts du robot), 80 caractères au plus. */
export function nomSur(nom: string): string {
  const s = nom.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w.-]+/g, "_").replace(/\.{2,}/g, ".")
    .replace(/^[._-]+/, "").slice(-80);
  return s || "document";
}

/** L'emplacement provisoire d'un document de ce magasin (son dossier privé, sous-dossier « envoi »). */
export const cheminAPart = (ownerId: string, id: string, nom: string) => `${ownerId}/envoi/${id}-${nomSur(nom)}`;

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** Un emplacement provisoire de CE magasin, et rien d'autre (ni un autre magasin, ni un document déjà rangé). */
export function cheminAPartValide(chemin: string, ownerId: string): boolean {
  if (!new RegExp(`^${UUID}$`, "i").test(ownerId) || chemin.includes("..")) return false;
  return new RegExp(`^${ownerId}/envoi/${UUID}-[\\w.-]{1,80}$`, "i").test(chemin);
}

/** Les demandes du navigateur, vérifiées : sinon, la raison en clair. */
export function verifierDemandes(demandes: unknown): { demandes: DemandeAPart[] } | { erreur: string } {
  if (!Array.isArray(demandes) || !demandes.length || demandes.length > NB_MAX_A_PART) {
    return { erreur: `Envoyez au plus ${NB_MAX_A_PART} documents lourds à la fois.` };
  }
  const lues: DemandeAPart[] = [];
  for (const d of demandes as Record<string, unknown>[]) {
    const nom = typeof d?.nom === "string" ? d.nom.slice(0, 300) : "";
    const taille = typeof d?.taille === "number" && Number.isFinite(d.taille) ? d.taille : 0;
    const type = typeof d?.type === "string" ? d.type : "";
    if (!typeAccepte(type)) return { erreur: `« ${nom || "Ce document"} » n’est ni une photo ni un PDF : il ne peut pas être envoyé.` };
    if (taille <= 0) return { erreur: `« ${nom || "Ce document"} » est vide : choisissez de nouveau le fichier.` };
    if (taille > LIMITE_DOCUMENT) return { erreur: messageDocumentTropLourd(nom, taille) };
    lues.push({ nom, taille, type });
  }
  return { demandes: lues };
}

/** La liste des documents envoyés à part, telle que le formulaire la porte ; null si elle est abîmée. */
export function lireDocumentsAPart(valeur: unknown): DocumentAPart[] | null {
  if (typeof valeur !== "string") return null;
  let brut: unknown;
  try { brut = JSON.parse(valeur); } catch { return null; }
  if (!Array.isArray(brut) || !brut.length || brut.length > NB_MAX_A_PART) return null;
  const docs: DocumentAPart[] = [];
  for (const d of brut as Record<string, unknown>[]) {
    if (typeof d?.cle !== "string" || !d.cle || d.cle.length > 200 || !Number.isInteger(d.index) || (d.index as number) < 0
      || (d.index as number) > 100 || typeof d.chemin !== "string" || typeof d.nom !== "string" || typeof d.type !== "string") return null;
    docs.push({ cle: d.cle, index: d.index as number, chemin: d.chemin, nom: d.nom.slice(0, 300), type: typeAccepte(d.type) ? d.type : "application/octet-stream" });
  }
  return docs;
}

/**
 * Le formulaire qui part : les fichiers choisis sont remplacés, à leur place, par un champ vide (les types des pièces
 * restent alignés sur leurs fichiers), et la liste des documents déposés à part est ajoutée.
 */
export function formulaireAvecDocumentsAPart(envoi: FormData, docs: readonly DocumentAPart[]): FormData {
  const sortant = new FormData();
  const rangs = new Map<string, number>();
  for (const [cle, valeur] of envoi.entries()) {
    const rang = rangs.get(cle) ?? 0;
    rangs.set(cle, rang + 1);
    sortant.append(cle, docs.some((d) => d.cle === cle && d.index === rang) ? "" : valeur);
  }
  if (docs.length) sortant.set(CHAMP_A_PART, JSON.stringify(docs));
  return sortant;
}

/**
 * Côté serveur : remet chaque document repris à sa place (le champ vide laissé par le navigateur). Rend false si une
 * place n'est pas un champ vide (formulaire abîmé) : rien n'est alors remplacé.
 */
export function remettreAuxPlaces(form: FormData, repris: readonly { cle: string; index: number; fichier: File }[]): boolean {
  const parCle = new Map<string, Map<number, File>>();
  for (const r of repris) (parCle.get(r.cle) ?? parCle.set(r.cle, new Map()).get(r.cle)!).set(r.index, r.fichier);
  for (const [cle, places] of parCle) {
    const valeurs = form.getAll(cle);
    if ([...places.keys()].some((i) => valeurs[i] !== "")) return false;
  }
  for (const [cle, places] of parCle) {
    const valeurs = form.getAll(cle);
    form.delete(cle);
    valeurs.forEach((v, i) => form.append(cle, places.get(i) ?? v));
  }
  return true;
}

/** Un document trop lourd même pour l'envoi à part : son poids, que rien n'est parti, et quoi faire. */
export function messageDocumentTropLourd(nom: string, octets: number): string {
  return `« ${nom.trim() || "Ce document"} » pèse ${tailleEnClair(octets)} : c’est trop pour un seul document (${tailleEnClair(LIMITE_DOCUMENT)} au plus). `
    + "Rien n’a été envoyé. Enregistrez-le de nouveau en qualité plus basse (en noir et blanc, par exemple) ou prenez chaque page en photo "
    + "(Miya allège les photos), puis remplacez-le et cliquez de nouveau.";
}

/** Le dépôt d'un document lourd n'a pas abouti dans le navigateur. */
export function messageDepotEchoue(nom: string): string {
  return `« ${nom.trim() || "Un document"} » n’a pas pu être envoyé : la connexion a été coupée ou trop lente. Rien n’a été créé et votre saisie est gardée. `
    + "Cliquez de nouveau sur le bouton.";
}

/** Le serveur n'a pas pu reprendre un document déposé à part. */
export const MESSAGE_REPRISE_ECHOUEE =
  "Un document envoyé à part n’a pas pu être repris : rien n’a été créé et votre saisie est gardée. Cliquez de nouveau sur le bouton : il sera renvoyé.";
