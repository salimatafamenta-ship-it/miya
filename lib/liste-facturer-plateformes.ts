// « À facturer sur les plateformes » : les factures faites dans le logiciel du magasin que l'opticien doit encore
// facturer lui-même sur le site d'une plateforme (Mercer Pro Santé refuse la facturation depuis le Chrome piloté par
// Miya). Une liste à l'écran, un PDF à imprimer (un bloc par plateforme, une case « Fait » à cocher sur papier).
// Fonctions pures, sans lecture de base (testées dans tests/liste-facturer-plateformes.test.ts) ; la lecture est dans
// lib/liste-facturer-plateformes-serveur.ts.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { clientDuTitre, plateformeAFacturer } from "./facture-logiciel";
import { memePlateforme, motsCles, surSiteDeLaPlateforme } from "./facturation-portail";
import { naissanceDuDossier } from "./vente-conversation";
import { classerDocument } from "./fiche-dossier";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Une facture lue en base (table `factures`), avec son dossier. */
export type FactureLue = {
  id: string; dossier_id: string | null; numero: string; statut: string; date_emission?: string | null;
  montant_ttc?: number | string | null; part_mutuelle?: number | string | null; client_nom?: string | null; details?: unknown;
};
export type DossierLu = { id: string; titre: string; champs?: unknown };

/** Une ligne de la liste : ce que l'opticien saisit sur le portail. Une valeur inconnue reste vide. */
export type LigneAFacturer = {
  factureId: string; dossierId: string; client: string; naissance: string; accord: string;
  /** AAAA-MM-JJ */ delivrance: string; numero: string; montant: number | null;
  /** Le n° donné par le logiciel du magasin, quand il diffère du n° de Miya (sert à reconnaître le PDF de la facture). */
  numeroLogiciel?: string;
  /** La date de la facture (AAAA-MM-JJ) : imprimée à côté de son n° (« N° 1234 du 02/01/2027 »). */
  dateFacture?: string;
  /**
   * Bloc « Dépôt » du PDF : l'équipement facturé et chaque pièce à déposer, dans Miya ou manquante. `aTrouver` : pièce
   * que Miya ne sait pas relier (imprimée « à trouver par vous ») ; `note` : ce que Miya en dit (« pas dans MyEasy »).
   */
  depot?: { equipement: string; pieces: { libelle: string; ok: boolean; aTrouver?: boolean; note?: string }[] };
};
/** `depot` : bloc d'un portail où l'opticien dépose des pièces (colonnes Client, Équipement, Pièces, Fait). */
export type GroupeAFacturer = { plateforme: string; lignes: LigneAFacturer[]; depot?: boolean };

