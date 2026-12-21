// Import d'une grille tarifaire : fichier CSV, tableau collé depuis Excel, ou tableau lu sur une photo ou un PDF.
// Fonctions pures (aucun import serveur) : lecture du tableau, repérage des colonnes, prix TTC par verre,
// comparaison avec la grille du magasin, fusion. La forme produite est exactement celle de la saisie manuelle
// (« parametres.grilles[<verrier>] », voir lib/inscription.ts).
//
// Règles tenues ici :
//  - seul un prix de vente confirmé alimente la grille : un prix d'achat, un barème de réseau ou une garantie de
//    mutuelle ne devient jamais un prix de vente ;
//  - un montant illisible, une unité ou une taxe manquante → ligne « À vérifier », jamais de valeur devinée ;
//  - seules les lignes validées entrent dans la grille ; les lignes existantes non concernées ne changent pas ;
//  - un second import identique n'ajoute rien.
import { SECTIONS_GRILLE, type Grille, type LigneGrille, type SectionGrille } from "./inscription";

/** Même limite que l'enregistrement de l'inscription (au-delà, les lignes seraient perdues en silence). */
export const LIGNES_MAX_PAR_PARTIE = 300;
const LONGUEUR_MAX = 200;

const norme = (s: string | null | undefined) =>
  String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9€]+/g, " ").trim();
const net = (s: string | null | undefined) => String(s ?? "").replace(/[\u00A0\u202F\u2009]/g, " ").replace(/\s+/g, " ").trim();

// ------------------------------------------------------------------ Lecture d'un CSV ou d'un tableau collé

export type Separateur = "\t" | ";" | ",";

/** Séparateur du tableau : tabulation (collage depuis Excel), sinon point-virgule (CSV français), sinon virgule. */
export function separateurDe(texte: string): Separateur {
  // Les cellules entre guillemets sont retirées d'abord : leurs séparateurs et leurs retours à la ligne ne comptent pas
  const lignes = texte.replace(/^\uFEFF/, "").replace(/"(?:[^"]|"")*"/g, "x").split(/\r?\n/).filter((l) => l.trim()).slice(0, 20);
  const avec = (sep: string) => lignes.filter((l) => l.includes(sep)).length;
  for (const sep of ["\t", ";"] as const) if (avec(sep) > 0 && avec(sep) * 2 >= lignes.length) return sep;
  return ",";
}

/** Lit un CSV ou un tableau collé : guillemets, guillemets doublés, retours à la ligne dans une cellule. Les lignes vides sont retirées. */
export function lireTableau(texte: string, separateur: Separateur = separateurDe(texte)): string[][] {
  const t = texte.replace(/^\uFEFF/, "");
  const lignes: string[][] = [];
  let ligne: string[] = [], cellule = "", entre = false, cite = false;
  const finCellule = () => { ligne.push(net(cellule)); cellule = ""; cite = false; };
  const finLigne = () => { finCellule(); if (ligne.some(Boolean)) lignes.push(ligne); ligne = []; };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (entre) {
      if (c === '"' && t[i + 1] === '"') { cellule += '"'; i++; }
      else if (c === '"') entre = false;
      else cellule += c;
    } else if (c === '"' && !cite && !cellule.trim()) { entre = true; cite = true; cellule = ""; }
    else if (c === separateur) finCellule();
    else if (c === "\n") finLigne();
    else if (c !== "\r") cellule += c;
  }
  if (cellule || ligne.length) finLigne();
  return lignes;
}

// ------------------------------------------------------------------ Montants

/**
 * Montant en centimes, ou null s'il est illisible ou ambigu : rien n'est deviné.
 * « 45 », « 45,5 », « 1 250,00 € », « 1.250,00 », « 1,250.00 », « 45 € TTC » sont lus ;
 * « 4S,00 », « 1.250 » (mille deux cent cinquante ou un virgule vingt-cinq ?) et un montant négatif ne le sont pas.
 */
