// Préparation d'une photo ou d'un PDF de grille tarifaire avant sa lecture par l'IA : contrôles du fichier et découpe
// du PDF en morceaux de quelques pages. Aucun appel à l'IA ici (testable sans rien dépenser) : l'action serveur
// « lireGrilleDocument » envoie le morceau préparé, puis nettoie la réponse avec « pagesPropres » (lib/grilles.ts).
import { PDFDocument } from "pdf-lib";
import { MESSAGE_TROP_LOURD, TAILLE_MAX_DOCUMENT } from "./grilles";

export const IMAGES_LISIBLES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
/** Pages d'un PDF envoyées ensemble à la lecture (au-delà, la réponse risque d'être coupée). */
export const PAGES_PAR_LECTURE = 3;
export const PAGES_MAX = 40;
export const TAILLE_MAX = TAILLE_MAX_DOCUMENT;

export type DocumentPrepare = {
  /** Contenu à envoyer à la lecture : la photo telle quelle, ou les pages `debut` à `fin` du PDF. */
  base64: string;
  type: string;
  /** Numéros donnés aux pages lues dans l'import (de `premiere` à `derniere`). */
  premiere: number;
  derniere: number;
  /** Nombre de pages du fichier (1 pour une photo). */
  totalPages: number;
  /** Page du fichier à lire ensuite, ou null si tout est lu. */
  suivante: number | null;
};

/**
 * Contrôle le fichier et prépare la partie à lire : une photo entière, ou jusqu'à PAGES_PAR_LECTURE pages d'un PDF à
 * partir de la page `debut`. `numero` : numéro donné dans l'import à la première page lue. Rend un message clair
 * quand le fichier ne peut pas être lu.
 */
export async function preparerDocument(
  f: { nom: string; type: string; octets: Uint8Array }, debut = 1, numero = 1,
): Promise<DocumentPrepare | { erreur: string }> {
  const nom = f.nom.toLowerCase();
  const pdf = f.type === "application/pdf" || nom.endsWith(".pdf");
  if (!f.octets.length) return { erreur: "Choisissez une photo ou un PDF." };
  if (/\.(heic|heif)$/.test(nom) || /hei[cf]/.test(f.type))
    return { erreur: "Les photos HEIC ne peuvent pas être lues. Utilisez « Prendre une photo » sur cet écran, ou enregistrez la photo en JPG." };
  if (!pdf && !IMAGES_LISIBLES.includes(f.type)) return { erreur: "Ce fichier n’est ni une photo (JPG, PNG) ni un PDF." };
  if (f.octets.length > TAILLE_MAX) return { erreur: MESSAGE_TROP_LOURD };
  const octets = Buffer.from(f.octets.buffer, f.octets.byteOffset, f.octets.byteLength);
  if (!pdf) {
    if (debut > 1) return { erreur: "Une photo n’a qu’une page." };
    return { base64: octets.toString("base64"), type: f.type, premiere: numero, derniere: numero, totalPages: 1, suivante: null };
  }
  let doc: PDFDocument;
  try { doc = await PDFDocument.load(octets, { ignoreEncryption: true }); } catch { return { erreur: "Ce PDF ne s’ouvre pas. Essayez une photo des pages." }; }
  const total = doc.getPageCount();
  if (total > PAGES_MAX) return { erreur: `Ce PDF a ${total} pages : envoyez seulement les pages de vos verres (${PAGES_MAX} au plus).` };
  if (debut > total) return { erreur: "Cette page n’existe pas dans le PDF." };
  const fin = Math.min(total, debut + PAGES_PAR_LECTURE - 1);
  let base64 = octets.toString("base64");
  if (debut > 1 || fin < total) {
    const extrait = await PDFDocument.create();
    for (const p of await extrait.copyPages(doc, Array.from({ length: fin - debut + 1 }, (_, i) => debut - 1 + i))) extrait.addPage(p);
    base64 = Buffer.from(await extrait.save()).toString("base64");
  }
  return { base64, type: "application/pdf", premiere: numero, derniere: numero + fin - debut, totalPages: total, suivante: fin < total ? fin + 1 : null };
}
