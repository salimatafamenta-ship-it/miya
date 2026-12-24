// « À facturer sur les plateformes », travail à la chaîne (validé par l'opticienne le 23/12) : ce que Miya décide pour
// chaque ligne d'après la fiche du portail dans « La norme » (genres plateforme et mutuelle, rubrique « Facture et
// paiement ») : les informations à avoir sous les yeux, les pièces à déposer, la présentation des pièces, le délai de
// paiement. Une option ajoutée par la créatrice marche sans code : Miya la relie à un champ de la fiche du dossier
// par son nom (informations) ou à un genre de document par ses mots (pièces) ; ce qu'elle ne sait pas relier est dit
// sur la ligne (« à trouver par vous ») et la ligne n'est jamais « Prêt ». Une pièce n'est jamais « à vérifier » : Miya
// lit les documents douteux et cherche les pièces absentes dans le logiciel du magasin (lib/pieces-preparation.ts).
// Fonctions pures, sans lecture de base (testées dans tests/facturer-chaine.test.ts), utilisables par le site et le robot.
import { memePlateforme, motsCles, valeurFactureParOpticien, CLE_FACTURATION_PORTAIL } from "./facturation-portail";
import { DELAI_PAIEMENT_JOURS, echeanceApresEnvoi } from "./facture-logiciel";
import { lireDate, lireNombre } from "./champs-dossier";
import { equipementDuDossier, GENRES_DOCUMENT } from "./nom-document";
import { lignes as lignesEtapes } from "./norme";
import {
  accordDejaLu, accordIllisible, cleDeLaPiece, enumeration, etatRecherche, fusionnerRecherches, laPiece, lireLectures, lireRecherche, luPourPieces, pieceReconnue,
  type EtatRecherche, type LectureNotee, type PieceAChercher, type PieceAttendueLecture, type RecherchePieces,
} from "./pieces-preparation";
import {
  documentsDeLaLigne, genreDuDocument, groupesAFacturer, porteLeNumero, porteUnAutreNumero, reperesDesLignes,
  type DocumentChoisi, type DocumentLu, type DossierLu, type FactureLue, type GroupeAFacturer, type LigneAFacturer, type RepereLigne,
} from "./liste-facturer-plateformes";

