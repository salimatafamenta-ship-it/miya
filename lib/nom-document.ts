// Le nom de chaque nouveau document rangé par Miya : « NOM PRENOM TYPE [LUNETTES|LENTILLES] ANNEE.ext », en
// majuscules, sans accents (demande de l'opticienne, 23/12 : « JOVINAC MATHYS ORDOS LUNETTES 2026 », « En majuscule »).
// Une seule table des genres (GENRES_DOCUMENT) donne le TYPE écrit dans le nom : la changer suffit.
// Fonctions pures (aucune base, aucun fichier), utilisées par le site, le robot et l'écran : tests/nom-document.test.ts.
// Les documents déjà enregistrés gardent leur nom : rien n'est renommé après coup.

/** Les genres de documents : clé stable (colonne documents.genre), TYPE écrit dans le nom, libellé affiché. */
export const GENRES_DOCUMENT = {
  ordonnance: { type: "ORDOS", libelle: "Ordonnance" },
  accord_pec: { type: "ACCORD PEC", libelle: "Accord PEC" },
  refus_pec: { type: "REFUS PEC", libelle: "Refus PEC" },
  demande_pec: { type: "DEMANDE PEC", libelle: "Demande PEC" },
  facture: { type: "FACTURE", libelle: "Facture" },
  devis: { type: "DEVIS", libelle: "Devis" },
  devis_signe: { type: "DEVIS SIGNE", libelle: "Devis signé" },
  carte_mutuelle: { type: "CARTE MUTUELLE", libelle: "Carte mutuelle" },
  attestation_vitale: { type: "ATTESTATION VITALE", libelle: "Attestation Vitale" },
  bon_commande: { type: "BON DE COMMANDE", libelle: "Bon de commande" },
  mandat: { type: "MANDAT", libelle: "Mandat" },
  fiche_atelier: { type: "FICHE ATELIER", libelle: "Fiche atelier" },
  autre: { type: "DOCUMENT", libelle: null },
} as const satisfies Record<string, { type: string; libelle: string | null }>;

export type GenreDocument = keyof typeof GENRES_DOCUMENT;
export const GENRES = Object.keys(GENRES_DOCUMENT) as GenreDocument[];
export const estGenreDocument = (v: unknown): v is GenreDocument => typeof v === "string" && Object.hasOwn(GENRES_DOCUMENT, v);

/** Libellé affiché d'un genre enregistré (null : « autre », ou valeur inconnue). */
export const libelleGenre = (v: unknown): string | null => (estGenreDocument(v) ? GENRES_DOCUMENT[v].libelle : null);