const nombre = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : Number.NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Les factures à facturer par l'opticien sur une plateforme (étape 1 faite, étape 2 à faire), regroupées par
 * plateforme (ordre alphabétique), les plus anciennes d'abord dans chaque groupe. Deux noms du même portail
 * (« Ociane » saisi à la main, « Ociane Matmut » du catalogue ; « Mercer », « Mercer Pro Santé ») font un seul groupe,
 * sous le nom le plus long. Montant : celui pris en charge relevé pour le portail, sinon la part mutuelle de la
 * facture ; jamais le montant TTC (ce n'est pas ce que la plateforme paie). Une facture sans dossier n'est pas listée.
 */
export function groupesAFacturer(factures: readonly FactureLue[], dossiers: readonly DossierLu[]): GroupeAFacturer[] {
  const parId = new Map(dossiers.map((d) => [d.id, d]));
  const groupes = new Map<string, GroupeAFacturer & { noms: string[] }>();
  for (const f of factures) {
    const plateforme = plateformeAFacturer(f);
    if (!plateforme || !f.dossier_id) continue;
    const dossier = parId.get(f.dossier_id);
    if (!dossier) continue;
    const portail = objet(objet(f.details).portail);
    const numeroLogiciel = texte(objet(f.details).numero_logiciel);
    const ligne: LigneAFacturer = {
      factureId: f.id, dossierId: f.dossier_id,
      client: clientDuTitre(dossier.titre || texte(f.client_nom)) || texte(f.client_nom),
      naissance: naissanceDuDossier(dossier.champs),
      accord: texte(portail.accord),
      delivrance: texte(portail.date_delivrance) || texte(f.date_emission),
      numero: f.numero,
      montant: nombre(portail.montant) ?? nombre(f.part_mutuelle),
      ...(numeroLogiciel && numeroLogiciel !== f.numero ? { numeroLogiciel } : {}),
    };
    const cle = plateforme.toLocaleLowerCase("fr");
    const g = groupes.get(cle) ?? [...groupes.values()].find((x) => x.noms.some((n) => memePlateforme(n, plateforme)))
      ?? { plateforme, lignes: [], noms: [] };
    if (!g.noms.includes(plateforme)) g.noms.push(plateforme);
    if (plateforme.length > g.plateforme.length) g.plateforme = plateforme;
    g.lignes.push(ligne);
    groupes.set(cle, g);
  }
  return [...new Set(groupes.values())]
    .map(({ noms: _noms, ...g }) => ({ ...g, lignes: g.lignes.sort((a, b) => a.delivrance.localeCompare(b.delivrance) || a.client.localeCompare(b.client, "fr")) }))
    .sort((a, b) => a.plateforme.localeCompare(b.plateforme, "fr"));
}

/** Nombre de dossiers (pas de factures) en attente : pour la pastille de la barre latérale. */
export const nombreDossiersAFacturer = (groupes: readonly GroupeAFacturer[]) =>
  new Set(groupes.flatMap((g) => g.lignes.map((l) => l.dossierId))).size;

/** Un accès du magasin, sans identifiant ni mot de passe. */
export type AccesSite = { nom?: string | null; url?: string | null; type?: string | null };

/**
 * L'adresse du site de la plateforme, prise dans les accès du magasin (jamais d'identifiant). Par ordre de préférence :
 * l'accès qui porte son nom (« OCIANE MATMUT » pour « Ociane Matmut » ou « Ociane »), puis celui dont le nom ou
 * l'adresse contient tous ses mots (le portail d'Ociane plutôt que celui de la mutuelle Matmut), enfin le premier dont
 * le nom ou l'adresse la nomme. Ainsi une page interne du portail (changement de mot de passe) enregistrée sous le nom
 * de son adresse ne passe pas avant l'accueil enregistré sous le nom du portail. Seulement une adresse http(s) ;
 * sinon null (pas de bouton).
 */
export function adressePlateforme(plateforme: string, acces: readonly AccesSite[]): string | null {
  const regle = { par: "opticien" as const, plateforme, noms: [plateforme] };
  const cles = motsCles(plateforme);
  const lieu = (a: AccesSite, url: string) => {
    let hote = "";
    try { hote = new URL(url).hostname.toLowerCase(); } catch { /* adresse déjà vérifiée */ }
    return `${texte(a.nom)} ${hote}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  };
  const candidats: { a: AccesSite; url: string }[] = [];
  for (const a of acces) {
    const url = texte(a.url);
    if (!/^https?:\/\//i.test(url)) continue;
    try { new URL(url); } catch { continue; }
    if (surSiteDeLaPlateforme({ nom: a.nom, url, type: a.type }, null, regle)) candidats.push({ a, url });
  }
  return (candidats.find((c) => memePlateforme(c.a.nom, plateforme))
    ?? candidats.find((c) => cles.length > 0 && cles.every((k) => lieu(c.a, c.url).includes(k)))
    ?? candidats[0])?.url ?? null;
}

// ---------------------------------------------------------------------------
// Documents du dossier à télécharger depuis la liste (écran seulement)
// ---------------------------------------------------------------------------

/** Les documents proposés sur chaque ligne, dans cet ordre (genres de la fiche du dossier, classerDocument). */
export const DOCUMENTS_A_FACTURER = ["Accord PEC", "Facture", "Ordonnance"] as const;
export type GenreAFacturer = (typeof DOCUMENTS_A_FACTURER)[number];

/**
 * Un document lu en base (table `documents`) : son nom et son chemin dans le stockage privé, jamais son contenu. `genre`
 * (genre enregistré, il l'emporte sur le nom comme dans la fiche du dossier) et `nom_origine` (nom du fichier déposé)
 * quand la base les a (migration du 23/12).
 */
export type DocumentLu = {
  id: string; dossier_id: string | null; nom: string; chemin: string; source?: string | null; created_at: string;
  genre?: string | null; nom_origine?: string | null;
  /** Le type du fichier (PDF, photo) et ce que Miya en a fait (« Lu par Miya ») : pour la préparation des pièces. */
  type?: string | null; utilisations?: unknown;
};
/**
 * Le document retenu pour un genre. `autres` : les noms des autres documents du même genre dans le dossier ;
 * `parNumero` : le n° (de la facture ou de l'accord de la ligne) que porte son nom ; `aVerifier` : pourquoi le choix
 * n'est pas sûr (l'écran écrit « à vérifier » à côté de la flèche).
 */
export type DocumentChoisi = { id: string; nom: string; chemin: string; autres: string[]; parNumero?: string; aVerifier?: string };
/**
 * Aucun document à télécharger pour ce genre (« pas dans Miya ») : rien dans le dossier ne peut l'être, ou les fichiers
 * de ce genre portent le numéro d'une autre facture. `raison` : l'info-bulle. Un document peut-être le bon (nom non
 * reconnu) se télécharge d'un clic, marqué « à vérifier » : l'opticien n'a jamais à ouvrir le dossier pour le prendre.
 */
export type DocumentManquant = { etat: "absent"; raison: string };
export type DocumentsLigne = { genre: GenreAFacturer; document: DocumentChoisi | null; manque?: DocumentManquant }[];

/**
 * Ce que la ligne sait pour choisir ses documents : ses numéros de facture (celui de Miya, celui du logiciel), son n°
 * d'accord, et ceux des autres lignes du même dossier sur la page (un dossier peut avoir plusieurs factures à facturer).
 */
export type RepereLigne = { numeros: string[]; accord?: string; autresNumeros?: string[]; autresAccords?: string[] };

const numerosDe = (l: Pick<LigneAFacturer, "numero" | "numeroLogiciel">) => [l.numero, l.numeroLogiciel ?? ""].map((x) => x.trim()).filter(Boolean);

/** Les repères de chaque ligne (clé : identifiant de la facture), d'après toutes les lignes de la page. */
export function reperesDesLignes(lignes: readonly LigneAFacturer[]): Map<string, RepereLigne> {
  return new Map(lignes.map((l) => {
    const memeDossier = lignes.filter((x) => x.dossierId === l.dossierId && x.factureId !== l.factureId);
    const miens = numerosDe(l);
    return [l.factureId, {
      numeros: miens, accord: l.accord,
      autresNumeros: [...new Set(memeDossier.flatMap(numerosDe))].filter((n) => !miens.includes(n)),
      autresAccords: [...new Set(memeDossier.map((x) => x.accord.trim()).filter((a) => a && a !== l.accord.trim()))],
    }];
  }));
}

/**
 * Le genre d'un document comme la fiche du dossier : son genre enregistré, sinon son nom (« Facture_5409.pdf » : le
 * tiret bas vaut une espace).
 */
export const genreDuDocument = (d: { nom: string; source?: string | null; genre?: string | null }) =>
  classerDocument({ nom: d.nom.replace(/_+/g, " "), source: d.source, genre: d.genre }).genre;

/** Les documents de chaque dossier, du plus récent au plus ancien. Un document sans dossier est ignoré. */
export function documentsParDossier(docs: readonly DocumentLu[]): Map<string, DocumentLu[]> {
  const parDossier = new Map<string, DocumentLu[]>();
  for (const d of docs) if (d.dossier_id) parDossier.set(d.dossier_id, [...(parDossier.get(d.dossier_id) ?? []), d]);
  for (const l of parDossier.values()) l.sort((a, b) => b.created_at.localeCompare(a.created_at) || a.nom.localeCompare(b.nom, "fr"));
  return parDossier;
}

const sansAccents = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** Le nom du document contient-il ce numéro (de facture, d'accord), entier (« facture-5438.pdf » pour 5438, pas « 54380 ») ? */
export function porteLeNumero(nom: string, numero: string): boolean {
  const n = sansAccents(numero.trim());
  if (!n) return false;
  const echappe = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${echappe}($|[^a-z0-9])`).test(sansAccents(nom));
}

/** Dates écrites dans un nom de fichier (2026-12-20, 20/12/2026, 20-12-26, 20261220) : ce ne sont pas des numéros. */
const DATES = /\d{4}[-_./ ]\d{1,2}[-_./ ]\d{1,2}|\d{1,2}[-_./ ]\d{1,2}[-_./ ]\d{2,4}|(?<!\d)(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?!\d)/g;
/** Les suites d'au moins trois chiffres, sans zéros de tête (« F-2026-0012 » : 2026 et 12). */
const chiffres = (s: string) => (s.match(/\d{3,}/g) ?? []).map((r) => r.replace(/^0+(?=\d)/, ""));

/** L'année que Miya met à la fin des noms qu'elle donne (« TEST CLIENT ACCORD PEC 2026.pdf », « … 2026 (2).pdf ») : pas un numéro. */
const ANNEE_EN_FIN = /(^|[\s_-])(?:19|20)\d{2}(?:\s\(\d+\))?$/;

/**
 * Le nom porte-t-il un autre numéro que ceux donnés ? Une suite d'au moins trois chiffres qui n'est ni dans l'un de ces
 * numéros, ni dans une date, ni l'année que Miya met à la fin des noms des documents rangés (« Facture 5409.pdf » pour
 * la facture 5410 : oui ; « Facture client.pdf », « TEST CLIENT ACCORD PEC 2026.pdf » : non).
 */
export function porteUnAutreNumero(nom: string, numeros: readonly string[]): boolean {
  const connus = new Set(numeros.flatMap(chiffres));
  return chiffres(nom.replace(/\.[a-z0-9]{2,5}$/i, "").trim().replace(ANNEE_EN_FIN, " ").replace(DATES, " ")).some((r) => !connus.has(r));
}

/** Ce qui est classé « Accord PEC » sans être un accord : une demande, un accusé, un refus, un rejet, une annulation. */
const PAS_UN_ACCORD = /\bdemande|\baccuse|\brefus|\brejet|\bannul/;
const estUnAccord = (d: DocumentLu) => !PAS_UN_ACCORD.test(sansAccents(d.nom.replace(/_+/g, " ")));

/**
 * Les documents au nom non reconnu qui peuvent être de ce genre (« document-2027-01-02-3.pdf » : un PDF qu'une
 * plateforme a ouvert dans un onglet, rangé par le robot). Ceux du robot (source « portail ») viennent d'une plateforme
 * ou du logiciel : un accord, un refus, une facture, jamais une ordonnance ; sauf ceux rangés par une recherche de
 * pièces dans le logiciel du magasin (source « logiciel », lib/facturer-chaine.ts), qui peuvent l'être. Ceux que Miya
 * crée (« genere ») sont nommés.
 */
const peutEtre = (genre: GenreAFacturer, d: DocumentLu) =>
  genreDuDocument(d) === null && d.source !== "genere" && (genre !== "Ordonnance" || d.source !== "portail");

const listeNoms = (docs: readonly { nom: string }[], max = 3) =>
  docs.slice(0, max).map((d) => `« ${d.nom} »`).join(", ") + (docs.length > max ? ` et ${docs.length - max} autre${docs.length - max > 1 ? "s" : ""}` : "");
const LE_GENRE: Record<GenreAFacturer, string> = { "Accord PEC": "l’accord", Facture: "la facture", Ordonnance: "l’ordonnance" };
const UN_GENRE: Record<GenreAFacturer, string> = { "Accord PEC": "un accord", Facture: "une facture", Ordonnance: "une ordonnance" };
const DE_GENRE: Record<GenreAFacturer, string> = { "Accord PEC": "d’accord de prise en charge", Facture: "de facture", Ordonnance: "d’ordonnance" };

/**
 * Pour une ligne de la liste : l'accord de prise en charge, la facture et l'ordonnance du dossier (`docs`, déjà limités
 * au dossier de la ligne et au magasin). Jamais un document d'un autre genre, ni une facture qui porte un autre numéro :
 *  - Facture : celle dont le nom porte le n° de la ligne. Sinon, quand le dossier n'a qu'une ligne, la plus récente dont
 *    le nom ne porte aucun autre numéro, marquée « à vérifier » ; sinon « pas dans Miya ».
 *  - Accord PEC : celui dont le nom porte le n° d'accord, sinon le plus récent (une demande, un accusé, un refus ou une
 *    annulation ne sont pas des accords) ; « à vérifier » quand son nom porte un autre numéro ou que le dossier a
 *    plusieurs accords à facturer.
 *  - Ordonnance : la plus récente.
 * Aucun document de ce genre : « pas dans Miya », sauf si le dossier a un document au nom non reconnu qui peut l'être :
 * il se télécharge alors d'un clic, « à vérifier ».
 */
export function documentsDeLaLigne(docs: readonly DocumentLu[], repere: RepereLigne = { numeros: [] }): DocumentsLigne {
  const recents = [...docs].sort((a, b) => b.created_at.localeCompare(a.created_at) || a.nom.localeCompare(b.nom, "fr"));
  const numeros = repere.numeros.map((n) => n.trim()).filter(Boolean);
  const accord = (repere.accord ?? "").trim();
  const autresNumeros = (repere.autresNumeros ?? []).filter((n) => n.trim() && !numeros.includes(n.trim()));
  const autresAccords = (repere.autresAccords ?? []).filter((a) => a.trim() && a.trim() !== accord);
  const leNumero = numeros[0] ? `le n° ${numeros[0]}` : "le numéro de la facture";

  return DOCUMENTS_A_FACTURER.map((genre) => {
    const duGenre = recents.filter((d) => genreDuDocument(d) === genre);
    const candidats = genre === "Accord PEC" ? duGenre.filter(estUnAccord) : duGenre;
    const choisir = (d: DocumentLu, o: { parNumero?: string; aVerifier?: string } = {}) => ({
      genre, document: { id: d.id, nom: d.nom, chemin: d.chemin, autres: candidats.filter((x) => x !== d).map((x) => x.nom),
        ...(o.parNumero ? { parNumero: o.parNumero } : {}), ...(o.aVerifier ? { aVerifier: o.aVerifier } : {}) },
    });
    const absent = (raison: string) => ({ genre, document: null, manque: { etat: "absent" as const, raison } });

    if (genre === "Facture" && candidats.length) {
      const n = numeros.find((x) => candidats.some((d) => porteLeNumero(d.nom, x)));
      if (n) return choisir(candidats.find((d) => porteLeNumero(d.nom, n))!, { parNumero: n });
      const sansAutreNumero = candidats.filter((d) => !porteUnAutreNumero(d.nom, numeros) && !autresNumeros.some((x) => porteLeNumero(d.nom, x)));
      if (!sansAutreNumero.length) {
        return absent(`Aucune facture du dossier ne porte ${leNumero} : ${listeNoms(candidats)} ${candidats.length > 1 ? "portent" : "porte"} un autre numéro.`);
      }
      return choisir(sansAutreNumero[0], { aVerifier: autresNumeros.length
        ? `son nom ne porte pas ${leNumero} et ce dossier a plusieurs factures à facturer : ouvrez-la avant de la déposer.`
        : `son nom ne porte pas ${leNumero} : ouvrez-la avant de la déposer.` });
    }

    if (genre === "Accord PEC" && candidats.length) {
      const parNumero = accord ? candidats.find((d) => porteLeNumero(d.nom, accord)) : undefined;
      if (parNumero) return choisir(parNumero, { parNumero: accord });
      const libres = candidats.filter((d) => !autresAccords.some((a) => porteLeNumero(d.nom, a)));
      if (!libres.length) return absent(`Les accords du dossier portent le n° d’une autre facture : ${listeNoms(candidats)}.`);
      const d = libres[0];
      const aVerifier = accord && porteUnAutreNumero(d.nom, [accord]) ? `son nom porte un autre numéro que l’accord ${accord} : ouvrez-le avant de le déposer.`
        : autresAccords.length ? `ce dossier a plusieurs accords à facturer et son nom ne porte pas ${accord ? `le n° ${accord}` : "le numéro de l’accord"} : ouvrez-le avant de le déposer.`
        : undefined;
      return choisir(d, { aVerifier });
    }

    if (candidats.length) return choisir(candidats[0]);
    const inconnus = recents.filter((d) => peutEtre(genre, d));
    if (inconnus.length) {
      // Peut-être le bon : le plus récent se télécharge d'un clic, « à vérifier » ; les autres sont nommés dans l'info-bulle
      const d = inconnus[0];
      return { genre, document: { id: d.id, nom: d.nom, chemin: d.chemin, autres: inconnus.slice(1).map((x) => x.nom),
        aVerifier: `aucun document n’est reconnu comme ${UN_GENRE[genre]} et son nom n’est pas reconnu : c’est peut-être ${LE_GENRE[genre]}, ouvrez-le avant de le déposer.` } };
    }
    // Une demande, un accusé, un refus : nommés dans l'info-bulle, jamais proposés comme l'accord
    // (classés « Demande PEC » ou « Refus PEC » depuis le rangement des documents, 23/12)
    const pasUnAccord = genre === "Accord PEC"
      ? recents.filter((d) => { const g: string | null = genreDuDocument(d); return g === "Accord PEC" || g === "Demande PEC" || g === "Refus PEC"; })
      : [];
    return { genre, document: null, manque: { etat: "absent" as const, raison: `Pas ${DE_GENRE[genre]} dans les documents du dossier.` +
      (pasUnAccord.length ? ` ${pasUnAccord.length > 1 ? "Ceux-ci ne sont pas des accords" : "Celui-ci n’est pas un accord"} : ${listeNoms(pasUnAccord)}.` : "") } };
  });
}

/** Les chemins à signer pour toute la page (une seule demande au stockage), sans doublon. */
export const cheminsDesLignes = (lignes: readonly DocumentsLigne[]) =>
  [...new Set(lignes.flatMap((l) => l.flatMap((x) => (x.document ? [x.document.chemin] : []))))];

/** Le lien signé, qui fait enregistrer le fichier sous son nom au lieu de l'ouvrir (paramètre « download » du stockage). */
export const lienDeTelechargement = (lienSigne: string, nom: string) =>
  `${lienSigne}${lienSigne.includes("?") ? "&" : "?"}download=${encodeURIComponent(nom.trim() || "document")}`;

/**
 * L'info-bulle d'un lien : le nom du fichier, pourquoi il est retenu (le numéro que porte son nom, ou le plus récent),
 * ce qui est à vérifier, et les autres documents du même genre dans le dossier.
 */
export function infoBulleDocument(d: DocumentChoisi): string {
  const pourquoi = d.parNumero ? `son nom porte le n° ${d.parNumero}` : d.autres.length ? "le plus récent" : "";
  return `Télécharger « ${d.nom} »${pourquoi ? ` (${pourquoi})` : ""}.` +
    (d.aVerifier ? ` À vérifier : ${d.aVerifier}` : "") +
    (d.autres.length ? ` ${d.autres.length > 1 ? "Autres" : "Autre"} dans le dossier : ${d.autres.map((n) => `« ${n} »`).join(", ")}.` : "");
}

/** JJ/MM/AAAA, ou "" */
export const dateFr = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
};
/** « 1 234,50 € », sans espace insécable étroit (illisible pour les polices du PDF). */
export const montantFr = (n: number | null) => {
  if (n == null) return "";
  const [ent, dec] = n.toFixed(2).split(".");
  return `${ent.replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${dec} €`;
};