// ---------------------------------------------------------------------------
// Clés des champs de « La norme » (migration 20270122_facturer_portail_chaine.sql)
// ---------------------------------------------------------------------------
/** « Informations à avoir sous les yeux » (choix, plusieurs réponses). */
export const CLE_INFOS_PORTAIL = "infos_portail";
/** « Pièces à déposer » (choix, plusieurs réponses) : la même clé sert à la garde des ordonnances (lib/ordonnance-portail.ts). */
export const CLE_PIECES_PORTAIL = "pieces_portail";
/** « Présentation des pièces » (choix) : un fichier par pièce, ou toutes les pièces dans un seul PDF. */
export const CLE_PRESENTATION_PIECES = "presentation_pieces";
/** « Délai de paiement après dépôt (jours) » (choix « 15 jours »…) : Miya lit le nombre écrit dans le choix. */
export const CLE_DELAI_PAIEMENT_JOURS = "delai_paiement_jours";
/** Les clés que Miya lit : protégées contre la suppression dans « La norme ». */
export const CLES_FACTURER_PORTAIL = [CLE_INFOS_PORTAIL, CLE_PIECES_PORTAIL, CLE_PRESENTATION_PIECES, CLE_DELAI_PAIEMENT_JOURS] as const;

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "");
/** Texte comparable : minuscules, sans accents, apostrophes droites, « n° » / « numéro » lus « n », espaces simples. */
export function comparable(v: unknown): string {
  return String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[’‘`]/g, "'").replace(/\bnumeros?\b|\bn\s*°|\bno\b(?=\s)/g, "n").replace(/[^a-z0-9']+/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Les réponses d'un champ « plusieurs réponses » de La norme : rangées « A ; B ; C » (lib/norme.ts, SEP), une par ligne,
 * ou en liste. Les doublons et les vides sont retirés.
 */
export function reponsesListe(v: unknown): string[] {
  const brutes = Array.isArray(v) ? v.map((x) => String(x ?? "")) : typeof v === "string" ? v.split(/\s;\s|\r?\n|;/) : [];
  const vues = new Set<string>();
  return brutes.map((x) => x.trim()).filter((x) => {
    const c = comparable(x);
    if (!c || vues.has(c)) return false;
    vues.add(c);
    return true;
  });
}

// ---------------------------------------------------------------------------
// La fiche du portail
// ---------------------------------------------------------------------------
/** Une fiche de La norme (carte du catalogue commun) : « p:<uuid> » plateforme, « m:<uuid> » mutuelle. */
export type FichePortail = {
  id: string; genre: "plateforme" | "mutuelle"; nom: string; reponses: Record<string, unknown>;
  /** Les étapes « Où cliquer » de la fiche (colonne consignes de la carte). */ consignes?: string | null;
};

/** La fiche réglée « L'opticien facture lui-même sur le portail » ? */
const parOpticien = (f: FichePortail) => valeurFactureParOpticien(f.reponses[CLE_FACTURATION_PORTAIL]);

/**
 * La fiche du portail d'une facture : par son identifiant quand il est enregistré (`details.portail.fiche_id`), sinon
 * par son nom (comparaison souple déjà en place : « Mercer » = « Mercer Pro Santé »), les plateformes avant les
 * mutuelles ; enfin une fiche réglée « l'opticien facture » dont le premier mot-clé est dans le nom (« Portail
 * Ociane » pour « Ociane Matmut »). null : aucune fiche ne reconnaît ce portail.
 */
export function ficheDuPortail(portail: { nom: string; ficheId?: string | null }, fiches: readonly FichePortail[]): FichePortail | null {
  if (portail.ficheId) {
    const f = fiches.find((x) => x.id === portail.ficheId);
    if (f) return f;
  }
  const nom = portail.nom.trim();
  if (!nom) return null;
  const parNom = (g: FichePortail["genre"]) => fiches.find((x) => x.genre === g && memePlateforme(x.nom, nom));
  const direct = parNom("plateforme") ?? parNom("mutuelle");
  if (direct) return direct;
  const plat = comparable(nom).replace(/ /g, "");
  return fiches.find((x) => parOpticien(x) && (() => { const k = motsCles(x.nom)[0]; return !!k && plat.includes(k); })()) ?? null;
}

/** Ce que la fiche du portail règle pour une ligne. */
export type RegleLigne = {
  /** La fiche qui décide (celle du portail), ou null : portail inconnu. */
  fiche: FichePortail | null;
  /** La fiche de la mutuelle du dossier, quand elle passe par cette plateforme : elle peut seulement ajouter des pièces. */
  mutuelle: FichePortail | null;
  /** « Informations à avoir sous les yeux », dans l'ordre de la fiche. */
  infos: string[];
  /** « Pièces à déposer » ; `enPlus` : ajoutée par la fiche de la mutuelle (« en plus pour cette mutuelle »). */
  pieces: { libelle: string; enPlus?: string }[];
  /** « Toutes les pièces dans un seul PDF ». */
  unSeulPdf: boolean;
  /** Le délai de paiement en jours lu dans la fiche, ou null (le repli de 30 jours s'applique). */
  delaiJours: number | null;
  /** « Comment faire » : le texte « À saisir pour facturer » et les étapes « Où cliquer » de la fiche. */
  commentFaire: { texte: string; etapes: string[] };
  /** La fiche ne dit encore ni quoi saisir ni quoi déposer : Miya montre les informations habituelles. */
  nonReglee: boolean;
};

/** Les informations montrées quand la fiche n'en règle aucune : les colonnes de la liste d'avant (repli existant). */
export const INFOS_HABITUELLES = ["N° PEC", "Date de naissance", "Date de délivrance", "N° de facture", "Part mutuelle"] as const;
/**
 * Les pièces montrées quand la fiche n'en règle aucune (ni informations ni pièces), ou quand le portail est inconnu : celles
 * que la liste d'avant proposait sur chaque ligne (accord, ordonnance, facture). La garde des ordonnances prend la même
 * décision (lib/ordonnance-portail.ts appelle regleDeLaLigne) : une fiche qui ne règle que des informations ne garde rien.
 */
export const PIECES_HABITUELLES = ["Accord de prise en charge", "Ordonnance de chaque équipement facturé", "Facture"] as const;

/**
 * La règle d'une ligne. Mutuelle derrière une plateforme : la fiche de la PLATEFORME décide (informations, pièces,
 * présentation, délai, étapes) ; celle de la mutuelle du dossier peut seulement AJOUTER des pièces. Mutuelle qui a son
 * propre portail (Ociane) : sa fiche décide. Fiche sans rien de réglé : les informations et pièces habituelles. Portail
 * inconnu : pas de fiche (la ligne est « À vérifier »), les informations et pièces habituelles à titre indicatif.
 */
export function regleDeLaLigne(portail: { nom: string; ficheId?: string | null }, mutuelleDuDossier: string | null | undefined, fiches: readonly FichePortail[]): RegleLigne {
  const fiche = ficheDuPortail(portail, fiches);
  const habituelles = PIECES_HABITUELLES.map((libelle) => ({ libelle }));
  if (!fiche) return { fiche: null, mutuelle: null, infos: [...INFOS_HABITUELLES], pieces: habituelles, unSeulPdf: false, delaiJours: null, commentFaire: { texte: "", etapes: [] }, nonReglee: true };
  const r = fiche.reponses;
  const propres = reponsesListe(r[CLE_PIECES_PORTAIL]).map((libelle) => ({ libelle }));
  const mut = fiche.genre === "plateforme" && texte(mutuelleDuDossier)
    ? fiches.find((x) => x.genre === "mutuelle" && memePlateforme(x.nom, texte(mutuelleDuDossier))) ?? null : null;
  const deja = new Set(propres.map((p) => comparable(p.libelle)));
  const enPlus = mut ? reponsesListe(mut.reponses[CLE_PIECES_PORTAIL]).filter((p) => !deja.has(comparable(p))).map((libelle) => ({ libelle, enPlus: mut.nom })) : [];
  const infos = reponsesListe(r[CLE_INFOS_PORTAIL]);
  const nonReglee = !infos.length && !propres.length;
  const donnees = r.donnees_facture;
  return {
    fiche, mutuelle: mut,
    infos: nonReglee ? [...INFOS_HABITUELLES] : infos,
    pieces: nonReglee ? [...habituelles, ...enPlus] : [...propres, ...enPlus],
    unSeulPdf: unSeulPdf(r[CLE_PRESENTATION_PIECES]),
    delaiJours: joursDuDelai(r[CLE_DELAI_PAIEMENT_JOURS]),
    commentFaire: {
      texte: (Array.isArray(donnees) ? donnees.map(texte).filter(Boolean).join(" ; ") : texte(donnees)).replace(/\s+/g, " "),
      etapes: lignesEtapes(texte(fiche.consignes) || texte(r.consignes)),
    },
    nonReglee,
  };
}

/**
 * « Présentation des pièces » dit-elle « un seul PDF » ? Il faut « PDF » et « seul » ou « unique », sans négation
 * (« Pas un seul PDF : un fichier par pièce », « Un seul fichier ZIP » : non). Toute autre réponse : un fichier par pièce.
 */
export function unSeulPdf(v: unknown): boolean {
  const c = comparable(Array.isArray(v) ? v[0] : v);
  return /\bpdf\b/.test(c) && /\b(seul|unique)\b/.test(c) && !/\b(pas|non|sans|ne|ni|jamais)\b/.test(c);
}

/** Badges du bloc d'un portail : « Saisie » si des informations sont réglées, « Dépôt » si des pièces le sont. */
export function badgesDuPortail(fiche: FichePortail | null): { saisie: boolean; depot: boolean } {
  if (!fiche) return { saisie: false, depot: false };
  return { saisie: reponsesListe(fiche.reponses[CLE_INFOS_PORTAIL]).length > 0, depot: reponsesListe(fiche.reponses[CLE_PIECES_PORTAIL]).length > 0 };
}

// ---------------------------------------------------------------------------
// Délai de paiement et échéance
// ---------------------------------------------------------------------------
/**
 * Le nombre de jours écrit dans un choix de délai : « 15 jours » → 15, « 2 semaines » → 14, « 1 mois » → 30. Une
 * option ajoutée par la créatrice (« 20 jours ») marche sans code. Rien de lisible (ou hors 1 à 365 jours) : null.
 */
export function joursDuDelai(v: unknown): number | null {
  const t = comparable(Array.isArray(v) ? v[0] : v);
  const m = /(\d{1,3})\s*(jours?|j\b|semaines?|mois)?/.exec(t);
  if (!m) return null;
  const n = Number(m[1]) * (m[2]?.startsWith("semaine") ? 7 : m[2] === "mois" ? 30 : 1);
  return n >= 1 && n <= 365 ? n : null;
}

/** L'échéance après « Facturé sur X » : date du dépôt + délai de la fiche, sinon le repli de 30 jours. */
export const echeanceApresDepot = (depot: string, delaiJours: number | null | undefined) =>
  echeanceApresEnvoi(depot, delaiJours ?? DELAI_PAIEMENT_JOURS);

// ---------------------------------------------------------------------------
// Informations reliées aux champs de la fiche du dossier
// ---------------------------------------------------------------------------
/** Les valeurs que Miya calcule elle-même (elles ne sont pas des champs de la fiche du dossier). */
export const INFOS_CALCULEES: Record<string, "naissance" | "delivrance" | "numero_logiciel"> = {
  "date de naissance": "naissance", "date de delivrance": "delivrance", "n de facture du logiciel": "numero_logiciel",
};
/** Un champ de la fiche du dossier (table champs_dossier) : sa clé, son nom, son type. */
export type ChampConnu = { cle: string; nom: string; type?: string };
export type LienInformation =
  | { libelle: string; source: "calcul"; cle: "naissance" | "delivrance" | "numero_logiciel" }
  | { libelle: string; source: "champ"; cle: string; type: string }
  | { libelle: string; source: "inconnu" };

/**
 * Le n° de sécurité sociale n'est jamais affiché ni copié par Miya, même si une option le demande, sous ses noms
 * courants : « N° de sécurité sociale », « N° de sécu », « NIR », « N° SS », « N° d'immatriculation », « N° d'assuré
 * social ». Sert pour le libellé de l'option ET pour la clé du champ auquel elle est reliée (« numero_secu »).
 */
export const estSecuriteSociale = (libelle: string) => {
  const c = comparable(String(libelle ?? "").replace(/_+/g, " "));
  // « Part Sécu », « Montant sécurité sociale » : des montants (la part remboursée), pas le numéro
  if (/\bpart\b|\bmontant\b/.test(c)) return false;
  return /securite sociale|\bsecu\b|\bnir\b|\bn ss\b|\bnss\b|immatriculation|assure social/.test(c);
};

/**
 * Relie une option de « Informations à avoir sous les yeux » à ce que Miya sait : une valeur calculée (date de
 * naissance, date de délivrance, n° de facture du logiciel), sinon un champ de la fiche du dossier par son nom
 * (« Montant accordé ») ou sa clé (« montant_accorde »). Sinon « inconnu » (affiché « à trouver par vous »).
 */
export function relierInformation(libelle: string, champs: readonly ChampConnu[]): LienInformation {
  const c = comparable(libelle);
  if (INFOS_CALCULEES[c]) return { libelle, source: "calcul", cle: INFOS_CALCULEES[c] };
  const cleDuLibelle = c.replace(/'/g, " ").trim().replace(/ /g, "_");
  const champ = champs.find((x) => comparable(x.nom) === c) ?? champs.find((x) => x.cle === cleDuLibelle || comparable(x.cle.replace(/_/g, " ")) === c);
  if (champ) return { libelle, source: "champ", cle: champ.cle, type: champ.type ?? "texte" };
  // Sans champ de ce nom dans la fiche du dossier : les valeurs que la facture ou l'accord donnent (valeurDuChamp)
  const connue = CHAMPS_CONNUS[c];
  return connue ? { libelle, source: "champ", cle: connue.cle, type: connue.type } : { libelle, source: "inconnu" };
}

/**
 * Les informations que Miya lit sur la facture, l'accord ou la vente même quand la fiche du dossier n'a pas de champ à
 * ce nom, avec leurs noms courants (« Numéro de PEC », « Montant pris en charge », « N° adhérent »…).
 */
const CHAMPS_CONNUS: Record<string, { cle: string; type: string }> = {
  "n pec": { cle: "numero_pec", type: "texte" }, "n de pec": { cle: "numero_pec", type: "texte" }, "n d'accord": { cle: "numero_pec", type: "texte" },
  "n accord": { cle: "numero_pec", type: "texte" }, "n de l'accord": { cle: "numero_pec", type: "texte" }, "n de prise en charge": { cle: "numero_pec", type: "texte" },
  "n de facture": { cle: "numero_facture", type: "texte" }, "n facture": { cle: "numero_facture", type: "texte" },
  "date de facture": { cle: "date_facture", type: "date" }, "date de la facture": { cle: "date_facture", type: "date" },
  "part mutuelle": { cle: "part_mutuelle", type: "montant" }, "part de la mutuelle": { cle: "part_mutuelle", type: "montant" },
  "montant total": { cle: "montant_total", type: "montant" }, "total ttc": { cle: "montant_total", type: "montant" },
  "montant accorde": { cle: "montant_accorde", type: "montant" }, "montant pris en charge": { cle: "montant_accorde", type: "montant" },
  "montant de l'accord": { cle: "montant_accorde", type: "montant" },
  "date de validite": { cle: "date_validite", type: "date" }, "fin de validite": { cle: "date_validite", type: "date" },
  "date de fin de validite": { cle: "date_validite", type: "date" },
  // Saisis dans la Nouvelle vente (champs.vente.fiche.client)
  "n adherent": { cle: "adherent", type: "texte" }, "n d'adherent": { cle: "adherent", type: "texte" }, "n de adherent": { cle: "adherent", type: "texte" },
  "adherent": { cle: "adherent", type: "texte" }, "assure": { cle: "assure", type: "texte" }, "nom de l'assure": { cle: "assure", type: "texte" },
};
/** Ce que la Nouvelle vente a noté du client (champs.vente.fiche.client). */
const clientDeLaVente = (champs: unknown) => objet(objet(objet(objet(champs).vente).fiche).client);

/** La date de naissance du client : celle de la vente, sinon un champ « date_naissance » du dossier. */
export const naissanceDeLaLigne = (naissance: string | null | undefined, champs: unknown): string =>
  lireDate(naissance) ?? lireDate(objet(champs).date_naissance) ?? lireDate(objet(champs).naissance) ?? "";

/** Ce que Miya sait d'une ligne, d'où elle tire les valeurs des informations. */
export type SourcesLigne = {
  /** dossiers.champs */ champs: unknown;
  facture: {
    numero: string; numeroLogiciel?: string | null; dateEmission?: string | null;
    montantTtc?: number | null; partMutuelle?: number | null;
    /** factures.details.portail : n° d'accord et date de délivrance relevés, montant pris en charge relevé dans le logiciel. */
    portail?: { accord?: string | null; date_delivrance?: string | null; montant?: number | null } | null;
  };
  /** La prise en charge enregistrée du dossier (accordée de préférence). */
  pec?: { numero?: string | null; montantAccorde?: number | null; dateValidite?: string | null } | null;
  /** Date de naissance du client (AAAA-MM-JJ), si connue. */ naissance?: string | null;
};

/** Une information de la ligne : `affichee` à l'écran, `copie` ce que le bouton « Copier » met dans le presse-papiers. */
export type InfoLigne = { libelle: string; affichee: string; copie: string; manque: boolean; inconnue: boolean; cle: string | null };

const jjmmaaaa = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const nombrePositif = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : lireNombre(v);
  return n != null && Number.isFinite(n) && n > 0 ? n : null;
};
/** « 1 234,50 » (sans le signe €) : ce qui se colle dans un portail. */
export const montantACopier = (n: number) => {
  const [ent, dec] = n.toFixed(2).split(".");
  return `${ent.replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${dec}`;
};

/** Le montant accordé par l'accord : le champ du dossier, sinon la prise en charge enregistrée. Jamais la facture. */
export const montantAccorde = (s: SourcesLigne): number | null =>
  nombrePositif(objet(s.champs).montant_accorde) ?? nombrePositif(s.pec?.montantAccorde);
/** La part mutuelle de la facture : celle de la facture, sinon le montant pris en charge relevé dans le logiciel. */
export const partMutuelleFacture = (s: SourcesLigne): number | null =>
  nombrePositif(s.facture.partMutuelle) ?? nombrePositif(s.facture.portail?.montant);
/** Le n° d'accord : le champ « N° PEC » du dossier, sinon celui relevé pour le portail, sinon la prise en charge. */
export const numeroAccord = (s: SourcesLigne): string =>
  texte(objet(s.champs).numero_pec) || texte(s.facture.portail?.accord) || texte(s.pec?.numero);
/** La fin de validité de l'accord (AAAA-MM-JJ) : le champ du dossier, sinon la prise en charge enregistrée. */
export const finValidite = (s: SourcesLigne): string =>
  lireDate(objet(s.champs).date_validite) ?? lireDate(s.pec?.dateValidite) ?? "";

/**
 * La date de la facture (AAAA-MM-JJ, ou "") : celle lue dans le logiciel (champ « Date de facture » du dossier) quand ce
 * champ parle de CETTE facture, sinon la date d'émission de la facture. Montrée sur chaque ligne (« Facture n° 1234 du
 * 02/01/2027 »).
 */
export const dateDeFacture = (s: SourcesLigne): string => String(valeurDuChamp("date_facture", s) ?? "");

const numeroCompact = (v: unknown) => texte(v).replace(/[\s-]+/g, "").replace(/^0+(?=\d)/, "").toLowerCase();
/**
 * Le « N° de facture » du dossier parle-t-il de cette facture ? Vide (rien ne dit le contraire), ou égal à son numéro
 * (ou à son numéro dans le logiciel), sans tenir compte des espaces, des tirets ni des zéros de tête.
 */
export function champDeCetteFacture(numeroDuChamp: unknown, f: { numero?: string | null; numeroLogiciel?: string | null }): boolean {
  const n = numeroCompact(numeroDuChamp);
  if (!n) return true;
  return [f.numero, f.numeroLogiciel].map(numeroCompact).some((x) => x && x === n);
}

/**
 * La date d'une facture (AAAA-MM-JJ, ou "") : la « Date de facture » lue dans le logiciel (fiche du dossier) si ce champ
 * parle de cette facture (champDeCetteFacture), sinon sa date d'émission. La même règle pour la liste « À facturer sur
 * les plateformes » et la page Factures.
 */
export const dateFactureDuDossier = (champs: unknown, f: { numero?: string | null; numeroLogiciel?: string | null; dateEmission?: string | null }): string =>
  (champDeCetteFacture(objet(champs).numero_facture, f) ? lireDate(objet(champs).date_facture) : null) ?? lireDate(f.dateEmission) ?? "";

/** La valeur brute (texte) d'un champ, avec les replis connus pour les champs que la facture ou l'accord donnent mieux. */
function valeurDuChamp(cle: string, s: SourcesLigne): string | number | null {
  const champs = objet(s.champs);
  const f = s.facture;
  switch (cle) {
    case "numero_pec": return numeroAccord(s) || null;
    case "numero_facture": return texte(f.numeroLogiciel) || texte(f.numero) || texte(champs.numero_facture) || null;
    // La date lue dans le logiciel d'abord : date_emission est le jour où Miya a confirmé le numéro, pas forcément
    // la date écrite sur la facture. Le champ du dossier est le même pour toutes ses factures : il ne vaut que si le
    // « N° de facture » du dossier est vide ou est celui de cette facture (dossier à deux factures : chacune sa date)
    case "date_facture": return dateFactureDuDossier(champs, f) || null;
    case "part_mutuelle": return partMutuelleFacture(s) ?? nombrePositif(champs.part_mutuelle);
    case "montant_total": return nombrePositif(f.montantTtc) ?? nombrePositif(champs.montant_total);
    case "montant_accorde": return montantAccorde(s);
    case "date_validite": return finValidite(s) || null;
    default: {
      const v = champs[cle];
      if (typeof v === "number") return v;
      // Un champ « adhérent » ou « assuré » vide dans la fiche du dossier : ce que la Nouvelle vente a noté
      const vente = /adherent/.test(cle) ? clientDeLaVente(champs).adherent : /assure/.test(cle) ? clientDeLaVente(champs).assure : "";
      return texte(v) || texte(vente) || null;
    }
  }
}

/** La valeur d'une information pour une ligne, mise en forme (dates JJ/MM/AAAA, montants en euros). */
export function valeurInformation(lien: LienInformation, s: SourcesLigne): InfoLigne {
  const base = { libelle: lien.libelle, cle: lien.source === "inconnu" ? null : lien.cle };
  if (lien.source === "inconnu") return { ...base, affichee: "à trouver par vous", copie: "", manque: true, inconnue: true };
  let brut: string | number | null;
  let type = lien.source === "champ" ? lien.type : "texte";
  if (lien.source === "calcul") {
    if (lien.cle === "naissance") { brut = naissanceDeLaLigne(s.naissance, s.champs) || null; type = "date"; }
    else if (lien.cle === "delivrance") { brut = lireDate(s.facture.portail?.date_delivrance) ?? lireDate(s.facture.dateEmission); type = "date"; }
    else brut = texte(s.facture.numeroLogiciel) || texte(s.facture.numero) || null;
  } else brut = valeurDuChamp(lien.cle, s);
  if (brut == null || brut === "") return { ...base, affichee: "manque", copie: "", manque: true, inconnue: false };
  if (type === "montant") {
    const n = typeof brut === "number" ? brut : lireNombre(brut);
    if (n != null) return { ...base, affichee: `${montantACopier(n)} €`, copie: montantACopier(n), manque: false, inconnue: false };
  }
  if (type === "date") {
    const d = lireDate(brut);
    if (d) return { ...base, affichee: jjmmaaaa(d), copie: jjmmaaaa(d), manque: false, inconnue: false };
  }
  const t = String(brut);
  return { ...base, affichee: t, copie: t, manque: false, inconnue: false };
}

/**
 * Les informations d'une ligne, dans l'ordre de la fiche, le n° d'accord en premier. Jamais le n° de sécurité sociale.
 */
export function informationsDeLaLigne(infos: readonly string[], champs: readonly ChampConnu[], s: SourcesLigne): InfoLigne[] {
  const liees = infos.filter((x) => !estSecuriteSociale(x)).map((x) => relierInformation(x, champs))
    .filter((lien) => lien.source !== "champ" || !estSecuriteSociale(lien.cle))
    .map((lien) => valeurInformation(lien, s));
  const accord = liees.filter((x) => x.cle === "numero_pec");
  return [...accord, ...liees.filter((x) => x.cle !== "numero_pec")];
}

// ---------------------------------------------------------------------------
// Équipement facturé
// ---------------------------------------------------------------------------
export type Equipement = "LUNETTES" | "LENTILLES";
const MOTS_EQUIPEMENT = (nom: string): Equipement[] => {
  const c = comparable(nom);
  return [...(/\blunettes?\b/.test(c) ? ["LUNETTES" as const] : []), ...(/\blentilles?\b/.test(c) ? ["LENTILLES" as const] : [])];
};

/**
 * L'équipement facturé : lu sur l'accord et la facture du dossier quand leur nom le dit (« … ACCORD PEC LENTILLES
 * 2026.pdf »), sinon les champs remplis de la fiche du dossier quand ils disent les deux (verres ou monture, et
 * lentilles : vente mixte), sinon l'équipement de la vente, sinon le type du dossier.
 */
export function equipementsDeLaLigne(o: { docs: readonly DocumentLu[]; champs?: unknown; venteEquipement?: unknown; typeDossier?: string | null }): Equipement[] {
  const lus = new Set<Equipement>();
  for (const d of o.docs) {
    const g = genreDuDocument(d);
    if (g === "Accord PEC" || g === "Facture") for (const e of MOTS_EQUIPEMENT(d.nom)) lus.add(e);
  }
  if (lus.size) return [...lus].sort();
  const rempli = (re: RegExp) => Object.entries(objet(o.champs)).some(([k, v]) => re.test(k) && texte(v) !== "");
  if (rempli(/lentille/) && rempli(/^(monture|verres?|verre_(droit|gauche)|prix_(monture|des_verres))$/)) return ["LENTILLES", "LUNETTES"];
  const e = equipementDuDossier(o.typeDossier, o.venteEquipement);
  return e ? [e] : [];
}
/** « Lunettes », « Lentilles », « Mixte » (lunettes et lentilles), ou "" si inconnu. */
export function libelleEquipement(eqs: readonly Equipement[]): string {
  const l = eqs.includes("LUNETTES"), n = eqs.includes("LENTILLES");
  return l && n ? "Mixte" : l ? "Lunettes" : n ? "Lentilles" : "";
}

// ---------------------------------------------------------------------------
// Pièces attendues et documents du dossier
// ---------------------------------------------------------------------------
/**
 * Le genre de document relié à une pièce : le libellé d'un genre de lib/nom-document.ts (GENRES_DOCUMENT : « Accord
 * PEC », « Ordonnance », « Facture », « Devis », « Devis signé », « Carte mutuelle », « Attestation Vitale », « Bon de
 * commande », « Mandat »…), le même que celui de la fiche du dossier (lib/fiche-dossier.ts, classerDocument).
 */
export type GenrePiece = string;
export type PieceAttendue = {
  /** Ce que la ligne affiche (« Ordonnance lentilles » pour l'ordonnance de chaque équipement). */ libelle: string;
  /** L'option de la fiche. */ option: string;
  genre: GenrePiece | null; signee?: boolean; equipement?: Equipement; enPlus?: string;
};

/** Une option ou un genre réduits à leurs mots utiles : « Accord de prise en charge » → « accord pec ». */
const motsUtiles = (t: string) => comparable(t).replace(/prise en charge/g, "pec").replace(/'/g, " ")
  .replace(/\b(de|du|des|la|le|les|l|d|un|une|ou|et|par|pour|sur|au|aux|a)\b/g, " ").replace(/\s+/g, " ").trim();
/**
 * Les genres de GENRES_DOCUMENT, chacun sous son libellé et sous le TYPE écrit dans les noms (« ORDOS », « BON DE
 * COMMANDE »), les plus longs d'abord (« devis signe » avant « devis »). Un genre ajouté à cette table marche ici sans code.
 */
const FORMES_GENRES = Object.values(GENRES_DOCUMENT)
  .flatMap((g) => (g.libelle ? [g.libelle, g.type].map((f) => ({ forme: motsUtiles(f), libelle: g.libelle as string })) : []))
  .filter((x) => x.forme)
  .sort((a, b) => b.forme.length - a.forme.length);

/**
 * Le genre de document d'une option de « Pièces à déposer » : un genre de GENRES_DOCUMENT dont le libellé ou le type
 * est dans l'option (« Attestation Vitale », « Bon de commande », « Devis », « Devis signé »), sinon par ses mots
 * (accord / prise en charge, facture, devis, carte ou attestation de mutuelle). null : Miya ne sait pas quel document c'est.
 */
export function genreDeLOption(option: string): GenrePiece | null {
  const mots = ` ${motsUtiles(option)} `;
  const trouve = FORMES_GENRES.find((g) => mots.includes(` ${g.forme} `));
  if (trouve) return trouve.libelle;
  const c = comparable(option);
  return /\baccord\b|prise en charge|\bpec\b/.test(c) ? "Accord PEC"
    : /\bfactures?\b/.test(c) ? "Facture"
    : /\bdevis\b/.test(c) ? (/\bsign/.test(c) ? "Devis signé" : "Devis")
    : /\b(carte|attestation)\b/.test(c) && /mutuelle|tiers payant|complementaire/.test(c) ? "Carte mutuelle"
    : null;
}

/**
 * Relie chaque option de « Pièces à déposer » à un genre de document (genreDeLOption), et note « signé(e) par le
 * client ». « Ordonnance de chaque équipement facturé » : l'ordonnance lunettes, lentilles, ou les deux (mixte). Une
 * option que Miya ne comprend pas : genre null (« à trouver par vous »).
 */
export function piecesAttendues(pieces: readonly { libelle: string; enPlus?: string }[], equipements: readonly Equipement[]): PieceAttendue[] {
  const sortie: PieceAttendue[] = [];
  for (const p of pieces) {
    const c = comparable(p.libelle);
    const signee = /\bsign/.test(c);
    const plus = p.enPlus ? { enPlus: p.enPlus } : {};
    if (/ordonnance|\bordos?\b|prescription/.test(c)) {
      const dits = MOTS_EQUIPEMENT(p.libelle);
      const eqs = dits.length ? dits.filter((e) => !equipements.length || equipements.includes(e)) : [...equipements];
      if (!eqs.length) { if (!dits.length) sortie.push({ libelle: "Ordonnance", option: p.libelle, genre: "Ordonnance", ...plus }); continue; }
      for (const e of eqs) sortie.push({ libelle: `Ordonnance ${e === "LUNETTES" ? "lunettes" : "lentilles"}`, option: p.libelle, genre: "Ordonnance", equipement: e, ...plus });
      continue;
    }
    const genre = genreDeLOption(p.libelle);
    sortie.push({ libelle: p.libelle, option: p.libelle, genre, ...(signee && genre && genre !== "Devis signé" ? { signee: true } : {}), ...plus });
  }
  return sortie;
}

/** Une pièce de la ligne : le document retenu (téléchargeable d'un clic), ou ce qui manque. */
export type PieceLigne = {
  piece: PieceAttendue;
  document: DocumentChoisi | null;
  /** Pas dans Miya : pourquoi (info-bulle). */ manque?: string;
  /**
   * Le choix du document n'est pas sûr d'après son nom (nom non reconnu, numéro absent, signature non dite) : la
   * raison. Ce n'est jamais à l'opticien de vérifier : Miya lit le document (piecesPreparees).
   */
  aVerifier?: string;
  /** Miya ne sait pas quel document c'est (option de la fiche qu'elle ne comprend pas). */ inconnue?: boolean;
  /** Document douteux que Miya va lire (pas encore lu) : la ligne dit « Miya lit « … » ». */ douteux?: { id: string; nom: string };
  /** Pièce absente : où en est sa recherche dans le logiciel du magasin. */ recherche?: EtatRecherche;
};

/**
 * Le document dit-il « signé » ? Son nom, ou son nom d'origine (documents.nom_origine) : un document rangé par Miya est
 * renommé « NOM PRENOM ACCORD PEC 2026.pdf », le « signé » du fichier déposé n'est plus que dans le nom d'origine.
 */
const signe = (d: Pick<DocumentLu, "nom" | "nom_origine">) => [d.nom, d.nom_origine ?? ""].some((n) => /\bsign(e|ee|es|ees)?\b/.test(comparable(n)));
/** Ce qui est classé « Accord PEC » sans être un accord (même règle que documentsDeLaLigne). */
const pasUnAccord = (d: DocumentLu) => /\bdemande|\baccuse|\brefus|\brejet|\bannul/.test(comparable(d.nom.replace(/_+/g, " ")));
const choisi = (d: DocumentLu, autres: readonly DocumentLu[], o: { parNumero?: string; aVerifier?: string } = {}): DocumentChoisi => ({
  id: d.id, nom: d.nom, chemin: d.chemin, autres: autres.filter((x) => x.id !== d.id).map((x) => x.nom),
  ...(o.parNumero ? { parNumero: o.parNumero } : {}), ...(o.aVerifier ? { aVerifier: o.aVerifier } : {}),
});
/** « Devis » : un devis ou un devis signé ; les autres genres : eux seuls. */
const GENRES_ACCEPTES: Record<string, readonly string[]> = { Devis: ["Devis", "Devis signé"] };
/** « la facture », « le devis signé », « l'attestation Vitale » */
const FEMININS = ["Facture", "Carte mutuelle", "Ordonnance", "Attestation Vitale", "Fiche atelier", "Demande PEC"];
const minusculeInitiale = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

/**
 * Le document de chaque pièce attendue, parmi ceux du dossier (déjà limités au dossier et au magasin). Accord, facture
 * et ordonnance seule : le même choix que la liste d'avant (documentsDeLaLigne : n° de la facture ou de l'accord dans le
 * nom, jamais une facture d'un autre numéro, jamais une demande ou un refus pris pour l'accord). En plus :
 *  - accord ou facture « signé(e) par le client » : un document dont le nom (ou le nom d'origine) dit « signé », avec
 *    les mêmes précautions sur les numéros (jamais l'accord ou la facture d'une autre ligne ; « à vérifier » quand son
 *    nom porte un autre numéro) ; sinon celui trouvé, « à vérifier » (signature) ;
 *  - ordonnance d'un équipement : celle dont le nom dit lunettes ou lentilles ; sans indice, la plus récente, « à
 *    vérifier » quand le dossier facture les deux équipements ;
 *  - tout autre genre (devis, devis signé, carte de mutuelle, attestation Vitale, bon de commande…) : le plus récent de ce genre.
 */
export function piecesDeLaLigne(attendues: readonly PieceAttendue[], docs: readonly DocumentLu[], repere: RepereLigne = { numeros: [] }): PieceLigne[] {
  const base = documentsDeLaLigne(docs, repere);
  const deBase = (g: "Accord PEC" | "Facture" | "Ordonnance") => base.find((x) => x.genre === g)!;
  const recents = [...docs].sort((a, b) => b.created_at.localeCompare(a.created_at) || a.nom.localeCompare(b.nom, "fr"));
  const duGenre = (g: string) => recents.filter((d) => (GENRES_ACCEPTES[g] ?? [g]).includes(genreDuDocument(d) ?? ""));
  const mixte = new Set(attendues.filter((p) => p.genre === "Ordonnance" && p.equipement).map((p) => p.equipement)).size > 1;

  return attendues.map((piece): PieceLigne => {
    if (!piece.genre) return { piece, document: null, inconnue: true, aVerifier: `Miya ne sait pas quel document est « ${piece.option} » : à vérifier par vous.` };
    if (piece.genre === "Accord PEC" || piece.genre === "Facture") {
      const b = deBase(piece.genre);
      if (!piece.signee) return { piece, document: b.document, ...(b.document?.aVerifier ? { aVerifier: b.document.aVerifier } : {}), ...(b.manque ? { manque: b.manque.raison } : {}) };
      // Signé(e) par le client : un document du même genre qui dit « signé », celui du bon n° d'abord. Les numéros de la
      // ligne (n° d'accord, ou n° de la facture) et ceux des autres lignes du même dossier : jamais le document d'une
      // autre ligne, et « à vérifier » quand son nom porte un autre numéro que celui de la ligne.
      const facture = piece.genre === "Facture";
      const miens = (facture ? repere.numeros : [repere.accord ?? ""]).map((n) => n.trim()).filter(Boolean);
      const autres = (facture ? repere.autresNumeros ?? [] : repere.autresAccords ?? []).map((n) => n.trim()).filter((n) => n && !miens.includes(n));
      const signes = duGenre(piece.genre).filter((d) => signe(d) && (facture || !pasUnAccord(d)) && !autres.some((n) => porteLeNumero(d.nom, n)));
      const numero = miens.find((n) => signes.some((d) => porteLeNumero(d.nom, n)));
      // Une facture qui porte un autre numéro n'est jamais proposée (comme documentsDeLaLigne)
      const candidats = facture && miens.length ? signes.filter((d) => !porteUnAutreNumero(d.nom, miens)) : signes;
      let bon = (numero ? signes.find((d) => porteLeNumero(d.nom, numero)) : undefined)
        ?? (candidats.length === 1 || !b.document ? candidats[0] : undefined) ?? candidats.find((d) => d.id === b.document?.id);
      const autreNumero = !!bon && !numero && miens.length > 0 && porteUnAutreNumero(bon.nom, miens);
      // Accord refait : l'ancien accord signé porte un autre n°, le nouveau (bon n°) n'est pas dit signé → le nouveau, signature à vérifier
      if (bon && autreNumero && b.document?.parNumero && b.document.id !== bon.id) bon = undefined;
      if (bon) {
        const aVerifier = numero ? undefined
          : autreNumero ? `son nom porte un autre numéro que ${facture ? "la facture" : "l’accord"} ${miens[0]} : ouvrez-${facture ? "la" : "le"} avant de ${facture ? "la" : "le"} déposer.`
          : autres.length ? `ce dossier a plusieurs ${facture ? "factures" : "accords"} à facturer et son nom ne porte pas ${miens[0] ? `le n° ${miens[0]}` : "le numéro de la ligne"} : ouvrez-${facture ? "la" : "le"} avant de ${facture ? "la" : "le"} déposer.`
          : facture && miens.length ? `son nom ne porte pas le n° ${miens[0]} : ouvrez-la avant de la déposer.`
          : undefined;
        return { piece, document: choisi(bon, signes, numero ? { parNumero: numero, ...(aVerifier ? { aVerifier } : {}) } : aVerifier ? { aVerifier } : {}), ...(aVerifier ? { aVerifier } : {}) };
      }
      if (b.document) {
        const raison = `son nom ne dit pas qu’${facture ? "elle est signée" : "il est signé"} par le client : vérifiez la signature avant de le déposer.`;
        return { piece, document: { ...b.document, aVerifier: raison }, aVerifier: raison };
      }
      return { piece, document: null, manque: b.manque?.raison ?? "Pas dans les documents du dossier." };
    }
    if (piece.genre === "Ordonnance") {
      const b = deBase("Ordonnance");
      if (!piece.equipement) return { piece, document: b.document, ...(b.manque ? { manque: b.manque.raison } : {}) };
      const ordos = duGenre("Ordonnance");
      const dites = ordos.filter((d) => MOTS_EQUIPEMENT(d.nom).includes(piece.equipement!));
      if (dites.length) return { piece, document: choisi(dites[0], dites) };
      const sansIndice = ordos.filter((d) => !MOTS_EQUIPEMENT(d.nom).length);
      if (sansIndice.length) {
        if (!mixte) return { piece, document: choisi(sansIndice[0], sansIndice) };
        const raison = "son nom ne dit pas lunettes ou lentilles et le dossier facture les deux : ouvrez-la avant de la déposer.";
        return { piece, document: choisi(sansIndice[0], sansIndice, { aVerifier: raison }), aVerifier: raison };
      }
      // Un document au nom non reconnu (scan de l'opticienne, jamais un document d'une plateforme ni un document créé
      // par Miya) peut être l'ordonnance : proposé, à lire (Miya le lit et le nomme s'il l'est)
      const inconnus = recents.filter((d) => genreDuDocument(d) === null && d.source !== "genere" && d.source !== "portail");
      if (inconnus.length) {
        const raison = "aucun document n’est reconnu comme une ordonnance et son nom n’est pas reconnu : c’est peut-être l’ordonnance, ouvrez-la avant de la déposer.";
        return { piece, document: choisi(inconnus[0], inconnus, { aVerifier: raison }), aVerifier: raison };
      }
      return { piece, document: null, manque: ordos.length ? `Les ordonnances du dossier sont pour un autre équipement.` : "Pas d’ordonnance dans les documents du dossier." };
    }
    const docsGenre = duGenre(piece.genre);
    if (docsGenre.length) {
      // « … signé par le client » (mandat signé…) : celui qui dit « signé » ; sinon le plus récent, signature à vérifier
      if (!piece.signee) return { piece, document: choisi(docsGenre[0], docsGenre) };
      const signes = docsGenre.filter((d) => signe(d));
      if (signes.length) return { piece, document: choisi(signes[0], docsGenre) };
      const raison = "son nom ne dit pas qu’il est signé par le client : vérifiez la signature avant de le déposer.";
      return { piece, document: choisi(docsGenre[0], docsGenre, { aVerifier: raison }), aVerifier: raison };
    }
    const nom = piece.genre === "Carte mutuelle" ? "carte de mutuelle" : minusculeInitiale(piece.genre);
    return { piece, document: null, manque: `Pas ${/^[aeiouyhéèê]/i.test(nom) ? "d’" : "de "}${nom} dans les documents du dossier.` };
  });
}

/** Ce que la ligne attend d'un document lu par Miya pour une pièce : son genre, l'équipement, les numéros, la signature. */
export const attenduPourLecture = (piece: PieceAttendue, repere: RepereLigne): PieceAttendueLecture => ({
  genre: piece.genre ?? "", equipement: piece.equipement ?? null, signee: !!piece.signee,
  numeros: piece.genre === "Facture" ? repere.numeros : [], accord: piece.genre === "Accord PEC" ? (repere.accord ?? null) : null,
});

/**
 * Les pièces de la ligne une fois que Miya a fait sa part (décision de l'opticienne, 24/12 : « ce n'est pas à
 * l'opticien de vérifier, Miya prépare le boulot »). Un document douteux d'après son nom (aVerifier de piecesDeLaLigne)
 * que Miya a lu et reconnu comme la pièce (pieceReconnue) est retenu sans réserve ; lu et qui n'est pas la pièce, ou
 * illisible, il n'est plus proposé pour CETTE pièce : la pièce est cherchée parmi les autres documents du dossier, puis
 * elle est absente (Miya la cherchera dans le logiciel). Pas encore lu : la pièce le garde, marquée `douteux` (Miya va le
 * lire). Sans lecture possible (`lecture` false : essai), un document douteux n'est pas compté.
 * `lectures` : ce que Miya a lu, noté sur la facture (details.lectures_pieces).
 */
export function piecesPreparees(attendues: readonly PieceAttendue[], docs: readonly DocumentLu[], repere: RepereLigne = { numeros: [] },
  o: { lectures?: Readonly<Record<string, LectureNotee>>; lecture?: boolean } = {}): PieceLigne[] {
  const lectures = o.lectures ?? {};
  const base = piecesDeLaLigne(attendues, docs, repere);
  const pieces = attendues.map((piece, i) => {
    const exclus = new Set<string>();
    let p = base[i];
    for (let tour = 0; tour <= docs.length && p.document && p.aVerifier; tour++) {
      const id = p.document.id;
      const lu = lectures[id];
      if (lu?.ok && lu.lu && pieceReconnue(lu.lu, attenduPourLecture(piece, repere))) {
        const { aVerifier: _a, ...document } = p.document;
        const { aVerifier: _b, ...reste } = p;
        return { ...reste, document };
      }
      const doc = docs.find((d) => d.id === id);
      // Pas encore lu (ou lecture réservée en cours) : Miya le lit
      if (!((lu && !lu.en_cours) || (doc && luPourPieces(doc)) || !o.lecture)) return { ...p, douteux: { id, nom: p.document.nom } };
      // Lu (ce n'est pas la pièce) ou illisible, ou essai sans lecture : ce document ne compte plus pour cette pièce
      exclus.add(id);
      p = piecesDeLaLigne(attendues, docs.filter((d) => !exclus.has(d.id)), repere)[i];
    }
    return p;
  });
  // Une lecture vaut pour TOUTES les pièces de la ligne : un document lu pour une pièce (la facture) que Miya a reconnu
  // comme une autre (l'ordonnance lunettes) est retenu pour celle-ci, si elle n'a pas encore de document
  return pieces.map((p) => {
    if (p.document || p.inconnue || !p.piece.genre) return p;
    const attendu = attenduPourLecture(p.piece, repere);
    const trouve = docs.find((d) => { const lu = lectures[d.id]; return !!lu?.ok && !!lu.lu && !!pieceReconnue(lu.lu, attendu); });
    if (!trouve) return p;
    const { manque: _m, ...reste } = p;
    return { ...reste, document: choisi(trouve, [trouve]) };
  });
}

// ---------------------------------------------------------------------------
// Contrôle du montant, date limite
// ---------------------------------------------------------------------------
export type ControleMontant = { ok: true } | { ok: false; raison: string; ecart?: number };

/**
 * La part mutuelle de la facture doit être ÉGALE au montant accordé, au centime près (décision de l'opticienne : « ni
 * en dessous ni au dessus »). Sinon l'écart est écrit ; un montant inconnu est aussi « à vérifier ».
 */
export function controleMontant(accorde: number | null | undefined, facture: number | null | undefined): ControleMontant {
  if (accorde == null || !Number.isFinite(accorde)) return { ok: false, raison: "montant de l’accord inconnu" };
  if (facture == null || !Number.isFinite(facture)) return { ok: false, raison: "part mutuelle de la facture inconnue" };
  const ecart = Math.round(facture * 100) - Math.round(accorde * 100);
  if (ecart === 0) return { ok: true };
  return { ok: false, ecart: ecart / 100,
    raison: `Écart de ${montantACopier(Math.abs(ecart) / 100)} € : la facture ${ecart > 0 ? "dépasse l’accord" : "est en dessous de l’accord"}` };
}

const JOUR_MS = 86_400_000;
/** Jours entre deux dates AAAA-MM-JJ (b - a). */
export const joursEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / JOUR_MS);
/** Le lendemain d'une date AAAA-MM-JJ. */
export const lendemain = (jour: string) => new Date(Date.parse(`${jour}T00:00:00Z`) + JOUR_MS).toISOString().slice(0, 10);

/** Rouge à partir de ce nombre de jours avant la fin de validité de l'accord. */
export const JOURS_URGENT = 7;
export type DateLimite = { date: string; jours: number; urgent: boolean; expire: boolean };
/** « À faire avant le JJ/MM » : la fin de validité de l'accord ; urgent à 7 jours ou moins ; expiré la veille passée. */
export function dateLimite(validite: string | null | undefined, aujourdhui: string): DateLimite | null {
  const d = lireDate(validite);
  if (!d) return null;
  const jours = joursEntre(aujourdhui, d);
  return { date: d, jours, urgent: jours <= JOURS_URGENT, expire: jours < 0 };
}

// ---------------------------------------------------------------------------
// État d'une ligne
// ---------------------------------------------------------------------------
export type EtatLigne = "pret" | "incomplet" | "a_verifier";
/**
 * Une raison écrite sur la ligne. `forte` : « À vérifier », ce que l'opticien doit vraiment décider (portail inconnu,
 * accord expiré, refus du portail, écart de montant avec l'accord) ; `manque` : la ligne est incomplète (pièce ou
 * information absente, à scanner ou à noter par l'opticien) ; `miya` : Miya y travaille (lecture d'un document,
 * recherche dans le logiciel), écrit en gris, la ligne est comptée dans « Incomplets ». Une pièce n'est JAMAIS « à
 * vérifier » (décision de l'opticienne, 24/12). `action` : le petit lien de la note (« relire » l'accord, « chercher à
 * nouveau » dans le logiciel).
 */
export type RaisonLigne = { texte: string; poids: "forte" | "manque" | "miya"; action?: "relire_accord" | "chercher" };

export type EntreeEtat = {
  portail: string; ficheConnue: boolean;
  infos: readonly InfoLigne[]; pieces: readonly PieceLigne[];
  montant: ControleMontant; limite: DateLimite | null;
  /**
   * L'accord : un document accord dans le dossier, ce que Miya en a lu (n°, fin de validité, montant), s'il a déjà été lu
   * (`lu`), et, quand il n'y a ni accord ni n° alors que la fiche attend le n° sans demander l'accord en pièce, où en est
   * sa recherche dans le logiciel (`recherche`).
   */
  accord: { document: boolean; numero: boolean; validite: boolean; montant: boolean; lu?: boolean; illisible?: boolean; recherche?: EtatRecherche };
  /** « Le portail refuse » noté par l'opticien. */ refus?: { motif: string; le?: string } | null;
  /** Le logiciel du magasin où Miya cherche les pièces absentes (« MyEasy »). */ logiciel?: string | null;
  /** Miya lit les documents elle-même (pas pendant l'essai sans intelligence artificielle). */ lecture?: boolean;
};

const lePiece = (p: PieceAttendue) => {
  const l = minusculeInitiale(p.libelle);
  return /^[aeiouyhéèê]/i.test(l) ? `l’${l}` : `${FEMININS.includes(p.genre ?? "") ? "la" : "le"} ${l}`;
};

/**
 * L'état d'une ligne et ses raisons, nommées : « Prêt » (tout est là et vérifié), « Incomplet » (pièce ou information
 * manquante, ou Miya y travaille : « Miya lit l'accord », « Miya cherche l'ordonnance lunettes dans MyEasy »), « À
 * vérifier » seulement pour un portail inconnu, un accord expiré, un refus du portail ou un écart de montant avec
 * l'accord. Une pièce absente ou douteuse n'est jamais « à vérifier » : Miya lit le document douteux, cherche la pièce
 * absente dans le logiciel, puis note ce qu'elle n'a pas trouvé (« Ordonnance lunettes : pas dans MyEasy »). Jamais
 * « Prêt » avec un accord expiré, un portail inconnu ou une valeur de l'accord inconnue.
 */
export function etatDeLaLigne(e: EntreeEtat): { etat: EtatLigne; raisons: RaisonLigne[] } {
  const raisons: RaisonLigne[] = [];
  const logiciel = texte(e.logiciel) || "le logiciel";
  if (!e.ficheConnue) raisons.push({ texte: `Portail inconnu : aucune fiche de La norme ne reconnaît « ${e.portail} »`, poids: "forte" });
  if (e.limite?.expire) raisons.push({ texte: `Accord expiré le ${jjmmaaaa(e.limite.date)} : refaire la demande`, poids: "forte" });
  if (e.refus) raisons.push({ texte: `Le portail refuse${e.refus.motif ? ` : ${e.refus.motif}` : ""}`, poids: "forte" });
  if (!e.montant.ok && e.montant.ecart != null) raisons.push({ texte: e.montant.raison, poids: "forte" });

  // Les pièces que Miya cherche en ce moment dans le logiciel : une seule phrase (« Miya cherche l'ordonnance lunettes
  // et la facture dans MyEasy »)
  const cherchees: string[] = [];
  let attenteAide = false;
  const noteRecherche = (libelle: string, genre: string | null, etat: EtatRecherche | undefined, sinon: string) => {
    if (etat === "a_lancer" || etat === "en_cours") cherchees.push(laPiece(libelle, genre));
    // La recherche attend l'opticien (code reçu par SMS, prise en main) : dit une fois, pas « Miya cherche »
    else if (etat === "attente_aide") attenteAide = true;
    else if (etat === "introuvable") raisons.push({ texte: `${libelle} : pas dans ${logiciel}`, poids: "manque", action: "chercher" });
    else if (etat === "echec") raisons.push({ texte: `${libelle} : Miya n’a pas pu chercher dans ${logiciel}`, poids: "manque", action: "chercher" });
    else raisons.push({ texte: sinon, poids: "manque" });
  };

  // L'accord : absent (cherché dans le logiciel, sinon à scanner) ; présent mais pas encore lu (Miya le lit) ; lu sans
  // son n°, sa date ou son montant (à noter dans le dossier)
  const accordAttendu = e.pieces.some((p) => p.piece.genre === "Accord PEC") || e.infos.some((i) => i.cle === "numero_pec");
  const accordEnPiece = e.pieces.some((p) => p.piece.genre === "Accord PEC");
  const sansAccord = !e.accord.document && !e.accord.numero;
  // L'accord absent remplace les raisons qui en découlent (n° manquant, montant de l'accord inconnu) ; seulement quand la
  // fiche attend l'accord : sinon ces raisons restent écrites (jamais « Prêt » sans montant connu)
  const aScanner = sansAccord && accordAttendu;
  if (aScanner && !accordEnPiece) noteRecherche("Accord", "Accord PEC", e.accord.recherche, "Accord à scanner par vous");
  const accordNonLu = e.accord.document && (!e.accord.numero || !e.accord.validite || !e.accord.montant);
  if (accordNonLu) {
    if (!e.accord.lu && e.lecture) raisons.push({ texte: "Miya lit l’accord", poids: "miya" });
    else {
      const relire = e.lecture ? { action: "relire_accord" as const } : {};
      // « Accord illisible » seulement quand la lecture notée a échoué ; lu sans n° : à noter
      if (!e.accord.numero) raisons.push({ texte: e.accord.illisible ? "Accord illisible : notez le n° dans le dossier" : "N° de l’accord à noter dans le dossier", poids: "manque", ...relire });
      else {
        const manquent = [!e.accord.validite ? "la date de fin" : "", !e.accord.montant ? "le montant" : ""].filter(Boolean);
        raisons.push({ texte: `Accord : notez ${enumeration(manquent)} dans le dossier`, poids: "manque", ...relire });
      }
    }
  } else if (!aScanner && (accordAttendu || !sansAccord) && !e.accord.validite && !e.limite
    // Fin de validité inconnue d'un accord connu ou attendu (sans document) : l'expiration n'a pas pu être vérifiée,
    // jamais « Prêt » (sauf si l'information « Date de validité » manquante le dit déjà)
    && !e.infos.some((i) => i.cle === "date_validite" && (i.manque || i.inconnue))) {
    raisons.push({ texte: "Date de fin de l’accord inconnue : notez-la dans le dossier", poids: "manque" });
  }

  for (const i of e.infos) {
    if (i.inconnue) raisons.push({ texte: `${i.libelle} : à trouver par vous`, poids: "manque" });
    else if (i.manque && !(aScanner && i.cle === "numero_pec") && !(accordNonLu && ["numero_pec", "montant_accorde", "date_validite"].includes(i.cle ?? ""))) {
      raisons.push({ texte: `il manque ${i.libelle}`, poids: "manque" });
    }
  }
  for (const p of e.pieces) {
    if (p.inconnue) raisons.push({ texte: `« ${p.piece.option} » : à trouver par vous`, poids: "manque" });
    else if (p.douteux) raisons.push({ texte: `Miya lit « ${p.douteux.nom} »`, poids: "miya" });
    // Un document pas encore sûr qui n'est pas passé par piecesPreparees : Miya le lit aussi (jamais « à vérifier »)
    else if (p.document && p.aVerifier) raisons.push({ texte: `Miya lit « ${p.document.nom} »`, poids: "miya" });
    else if (!p.document) {
      const sinon = aScanner && p.piece.genre === "Accord PEC" ? "Accord à scanner par vous" : `il manque ${lePiece(p.piece)}`;
      noteRecherche(p.piece.libelle, p.piece.genre, p.recherche === "impossible" ? undefined : p.recherche, sinon);
    }
  }
  if (cherchees.length) raisons.push({ texte: `Miya cherche ${enumeration(cherchees)} dans ${logiciel}`, poids: "miya" });
  if (attenteAide) raisons.push({ texte: `Miya attend votre aide pour se connecter à ${logiciel}`, poids: "manque" });
  if (!e.montant.ok && e.montant.ecart == null && !accordNonLu && !aScanner) raisons.push({ texte: e.montant.raison.charAt(0).toUpperCase() + e.montant.raison.slice(1), poids: "manque" });

  const etat: EtatLigne = raisons.some((r) => r.poids === "forte") ? "a_verifier" : raisons.length ? "incomplet" : "pret";
  return { etat, raisons };
}

/**
 * La phrase de l'état, avec TOUTES ses raisons : d'abord celles qui font l'état (les raisons fortes d'une ligne à
 * vérifier ; les manques d'une ligne incomplète), puis ce que Miya fait (« Incomplet : il manque le devis signé ; Miya
 * cherche l'ordonnance lunettes dans MyEasy »).
 */
export function phraseEtat(etat: EtatLigne, raisons: readonly RaisonLigne[]): string {
  if (etat === "pret") return "Prêt";
  const ordre: RaisonLigne["poids"][] = etat === "incomplet" ? ["manque", "miya", "forte"] : ["forte", "manque", "miya"];
  const t = ordre.flatMap((p) => raisons.filter((r) => r.poids === p)).map((r) => r.texte).join(" ; ");
  return `${etat === "incomplet" ? "Incomplet" : "À vérifier"}${t ? ` : ${t}` : ""}`;
}

/** Ce que Miya a vérifié sur une ligne prête (montré dans « Travailler à la chaîne »). */
export function verificationsDeLaLigne(o: { limite: DateLimite | null; montant: ControleMontant; pieces: readonly PieceLigne[] }): string[] {
  return [
    ...(o.limite && !o.limite.expire ? [`Accord valable jusqu’au ${jjmmaaaa(o.limite.date)}`] : []),
    ...(o.montant.ok ? ["Part mutuelle de la facture égale au montant accordé, au centime près"] : []),
    ...(o.pieces.length && o.pieces.every((p) => p.document && !p.aVerifier) ? ["Toutes les pièces réglées sont dans le dossier"] : []),
  ];
}

// ---------------------------------------------------------------------------
// Tri, filtres, réglages par ligne
// ---------------------------------------------------------------------------
/** « Reporter à demain » : la ligne descend en bas jusqu'à cette date (details.reporte_au), puis revient à sa place. */
export const estReportee = (details: unknown, aujourdhui: string) => {
  const d = lireDate(objet(details).reporte_au);
  return !!d && d > aujourdhui;
};
/** « Le portail refuse » noté sur la facture (details.portail_refus), ou null. */
export function refusDuPortail(details: unknown): { motif: string; le: string } | null {
  const r = objet(objet(details).portail_refus);
  const le = lireDate(r.le);
  return le || texte(r.motif) ? { motif: texte(r.motif).slice(0, 300), le: le ?? "" } : null;
}

/** Tri d'un bloc : les lignes reportées en bas, puis par date limite (la plus proche d'abord ; sans date à la fin), puis par client. */
export function trierLignes<T extends { limite: DateLimite | null; reportee: boolean; client: string }>(lignes: readonly T[]): T[] {
  return [...lignes].sort((a, b) => Number(a.reportee) - Number(b.reportee)
    || (a.limite?.date ?? "9999-12-31").localeCompare(b.limite?.date ?? "9999-12-31")
    || a.client.localeCompare(b.client, "fr"));
}

/** La date du filtre « À faire avant le … » : la fin de validité urgente (7 jours ou moins, pas expirée) la plus proche, ou "". */
export const dateAvant = (lignes: readonly { limite: DateLimite | null }[]): string =>
  lignes.filter((l) => l.limite?.urgent && !l.limite.expire).map((l) => l.limite!.date).sort()[0] ?? "";
/** La ligne est-elle comptée et montrée par « À faire avant le JJ/MM » ? Seulement si sa date limite est ce jour-là. */
export const estAFaireAvant = (l: { limite: DateLimite | null }, date: string) => !!date && l.limite?.date === date && !l.limite.expire;

/**
 * Les compteurs du haut : Tous, Prêts, Incomplets, À vérifier, et « À faire avant le … » : la date urgente la plus
 * proche et les lignes de CETTE date (une ligne du 29/12 n'est pas comptée sous « avant le 24/12 »).
 */
export function compteurs(lignes: readonly { etat: EtatLigne; limite: DateLimite | null }[]): {
  tous: number; pret: number; incomplet: number; a_verifier: number; avant: { date: string; nombre: number } | null;
} {
  const date = dateAvant(lignes);
  return {
    tous: lignes.length,
    pret: lignes.filter((l) => l.etat === "pret").length,
    incomplet: lignes.filter((l) => l.etat === "incomplet").length,
    a_verifier: lignes.filter((l) => l.etat === "a_verifier").length,
    avant: date ? { date, nombre: lignes.filter((l) => estAFaireAvant(l, date)).length } : null,
  };
}

/** L'assuré, quand il est connu et différent du client (bénéficiaire) : « Assuré : … · Bénéficiaire : … ». */
export function assureDuDossier(champs: unknown, client: string): string | null {
  const a = texte(objet(objet(objet(objet(champs).vente).fiche).client).assure);
  if (!a || comparable(a) === comparable(client)) return null;
  return `Assuré : ${a} · Bénéficiaire : ${client}`;
}

// ---------------------------------------------------------------------------
// La page entière : blocs par portail et lignes, d'après ce que le serveur a lu (magasin connecté seulement)
// ---------------------------------------------------------------------------
/** Une prise en charge du dossier (table prises_en_charge). */
export type PecLue = {
  dossier_id: string | null; numero_pec?: string | null; montant_accorde?: number | string | null; date_validite?: string | null;
  statut?: string | null; organisme?: string | null; created_at?: string | null;
};
export type DossierChaine = DossierLu & { type?: string | null };

/**
 * Une pièce telle que la page la montre (le lien signé est ajouté par le serveur). `douteux` : le nom du document que
 * Miya lit (pas encore sûr) ; `recherche` : pièce absente, où en est sa recherche dans le logiciel ; `note` : la petite
 * note de la pièce (« pas dans MyEasy », « Miya cherche dans MyEasy », « Miya lit le document »), aussi sur papier.
 */
export type PieceVue = {
  libelle: string; enPlus?: string; genre: GenrePiece | null;
  document: { id: string; nom: string; chemin: string; autres: string[]; parNumero?: string } | null;
  manque?: string; inconnue?: boolean; douteux?: string; recherche?: EtatRecherche; note?: string;
};
/**
 * Ce que Miya fait en arrière-plan pour cette ligne (lib/pieces-preparation-serveur.ts) : l'accord à lire (présent, pas
 * encore lu, une valeur manque), les documents douteux à lire (avec ce que la ligne en attend), et les pièces absentes
 * que Miya peut chercher dans le logiciel avec l'état de leur recherche.
 */
export type PreparationLigne = {
  accordALire: string | null;
  aLire: { documentId: string; nom: string; libelle: string; attendu: PieceAttendueLecture }[];
  manques: (PieceAChercher & { etat: EtatRecherche })[];
  /** Toutes les pièces attendues de la ligne (sauf celles que Miya ne sait pas nommer) : une lecture est testée contre chacune. */
  attendues: { libelle: string; attendu: PieceAttendueLecture }[];
};
export type LigneChaine = {
  factureId: string; dossierId: string; portail: string; client: string; assure: string | null; naissance: string; equipement: string;
  numero: string;
  /** La date de la facture (AAAA-MM-JJ, ou "") : « Facture n° 1234 du 02/01/2027 ». */ dateFacture: string;
  infos: InfoLigne[]; pieces: PieceVue[];
  etat: EtatLigne; phrase: string; raisons: RaisonLigne[];
  /** Le document accord que « relire » fait relire à Miya (accord lu sans son n°, sa date ou son montant), ou null. */ accordARelire: string | null;
  preparation: PreparationLigne;
  limite: DateLimite | null; reportee: boolean; refus: { motif: string; le: string } | null; verifications: string[];
  /** Ce que la liste imprimée d'un bloc « Saisie » montre (colonnes d'avant). */ papier: { accord: string; delivrance: string; montant: number | null };
};
export type BlocChaine = {
  /** Le nom du portail (ou « À vérifier : portail inconnu »). */ portail: string; inconnu: boolean;
  ficheId: string | null; badges: { saisie: boolean; depot: boolean };
  commentFaire: { texte: string; etapes: string[] }; unSeulPdf: boolean; delaiJours: number | null; nonReglee: boolean;
  lignes: LigneChaine[];
};
export const TITRE_PORTAIL_INCONNU = "À vérifier : portail inconnu";

const nombreLu = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" ? lireNombre(v) : null;
  return n != null && Number.isFinite(n) && n > 0 ? n : null;
};
/** La prise en charge qui parle du dossier : accordée d'abord, puis la plus récente ; jamais une annulée ou refusée. */
export function pecDuDossier<P extends Pick<PecLue, "statut" | "created_at">>(pecs: readonly P[]): P | null {
  const utiles = pecs.filter((p) => !["annulee", "refusee", "annulation_demandee"].includes(String(p.statut ?? "")));
  return [...utiles].sort((a, b) => Number(b.statut === "accordee") - Number(a.statut === "accordee")
    || String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))[0] ?? null;
}
/**
 * La mutuelle du dossier (pour les pièces « en plus » de sa fiche) : le champ « Mutuelle » du dossier, sinon l'organisme
 * de sa prise en charge. La page et la tâche de nuit des ordonnances (lib/ordonnance-portail.ts) lisent la même.
 */
export const mutuelleDuDossier = (champs: unknown, pecs: readonly Pick<PecLue, "statut" | "created_at" | "organisme">[]): string =>
  texte(objet(champs).mutuelle) || texte(pecDuDossier(pecs)?.organisme);

/**
 * Tous les blocs de la page. Groupes par portail comme la liste d'avant (groupesAFacturer : deux noms du même portail
 * font un seul bloc), chaque bloc rattaché à sa fiche de La norme (identifiant enregistré sur la facture, sinon nom) ;
 * les portails qu'aucune fiche ne reconnaît sont réunis dans un bloc « À vérifier : portail inconnu ». Dans chaque
 * bloc, les lignes sont triées par date limite (reportées en bas).
 */
/**
 * Ce que Miya peut faire pour préparer les pièces du magasin : lire les documents elle-même (`lecture`, pas pendant
 * l'essai), chercher dans le logiciel du magasin (`logiciel`, son nom ; null : pas de logiciel où chercher), et le
 * statut des missions de recherche de pièces (identifiant → statut lu par statutDeRecherche).
 */
export type PreparationMagasin = {
  lecture: boolean; logiciel: string | null; missions: Readonly<Record<string, string>>;
  /** false : les missions de recherche n'ont pas pu être lues (rien ne se conclut sur une recherche en cours). */
  missionsLues?: boolean;
  /** Les recherches notées sur toutes les factures de chaque dossier (identifiant du dossier), même déjà déposées. */
  recherches?: Readonly<Record<string, readonly RecherchePieces[]>>;
  /** Les documents rangés par une recherche de pièces (missions.donnees.recherche_robot.rangees) : venus du logiciel. */
  rangees?: readonly string[];
};
export const SANS_PREPARATION: PreparationMagasin = { lecture: false, logiciel: null, missions: {} };

/** La petite note d'une pièce, d'après sa recherche (écran et papier). */
function noteDeLaPiece(p: PieceLigne, logiciel: string | null): string | undefined {
  if (p.douteux) return "Miya lit le document";
  if (p.document || p.inconnue) return undefined;
  const ou = logiciel || "le logiciel";
  if (p.recherche === "a_lancer" || p.recherche === "en_cours") return `Miya cherche dans ${ou}`;
  if (p.recherche === "attente_aide") return `Miya attend votre aide pour ${ou}`;
  if (p.recherche === "introuvable") return `pas dans ${ou}`;
  if (p.recherche === "echec") return `pas cherchée dans ${ou}`;
  return undefined;
}

export function construireChaine(o: {
  factures: readonly FactureLue[]; dossiers: readonly DossierChaine[]; documents: readonly DocumentLu[]; pecs: readonly PecLue[];
  champs: readonly ChampConnu[]; fiches: readonly FichePortail[]; aujourdhui: string;
  /** Ce que Miya peut faire pour les pièces (lecture, recherche dans le logiciel) ; absent : rien (comme l'essai). */
  preparation?: PreparationMagasin;
}): BlocChaine[] {
  const prep = o.preparation ?? SANS_PREPARATION;
  const facturesParId = new Map(o.factures.map((f) => [f.id, f]));
  const dossiersParId = new Map(o.dossiers.map((d) => [d.id, d]));
  const docsParDossier = new Map<string, DocumentLu[]>();
  // Un fichier rangé par une recherche de pièces vient du logiciel du magasin, pas d'une plateforme : il peut être
  // l'ordonnance (source « logiciel », pour ce calcul seulement), et Miya le lit s'il n'est pas nommé
  const duLogiciel = new Set(o.preparation?.rangees ?? []);
  for (const brut of o.documents) {
    const d = duLogiciel.has(brut.id) && brut.source === "portail" ? { ...brut, source: "logiciel" } : brut;
    if (d.dossier_id) docsParDossier.set(d.dossier_id, [...(docsParDossier.get(d.dossier_id) ?? []), d]);
  }
  const pecsParDossier = new Map<string, PecLue[]>();
  for (const p of o.pecs) if (p.dossier_id) pecsParDossier.set(p.dossier_id, [...(pecsParDossier.get(p.dossier_id) ?? []), p]);

  const groupes = groupesAFacturer(o.factures, o.dossiers);
  // Les sources de chaque ligne, et son n° d'accord le plus sûr (il sert aussi à choisir l'accord parmi les documents)
  const sourcesDe = (l: LigneAFacturer): SourcesLigne => {
    const f = facturesParId.get(l.factureId)!;
    const d = objet(f.details);
    const portail = objet(d.portail);
    const pec = pecDuDossier(pecsParDossier.get(l.dossierId) ?? []);
    return {
      champs: dossiersParId.get(l.dossierId)?.champs,
      facture: {
        numero: f.numero, numeroLogiciel: texte(d.numero_logiciel) || null, dateEmission: f.date_emission ?? null,
        montantTtc: nombreLu(f.montant_ttc), partMutuelle: nombreLu(f.part_mutuelle),
        portail: { accord: texte(portail.accord) || null, date_delivrance: texte(portail.date_delivrance) || null, montant: nombreLu(portail.montant) },
      },
      pec: pec ? { numero: texte(pec.numero_pec) || null, montantAccorde: nombreLu(pec.montant_accorde), dateValidite: pec.date_validite ?? null } : null,
      naissance: l.naissance || null,
    };
  };
  const sources = new Map(groupes.flatMap((g) => g.lignes.map((l) => [l.factureId, sourcesDe(l)] as const)));
  const reperes = reperesDesLignes(groupes.flatMap((g) => g.lignes.map((l) => ({ ...l, accord: numeroAccord(sources.get(l.factureId)!) || l.accord }))));

  const blocs: BlocChaine[] = [];
  const inconnus: LigneChaine[] = [];
  for (const g of groupes) {
    const ficheId = g.lignes.map((l) => texte(objet(objet(facturesParId.get(l.factureId)?.details).portail).fiche_id)).find(Boolean) || null;
    const lignes: LigneChaine[] = [];
    let regleBloc: RegleLigne | null = null;
    for (const l of g.lignes) {
      const f = facturesParId.get(l.factureId)!;
      const dossier = dossiersParId.get(l.dossierId);
      const s = sources.get(l.factureId)!;
      const champsDossier = objet(dossier?.champs);
      const mutuelle = mutuelleDuDossier(champsDossier, pecsParDossier.get(l.dossierId) ?? []);
      const regle = regleDeLaLigne({ nom: g.plateforme, ficheId }, mutuelle, o.fiches);
      regleBloc ??= regle;
      const docs = docsParDossier.get(l.dossierId) ?? [];
      const vente = objet(champsDossier.vente);
      const equipements = equipementsDeLaLigne({ docs, champs: champsDossier, venteEquipement: vente.equipement, typeDossier: dossier?.type ?? null });
      const repere = reperes.get(l.factureId) ?? { numeros: [] };
      const lectures = lireLectures(f.details);
      // Les pièces déjà cherchées pour ce dossier, toutes factures réunies (jamais deux recherches pour le même manque)
      const recherche = fusionnerRecherches([lireRecherche(f.details), ...(prep.recherches?.[l.dossierId] ?? [])]);
      // Portail inconnu : Miya ne lit ni ne cherche rien tant que la plateforme n'est pas vérifiée (la ligne ne dit donc
      // pas « Miya cherche … »)
      const prepLigne: PreparationMagasin = regle.fiche ? prep : { ...prep, lecture: false, logiciel: null };
      const etatDe = (cle: string) => etatRecherche(cle, { recherche, missions: prepLigne.missions, logiciel: prepLigne.logiciel, missionsLues: prepLigne.missionsLues });
      const attendues = piecesAttendues(regle.pieces, equipements);
      // Les pièces après le travail de Miya (documents douteux lus), puis, pour chaque pièce absente que Miya sait
      // chercher, l'état de sa recherche dans le logiciel
      const pieces = piecesPreparees(attendues, docs, repere, { lectures, lecture: prepLigne.lecture }).map((p): PieceLigne => {
        if (p.document || p.inconnue) return p;
        const cle = cleDeLaPiece(p.piece);
        return cle ? { ...p, recherche: etatDe(cle) } : p;
      });
      const infos = informationsDeLaLigne(regle.infos, o.champs, s);
      // L'accord dont Miya lit les valeurs : celui des pièces (s'il n'est plus douteux), sinon, quand la fiche ne le
      // demande pas en pièce, celui du dossier
      const accordPiece = pieces.find((p) => p.piece.genre === "Accord PEC");
      const accordDoc = accordPiece ? (accordPiece.douteux ? null : accordPiece.document)
        : documentsDeLaLigne(docs, repere).find((x) => x.genre === "Accord PEC")?.document ?? null;
      const docAccord = accordDoc ? docs.find((d) => d.id === accordDoc.id) ?? null : null;
      const limite = dateLimite(finValidite(s), o.aujourdhui);
      const montant = controleMontant(montantAccorde(s), partMutuelleFacture(s));
      const refus = refusDuPortail(f.details);
      const accordLu = !!docAccord && accordDejaLu(docAccord, lectures);
      const sansAccord = !accordDoc && !numeroAccord(s);
      const accord = { document: !!accordDoc, numero: !!numeroAccord(s), validite: !!finValidite(s), montant: montantAccorde(s) != null, lu: accordLu,
        illisible: !!docAccord && accordIllisible(docAccord, lectures),
        ...(sansAccord && !accordPiece ? { recherche: etatDe("accord") } : {}) };
      const { etat, raisons } = etatDeLaLigne({ portail: g.plateforme, ficheConnue: !!regle.fiche, infos, pieces, montant, limite, accord, refus,
        logiciel: prepLigne.logiciel, lecture: prepLigne.lecture });
      const accordNonLu = accord.document && (!accord.numero || !accord.validite || !accord.montant);
      // Ce que Miya fera en arrière-plan : seulement pour une fiche connue (portail inconnu : à vérifier d'abord)
      const accordAttendu = !!accordPiece || infos.some((i) => i.cle === "numero_pec");
      const manques: PreparationLigne["manques"] = !regle.fiche ? [] : [
        ...pieces.flatMap((p) => {
          const cle = !p.document && !p.inconnue ? cleDeLaPiece(p.piece) : null;
          return cle && p.piece.genre ? [{ cle, libelle: p.piece.libelle, genre: p.piece.genre, equipement: p.piece.equipement ?? null, etat: p.recherche ?? etatDe(cle) }] : [];
        }),
        ...(sansAccord && !accordPiece && accordAttendu ? [{ cle: "accord", libelle: "Accord de prise en charge", genre: "Accord PEC", equipement: null, etat: etatDe("accord") }] : []),
      ];
      const preparation: PreparationLigne = {
        accordALire: regle.fiche && accordNonLu && !accordLu && prepLigne.lecture && accordDoc ? accordDoc.id : null,
        aLire: !regle.fiche ? [] : pieces.flatMap((p) => (p.douteux ? [{ documentId: p.douteux.id, nom: p.douteux.nom, libelle: p.piece.libelle, attendu: attenduPourLecture(p.piece, repere) }] : [])),
        manques,
        attendues: !regle.fiche ? [] : attendues.filter((p) => !!p.genre).map((p) => ({ libelle: p.libelle, attendu: attenduPourLecture(p, repere) })),
      };
      lignes.push({
        factureId: l.factureId, dossierId: l.dossierId, portail: g.plateforme, client: l.client,
        assure: assureDuDossier(dossier?.champs, l.client), naissance: naissanceDeLaLigne(l.naissance, dossier?.champs), equipement: libelleEquipement(equipements), numero: l.numero,
        dateFacture: dateDeFacture(s),
        infos, etat, phrase: phraseEtat(etat, raisons), raisons, limite, refus,
        pieces: pieces.map((p) => {
          const note = noteDeLaPiece(p, prepLigne.logiciel);
          return {
            libelle: p.piece.libelle, genre: p.piece.genre, ...(p.piece.enPlus ? { enPlus: p.piece.enPlus } : {}),
            document: p.document ? { id: p.document.id, nom: p.document.nom, chemin: p.document.chemin, autres: p.document.autres, ...(p.document.parNumero ? { parNumero: p.document.parNumero } : {}) } : null,
            ...(p.manque ? { manque: p.manque } : {}), ...(p.inconnue ? { inconnue: true } : {}), ...(p.douteux ? { douteux: p.douteux.nom } : {}),
            ...(p.recherche && p.recherche !== "impossible" ? { recherche: p.recherche } : {}), ...(note ? { note } : {}),
          };
        }),
        accordARelire: raisons.some((r) => r.action === "relire_accord") && accordDoc ? accordDoc.id : null,
        preparation,
        reportee: estReportee(f.details, o.aujourdhui),
        verifications: etat === "pret" ? verificationsDeLaLigne({ limite, montant, pieces }) : [],
        papier: { accord: numeroAccord(s) || l.accord, delivrance: l.delivrance, montant: l.montant },
      });
    }
    if (!regleBloc?.fiche) { inconnus.push(...lignes); continue; }
    blocs.push({
      portail: g.plateforme, inconnu: false, ficheId: regleBloc.fiche.id, badges: badgesDuPortail(regleBloc.fiche),
      commentFaire: regleBloc.commentFaire, unSeulPdf: regleBloc.unSeulPdf, delaiJours: regleBloc.delaiJours, nonReglee: regleBloc.nonReglee,
      lignes: trierLignes(lignes),
    });
  }
  if (inconnus.length) blocs.push({
    portail: TITRE_PORTAIL_INCONNU, inconnu: true, ficheId: null, badges: { saisie: false, depot: false }, commentFaire: { texte: "", etapes: [] },
    unSeulPdf: false, delaiJours: null, nonReglee: true, lignes: trierLignes(inconnus),
  });
  return blocs;
}

/** Les lignes prêtes d'un bloc, dans l'ordre de la page : celles que « Travailler à la chaîne » propose. */
export const lignesPretes = (b: Pick<BlocChaine, "lignes">) => b.lignes.filter((l) => l.etat === "pret" && !l.reportee);

/** Un bloc se présente en « Dépôt » sur papier quand sa fiche règle des pièces sans rien à saisir. */
export const blocDepot = (b: Pick<BlocChaine, "badges">) => b.badges.depot && !b.badges.saisie;
/** Titre du second tableau d'un bloc « Saisie » et « Dépôt » à la fois, sur papier. */
export const titrePiecesPapier = (portail: string) => `${portail} · pièces à déposer`;

/**
 * La liste imprimée (PDF et impression de la page) : les blocs « Saisie » avec les colonnes d'avant, les blocs
 * « Dépôt » avec Client, Équipement, Pièces (dans Miya ou « manque ») et Fait. Un bloc qui a les deux (des informations
 * à saisir ET des pièces à déposer) est imprimé deux fois : le tableau « Saisie », puis celui des pièces. Jamais de n° de
 * sécurité sociale.
 */
export function groupesPourPapier(blocs: readonly Pick<BlocChaine, "portail" | "badges" | "lignes">[]): GroupeAFacturer[] {
  const lignes = (b: Pick<BlocChaine, "lignes">) => b.lignes.map((l) => ({
    factureId: l.factureId, dossierId: l.dossierId, client: l.client, naissance: l.naissance, numero: l.numero, dateFacture: l.dateFacture,
    accord: l.papier.accord, delivrance: l.papier.delivrance, montant: l.papier.montant,
    // Une pièce que Miya lit encore n'est pas cochée ; une pièce absente porte sa note (« pas dans MyEasy »…)
    depot: { equipement: l.equipement, pieces: l.pieces.map((p) => ({ libelle: `${p.libelle}${p.enPlus ? " (en plus)" : ""}`, ok: !!p.document && !p.douteux,
      ...(p.inconnue && !p.document ? { aTrouver: true } : {}), ...(p.note ? { note: p.note } : {}) })) },
  }));
  return blocs.flatMap((b): GroupeAFacturer[] => {
    if (blocDepot(b)) return [{ plateforme: b.portail, depot: true, lignes: lignes(b) }];
    if (b.badges.saisie && b.badges.depot) return [{ plateforme: b.portail, lignes: lignes(b) }, { plateforme: titrePiecesPapier(b.portail), depot: true, lignes: lignes(b) }];
    return [{ plateforme: b.portail, lignes: lignes(b) }];
  });
}