const sansAccents = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** Texte comparable : minuscules, sans accents, tiret bas lu comme une espace. */
const comparable = (t: unknown) => sansAccents(String(t ?? "")).toLowerCase().replace(/[’`]/g, "'").replace(/_+/g, " ");

/**
 * Un texte écrit comme dans le nom d'un document : majuscules, sans accents (É→E, Ç→C, Œ→OE), seulement lettres,
 * chiffres, espaces et tirets (le reste est retiré), espaces simples.
 */
export function majuscules(t: unknown): string {
  return sansAccents(String(t ?? "").replace(/[œ]/g, "oe").replace(/[Œ]/g, "OE").replace(/[æ]/g, "ae").replace(/[Æ]/g, "AE").replace(/ß/g, "ss"))
    .toUpperCase()
    .replace(/\s+/g, " ")
    .replace(/[^A-Z0-9 -]+/g, "")
    .replace(/ +/g, " ")
    .replace(/^[ -]+|[ -]+$/g, "");
}

/** Un nom de client provisoire (« (à compléter) ») ne compte pas. */
const provisoire = (t: string) => /^\(.*\)$/.test(t.trim());

/**
 * NOM PRENOM du nom : le client du dossier (clients.nom + clients.prenom), sinon le titre du dossier (souvent
 * « Nom Prénom », coupé avant « — précision » ou « (précision) »), jamais vide : « CLIENT » à défaut.
 */
export function nomDuClient(client: { nom?: string | null; prenom?: string | null } | null | undefined, titre?: string | null): string {
  const nom = String(client?.nom ?? "").trim(), prenom = String(client?.prenom ?? "").trim();
  const c = majuscules([provisoire(nom) ? "" : nom, provisoire(prenom) ? "" : prenom].filter(Boolean).join(" "));
  if (c) return c.slice(0, 60).trim();
  const t = majuscules(String(titre ?? "").split(/\s[—–-]\s|[—–(·|]/)[0]);
  return t ? t.slice(0, 60).trim() : "CLIENT";
}

/**
 * LUNETTES ou LENTILLES d'après l'équipement de la vente quand il est connu (champs.vente.equipement), sinon d'après le
 * type du dossier : « Lentilles » ; « Lunettes », « Renouvellement adapté (RA) », « Dérogation » (une dérogation est
 * toujours une vente de lunettes), « Deuxième paire » et « Solaire » : lunettes. Inconnu (« Autre ») : null.
 */
export function equipementDuDossier(type: unknown, equipementVente?: unknown): "LUNETTES" | "LENTILLES" | null {
  const e = comparable(equipementVente).trim();
  if (e === "lentilles") return "LENTILLES";
  if (e === "lunettes") return "LUNETTES";
  const t = comparable(type).trim();
  if (t === "lentilles") return "LENTILLES";
  if (t === "lunettes" || /^renouvellement (adapte|avec adaptation)|^derogation\b|^deuxieme paire\b|^solaires?\b/.test(t)) return "LUNETTES";
  return null;
}

/** Équipement dit par le type choisi ou le nom du fichier (« Ordonnance lentilles », « lentilles - scan.jpg »). */
export function equipementIndique(...textes: unknown[]): "LUNETTES" | "LENTILLES" | null {
  for (const brut of textes) {
    const t = comparable(brut).trim();
    if (/^ordonnance (de )?lentilles?\b|^lentilles? - /.test(t)) return "LENTILLES";
    if (/^ordonnance (de )?lunettes?\b|^lunettes? - /.test(t)) return "LUNETTES";
  }
  return null;
}

/** L'année d'une date écrite « 2026-12-20 », « 2026-12-20T… » ou « 20/12/2026 » ; null si illisible. */
export function anneeDe(v: unknown): number | null {
  const s = String(v ?? "").trim();
  const m = /^(\d{4})-\d{2}-\d{2}/.exec(s) ?? /^\d{1,2}[/.-]\d{1,2}[/.-](\d{4})\b/.exec(s);
  const a = m ? Number(m[1]) : NaN;
  return a >= 2000 && a <= 2099 ? a : null;
}

/** L'année du jour, heure de Paris. */
export function anneeParis(d: Date = new Date()): number {
  return Number(new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", year: "numeric" }).format(d));
}

const MIMES: Record<string, string> = {
  "application/pdf": "pdf", "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/gif": "gif",
  "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "image/tiff": "tif",
};

/** L'extension du fichier (minuscules) : celle du nom d'origine, sinon celle du type ; "" si inconnue. */
export function extensionDe(nom: unknown, mime?: unknown): string {
  const m = /\.([a-z0-9]{1,5})$/i.exec(String(nom ?? "").trim());
  if (m) return m[1].toLowerCase();
  return MIMES[String(mime ?? "").toLowerCase().split(";")[0].trim()] ?? "";
}

/** Un numéro de facture tel qu'il s'écrit dans le nom (« 2026/5448 » → « 2026-5448 ») ; "" s'il n'en est pas un. */
export function numeroPourNom(v: unknown): string {
  const n = majuscules(String(v ?? "").replace(/[/\\]/g, "-")).replace(/\s+/g, "");
  return n && /\d/.test(n) && n.length <= 30 ? n : "";
}

/** Ce que le nom dit du document : son genre, son numéro (facture), un TYPE libre pour un genre « autre ». */
export type SujetNom = { genre: GenreDocument; numero?: string | null; type?: string | null };

/** Le TYPE écrit dans le nom : celui de la table, « FACTURE 5448 » si le numéro est connu, ou un TYPE libre (« autre »). */
export function typeDuNom(s: SujetNom): string {
  if (s.genre === "facture") { const n = numeroPourNom(s.numero); return n ? `FACTURE ${n}` : GENRES_DOCUMENT.facture.type; }
  if (s.genre === "autre" && s.type) return majuscules(s.type).slice(0, 40).trim() || GENRES_DOCUMENT.autre.type;
  return GENRES_DOCUMENT[s.genre].type;
}

/** « MARTIN SOPHIE ACCORD PEC LENTILLES 2026.pdf » */
export function nomDocument(o: SujetNom & { client: string; equipement?: string | null; annee: number; extension?: string | null }): string {
  const base = [o.client || "CLIENT", typeDuNom(o), o.equipement ?? "", String(o.annee)].filter(Boolean).join(" ").replace(/ +/g, " ").trim();
  return o.extension ? `${base}.${o.extension}` : base;
}

/** Deux documents du même nom dans le même dossier : « … 2026 (2).pdf », puis (3)… (sans tenir compte des majuscules). */
export function nomLibre(nom: string, existants: readonly (string | null | undefined)[]): string {
  const cle = (t: unknown) => String(t ?? "").trim().toLowerCase();
  const pris = new Set(existants.map(cle));
  if (!pris.has(cle(nom))) return nom;
  const m = /^(.*?)(\.[a-z0-9]{1,5})?$/i.exec(nom);
  const base = m?.[1] ?? nom, ext = m?.[2] ?? "";
  for (let i = 2; i < 1000; i++) {
    const essai = `${base} (${i})${ext}`;
    if (!pris.has(cle(essai))) return essai;
  }
  return `${base} (${Date.now()})${ext}`;
}

/** Un refus ou un rejet (« refus », « refusé », « refusée », « rejet », « rejetée »…) : jamais un accord. */
const REFUS = /\brefus(e|ee|es|ees)?\b|\brejet(e|ee|es|ees)?\b/;
/** Une demande ou un accusé de dépôt de prise en charge. */
const DEMANDE = /\bdemande (de )?(pec|prise en charge)\b|\baccuse (de )?(depot|reception)\b/;

/**
 * Le genre d'un document DÉJÀ ENREGISTRÉ d'après son nom (anciens noms et nouveaux noms), ou null : sert à le classer
 * dans la fiche (règle large, comme avant le 23/12 : « PEC » ou « prise en charge » seuls font un accord). Une facture
 * reste une facture même si son nom contient « PEC » ; « ORDOS » est une ordonnance ; un refus (« refusée » compris) ou
 * une demande n'est pas un accord. Pour NOMMER un nouveau document, voir genreAffirmeParLeNom (règle stricte).
 */
export function genreDuNom(nom: unknown): GenreDocument | null {
  const n = comparable(nom);
  const signe = /\bsigne(e|s|es)?\b/.test(n);
  return /fiche[ -]?atelier/.test(n) ? "fiche_atelier"
    : /\bdevis\b/.test(n) ? (signe ? "devis_signe" : "devis")
    : /\bfactures?\b/.test(n) ? "facture"
    : REFUS.test(n) ? "refus_pec"
    : DEMANDE.test(n) ? "demande_pec"
    : /\baccord\b|\bpec\b|prise en charge/.test(n) ? "accord_pec"
    : /ordonnance|\bordos?\b|prescri/.test(n) ? "ordonnance"
    : /vitale|attestation/.test(n) ? "attestation_vitale"
    : /mutuelle|tiers[ -]?payant/.test(n) ? "carte_mutuelle"
    : /\bbons? de commande\b/.test(n) ? "bon_commande"
    : /\bmandat\b/.test(n) ? "mandat"
    : null;
}

/**
 * Le genre qu'un nom de fichier AFFIRME, pour nommer un nouveau document (téléchargement du robot, pièce jointe
 * d'e-mail, scan, pièce déposée en « Autre »), ou null (le document sera « DOCUMENT ») : jamais un type sans indice
 * clair. « accord » doit être écrit (« PEC », « Réponse PEC » ou « prise en charge » seuls ne disent pas si c'est un
 * accord) ; un refus passe avant ; une attestation n'est « Vitale » que si le nom le dit (« Attestation C2S » : non) ;
 * une carte mutuelle doit être dite « carte » (ou tiers payant), pas seulement « mutuelle » (un courrier de mutuelle).
 */
export function genreAffirmeParLeNom(nom: unknown): GenreDocument | null {
  // Tirets et points lus comme des espaces (« carte-mutuelle.jpg », « bon-de-commande.pdf »)
  const n = comparable(nom).replace(/[-.]+/g, " ");
  const signe = /\bsigne(e|s|es)?\b/.test(n);
  return /fiche[ -]?atelier/.test(n) ? "fiche_atelier"
    : /\bdevis\b/.test(n) ? (signe ? "devis_signe" : "devis")
    : /\bfactures?\b/.test(n) ? "facture"
    : REFUS.test(n) ? "refus_pec"
    : DEMANDE.test(n) ? "demande_pec"
    : /\baccord(e|ee|es|ees|s)?\b/.test(n) ? "accord_pec"
    : /ordonnance|\bordos?\b|prescri/.test(n) ? "ordonnance"
    : /\bvitale\b/.test(n) ? "attestation_vitale"
    : /\bcartes? (de |d')?(mutuelle|tiers ?payant)\b|\btiers ?payant\b/.test(n) ? "carte_mutuelle"
    : /\bbons? de commande\b/.test(n) ? "bon_commande"
    : /\bmandat\b/.test(n) ? "mandat"
    : null;
}

/** Un nom écrit par Miya depuis le 23/12 : « NOM PRENOM TYPE [LUNETTES|LENTILLES] ANNEE[ (2)].ext ». */
export const NOM_CLAIR = /^[A-Z0-9][A-Z0-9 -]* (19|20)\d\d( \(\d+\))?(\.[a-z0-9]{1,5})?$/;

/**
 * Ce nom clair dit-il ce type de pièce ? (« MARTIN SOPHIE ATTESTATION C2S LUNETTES 2026.pdf » dit « Attestation
 * C2S » : le TYPE est juste avant l'équipement et l'année.) Faux pour un nom qui n'est pas un nom clair.
 */
export function nomClairDit(nom: unknown, typePiece: unknown): boolean {
  const n = String(nom ?? "").trim(), t = majuscules(typePiece);
  if (!t || !NOM_CLAIR.test(n)) return false;
  return new RegExp(`(^| )${t}( LUNETTES| LENTILLES)? (19|20)\\d\\d( \\(\\d+\\))?(\\.[a-z0-9]{1,5})?$`).test(n);
}

/**
 * Le genre d'un document déposé par l'opticienne, d'après le type qu'elle a choisi (« Ordonnance », « Carte mutuelle »,
 * « Devis signé »… de l'onglet Documents, des points de départ et de Nouvelle vente). « Autre » : DOCUMENT ; un type
 * choisi qui n'est pas dans la table (« Attestation C2S », « Décompte »…) reste un genre « autre » mais donne son TYPE.
 */
export function sujetDuTypePiece(label: unknown): SujetNom {
  const brut = String(label ?? "").trim();
  const n = comparable(brut).trim();
  if (!n || n === "autre") return { genre: "autre" };
  const genre: GenreDocument | null = /^ordonnance/.test(n) ? "ordonnance"
    : /^carte (de )?mutuelle/.test(n) ? "carte_mutuelle"
    : /^(attestation|carte) vitale/.test(n) ? "attestation_vitale"
    : /^devis sign/.test(n) ? "devis_signe"
    : /^devis\b/.test(n) ? "devis"
    : /^accord/.test(n) ? "accord_pec"
    : /^refus/.test(n) ? "refus_pec"
    : /^demande (de )?(pec|prise en charge)|^accuse (de )?(depot|reception)/.test(n) ? "demande_pec"
    : /^facture/.test(n) ? "facture"
    : /^bons? de commande/.test(n) ? "bon_commande"
    : /^mandat/.test(n) ? "mandat"
    : /^fiche atelier/.test(n) ? "fiche_atelier"
    : null;
  return genre ? { genre } : { genre: "autre", type: brut };
}

/**
 * Le sujet du nom d'une pièce déposée par l'opticienne : le type qu'elle a choisi ; « Autre » : ce que le nom du
 * fichier affirme (« Facture_5409.pdf » reste une facture, « Courrier PEC refusée.pdf » un refus), sinon DOCUMENT.
 */
export function sujetDuDepot(typeChoisi: unknown, nomFichier: unknown): SujetNom {
  const n = comparable(typeChoisi).trim();
  return !n || n === "autre" ? { genre: genreAffirmeParLeNom(nomFichier) ?? "autre" } : sujetDuTypePiece(typeChoisi);
}

/**
 * Le genre d'un fichier lu par l'assistant « Lire une ordonnance » : ce que son nom affirme ; sans indice, une
 * ordonnance seulement s'il est seul (dépôt groupé « ordonnance, carte mutuelle… » : les autres restent DOCUMENT).
 */
export function genreDuFichierLu(nomFichier: unknown, seul: boolean): GenreDocument {
  return genreAffirmeParLeNom(nomFichier) ?? (seul ? "ordonnance" : "autre");
}

/** Les types proposés pour une pièce dans l'onglet Documents d'un dossier (components/PiecesJointes.tsx). */
export type TypePieceDossier = "Ordonnance" | "Carte mutuelle" | "Attestation Vitale" | "Devis signé" | "Accord PEC" | "Facture" | "Autre";

const TYPE_PROPOSE: Partial<Record<GenreDocument, TypePieceDossier>> = {
  ordonnance: "Ordonnance", carte_mutuelle: "Carte mutuelle", attestation_vitale: "Attestation Vitale",
  devis: "Devis signé", devis_signe: "Devis signé", accord_pec: "Accord PEC", facture: "Facture",
  refus_pec: "Autre", demande_pec: "Autre", bon_commande: "Autre", mandat: "Autre", fiche_atelier: "Autre",
};

/**
 * Le type proposé pour un fichier ajouté dans l'onglet Documents (l'opticienne peut le changer) : d'après ce que le
 * nom affirme (« Facture_5409.pdf » : Facture ; « MARTIN SOPHIE ORDOS LUNETTES 2026.jpg » : Ordonnance), sinon quelques
 * indices simples ; « PEC », « prise en charge » ou « attestation » seuls : Autre ; le premier fichier inconnu :
 * Ordonnance, les suivants : Autre.
 */
export function typeProposePourFichier(nom: string, dejaOrdonnance: boolean): TypePieceDossier {
  const connu = genreAffirmeParLeNom(nom);
  if (connu && TYPE_PROPOSE[connu]) return TYPE_PROPOSE[connu];
  const n = nom.toLowerCase();
  if (/ordo|prescri/.test(n)) return "Ordonnance";
  if (/mutuel|tiers|carte/.test(n)) return "Carte mutuelle";
  if (/vitale/.test(n)) return "Attestation Vitale";
  if (/devis/.test(n)) return "Devis signé";
  if (/accord/.test(n)) return "Accord PEC";
  if (/pec|prise.en.charge|attest/.test(n)) return "Autre";
  return dejaOrdonnance ? "Autre" : "Ordonnance";
}

/** Ce que Miya sait du dossier pour nommer un document. */
export type ContexteNom = {
  client: string; equipement: "LUNETTES" | "LENTILLES" | null;
  /** Années connues : accord, facture, ordonnance ; numéro de facture déjà connu. */
  annees: { accord: number | null; facture: number | null; ordonnance: number | null };
  numeroFacture: string | null;
};

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

/**
 * Le contexte du nom, à partir du dossier (titre, type, champs) et de son client. Dates : champs du dossier
 * (date_accord, date_facture), sinon celles de la vente (accord, facture, ordonnance) ; numéro de facture : champ
 * numero_facture, sinon celui de la vente.
 */
export function contexteNom(dossier: { titre?: string | null; type?: string | null; champs?: unknown } | null | undefined,
  client?: { nom?: string | null; prenom?: string | null } | null): ContexteNom {
  const champs = objet(dossier?.champs);
  const fiche = objet(objet(champs.vente).fiche);
  return {
    client: nomDuClient(client, dossier?.titre ?? null),
    equipement: equipementDuDossier(dossier?.type, objet(champs.vente).equipement),
    annees: {
      accord: anneeDe(champs.date_accord) ?? anneeDe(objet(fiche.accord).date),
      facture: anneeDe(champs.date_facture) ?? anneeDe(objet(fiche.facture).date),
      ordonnance: anneeDe(objet(fiche.correction).date),
    },
    numeroFacture: numeroPourNom(champs.numero_facture) || numeroPourNom(objet(fiche.facture).numero) || null,
  };
}

/**
 * Le nom complet d'un nouveau document : client, TYPE, équipement (celui dit par le type choisi l'emporte sur celui
 * du dossier), année du document quand Miya la connaît (accord, facture, ordonnance) sinon l'année du jour à Paris,
 * extension du fichier d'origine. Sans collision avec les noms déjà dans le dossier.
 */
export function nomPourDocument(ctx: ContexteNom, sujet: SujetNom, o: {
  nomOrigine: string; mime?: string | null; existants?: readonly (string | null | undefined)[];
  equipement?: "LUNETTES" | "LENTILLES" | null; annee?: number | null; maintenant?: Date;
}): string {
  const anneeConnue = sujet.genre === "accord_pec" ? ctx.annees.accord
    : sujet.genre === "facture" ? ctx.annees.facture
    : sujet.genre === "ordonnance" ? ctx.annees.ordonnance : null;
  const numero = sujet.genre === "facture" ? (numeroPourNom(sujet.numero) || ctx.numeroFacture) : null;
  const nom = nomDocument({
    ...sujet, numero, client: ctx.client, equipement: o.equipement ?? ctx.equipement,
    annee: o.annee ?? anneeConnue ?? anneeParis(o.maintenant), extension: extensionDe(o.nomOrigine, o.mime),
  });
  return nomLibre(nom, o.existants ?? []);
}