// ---------------------------------------------------------------------------
// PDF A4 (pdf-lib, polices standard)
// ---------------------------------------------------------------------------
const LARGEUR = 595.28, HAUTEUR = 841.89, MARGE = 36;
const NOIR = rgb(0.1, 0.1, 0.09), GRIS = rgb(0.42, 0.4, 0.37), TRAIT = rgb(0.78, 0.76, 0.72), FOND = rgb(0.95, 0.94, 0.91);

/** Les colonnes du tableau, en points (somme = largeur utile). */
export const COLONNES_PDF = [
  { titre: "Client", largeur: 116 }, { titre: "Naissance", largeur: 56 }, { titre: "N° d'accord", largeur: 80 },
  { titre: "Délivrance", largeur: 56 }, { titre: "N° facture", largeur: 64 }, { titre: "Date facture", largeur: 56 }, { titre: "Montant", largeur: 58 },
  { titre: "Fait", largeur: 37.28 },
] as const;

// Les polices standard ne couvrent que WinAnsi (ASCII, Latin-1, et € Œ œ Š š Ÿ Ž ž) : une autre lettre accentuée perd
// son accent (« Ł » devient « L »), jamais la lettre ; un signe inconnu est retiré.
const WINANSI = /^[\x20-\x7E\xA0-\xFF€ŒœŠšŸŽž]$/;
const LETTRES: Record<string, string> = { Ł: "L", ł: "l", Đ: "D", đ: "d", Ħ: "H", ħ: "h", ı: "i", Ŀ: "L", ŀ: "l", ŉ: "n", Ŧ: "T", ŧ: "t", ẞ: "SS" };
export function propre(s: string): string {
  const t = s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[\u202f\u00a0]/g, " ").replace(/…/g, "...");
  return [...t].map((c) => {
    if (WINANSI.test(c)) return c;
    if (LETTRES[c]) return LETTRES[c];
    const base = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return [...base].every((x) => WINANSI.test(x)) ? base : "";
  }).join("");
}

