// Les documents qu'une mission du robot lit, nomme et joint (outils lire_document, nommer_document, choisir_pieces de
// worker/robot.ts) ; demande de l'opticienne du 24/12 : le devis normalisé exporté du logiciel n'avait pas pu être
// rangé « À faire signer » ni rattaché à la visite, et l'accord PEC donné à la mission n'avait pas pu être ouvert.
// - Un fichier du logiciel du magasin vu pendant une mission qui ne l'héberge pas (ni facturation, ni recherche de
//   pièces : « lu seulement », pour que les ordonnances ne soient jamais hébergées) reste dans le dossier temporaire du
//   robot ; il n'entre dans Miya que si l'IA le nomme devis (ou devis signé) : il est alors rangé dans le dossier sous
//   « NOM PRENOM DEVIS LUNETTES 2026.pdf » (filtre « À faire signer » de l'onglet Documents) et joignable sous ce nom.
// - lire_document lit aussi, par son nom, un document de la mission (fourni au départ ou joignable) : PDF ou image,
//   avec la même limite de taille que les PDF de la documentation lus en entier (lire_documentation). Seuls les fichiers
//   de cette mission sont cherchés (jamais la base) : rien d'un autre magasin ne peut être lu.
// - Un document fourni à la mission que personne n'a encore classé (« DOCUMENT ») peut être nommé par l'IA après l'avoir
//   lu (ex. l'accord PEC rangé sans type) ; jamais un document dont le type est déjà choisi.
// Fonctions pures, testées dans tests/robot-documents-mission.test.ts.
import type Anthropic from "@anthropic-ai/sdk";
import { genreDuNom, NOM_CLAIR, nomClairDit, type GenreDocument } from "./nom-document";

/** Les genres qui font entrer dans Miya un fichier du logiciel vu par une mission qui ne l'héberge pas. */
export const GENRES_DEPUIS_LOGICIEL = ["devis", "devis_signe"] as const satisfies readonly GenreDocument[];
export const rangeDepuisLeLogiciel = (genre: string): boolean => (GENRES_DEPUIS_LOGICIEL as readonly string[]).includes(genre);

/** La même limite que les PDF de la documentation lus en entier par lire_documentation (lib/documentation-miya.ts). */
export const TAILLE_MAX_LECTURE = 3 * 1024 * 1024;

/** Ce que l'IA sait lire en entier : un PDF, ou une image JPEG, PNG, GIF ou WebP. */
export type TypeLisible = "application/pdf" | "image/jpeg" | "image/png" | "image/gif" | "image/webp";

/** Le type d'un fichier d'après ses premiers octets (jamais d'après son nom), ou null s'il n'est pas lisible. */
export function typeLisible(contenu: Uint8Array): TypeLisible | null {
  const b = (i: number) => contenu[i];
  const ascii = (de: number, a: number) => String.fromCharCode(...contenu.subarray(de, a));
  if (contenu.length >= 5 && ascii(0, 5) === "%PDF-") return "application/pdf";
  if (contenu.length >= 3 && b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "image/jpeg";
  if (contenu.length >= 8 && b(0) === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (contenu.length >= 6 && /^GIF8[79]a$/.test(ascii(0, 6))) return "image/gif";
  if (contenu.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

const mo = (octets: number) => `${(octets / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo`;

/** Peut-on joindre ce fichier en entier pour l'IA ? Sinon, la phrase qui lui dit quoi faire. */
export function lecturePossible(nom: string, contenu: Uint8Array | null): { ok: true; type: TypeLisible } | { ok: false; texte: string } {
  if (!contenu || !contenu.length) return { ok: false, texte: `Le document « ${nom} » n'a pas pu être ouvert. Ouvre-le à l'écran et lis-le sur une capture d'écran avec zoom.` };
  const type = typeLisible(contenu);
  if (!type) return { ok: false, texte: `Le document « ${nom} » n'est ni un PDF ni une image lisible. Ouvre-le à l'écran et lis-le sur une capture d'écran avec zoom.` };
  if (contenu.length > TAILLE_MAX_LECTURE) {
    return { ok: false, texte: `Le document « ${nom} » est trop lourd pour être lu en entier (${mo(contenu.length)}, au plus ${mo(TAILLE_MAX_LECTURE)}). Ouvre-le à l'écran et lis-le sur une capture d'écran avec zoom.` };
  }
  return { ok: true, type };
}

export type DocumentALire = { nom: string; contenu: Buffer; type?: TypeLisible };

/** Les blocs du message qui joint les documents demandés : un PDF en document, une image précédée de son nom. */
export function blocsLecture(docs: readonly DocumentALire[]): Anthropic.ContentBlockParam[] {
  return docs.flatMap((d): Anthropic.ContentBlockParam[] => {
    const data = d.contenu.toString("base64");
    if (d.type && d.type !== "application/pdf") {
      return [{ type: "text", text: `Image « ${d.nom} » :` }, { type: "image", source: { type: "base64", media_type: d.type, data } }];
    }
    return [{ type: "document", title: d.nom, source: { type: "base64", media_type: "application/pdf", data } }];
  });
}

/**
 * Un document fourni à la mission que l'IA peut nommer après l'avoir lu : seulement s'il n'est encore classé dans aucun
 * type (genre « autre » ou inconnu, nom « … DOCUMENT … 2026 » ou ancien nom qui ne dit rien). Jamais un document dont
 * l'opticienne ou Miya a déjà choisi le type (ordonnance, accord, « Attestation C2S »…).
 */
export function documentFourniNommable(doc: { nom: string; genre?: string | null }): boolean {
  const genre = doc.genre ?? null;
  if (genre !== null && genre !== "autre") return false;
  const nom = String(doc.nom ?? "").trim();
  return NOM_CLAIR.test(nom) ? nomClairDit(nom, "DOCUMENT") : genreDuNom(nom) === null;
}

/** Ce que l'outil nommer_document répond après avoir rangé un devis du logiciel dans le dossier. */
export function texteDevisRange(nom: string, genre: string, existant: boolean): string {
  const ou = genre === "devis" ? " Il est dans « À faire signer » de l'onglet Documents du dossier." : "";
  return (existant ? `Ce devis était déjà dans le dossier : « ${nom} ».` : `Devis rangé dans le dossier : « ${nom} ».`) + ou +
    ` Pour le joindre (visite du logiciel, plateforme, e-mail), appelle choisir_pieces avec ce nom, puis clique sur le bouton de fichier.`;
}