export function lireMontant(brut: string | null | undefined): number | null {
  const s = net(brut).toLowerCase().replace(/€|\beuros?\b|\beur\b/g, " ").replace(/\s+/g, " ").trim();
  const m = /^([0-9][0-9 .,']*)(.*)$/.exec(s);
  if (!m) return null;
  // Après le nombre, seules une taxe et une unité sont admises (« ttc », « ht », « par verre », « la paire »)
  if (!/^(t\.?t\.?c\.?|h\.?t\.?|hors taxes?)?\s*((\/|par|le|la|les|l')?\s*(verre|paire|pi[eè]ce|unit[eé]|deux verres))?$/.test(m[2].trim())) return null;
  const n = m[1].trim().replace(/'/g, " ");
  if (!/[0-9]$/.test(n)) return null;
  const virgules = (n.match(/,/g) ?? []).length, points = (n.match(/\./g) ?? []).length;
  let entier = n, decimales = "";
  const couper = (sep: string) => { const i = n.lastIndexOf(sep); entier = n.slice(0, i); decimales = n.slice(i + 1); };
  if (virgules && points) {
    const dec = n.lastIndexOf(",") > n.lastIndexOf(".") ? "," : ".";
    if ((dec === "," ? virgules : points) !== 1) return null;
    couper(dec);
    if (!/^\d{1,2}$/.test(decimales)) return null;
  } else if (virgules + points === 1) {
    couper(virgules ? "," : ".");
    if (!/^\d{1,2}$/.test(decimales)) return null; // trois chiffres après un seul séparateur : milliers ou décimales, on ne tranche pas
  }
  const groupes = entier.replace(/[.,]/g, " ").trim();
  if (!/^\d{1,3}( \d{3})+$/.test(groupes) && !/^\d+$/.test(groupes)) return null;
  const centimes = Number(groupes.replace(/ /g, "")) * 100 + Number(decimales.padEnd(2, "0") || 0);
  return Number.isSafeInteger(centimes) && centimes < 100_000_000 ? centimes : null;
}

/** Écrit un montant comme la saisie manuelle l'attend : chiffres et virgule (« 45,00 »). */
export const ecrireMontant = (centimes: number) => `${Math.floor(centimes / 100)},${String(centimes % 100).padStart(2, "0")}`;

// ------------------------------------------------------------------ Ce que disent les titres et les cellules

export type NaturePrix = "vente" | "achat" | "reseau" | "mutuelle";
export type UnitePrix = "verre" | "paire";
export type TaxePrix = "TTC" | "HT";
export type Panier = "A" | "B";
export type TypePartie = "Unifocaux" | "Progressifs" | "Suppléments";

export const NATURES: { id: NaturePrix; libelle: string }[] = [
  { id: "vente", libelle: "Mes prix de vente" },
  { id: "achat", libelle: "Des prix d’achat (tarif du verrier)" },
  { id: "reseau", libelle: "Le barème d’un réseau de soins" },
  { id: "mutuelle", libelle: "Les garanties d’une mutuelle" },
];

/** Nature d'une colonne de montants d'après son titre ; null quand le titre ne le dit pas (« Prix », « Tarif TTC »). */
export function natureDepuisTitre(titre: string): NaturePrix | null {
  const t = norme(titre);
  // Les natures qui n'alimentent pas la grille sont testées d'abord : dans le doute, ce n'est pas un prix de vente
  if (/rembours|garantie|forfait|prise en charge|part mutuelle|part complementaire|\bamc\b|\bamo\b|\bsecu/.test(t)) return "mutuelle";
  if (/bareme|plafond|reseau|prix limite|\bplv\b|prix max|negocie|conventionne/.test(t)) return "reseau";
  if (/achat|\bpa\b|\bnet\b|cession|cout|fournisseur|verrier|remise/.test(t)) return "achat";
  if (/vente|\bpv\b|public|client|magasin|\bppc\b|conseille/.test(t)) return "vente";
  return null;
}

/** Unité et taxe écrites dans un titre ou une cellule (« Prix TTC par verre », « 90 € la paire »). */
export function unitesDepuisTexte(texte: string): { unite: UnitePrix | null; taxe: TaxePrix | null } {
  const t = norme(texte);
  const paire = /paire|les deux verres|equipement complet/.test(t), verre = /par verre|le verre| verre$|unitaire|\bunite\b|piece/.test(t);
  const ttc = /\bttc\b|t t c|toutes taxes/.test(t), ht = /\bht\b|\bh t\b|hors taxe/.test(t);
  return { unite: paire === verre ? null : paire ? "paire" : "verre", taxe: ttc === ht ? null : ttc ? "TTC" : "HT" };
}

/** Panier et type écrits dans un texte (« Panier A – Unifocaux », « Progressif 1.6 100 % Santé »). */
export function partieDepuisTexte(texte: string): { panier: Panier | null; type: TypePartie | null } {
  const t = norme(texte);
  const a = /\b(panier|classe|offre|equipement) a\b|100 sante|reste a charge zero|\brac 0\b/.test(t) || t === "a";
  const b = /\b(panier|classe|offre|equipement) b\b|tarifs? libres?|prix libres?/.test(t) || t === "b" || t === "libre";
  const prog = /progressi|\bprog\b|\bpal\b|multifoca/.test(t), uni = /unifoca|\buf\b|\bsv\b|simple foyer|simple vision|monofoca/.test(t);
  const sup = /supplement|\boptions?\b/.test(t);
  return {
    panier: a === b ? null : a ? "A" : "B",
    type: sup && !prog && !uni ? "Suppléments" : prog === uni ? null : prog ? "Progressifs" : "Unifocaux",
  };
}

export const partieDe = (panier: Panier | null, type: TypePartie | null): SectionGrille | null =>
  type === "Suppléments" ? "Suppléments" : panier && type ? (`Panier ${panier} · ${type}` as SectionGrille) : null;

// ------------------------------------------------------------------ Repérage des colonnes

export type Champ = "libelle" | "reference" | "indice" | "traitements" | "couleurs" | "prix" | "panier" | "type" | "supplement" | "verrier";
export const LIBELLE_CHAMP: Record<Champ, string> = {
  libelle: "Verre (libellé)", reference: "Référence", indice: "Indice", traitements: "Traitements inclus", couleurs: "Couleurs",
  prix: "Prix", panier: "Panier A ou B", type: "Unifocal ou progressif", supplement: "Supplément", verrier: "Verrier",
};
export type ColonnePrix = { index: number; titre: string; nature: NaturePrix | null; unite: UnitePrix | null; taxe: TaxePrix | null };
export type Reperage = {
  /** Titre de chaque colonne (« Colonne 1 »… quand le tableau n'a pas de ligne de titres). */
  entetes: string[];
  /** Rang de la ligne de titres dans le tableau, ou -1. */
  ligneTitres: number;
  colonnes: Partial<Record<Champ, number>>;
  /** Toutes les colonnes de montants, avec ce que leur titre dit. */
  prix: ColonnePrix[];
  /** Ce que l'opticien doit confirmer avant de continuer. */
  aConfirmer: Champ[];
};

const TITRE_PRIX = /prix|tarif|\bpv\b|\bpa\b|montant|\bttc\b|\bht\b|rembours|bareme|plafond|garantie|forfait|\bplv\b|euro|€/;
const TITRES: [Champ, RegExp][] = [
  ["supplement", /^(supplement|option)s?$/],
  ["reference", /\b(reference|ref|code|sku|ean)\b/],
  ["indice", /^(indice|ind|index)\b/],
  ["traitements", /traitement|antireflet|anti reflet|inclus/],
  ["couleurs", /couleur|teinte|coloris/],
  ["panier", /panier|classe|100 sante|offre/],
  ["type", /\b(type|geometrie|foyer|vision|famille|categorie)\b/],
  ["verrier", /verrier|fabricant|fournisseur/],
  ["libelle", /libelle|designation|verre|produit|\bnom\b|description|article|intitule|gamme|supplement|option/],
];
const OUI = /^(oui|o|x|1|vrai|yes|y)$/;
const NON = /^(non|n|0|faux|no|)$/;
const ressembleIndice = (c: string) => /^1[.,]\d{1,2}$/.test(c.trim());

/**
 * Repère les colonnes d'après leurs titres. Sans ligne de titres, propose d'après le contenu et demande
 * confirmation. `prixForces` : colonnes déjà connues comme des montants (tableau lu sur une photo ou un PDF).
 */
export function reperColonnes(tableau: string[][], o: { prixForces?: number[] } = {}): Reperage {
  const largeur = tableau.reduce((n, l) => Math.max(n, l.length), 0);
  const estTitres = (l: string[]) => l.filter(Boolean).length >= 2 && !l.some((c) => lireMontant(c) !== null)
    && l.some((c) => TITRE_PRIX.test(norme(c)) || TITRES.some(([, motif]) => motif.test(norme(c))));
  const ligneTitres = tableau.slice(0, 6).findIndex(estTitres);
  const donnees = tableau.filter((_, i) => i !== ligneTitres);
  const colonne = (i: number) => donnees.map((l) => l[i] ?? "").filter(Boolean);
  const colonnes: Partial<Record<Champ, number>> = {};
  const prix: ColonnePrix[] = [];
  const aConfirmer: Champ[] = [];

  if (ligneTitres < 0) {
    // Pas de titres : proposition d'après le contenu, toujours à confirmer
    const entetes = Array.from({ length: largeur }, (_, i) => `Colonne ${i + 1}`);
    const part = (i: number, f: (c: string) => boolean) => { const c = colonne(i); return c.length ? c.filter(f).length / c.length : 0; };
    const montants = entetes.map((_, i) => i).filter((i) => o.prixForces?.includes(i) || (part(i, (c) => lireMontant(c) !== null) >= 0.6 && part(i, ressembleIndice) < 0.6));
    for (const i of montants) prix.push({ index: i, titre: entetes[i], nature: null, unite: null, taxe: null });
    if (montants.length === 1) colonnes.prix = montants[0];
    const textes = entetes.map((_, i) => i).filter((i) => !montants.includes(i) && part(i, (c) => /[a-zà-ÿ]{3}/i.test(c)) >= 0.6);
    if (textes.length) colonnes.libelle = textes.reduce((a, b) => (colonne(b).join("").length > colonne(a).join("").length ? b : a));
    const indice = entetes.map((_, i) => i).find((i) => part(i, ressembleIndice) >= 0.6);
    if (indice !== undefined) colonnes.indice = indice;
    return { entetes, ligneTitres, colonnes, prix, aConfirmer: ["libelle", "prix"] };
  }

  const entetes = Array.from({ length: largeur }, (_, i) => tableau[ligneTitres][i] || `Colonne ${i + 1}`);
  entetes.forEach((titre, i) => {
    const t = norme(titre);
    if (o.prixForces?.includes(i) || TITRE_PRIX.test(t)) {
      prix.push({ index: i, titre, nature: natureDepuisTitre(titre), ...unitesDepuisTexte(titre) });
      return;
    }
    const champ = TITRES.find(([, motif]) => motif.test(t))?.[0];
    if (!champ) return;
    // « Supplément » : une case oui / non, ou bien le libellé d'une feuille de suppléments
    if (champ === "supplement" && !colonne(i).every((c) => OUI.test(norme(c)) || NON.test(norme(c)))) {
      if (colonnes.libelle === undefined) colonnes.libelle = i;
      return;
    }
    if (colonnes[champ] === undefined) colonnes[champ] = i;
  });

  const ventes = prix.filter((p) => p.nature === "vente"), neutres = prix.filter((p) => p.nature === null);
  if (ventes.length === 1) colonnes.prix = ventes[0].index;
  else if (!ventes.length && neutres.length === 1) colonnes.prix = neutres[0].index;
  else aConfirmer.push("prix"); // plusieurs colonnes possibles, ou aucune colonne de prix de vente : rien n'est choisi d'office
  if (colonnes.libelle === undefined) aConfirmer.unshift("libelle");
  return { entetes, ligneTitres, colonnes, prix, aConfirmer };
}

// ------------------------------------------------------------------ Réponses de l'opticien sur le contenu

export type Identification = {
  colonnes: Partial<Record<Champ, number>>;
  /** Type de grille. Sans réponse, aucun montant n'est repris. */
  nature: NaturePrix | null;
  /** L'opticien confirme « prix de vente » alors que le titre de la colonne dit autre chose. */
  natureConfirmee: boolean;
  unite: UnitePrix | null;
  taxe: TaxePrix | null;
  /** Taux de TVA saisi par l'opticien quand les prix sont hors taxes (« 20 », « 5,5 »). */
  tva: string;
  /** Réponse commune quand le fichier ne dit pas le panier ou le type ligne par ligne. */
  panier: Panier | null;
  type: TypePartie | null;
  /** Période de validité, AAAA-MM-JJ, facultative. */
  validiteDu: string;
  validiteAu: string;
};

/** Ce que dit le titre de la colonne de prix choisie. */
export const colonnePrix = (r: Reperage, index: number | undefined): ColonnePrix | null => r.prix.find((p) => p.index === index) ?? null;

/** Point de départ des réponses : seulement ce que les titres disent avec certitude, le reste sans réponse. */
export function identificationDepuis(r: Reperage): Identification {
  const col = colonnePrix(r, r.colonnes.prix);
  return {
    colonnes: { ...r.colonnes }, nature: col?.nature ?? null, natureConfirmee: false, unite: col?.unite ?? null, taxe: col?.taxe ?? null,
    tva: "", panier: null, type: null, validiteDu: "", validiteAu: "",
  };
}

/** L'opticien a répondu « prix de vente » alors que le titre de la colonne annonce autre chose : à confirmer expressément. */
export function contradiction(r: Reperage, id: Identification): NaturePrix | null {
  const titre = colonnePrix(r, id.colonnes.prix)?.nature ?? null;
  return id.nature === "vente" && titre && titre !== "vente" ? titre : null;
}

/** La grille est-elle déjà dépassée ? (dates AAAA-MM-JJ) */
export const validiteDepassee = (au: string, aujourdhui: string) => /^\d{4}-\d{2}-\d{2}$/.test(au) && au < aujourdhui.slice(0, 10);

// ------------------------------------------------------------------ Lignes de l'import

export type Motif =
  | "prix_illisible" | "pas_prix_de_vente" | "unite_manquante" | "taxe_manquante" | "unite_contredite" | "arrondi"
  | "autre_verrier" | "lecture_auto" | "colonnes_decalees";
const MOTIFS_PRIX: ReadonlySet<Motif> = new Set(["prix_illisible", "pas_prix_de_vente", "unite_manquante", "taxe_manquante", "unite_contredite", "arrondi"]);
export const LIBELLE_MOTIF: Record<Motif, string> = {
  prix_illisible: "Montant illisible",
  pas_prix_de_vente: "Ce montant n’est pas un prix de vente confirmé : saisissez le vôtre",
  unite_manquante: "Par verre ou par paire ? À préciser",
  taxe_manquante: "HT ou TTC ? À préciser",
  unite_contredite: "L’unité écrite dans la cellule ne correspond pas à votre réponse",
  arrondi: "Prix calculé et arrondi : à vérifier",
  autre_verrier: "Ligne d’un autre verrier",
  lecture_auto: "Lu automatiquement : à relire",
  colonnes_decalees: "Colonnes décalées sur cette ligne",
};

export type LigneImport = {
  id: string;
  /** Page, feuille ou ligne d'origine (« Ligne 12 », « Page 2 »). */
  origine: string;
  /** Partie de la grille ; null tant qu'elle n'est pas connue. */
  section: SectionGrille | null;
  libelle: string; reference: string; indice: string; traitements: string; couleurs: string;
  /** Prix TTC par verre, tel qu'il entrera dans la grille (« 45,00 ») ; vide tant qu'il n'est pas sûr. */
  prix: string;
  /** Ce qui était écrit dans le fichier pour le montant. */
  extrait: string;
  /** Raisons de relire la ligne ; elles se lèvent par une correction ou par « C’est vérifié ». */
  motifs: Motif[];
  /** Case « Garder » : décochée, la ligne est laissée de côté. */
  garder: boolean;
};

/**
 * Prix TTC par verre à partir d'un montant du fichier. Sans prix de vente confirmé, sans unité ou sans taxe,
 * le prix reste vide avec la raison : rien n'est supposé.
 */
export function prixDeVente(brut: string, id: Identification, titreContredit: boolean): { prix: string; motifs: Motif[] } {
  const rien = (m: Motif) => ({ prix: "", motifs: [m] });
  if (!net(brut)) return { prix: "", motifs: [] };
  if (id.nature !== "vente" || (titreContredit && !id.natureConfirmee)) return rien("pas_prix_de_vente");
  const centimes = lireMontant(brut);
  if (centimes === null) return rien("prix_illisible");
  const cellule = unitesDepuisTexte(brut);
  if ((cellule.unite && id.unite && cellule.unite !== id.unite) || (cellule.taxe && id.taxe && cellule.taxe !== id.taxe)) return rien("unite_contredite");
  const unite = cellule.unite ?? id.unite, taxe = cellule.taxe ?? id.taxe;
  if (!unite) return rien("unite_manquante");
  if (!taxe) return rien("taxe_manquante");
  let valeur = centimes;
  if (taxe === "HT") {
    const taux = lireMontant(id.tva); // en centièmes de point : « 20 » → 2000
    if (taux === null || taux > 10_000) return rien("taxe_manquante");
    valeur = (valeur * (10_000 + taux)) / 10_000;
  }
  if (unite === "paire") valeur /= 2;
  const arrondi = Math.round(valeur);
  return { prix: ecrireMontant(arrondi), motifs: Math.abs(valeur - arrondi) > 1e-6 ? ["arrondi"] : [] };
}

/** Nombre de cellules jusqu'à la dernière remplie. */
const utile = (l: string[]) => l.reduce((n, c, i) => (c ? i + 1 : n), 0);

type Brute = { rang: number; cellules: string[]; panier: Panier | null; type: TypePartie | null };

/** Parcourt les lignes de données : les lignes de titre de partie (« Panier A – Unifocaux ») servent de contexte aux suivantes. */
function parcourir(tableau: string[][], r: Reperage, colonnes: Partial<Record<Champ, number>>): Brute[] {
  const sortie: Brute[] = [];
  let contexte: { panier: Panier | null; type: TypePartie | null } = { panier: null, type: null };
  const val = (l: string[], c: Champ) => (colonnes[c] === undefined ? "" : l[colonnes[c]!] ?? "");
  tableau.forEach((cellules, rang) => {
    if (rang === r.ligneTitres) return;
    const remplies = cellules.filter(Boolean);
    if (remplies.length <= 1) {
      const p = partieDepuisTexte(remplies[0] ?? "");
      if (p.panier || p.type) contexte = { panier: p.panier ?? contexte.panier, type: p.type ?? (p.panier ? null : contexte.type) };
      return;
    }
    if (rang < r.ligneTitres) return;
    const libelle = partieDepuisTexte(val(cellules, "libelle"));
    const duType = partieDepuisTexte(val(cellules, "type"));
    const supplement = OUI.test(norme(val(cellules, "supplement")));
    sortie.push({
      rang, cellules,
      panier: partieDepuisTexte(val(cellules, "panier")).panier ?? duType.panier ?? contexte.panier ?? libelle.panier,
      type: supplement ? "Suppléments" : duType.type ?? contexte.type ?? (libelle.type === "Suppléments" ? null : libelle.type),
    });
  });
  return sortie;
}

/** Le fichier laisse-t-il des lignes sans panier ou sans type ? (pour ne poser la question que si elle est utile) */
export function partiesManquantes(tableau: string[][], r: Reperage, colonnes: Partial<Record<Champ, number>>): { panier: boolean; type: boolean } {
  const lignes = parcourir(tableau, r, colonnes);
  return { panier: lignes.some((l) => !l.panier && l.type !== "Suppléments"), type: lignes.some((l) => !l.type) };
}

/**
 * Transforme le tableau en lignes d'import, d'après les colonnes et les réponses confirmées.
 * `origines` : origine de chaque ligne du tableau (page d'un PDF, feuille) ; par défaut « Ligne n ».
 * `lectureAuto` : tableau lu automatiquement sur une photo ou un PDF, chaque ligne est à relire.
 */
export function extraireLignes(
  tableau: string[][], r: Reperage, id: Identification,
  o: { verrier?: string; origines?: string[]; lectureAuto?: boolean; prefixe?: string } = {},
): LigneImport[] {
  const contredit = contradiction(r, id) !== null;
  const cellule = (l: string[], c: Champ) => (id.colonnes[c] === undefined ? "" : (l[id.colonnes[c]!] ?? "")).slice(0, LONGUEUR_MAX);
  const lignes: LigneImport[] = [];
  for (const b of parcourir(tableau, r, id.colonnes)) {
    const libelle = cellule(b.cellules, "libelle"), extrait = cellule(b.cellules, "prix");
    if (!libelle && !extrait) continue;
    const { prix, motifs } = prixDeVente(extrait, id, contredit);
    const autre = cellule(b.cellules, "verrier");
    if (o.verrier && autre && !norme(autre).includes(norme(o.verrier)) && !norme(o.verrier).includes(norme(autre))) motifs.push("autre_verrier");
    if (r.ligneTitres >= 0 && utile(b.cellules) > utile(tableau[r.ligneTitres])) motifs.push("colonnes_decalees");
    if (o.lectureAuto) motifs.push("lecture_auto");
    const type = b.type ?? id.type;
    lignes.push({
      id: `${o.prefixe ?? "l"}${b.rang + 1}`, origine: o.origines?.[b.rang] || `Ligne ${b.rang + 1}`,
      section: partieDe(b.panier ?? id.panier, type),
      libelle, reference: cellule(b.cellules, "reference"), indice: cellule(b.cellules, "indice"),
      traitements: cellule(b.cellules, "traitements"), couleurs: cellule(b.cellules, "couleurs"),
      prix, extrait, motifs, garder: true,
    });
  }
  return lignes;
}

/** Ce qui manque à une ligne pour entrer dans la grille, quelles que soient les raisons déjà notées. */
function manques(l: LigneImport): string[] {
  const m: string[] = [];
  if (!l.libelle.trim()) m.push("Libellé manquant");
  const centimes = lireMontant(l.prix);
  if (!l.prix.trim()) { if (!l.motifs.some((x) => MOTIFS_PRIX.has(x))) m.push("Prix manquant"); }
  else if (centimes === null || centimes <= 0) m.push("Prix illisible");
  if (!l.section) m.push("Partie de la grille à choisir");
  return m;
}

/** Toutes les raisons de relire une ligne, en clair. Vide : la ligne est lisible et complète. */
export const raisonsDe = (l: LigneImport): string[] => [...manques(l), ...l.motifs.map((m) => LIBELLE_MOTIF[m])];

export type ChampLigne = "libelle" | "reference" | "indice" | "traitements" | "couleurs" | "prix" | "section";

/** Correction d'un champ par l'opticien. Un prix qu'il saisit est un prix TTC par verre : les doutes sur le montant sont levés. */
export function corriger(l: LigneImport, champ: ChampLigne, valeur: string): LigneImport {
  if (champ === "section") return { ...l, section: (SECTIONS_GRILLE as readonly string[]).includes(valeur) ? (valeur as SectionGrille) : null };
  if (champ === "prix") return { ...l, prix: valeur.replace(/[^0-9.,]/g, "").slice(0, 20), motifs: l.motifs.filter((m) => !MOTIFS_PRIX.has(m)) };
  return { ...l, [champ]: valeur.slice(0, LONGUEUR_MAX) };
}

/** « C’est vérifié » : lève les doutes d'une ligne complète. Une ligne incomplète reste à vérifier. */
export const confirmer = (l: LigneImport): LigneImport => (manques({ ...l, motifs: [] }).length ? l : { ...l, motifs: [] });

// ------------------------------------------------------------------ Comparaison avec la grille du magasin

export type Statut = "nouvelle" | "modifiee" | "presente" | "a_verifier";
export const ONGLETS_RELECTURE: { id: Statut; libelle: string }[] = [
  { id: "nouvelle", libelle: "Nouvelles lignes" },
  { id: "modifiee", libelle: "Prix modifiés" },
  { id: "presente", libelle: "Déjà présentes" },
  { id: "a_verifier", libelle: "À vérifier" },
];
export type LigneClassee = {
  ligne: LigneImport;
  statut: Statut;
  raisons: string[];
  /** Prix actuel de la grille quand il diffère. */
  ancienPrix?: string;
  /** Rang de la ligne correspondante dans la partie de la grille. */
  rangExistant?: number;
  /** Même verre à deux prix dans l'import : l'opticien en garde un seul. */
  conflit?: boolean;
};

type Cles = { ref: string; lib: string; ind: string; trt: string };
const normIndice = (s: string | undefined) => { const n = net(s).replace(",", "."); return /^\d+(\.\d+)?$/.test(n) ? String(Number(n)) : norme(n); };
const clesDe = (l: { libelle?: string; reference?: string; indice?: string; traitements?: string }): Cles =>
  ({ ref: norme(l.reference).replace(/ /g, ""), lib: norme(l.libelle), ind: normIndice(l.indice), trt: norme(l.traitements) });
/** Même verre : même référence quand les deux en ont une ; sinon même libellé, sans indice ni traitements contraires. */
const memeVerre = (a: Cles, b: Cles) =>
  a.ref && b.ref ? a.ref === b.ref : !!a.lib && a.lib === b.lib && !(a.ind && b.ind && a.ind !== b.ind) && !(a.trt && b.trt && a.trt !== b.trt);
const cleUnique = (c: Cles) => (c.ref ? `r:${c.ref}` : `l:${c.lib}|${c.ind}|${c.trt}`);

/** Range chaque ligne de l'import : « Nouvelles lignes », « Prix modifiés », « Déjà présentes », « À vérifier ». */
export function classer(lignes: LigneImport[], grille: Grille | null | undefined): LigneClassee[] {
  const existantes = new Map<string, { cles: Cles; prix: number | null; brut: string; rang: number }[]>();
  for (const s of SECTIONS_GRILLE) {
    existantes.set(s, (grille?.[s] ?? []).map((l, rang) => ({ cles: clesDe(l), prix: lireMontant(l.prix_ttc_par_verre), brut: l.prix_ttc_par_verre ?? "", rang }))
      .filter((e) => e.cles.lib || e.cles.ref));
  }
  // Lignes gardées et lisibles portant sur le même verre : une seule entre, deux prix différents → choix
  const groupes = new Map<string, { prix: Set<number>; premiere: string }>();
  const cleDe = (l: LigneImport) => `${l.section}|${cleUnique(clesDe(l))}`;
  for (const l of lignes) {
    if (!l.garder || raisonsDe(l).length) continue;
    const g = groupes.get(cleDe(l)) ?? { prix: new Set<number>(), premiere: l.id };
    g.prix.add(lireMontant(l.prix)!);
    groupes.set(cleDe(l), g);
  }
  const classees = lignes.map((ligne): LigneClassee => {
    const raisons = raisonsDe(ligne);
    if (raisons.length) return { ligne, statut: "a_verifier", raisons };
    const groupe = ligne.garder ? groupes.get(cleDe(ligne)) : undefined;
    if (groupe && groupe.prix.size > 1) return { ligne, statut: "a_verifier", raisons: ["Même verre à deux prix dans ce fichier : gardez-en un seul"], conflit: true };
    if (groupe && groupe.premiere !== ligne.id) return { ligne, statut: "presente", raisons: ["En double dans ce fichier"] };
    const cles = clesDe(ligne), prix = lireMontant(ligne.prix)!;
    const trouvee = existantes.get(ligne.section!)!.find((e) => memeVerre(cles, e.cles));
    if (!trouvee) return { ligne, statut: "nouvelle", raisons: [] };
    if (trouvee.prix === prix) return { ligne, statut: "presente", raisons: [], rangExistant: trouvee.rang };
    return { ligne, statut: "modifiee", raisons: [], ancienPrix: trouvee.brut, rangExistant: trouvee.rang };
  });
  // Plusieurs verres gardés de l'import pour une seule ligne de la grille (ex. ligne saisie sans indice) :
  // aucun n'écrase l'autre en silence, l'opticien choisit
  const visees = new Map<string, number>();
  const viseeDe = (c: LigneClassee) => (c.ligne.garder && c.rangExistant !== undefined ? `${c.ligne.section}|${c.rangExistant}` : "");
  for (const c of classees) if (viseeDe(c)) visees.set(viseeDe(c), (visees.get(viseeDe(c)) ?? 0) + 1);
  return classees.map((c) => (viseeDe(c) && visees.get(viseeDe(c))! > 1
    ? { ligne: c.ligne, statut: "a_verifier", ancienPrix: c.ancienPrix,
        raisons: ["Plusieurs verres de ce fichier correspondent à une seule ligne de votre grille : laissez de côté ceux que vous ne voulez pas, ou précisez leur libellé"] }
    : c));
}

// ------------------------------------------------------------------ Fusion dans la grille

/** « ajouter » : seules les nouvelles lignes entrent. « mettre_a_jour » : les prix modifiés validés remplacent aussi les anciens. */
export type ModeFusion = "ajouter" | "mettre_a_jour";
export type BilanFusion = {
  ajoutees: number; modifiees: number; dejaPresentes: number;
  /** Lignes gardées mais pas encore sûres : elles restent hors de la grille. */
  enAttente: number;
  /** Prix différents laissés tels quels (mode « ajouter »). */
  prixNonModifies: number;
  /** Lignes que l'opticien n'a pas gardées. */
  ecartees: number;
  /** Lignes refusées parce que la partie de la grille est pleine. */
  refuseesPleine: number;
};

/**
 * Ajoute à la grille les lignes validées de l'import. Les lignes existantes non concernées sont rendues telles
 * quelles ; un prix modifié ne change que le prix de la ligne existante. `restantes` : les lignes gardées qui
 * ne sont pas entrées (à vérifier, prix non modifié, partie pleine), à conserver en brouillon.
 */
export function fusionnerGrille(grille: Grille | null | undefined, lignes: LigneImport[], mode: ModeFusion): { grille: Grille; bilan: BilanFusion; restantes: LigneImport[] } {
  const suite: Grille = { ...(grille ?? {}) };
  const bilan: BilanFusion = { ajoutees: 0, modifiees: 0, dejaPresentes: 0, enAttente: 0, prixNonModifies: 0, ecartees: 0, refuseesPleine: 0 };
  const restantes: LigneImport[] = [];
  const copiees = new Set<SectionGrille>();
  const partie = (s: SectionGrille): LigneGrille[] => {
    if (!copiees.has(s)) { suite[s] = [...(suite[s] ?? [])]; copiees.add(s); }
    return suite[s]!;
  };
  for (const c of classer(lignes, grille)) {
    const l = c.ligne;
    if (!l.garder) { bilan.ecartees++; continue; }
    if (c.statut === "presente") { bilan.dejaPresentes++; continue; }
    if (c.statut === "a_verifier") { bilan.enAttente++; restantes.push(l); continue; }
    const prix = ecrireMontant(lireMontant(l.prix)!);
    if (c.statut === "modifiee") {
      if (mode !== "mettre_a_jour") { bilan.prixNonModifies++; restantes.push(l); continue; }
      const cible = partie(l.section!);
      cible[c.rangExistant!] = { ...cible[c.rangExistant!], prix_ttc_par_verre: prix };
      bilan.modifiees++;
      continue;
    }
    const remplies = (suite[l.section!] ?? []).filter((x) => x.libelle?.trim() || x.prix_ttc_par_verre?.trim()).length;
    if (remplies >= LIGNES_MAX_PAR_PARTIE) { bilan.refuseesPleine++; restantes.push(l); continue; }
    const nouvelle: LigneGrille = { libelle: l.libelle.trim(), prix_ttc_par_verre: prix };
    for (const k of ["reference", "indice", "traitements", "couleurs"] as const) if (l[k].trim()) nouvelle[k] = l[k].trim();
    partie(l.section!).push(nouvelle);
    bilan.ajoutees++;
  }
  return { grille: suite, bilan, restantes };
}

/** Nombre de lignes par onglet de relecture. */
export function compter(classees: LigneClassee[]): Record<Statut, number> {
  const n: Record<Statut, number> = { nouvelle: 0, modifiee: 0, presente: 0, a_verifier: 0 };
  for (const c of classees) n[c.statut]++;
  return n;
}

// ------------------------------------------------------------------ Brouillon d'import

export type BrouillonImport = { version: 1; verrier: string; date: string; lignes: LigneImport[]; validiteDu: string; validiteAu: string };

/** Relit un brouillon gardé hors de la grille (navigateur ou écran appelant) : tout ce qui n'a pas la bonne forme est écarté. */
export function brouillonPropre(brut: unknown, verrier: string): BrouillonImport | null {
  const b = brut as Partial<BrouillonImport> | null;
  if (!b || typeof b !== "object" || b.version !== 1 || b.verrier !== verrier || !Array.isArray(b.lignes)) return null;
  const ch = (v: unknown, max = LONGUEUR_MAX) => (typeof v === "string" ? v.slice(0, max) : "");
  const motifs = new Set(Object.keys(LIBELLE_MOTIF));
  const lignes = b.lignes.filter((l) => l && typeof l === "object").map((l, i): LigneImport => ({
    id: ch(l.id, 40) || `b${i + 1}`, origine: ch(l.origine, 80),
    section: (SECTIONS_GRILLE as readonly string[]).includes(l.section as string) ? l.section : null,
    libelle: ch(l.libelle), reference: ch(l.reference), indice: ch(l.indice), traitements: ch(l.traitements), couleurs: ch(l.couleurs),
    prix: ch(l.prix, 20).replace(/[^0-9.,]/g, ""), extrait: ch(l.extrait),
    motifs: Array.isArray(l.motifs) ? l.motifs.filter((m): m is Motif => motifs.has(m as string)) : [], garder: l.garder !== false,
  }));
  return lignes.length ? { version: 1, verrier, date: ch(b.date, 30), lignes, validiteDu: ch(b.validiteDu, 10), validiteAu: ch(b.validiteAu, 10) } : null;
}

// ------------------------------------------------------------------ Tableau lu sur une photo ou un PDF

/** Une ligne telle que la lecture automatique la rend : le texte comme il est écrit, sans rien interpréter. */
export type LigneLue = {
  libelle: string; reference: string; indice: string; traitements: string; couleurs: string; panier: string; type: string;
  /** Chaque montant de la ligne avec le titre de sa colonne, tel qu'écrit sur le document. */
  montants: { titre: string; valeur: string }[];
};
export type PageLue = { page: number; illisible: boolean; lignes: LigneLue[] };

/** Poids au plus d'une photo ou d'un PDF envoyé à la lecture : Vercel refuse les envois de plus de ~4,5 Mo. */
export const TAILLE_MAX_DOCUMENT = 4 * 1024 * 1024;
export const MESSAGE_TROP_LOURD = "Ce fichier dépasse 4 Mo : envoyez une photo moins lourde, ou seulement les pages utiles du PDF.";

const TITRES_LECTURE = ["Libellé", "Référence", "Indice", "Traitements inclus", "Couleurs", "Panier", "Type"] as const;

/**
 * Remet une lecture automatique sous la forme d'un tableau à titres : la suite (colonnes, type de prix, unité,
 * relecture) est alors exactement celle d'un fichier. `prixForces` : les colonnes de montants.
 */
export function tableauDepuisLecture(
  pages: PageLue[], libelles: Record<number, string> = {},
): { tableau: string[][]; origines: string[]; prixForces: number[] } {
  const titres: string[] = [];
  for (const p of pages) for (const l of p.lignes) for (const m of l.montants) {
    const t = net(m.titre) || "Montant";
    if (!titres.some((x) => norme(x) === norme(t))) titres.push(t);
  }
  const tableau: string[][] = [[...TITRES_LECTURE, ...titres]], origines = [""];
  for (const p of [...pages].sort((a, b) => a.page - b.page)) for (const l of p.lignes) {
    const montants = titres.map((t) => net(l.montants.find((m) => norme(net(m.titre) || "Montant") === norme(t))?.valeur));
    tableau.push([net(l.libelle), net(l.reference), net(l.indice), net(l.traitements), net(l.couleurs), net(l.panier), net(l.type), ...montants]);
    origines.push(libelles[p.page] || `Page ${p.page}`);
  }
  return { tableau, origines, prixForces: titres.map((_, i) => TITRES_LECTURE.length + i) };
}

/** Lignes et montants au plus par page lue (au-delà, la page est à relire en plusieurs fois). */
const LIGNES_MAX_PAR_PAGE = 200, MONTANTS_MAX = 12;

/**
 * Nettoie ce que la lecture automatique rend pour les pages `premiere` à `derniere` : texte uniquement, longueurs
 * bornées, pages hors de cette plage écartées. Une page attendue mais absente est rendue « illisible » sans ligne :
 * l'opticien peut la reprendre en photo.
 */
export function pagesPropres(brut: unknown, premiere: number, derniere: number): PageLue[] {
  const ch = (v: unknown) => (typeof v === "string" || typeof v === "number" ? net(String(v)).slice(0, LONGUEUR_MAX) : "");
  const lues = new Map<number, PageLue>();
  const liste = Array.isArray((brut as { pages?: unknown } | null)?.pages) ? (brut as { pages: unknown[] }).pages : [];
  for (const p of liste) {
    const o = (p ?? {}) as Record<string, unknown>;
    const page = typeof o.page === "number" && Number.isInteger(o.page) ? o.page : NaN;
    if (!(page >= premiere && page <= derniere) || lues.has(page)) continue;
    const lignes = (Array.isArray(o.lignes) ? o.lignes : []).slice(0, LIGNES_MAX_PAR_PAGE).map((x): LigneLue => {
      const l = (x ?? {}) as Record<string, unknown>;
      const montants = (Array.isArray(l.montants) ? l.montants : []).slice(0, MONTANTS_MAX)
        .map((m) => ({ titre: ch((m as Record<string, unknown> | null)?.titre), valeur: ch((m as Record<string, unknown> | null)?.valeur) }))
        .filter((m) => m.valeur);
      return {
        libelle: ch(l.libelle), reference: ch(l.reference), indice: ch(l.indice), traitements: ch(l.traitements),
        couleurs: ch(l.couleurs), panier: ch(l.panier), type: ch(l.type), montants,
      };
    }).filter((l) => l.libelle || l.reference || l.montants.length);
    lues.set(page, { page, illisible: o.illisible === true || !lignes.length, lignes });
  }
  const pages: PageLue[] = [];
  for (let n = premiere; n <= derniere; n++) pages.push(lues.get(n) ?? { page: n, illisible: true, lignes: [] });
  return pages;
}

/** Remplace les pages relues (reprise d'une page illisible) et garde les autres, dans l'ordre des pages. */
export function remplacerPages(avant: PageLue[], relues: PageLue[]): PageLue[] {
  const suite = new Map(avant.map((p) => [p.page, p]));
  for (const p of relues) suite.set(p.page, p);
  return [...suite.values()].sort((a, b) => a.page - b.page);
}

// ------------------------------------------------------------------ Choix entre deux prix d'un même verre

/** « Garder ce prix » : les autres lignes du même verre, dans la même partie, sont laissées de côté. */
export function garderSeule(lignes: LigneImport[], id: string): LigneImport[] {
  const choisie = lignes.find((l) => l.id === id);
  if (!choisie) return lignes;
  const cle = `${choisie.section}|${cleUnique(clesDe(choisie))}`;
  return lignes.map((l) => (l.id === id ? { ...l, garder: true } : `${l.section}|${cleUnique(clesDe(l))}` === cle ? { ...l, garder: false } : l));
}

// ------------------------------------------------------------------ Brouillon gardé dans le navigateur

/** Lignes au plus dans un brouillon d'import. */
export const LIGNES_MAX_BROUILLON = 1500;

/**
 * Le brouillon d'import reste dans le navigateur de l'opticien, jamais dans les réglages du magasin : le robot en
 * service lit ces réglages en entier, et les lignes en attente doivent rester hors de tout calcul. `compte` : clé tirée
 * du compte connecté (action « cleBrouillonGrille »), pour que deux comptes du même ordinateur restent séparés.
 */
export type Stockage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const cleStockage = (compte: string, verrier: string) => `miya-grille-brouillon:${compte}:${verrier}`;

/** Brouillon gardé pour ce compte et ce verrier, nettoyé ; null s'il n'y en a pas ou s'il est illisible. */
export function lireBrouillonLocal(stockage: Stockage, compte: string, verrier: string): BrouillonImport | null {
  if (!compte) return null;
  try {
    const brut = stockage.getItem(cleStockage(compte, verrier));
    return brut ? brouillonPropre(JSON.parse(brut), verrier) : null;
  } catch { return null; }
}

/** Garde (ou retire, avec null) le brouillon de ce compte et de ce verrier. Les autres verriers ne changent pas. */
export function garderBrouillonLocal(stockage: Stockage, compte: string, verrier: string, brouillon: BrouillonImport | null): { ok: boolean; erreur?: string } {
  if (!compte) return { ok: false, erreur: "Le brouillon n’a pas pu être gardé : rechargez la page." };
  // Jamais de brouillon coupé en silence : l'ancien reste tel quel
  if (brouillon && brouillon.lignes.length > LIGNES_MAX_BROUILLON)
    return { ok: false, erreur: `Le brouillon est trop long pour être gardé (${LIGNES_MAX_BROUILLON} lignes au plus) : ajoutez d’abord les lignes validées à la grille.` };
  try {
    const propre = brouillon ? brouillonPropre(brouillon, verrier) : null;
    if (propre) stockage.setItem(cleStockage(compte, verrier), JSON.stringify(propre));
    else stockage.removeItem(cleStockage(compte, verrier));
    return { ok: true };
  } catch {
    return { ok: false, erreur: "Le brouillon n’a pas pu être gardé sur cet appareil (mémoire du navigateur pleine ou désactivée). La grille n’a pas changé." };
  }
}