/**
 * Le texte d'une cellule, sans jamais rien couper : à la taille donnée s'il tient, sinon en plus petit (jusqu'à 7 pt),
 * sinon sur plusieurs lignes (aux espaces si possible). Un n° d'accord ou de facture reste entier, à recopier sur le portail.
 */
export function lignesCellule(t: string, police: PDFFont, taille: number, largeur: number): { taille: number; lignes: string[] } {
  const s = propre(t);
  for (let z = taille; z >= 7; z -= 0.5) if (police.widthOfTextAtSize(s, z) <= largeur) return { taille: z, lignes: [s] };
  const lignes: string[] = [];
  let ligne = "";
  for (const mot of s.split(/(?<= )/)) {
    for (const c of police.widthOfTextAtSize(mot, 7) <= largeur ? [mot] : [...mot]) {
      if (ligne && police.widthOfTextAtSize(ligne + c, 7) > largeur) { lignes.push(ligne.trimEnd()); ligne = c.trimStart(); } else ligne += c;
    }
  }
  if (ligne.trim()) lignes.push(ligne.trimEnd());
  return { taille: 7, lignes };
}

/** Les colonnes d'un bloc « Dépôt » (somme = largeur utile, comme COLONNES_PDF). */
export const COLONNES_DEPOT_PDF = [
  { titre: "Client", largeur: 128 }, { titre: "Facture", largeur: 98 }, { titre: "Équipement", largeur: 70 }, { titre: "Pièces", largeur: 190 },
  { titre: "Fait", largeur: 37.28 },
] as const;
/** « N° 1234 du 02/01/2027 » (ou le n° seul si la date est inconnue). */
export const factureEtDate = (numero: string, date?: string) => `N° ${numero}${date && dateFr(date) ? ` du ${dateFr(date)}` : ""}`;

/**
 * Le PDF de la liste : nom du magasin, date, un bloc par plateforme avec les colonnes de l'écran et une case
 * « Fait » vide, plusieurs pages si besoin (l'en-tête du tableau est répété), « Page x / n » en bas. Bloc « Dépôt »
 * (groupe.depot) : Client, Facture (n° et date), Équipement, chaque pièce cochée (dans Miya) ou avec sa note (« manque »,
 * « pas dans MyEasy »…), Fait. Jamais de n° de sécurité sociale.
 */
export async function pdfAFacturer(o: { magasin: string; date: string; groupes: readonly GroupeAFacturer[] }): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`À facturer sur les plateformes - ${dateFr(o.date)}`);
  doc.setCreator("Miya");
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const gras = await doc.embedFont(StandardFonts.HelveticaBold);
  let page: PDFPage = doc.addPage([LARGEUR, HAUTEUR]);
  let y = HAUTEUR - MARGE;
  const ecrire = (t: string, x: number, taille: number, police = normal, couleur = NOIR) =>
    page.drawText(propre(t), { x, y, size: taille, font: police, color: couleur });
  const nouvellePage = () => { page = doc.addPage([LARGEUR, HAUTEUR]); y = HAUTEUR - MARGE; };

  // En-tête du document
  ecrire(o.magasin || "Mon magasin", MARGE, 14, gras);
  y -= 22;
  ecrire("À facturer sur les plateformes", MARGE, 18, gras);
  y -= 16;
  const total = o.groupes.reduce((s, g) => s + g.lignes.length, 0);
  ecrire(`Liste du ${dateFr(o.date)} · ${total} facture${total > 1 ? "s" : ""} à facturer par vous sur le site de la plateforme. Cochez « Fait » au fur et à mesure.`, MARGE, 9, normal, GRIS);
  y -= 22;

  const HAUT_LIGNE = 20, INTERLIGNE = 8.5, INTERLIGNE_PIECE = 11;
  let colonnes: readonly { titre: string; largeur: number }[] = COLONNES_PDF;
  const entete = () => {
    page.drawRectangle({ x: MARGE, y: y - 6, width: LARGEUR - 2 * MARGE, height: HAUT_LIGNE, color: FOND });
    let x = MARGE;
    for (const c of colonnes) { ecrire(c.titre, x + 4, 8.5, gras); x += c.largeur; }
    y -= HAUT_LIGNE;
  };
  // Une coche dessinée (les polices standard n'ont pas le signe ✓)
  const coche = (x: number, yy: number) => {
    page.drawLine({ start: { x, y: yy + 3 }, end: { x: x + 2.5, y: yy }, thickness: 1, color: NOIR });
    page.drawLine({ start: { x: x + 2.5, y: yy }, end: { x: x + 7, y: yy + 7 }, thickness: 1, color: NOIR });
  };

  if (!o.groupes.length) ecrire("Aucune facture à facturer sur une plateforme.", MARGE, 11);
  for (const g of o.groupes) {
    // Titre du bloc + en-tête + au moins une ligne sur la même page
    if (y < MARGE + 30 + 2 * HAUT_LIGNE + 20) nouvellePage();
    y -= 6;
    ecrire(`${g.plateforme} · ${g.lignes.length} facture${g.lignes.length > 1 ? "s" : ""}`, MARGE, 12, gras);
    y -= 18;
    colonnes = g.depot ? COLONNES_DEPOT_PDF : COLONNES_PDF;
    entete();
    for (const l of g.lignes) {
      if (g.depot) {
        const pieces = l.depot?.pieces ?? [];
        const cellules = [l.client, factureEtDate(l.numero, l.dateFacture), l.depot?.equipement ?? ""].map((v, i) => lignesCellule(v || "-", i === 0 ? gras : normal, 9, COLONNES_DEPOT_PDF[i].largeur - 8));
        const textes = pieces.map((p) => lignesCellule(p.ok ? p.libelle : `${p.libelle} : ${p.aTrouver ? "à trouver par vous" : p.note ?? "manque"}`, p.ok ? normal : gras, 8.5, COLONNES_DEPOT_PDF[3].largeur - 20));
        const hauteurPieces = textes.reduce((h, t) => h + t.lignes.length * INTERLIGNE + (INTERLIGNE_PIECE - INTERLIGNE), 0) - (INTERLIGNE_PIECE - INTERLIGNE);
        const enPlus = Math.max(0, (Math.max(...cellules.map((c) => c.lignes.length)) - 1) * INTERLIGNE, hauteurPieces - INTERLIGNE);
        if (y - enPlus < MARGE + 30) { nouvellePage(); ecrire(`${g.plateforme} (suite)`, MARGE, 10, gras); y -= 16; entete(); }
        let x = MARGE;
        cellules.forEach((c, i) => {
          c.lignes.forEach((t, k) => page.drawText(t, { x: x + 4, y: y - k * INTERLIGNE, size: c.taille, font: i === 0 ? gras : normal, color: NOIR }));
          x += COLONNES_DEPOT_PDF[i].largeur;
        });
        let yp = y;
        if (!pieces.length) page.drawText("-", { x: x + 4, y, size: 9, font: normal, color: GRIS });
        pieces.forEach((p, k) => {
          if (p.ok) coche(x + 4, yp - 1);
          textes[k].lignes.forEach((t, j) => page.drawText(t, { x: x + 16, y: yp - j * INTERLIGNE, size: textes[k].taille, font: p.ok ? normal : gras, color: NOIR }));
          yp -= textes[k].lignes.length * INTERLIGNE + (INTERLIGNE_PIECE - INTERLIGNE);
        });
        x += COLONNES_DEPOT_PDF[3].largeur;
        page.drawRectangle({ x: x + 12, y: y - 2, width: 11, height: 11, borderColor: NOIR, borderWidth: 0.8 });
        page.drawLine({ start: { x: MARGE, y: y - 7 - enPlus }, end: { x: LARGEUR - MARGE, y: y - 7 - enPlus }, thickness: 0.5, color: TRAIT });
        y -= HAUT_LIGNE + enPlus;
        continue;
      }
      const valeurs = [l.client, dateFr(l.naissance), l.accord, dateFr(l.delivrance), l.numero, dateFr(l.dateFacture ?? ""), montantFr(l.montant)];
      const cellules = valeurs.map((v, i) => lignesCellule(v || "-", i === 0 ? gras : normal, 9, COLONNES_PDF[i].largeur - 8));
      const enPlus = (Math.max(...cellules.map((c) => c.lignes.length)) - 1) * INTERLIGNE;
      if (y - enPlus < MARGE + 30) { nouvellePage(); ecrire(`${g.plateforme} (suite)`, MARGE, 10, gras); y -= 16; entete(); }
      let x = MARGE;
      cellules.forEach((c, i) => {
        c.lignes.forEach((t, k) => page.drawText(t, { x: x + 4, y: y - k * INTERLIGNE, size: c.taille, font: i === 0 ? gras : normal, color: valeurs[i] ? NOIR : GRIS }));
        x += COLONNES_PDF[i].largeur;
      });
      // Case « Fait » à cocher sur papier
      page.drawRectangle({ x: x + 12, y: y - 2, width: 11, height: 11, borderColor: NOIR, borderWidth: 0.8 });
      page.drawLine({ start: { x: MARGE, y: y - 7 - enPlus }, end: { x: LARGEUR - MARGE, y: y - 7 - enPlus }, thickness: 0.5, color: TRAIT });
      y -= HAUT_LIGNE + enPlus;
    }
    y -= 12;
  }

  const pages = doc.getPages();
  pages.forEach((p, i) => p.drawText(propre(`${o.magasin} · À facturer sur les plateformes · ${dateFr(o.date)} · Page ${i + 1} / ${pages.length}`),
    { x: MARGE, y: MARGE / 2, size: 8, font: normal, color: GRIS }));
  return doc.save();
}
