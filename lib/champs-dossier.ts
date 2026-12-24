// Les champs de la fiche du dossier, réglables par la créatrice sans code (table `champs_dossier`, page « Fiche du
// dossier » de l'espace créateur). Les valeurs restent dans `dossiers.champs`, sous la clé du champ : les 12 champs
// d'origine (lib/dossiers.ts, CHAMPS) gardent leur clé, les données déjà enregistrées restent lisibles à l'identique.
// Fonctions pures : aucune lecture en base ici (voir lib/champs-dossier-serveur.ts).
import { CHAMPS } from "./dossiers";

export const TYPES_CHAMP_DOSSIER = {
  texte: "Texte", nombre: "Nombre", montant: "Montant (€)", date: "Date", choix: "Liste de choix", oui_non: "Oui / Non",
} as const;
export type TypeChampDossier = keyof typeof TYPES_CHAMP_DOSSIER;

/** Les rubriques de la fiche. « Commande » se range dans l'onglet Équipement, « Autre » dans la vue d'ensemble. */
export const SECTIONS_CHAMP = {
  equipement: "Équipement", prise_en_charge: "Prise en charge", commande: "Commande", facturation: "Facturation", autre: "Autre",
} as const;
export type SectionChamp = keyof typeof SECTIONS_CHAMP;

export const TYPES_DOSSIER_CHAMP = { tous: "Tous les dossiers", lunettes: "Lunettes", lentilles: "Lentilles" } as const;
export type TypeDossierChamp = keyof typeof TYPES_DOSSIER_CHAMP;

export type ChampDossier = {
  /** Identifiant de la ligne en base (absent pour la liste d'origine). */
  id?: string;
  cle: string; nom: string; type: TypeChampDossier; options: string[]; section: SectionChamp;
  /** Types de dossier concernés : « tous », ou « lunettes » et / ou « lentilles ». */
  types: TypeDossierChamp[];
  ordre: number;
  /** Ce que Miya doit y noter, et où le lire. */
  consigne: string;
  actif: boolean;
};

export const CLE_CHAMP = /^[a-z0-9_]{1,60}$/;

/**
 * Clés déjà prises dans `dossiers.champs` par autre chose qu'un champ de la fiche (choix de la vente, parcours,
 * réponses des formulaires, marques des corrections…) : un champ ne peut jamais les porter, sinon il les écraserait.
 */
export const CLES_RESERVEES = [
  "vente", "vente_suivi", "parcours_points", "reponses_taches", "questions_ajoutees", "questions_ajoutees_taches",
  "resultat", "type_optique", "od", "og", "type", "compte", "choix", "bouton", "nom", "saisies_opticien", "historique_champs",
  "etape_suivie", "a_facturer_auto", "facturation_auto",
];
export const cleReservee = (cle: string) => CLES_RESERVEES.includes(cle) || cle.startsWith("questions_") || cle.startsWith("reponses_");

/** Une clé de champ à partir de son nom (sans accent, minuscules, tirets bas), jamais une clé réservée. */
export function cleDepuisNomChamp(nom: string, prises: readonly string[] = []): string {
  const brute = nom.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 50) || "champ";
  // Une clé réservée prend le préfixe « champ_ » (qui n'est jamais réservé)
  const base = cleReservee(brute) ? `champ_${brute}`.slice(0, 50) : brute;
  const pris = new Set(prises);
  let cle = base;
  for (let i = 2; pris.has(cle); i++) cle = `${base}_${i}`;
  return cle;
}

const TYPE_DEPUIS_ANCIEN: Record<string, TypeChampDossier> = { text: "texte", number: "montant", choix: "choix" };
/** Rubrique et dossiers concernés des 12 champs d'origine (ils s'affichaient tous ensemble jusqu'ici). */
const ORIGINE: Record<string, { section: SectionChamp; types: TypeDossierChamp[]; consigne: string }> = {
  mutuelle: { section: "prise_en_charge", types: ["tous"], consigne: "Le nom de la mutuelle du client, lu sur sa carte de tiers payant ou dans le logiciel." },
  numero_pec: { section: "prise_en_charge", types: ["tous"], consigne: "Le numéro de la prise en charge (accord ou demande) donné par la plateforme. Jamais un numéro de facture, de vente ou de commande." },
  offre: { section: "equipement", types: ["lunettes"], consigne: "Offre A (100 % Santé) ou B (tarif libre), d'après le devis." },
  montant_total: { section: "facturation", types: ["tous"], consigne: "Le total TTC de la vente, lu dans le logiciel." },
  part_secu: { section: "facturation", types: ["tous"], consigne: "La part de la Sécurité sociale, lue dans le logiciel ou sur l'accord." },
  part_mutuelle: { section: "facturation", types: ["tous"], consigne: "La part de la mutuelle, lue sur l'accord ou dans le logiciel." },
  reste_a_charge: { section: "facturation", types: ["tous"], consigne: "Ce que le client paie lui-même, lu dans le logiciel." },
  monture: { section: "equipement", types: ["lunettes"], consigne: "La monture vendue (marque, modèle), lue dans le logiciel." },
  prix_monture: { section: "equipement", types: ["lunettes"], consigne: "Le prix de vente de la monture, lu dans le logiciel." },
  verres: { section: "equipement", types: ["lunettes"], consigne: "Les verres vendus, lus dans le logiciel." },
  transition: { section: "equipement", types: ["lunettes"], consigne: "Oui si les verres sont photochromiques (Transitions)." },
  couleur: { section: "equipement", types: ["lunettes"], consigne: "La teinte des verres photochromiques." },
};

/**
 * Les 12 champs d'origine dans le format réglable : mêmes clés, mêmes noms, mêmes choix. « Transition » garde sa liste
 * « Oui / Non » (les valeurs enregistrées sont « Oui » et « Non »). C'est la liste utilisée tant que la table
 * `champs_dossier` n'existe pas.
 */
export const CHAMPS_ORIGINE: ChampDossier[] = CHAMPS.map((c, i) => ({
  cle: c.id, nom: c.label.replace(/\s*\(€\)$/, ""), type: TYPE_DEPUIS_ANCIEN[c.type] ?? "texte", options: c.options ?? [],
  section: ORIGINE[c.id]?.section ?? "autre", types: ORIGINE[c.id]?.types ?? ["tous"], ordre: (i + 1) * 10,
  consigne: ORIGINE[c.id]?.consigne ?? "", actif: true,
}));

/**
 * La liste utilisée tant que la table `champs_dossier` n'existe pas : les 12 champs d'origine, avec « Verres » pour tous
 * les dossiers, comme avant (un dossier lentilles y notait son produit ; « Lentilles (produit) » n'existe qu'avec la table).
 */
export const CHAMPS_SANS_TABLE: ChampDossier[] = CHAMPS_ORIGINE.map((c) => (c.cle === "verres" ? { ...c, types: ["tous"] } : c));

const nouveau = (cle: string, nom: string, type: TypeChampDossier, section: SectionChamp, types: TypeDossierChamp[], ordre: number, consigne: string, options: string[] = []): ChampDossier =>
  ({ cle, nom, type, options, section, types, ordre, consigne, actif: true });

/** Les champs ajoutés à la liste d'origine (préremplis dans la table par la migration, mêmes clés). */
export const CHAMPS_AJOUTES: ChampDossier[] = [
  nouveau("numero_vente", "N° de vente du logiciel", "texte", "facturation", ["tous"], 130, "Le numéro de la vente dans le logiciel de l'opticien. Jamais le numéro de facture ni celui de la prise en charge."),
  nouveau("numero_facture", "N° de facture", "texte", "facturation", ["tous"], 140, "Le numéro de la facture, lu dans le logiciel une fois la facture faite. Jamais le numéro de vente ni celui de la prise en charge."),
  nouveau("date_facture", "Date de facture", "date", "facturation", ["tous"], 150, "La date de la facture, lue dans le logiciel."),
  nouveau("numero_commande", "N° de commande", "texte", "commande", ["tous"], 160, "Le numéro de la commande chez le fournisseur."),
  nouveau("fournisseur", "Fournisseur", "texte", "commande", ["tous"], 170, "Le verrier ou le fournisseur de lentilles chez qui la commande est passée."),
  nouveau("date_commande", "Date de commande", "date", "commande", ["tous"], 180, "La date à laquelle la commande a été passée."),
  nouveau("date_livraison", "Date de livraison prévue", "date", "commande", ["tous"], 190, "La date de livraison annoncée par le fournisseur."),
  nouveau("statut_commande", "Statut de la commande", "choix", "commande", ["tous"], 200, "Où en est la commande. « À commander » tant qu'elle n'est pas passée.", ["À commander", "Commandée", "Reçue", "Annulée"]),
  nouveau("date_accord", "Date de l'accord", "date", "prise_en_charge", ["tous"], 210, "La date de l'accord de prise en charge, lue sur l'accord."),
  nouveau("montant_accorde", "Montant accordé", "montant", "prise_en_charge", ["tous"], 220, "Le montant accordé par la mutuelle, lu sur l'accord."),
  nouveau("date_validite", "Date de validité", "date", "prise_en_charge", ["tous"], 230, "La date de fin de validité de l'accord, lue sur l'accord."),
  nouveau("plateforme", "Plateforme", "texte", "prise_en_charge", ["tous"], 240, "La plateforme de tiers payant utilisée pour la demande (Almerys, Viamedis…)."),
  nouveau("lentilles", "Lentilles (produit)", "texte", "equipement", ["lentilles"], 250, "Le nom des lentilles vendues, lu dans le logiciel."),
  nouveau("quantite_boites", "Quantité (boîtes)", "nombre", "equipement", ["lentilles"], 260, "Le nombre de boîtes vendues."),
  nouveau("prix_unitaire", "Prix unitaire", "montant", "equipement", ["lentilles"], 270, "Le prix d'une boîte, lu dans le logiciel."),
  nouveau("verre_droit", "Verre droit", "texte", "equipement", ["lunettes"], 280, "Le verre droit vendu (référence, indice, traitements), lu dans le logiciel."),
  nouveau("verre_gauche", "Verre gauche", "texte", "equipement", ["lunettes"], 290, "Le verre gauche vendu (référence, indice, traitements), lu dans le logiciel."),
  nouveau("prix_verres", "Prix des verres", "montant", "equipement", ["lunettes"], 300, "Le prix de vente des deux verres, lu dans le logiciel."),
];

/** La liste complète de départ (celle que la migration met dans la table). */
export const CHAMPS_DEPART: ChampDossier[] = [...CHAMPS_ORIGINE, ...CHAMPS_AJOUTES];

const texte = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const estType = (v: unknown): v is TypeChampDossier => typeof v === "string" && v in TYPES_CHAMP_DOSSIER;
const estSection = (v: unknown): v is SectionChamp => typeof v === "string" && v in SECTIONS_CHAMP;

/** Une ligne de la table `champs_dossier`, relue prudemment (une valeur inattendue prend la valeur la plus simple). */
export function champDepuisLigne(l: Record<string, unknown>): ChampDossier | null {
  const cle = texte(l.cle);
  const nom = texte(l.nom);
  if (!CLE_CHAMP.test(cle) || !nom) return null;
  const types = (Array.isArray(l.types_dossier) ? l.types_dossier : []).filter((t): t is TypeDossierChamp => typeof t === "string" && t in TYPES_DOSSIER_CHAMP);
  return {
    ...(texte(l.id) ? { id: texte(l.id) } : {}),
    cle, nom, type: estType(l.type) ? l.type : "texte",
    options: (Array.isArray(l.options) ? l.options : []).map(texte).filter(Boolean),
    section: estSection(l.section) ? l.section : "autre",
    types: types.length && !types.includes("tous") ? types : ["tous"],
    ordre: typeof l.ordre === "number" ? l.ordre : Number(l.ordre) || 0,
    consigne: texte(l.consigne), actif: l.actif !== false,
  };
}

/** Rangés par ordre, puis par nom. */
export const trierChamps = (champs: readonly ChampDossier[]) => [...champs].sort((a, b) => a.ordre - b.ordre || a.nom.localeCompare(b.nom, "fr"));

/** Le type d'un dossier tel que les champs le voient : lentilles, lunettes (lunettes, deuxième paire, solaire, RA), ou null (autre). */
export function genreDuDossier(type: string | null | undefined): Exclude<TypeDossierChamp, "tous"> | null {
  const t = texte(type).toLowerCase();
  if (!t) return "lunettes";
  if (t.includes("lentille")) return "lentilles";
  if (t === "autre") return null;
  return "lunettes";
}

/** Le champ concerne-t-il ce type de dossier ? Un dossier « Autre » voit tous les champs. */
export function champPourDossier(c: ChampDossier, typeDossier: string | null | undefined): boolean {
  const genre = genreDuDossier(typeDossier);
  return c.types.includes("tous") || genre === null || c.types.includes(genre);
}

// ---------------------------------------------------------------- Valeurs : saisie, affichage, corrections

/** Ce qui s'affiche quand une valeur manque. */
export const A_COMPLETER = "à compléter";
/** Les valeurs saisies ou corrigées par l'opticien, avec leur date : `dossiers.champs.saisies_opticien[cle]`. */
export const CLE_SAISIES = "saisies_opticien";
/** L'historique des valeurs notées par Miya : `dossiers.champs.historique_champs` (les plus récentes à la fin). */
export const CLE_HISTORIQUE = "historique_champs";
export type SaisieOpticien = {
  le: string; valeur: string;
  /**
   * Les valeurs que l'opticien a remplacées ou vidées, telles qu'il les voyait (au format de Miya), et qui n'étaient pas
   * sa propre saisie (lectures de Miya, valeur reprise de la demande ou de la facture) : Miya ne les lui réimpose
   * jamais, même après avoir écrit une autre valeur entre-temps. Une valeur qu'il saisit lui-même en sort.
   */
  refusees?: string[];
  /** Date à laquelle Miya a remplacé cette valeur par une lecture nouvelle : ce n'est plus la valeur de l'opticien. */
  depassee?: string;
};
const REFUSEES_MAX = 20;

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** Un nombre écrit à la française (« 1 234,56 », « 300 € », « 1.250,50 ») ou à l'anglaise (« 300.50 »), ou null. */
export function lireNombre(v: unknown): number | null {
  let s = texte(v).replace(/[\s\u00a0\u202f€]/g, "");
  if (!s) return null;
  // Écriture française : la virgule est la décimale, les points séparent les milliers (« 1.250 » = mille deux cent cinquante)
  if (s.includes(",") || /^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
/** Une date « JJ/MM/AAAA » (ou « J/M/AAAA », tirets, points) ou « AAAA-MM-JJ » qui existe au calendrier, rendue « AAAA-MM-JJ », ou null. */
export function lireDate(v: unknown): string | null {
  const t = texte(v);
  let a: string, m: string, j: string;
  const fr = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(t);
  if (fr) [, j, m, a] = fr; else if (iso) [, a, m, j] = iso; else return null;
  const r = `${a}-${m.padStart(2, "0")}-${j.padStart(2, "0")}`;
  const d = new Date(`${r}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === r ? r : null;
}
const decimales = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(".", ","));
const jjmmaaaa = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
/** Le jour d'un instant enregistré (« 05/01 », heure de Paris), ou "" s'il ne se lit pas. */
const jourMois = (v: string) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "Europe/Paris" }).format(d);
};

export type ValeurLue = { ok: true; valeur: string } | { ok: false; message: string };
/**
 * Une valeur saisie pour un champ, vérifiée selon son type et écrite comme elle sera enregistrée : montant et nombre
 * à la française (« 1234,5 » → « 1234,50 »), date « AAAA-MM-JJ », choix parmi la liste, « Oui » ou « Non ». Vide = rien.
 * `actuelle` : un choix déjà enregistré qui n'est plus dans la liste reste accepté (il n'est pas perdu).
 */
export function lireSaisie(c: Pick<ChampDossier, "nom" | "type" | "options">, brut: unknown, actuelle = ""): ValeurLue {
  const v = texte(brut).replace(/\s+/g, " ");
  if (!v) return { ok: true, valeur: "" };
  switch (c.type) {
    case "montant": case "nombre": {
      const n = lireNombre(v);
      if (n === null) return { ok: false, message: `${c.nom} : écrivez un ${c.type === "montant" ? "montant" : "nombre"}, par exemple ${c.type === "montant" ? "1250,50" : "2"}.` };
      if (n < 0) return { ok: false, message: `${c.nom} : le ${c.type === "montant" ? "montant" : "nombre"} ne peut pas être négatif.` };
      return { ok: true, valeur: c.type === "montant" ? decimales(n) : String(n).replace(".", ",") };
    }
    case "date": {
      const d = lireDate(v);
      return d ? { ok: true, valeur: d } : { ok: false, message: `${c.nom} : écrivez la date sous la forme JJ/MM/AAAA, par exemple 05/01/2027.` };
    }
    case "oui_non": {
      const r = /^o(ui)?$/i.test(v) ? "Oui" : /^n(on)?$/i.test(v) ? "Non" : null;
      return r ? { ok: true, valeur: r } : { ok: false, message: `${c.nom} : choisissez Oui ou Non.` };
    }
    case "choix":
      return c.options.includes(v) || v === actuelle ? { ok: true, valeur: v } : { ok: false, message: `${c.nom} : choisissez une valeur de la liste.` };
    default:
      return v.length > 500 ? { ok: false, message: `${c.nom} : 500 caractères au plus.` } : { ok: true, valeur: v };
  }
}

/** La valeur telle que l'opticien la lit : montant en euros, date JJ/MM/AAAA, sinon le texte enregistré ; vide = « à compléter ». */
export function valeurAffichee(c: Pick<ChampDossier, "type">, brut: unknown): string {
  const v = texte(brut);
  if (!v) return A_COMPLETER;
  if (c.type === "montant") { const n = lireNombre(v); return n === null ? v : n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" }); }
  if (c.type === "date") { const d = lireDate(v); return d ? jjmmaaaa(d) : v; }
  return v;
}
/** La valeur dans la case de saisie : la date en JJ/MM/AAAA, le reste tel qu'enregistré. */
export function valeurDeSaisie(c: Pick<ChampDossier, "type">, brut: unknown): string {
  const v = texte(brut);
  if (c.type === "date") { const d = lireDate(v); return d ? jjmmaaaa(d) : v; }
  return v;
}

/**
 * Deux écritures de la même valeur pour ce champ : « 18/02/2027 » = « 2027-02-18 » pour une date, « 450,5 » = « 450,50 »
 * = 450.5 pour un montant ou un nombre ; sinon le même texte (espaces en trop ignorés).
 */
export function memeValeur(c: Pick<ChampDossier, "type">, a: unknown, b: unknown): boolean {
  const x = texte(a).replace(/\s+/g, " "), y = texte(b).replace(/\s+/g, " ");
  if (!x || !y) return x === y;
  if (c.type === "date") { const dx = lireDate(x), dy = lireDate(y); if (dx && dy) return dx === dy; }
  if (c.type === "montant" || c.type === "nombre") { const nx = lireNombre(x), ny = lireNombre(y); if (nx !== null && ny !== null) return nx === ny; }
  return x === y;
}

/** La valeur écrite comme Miya l'enregistre (lireSaisie : date AAAA-MM-JJ, montant « 450,50 »…), ou telle quelle si elle ne se lit pas. */
export function valeurAuFormat(c: Pick<ChampDossier, "nom" | "type" | "options">, brut: unknown, actuelle = ""): string {
  const lue = lireSaisie(c, brut, actuelle);
  return lue.ok ? lue.valeur : texte(brut).replace(/\s+/g, " ");
}

/** La marque d'une saisie de l'opticien sur ce champ, ou null. */
export function saisieOpticien(champs: unknown, cle: string): SaisieOpticien | null {
  const s = objet(objet(objet(champs)[CLE_SAISIES])[cle]);
  if (typeof s.le !== "string" || !s.le) return null;
  const refusees = Array.isArray(s.refusees) ? [...new Set(s.refusees.map(texte).filter(Boolean))] : [];
  const depassee = typeof s.depassee === "string" && s.depassee ? s.depassee : "";
  return { le: s.le, valeur: texte(s.valeur), ...(refusees.length ? { refusees } : {}), ...(depassee ? { depassee } : {}) };
}

/**
 * La marque de l'opticien, seulement si le champ porte encore la valeur qu'il a saisie (ou est resté vide s'il l'a
 * vidé) et que Miya ne l'a pas remplacée depuis. Une valeur réécrite par un autre moyen n'est plus la sienne, même si
 * une autre lecture remet ensuite la même valeur : elle n'est plus signée « Saisi par vous ».
 */
export function saisieEnPlace(champs: unknown, cle: string): SaisieOpticien | null {
  const marque = saisieOpticien(champs, cle);
  return marque && !marque.depassee && marque.valeur === texte(objet(champs)[cle]) ? marque : null;
}

/**
 * La marque d'une nouvelle saisie de l'opticien (fiche, conversation, « Nouvelle vente »). `remplacee` : la valeur qu'il
 * remplace (celle qu'il voyait dans la case, au format de Miya), "" pour n'en refuser aucune. Elle rejoint les valeurs
 * refusées si ce n'était pas sa propre saisie encore en place (une lecture de Miya, une valeur reprise d'ailleurs) ; les
 * refusées d'avant sont gardées ; sa nouvelle valeur en sort.
 * `c` : le champ, pour reconnaître la même valeur écrite autrement (memeValeur : « 189.90 » = « 189,90 ») ; sans lui,
 * seul le même texte compte.
 */
export function nouvelleSaisie(avant: unknown, cle: string, valeur: string, remplacee: string, quand: Date, c?: Pick<ChampDossier, "type">): SaisieOpticien {
  const prec = saisieOpticien(avant, cle);
  const v = texte(valeur), r = texte(remplacee).slice(0, 500);
  const pareil = (a: string, b: string) => (c ? memeValeur(c, a, b) : a === b);
  const enPlace = saisieEnPlace(avant, cle);
  const sienne = !!r && !!enPlace && pareil(enPlace.valeur, r);
  const refusees = [...new Set([...(prec?.refusees ?? []), ...(r && !sienne ? [r] : [])])].filter((x) => !pareil(x, v)).slice(-REFUSEES_MAX);
  return { le: quand.toISOString(), valeur: v, ...(refusees.length ? { refusees } : {}) };
}

/**
 * Les valeurs tapées dans « Nouvelle vente », écrites comme Miya les écrit (valeurAuFormat : le prix « 189.90 » de la
 * vente devient « 189,90 », « 180.00 » devient « 180 ») : la même valeur relue par Miya, ou revue par l'opticien dans la
 * fiche, est alors reconnue comme la sienne. Une valeur égale à celle du dossier (memeValeur) garde l'écriture du
 * dossier. Les clés qui ne sont pas des champs de la liste (vente, réponses…) et les valeurs qui ne sont pas du texte
 * passent telles quelles.
 */
export function venteAuFormat<T extends Record<string, unknown>>(avant: unknown, valeurs: T, liste: readonly ChampDossier[]): T {
  const actuels = objet(avant);
  const r: Record<string, unknown> = { ...valeurs };
  for (const [cle, brut] of Object.entries(valeurs)) {
    const c = liste.find((x) => x.cle === cle);
    if (!c || cleReservee(cle) || (typeof brut !== "string" && typeof brut !== "number")) continue;
    const v = texte(brut);
    if (!v) continue;
    const actuelle = texte(actuels[cle]);
    const f = valeurAuFormat(c, v, actuelle);
    r[cle] = actuelle && memeValeur(c, f, actuelle) ? actuelle : f;
  }
  return r as T;
}

/**
 * Les valeurs que l'opticien tape dans « Nouvelle vente » (mutuelle, n° PEC, monture, prix, verres…) sont SES saisies,
 * comme dans la fiche : la marque `saisies_opticien` du dossier, avec celles d'avant gardées (changement de tâche sur un
 * dossier existant). Seule une valeur qui change est marquée, sans valeur refusée : Miya dira « vous aviez mis … » si
 * elle la remplace, et sa valeur précédente n'est jamais prise pour une lecture corrigée.
 * Les valeurs sont celles à écrire, déjà mises au format de Miya (venteAuFormat). `liste` : les champs, pour qu'une
 * même valeur écrite autrement (« 189.90 » et « 189,90 ») ne soit pas marquée comme une valeur changée.
 */
export function saisiesDeLaVente(avant: unknown, valeurs: Readonly<Record<string, unknown>>, quand: Date, liste: readonly ChampDossier[] = []): Record<string, unknown> {
  const actuels = objet(avant);
  const saisies: Record<string, unknown> = { ...objet(actuels[CLE_SAISIES]) };
  for (const [cle, brut] of Object.entries(valeurs)) {
    const v = texte(brut);
    if (!v || !CLE_CHAMP.test(cle) || cleReservee(cle)) continue;
    const c = liste.find((x) => x.cle === cle);
    if (c ? memeValeur(c, v, actuels[cle]) : v === texte(actuels[cle])) continue;
    saisies[cle] = nouvelleSaisie(actuels, cle, v, "", quand, c);
  }
  return saisies;
}

/**
 * Miya vient de remplacer la valeur de l'opticien par une lecture nouvelle : sa marque est notée « dépassée » (ses
 * valeurs refusées restent). `champs` est la copie à enregistrer.
 */
export function depasserSaisie(champs: Record<string, unknown>, cle: string, quand: Date): void {
  if (!saisieEnPlace(champs, cle)) return;
  const saisies = objet(champs[CLE_SAISIES]);
  champs[CLE_SAISIES] = { ...saisies, [cle]: { ...objet(saisies[cle]), depassee: quand.toISOString() } };
}

export type ChangementChamp = {
  cle: string; nom: string; avant: string; apres: string;
  /** La valeur que l'opticien voyait dans la case et qu'il a remplacée ou vidée, retenue comme refusée (au format de Miya). */
  refusee?: string;
  /**
   * La valeur refusée a été écrite par Miya dans ce champ (c'est la valeur en base, ou elle est dans l'historique des
   * champs) : la correction est une leçon pour elle. Absent quand elle ne venait que de la demande ou de la facture.
   */
  deMiya?: true;
};
export type IssueSaisies = { champs: Record<string, unknown>; changements: ChangementChamp[]; erreurs: string[] };

/** Les valeurs que Miya a écrites dans ce champ (historique des champs ; pas une lecture gardée sous l'ancienne règle). */
function ecritesParMiya(champs: unknown, cle: string): string[] {
  const h = objet(champs)[CLE_HISTORIQUE];
  return (Array.isArray(h) ? h : []).map(objet).filter((x) => x.cle === cle && x.gardee !== true).map((x) => texte(x.apres)).filter(Boolean);
}

/**
 * Ce que l'opticien a saisi dans un formulaire de la fiche, appliqué aux champs du dossier : seules les clés de la
 * liste PRÉSENTES dans le formulaire sont lues (un champ non présenté garde sa valeur), chaque valeur est vérifiée
 * selon son type, et chaque valeur changée est marquée dans `saisies_opticien` (nouvelleSaisie). Une valeur restée
 * identique, même écrite autrement (« 189,90 » pour « 189.90 »), n'est ni réécrite ni marquée. Avec une erreur, rien
 * n'est appliqué. La saisie de l'opticien s'applique
 * toujours, même si le dossier a changé depuis l'ouverture de la case.
 * `vus` : pour chaque case changée ou vidée, la valeur que l'opticien y voyait en ouvrant la saisie (la fiche l'envoie).
 * Seule cette valeur, mise au format de Miya, devient une valeur refusée (Miya ne la lui réimpose jamais), et seulement
 * si elle est vraie : la valeur en base, la valeur reprise que la fiche affiche (`reprises`, recalculée par le
 * serveur à partir des demandes et des factures du dossier) ou une valeur que Miya a écrite dans ce champ. Une valeur
 * que l'opticien n'a jamais vue (notée par Miya après l'ouverture de la case) n'est jamais refusée.
 * Toutes les autres clés du dossier (vente, parcours, réponses…) restent telles quelles.
 */
export function appliquerSaisies(avant: unknown, liste: readonly ChampDossier[], formulaire: ReadonlyMap<string, string>, quand: Date,
  vus: ReadonlyMap<string, string> = new Map(), reprises: Readonly<Record<string, string>> = {}): IssueSaisies {
  const champs = { ...objet(avant) };
  const saisies = { ...objet(champs[CLE_SAISIES]) };
  const changements: ChangementChamp[] = [], erreurs: string[] = [];
  // La valeur vue dans la case, au format de Miya, si elle est vraie ; sinon "" (rien n'est refusé)
  const vueRetenue = (c: ChampDossier, ancien: string): string => {
    const vu = texte(vus.get(c.cle)).slice(0, 500);
    if (!vu) return "";
    const vraies = [ancien, texte(reprises[c.cle]), ...ecritesParMiya(avant, c.cle)];
    return vraies.some((x) => x && memeValeur(c, x, vu)) ? valeurAuFormat(c, vu, ancien) : "";
  };
  const marquer = (c: ChampDossier, valeur: string, ancien: string) => {
    const refusee = vueRetenue(c, ancien);
    const marque = nouvelleSaisie(avant, c.cle, valeur, refusee, quand, c);
    saisies[c.cle] = marque;
    const retenue = !!refusee && !!marque.refusees?.includes(refusee);
    // Écrite par Miya : la valeur en base, ou une valeur de l'historique ; pas une valeur seulement reprise de la demande
    const deMiya = retenue && [ancien, ...ecritesParMiya(avant, c.cle)].some((x) => x && memeValeur(c, x, refusee));
    changements.push({ cle: c.cle, nom: c.nom, avant: ancien, apres: valeur, ...(retenue ? { refusee } : {}), ...(deMiya ? { deMiya: true as const } : {}) });
  };
  for (const c of liste) {
    if (!formulaire.has(c.cle) || cleReservee(c.cle)) continue;
    const ancien = texte(champs[c.cle]);
    const brut = texte(formulaire.get(c.cle));
    // Champ vide qui montrait une valeur reprise ailleurs (demande, facture), vidé par l'opticien : on retient son choix
    // (marque à valeur vide), pour que la valeur reprise ne se réaffiche plus et que Miya ne la lui remette pas
    if (!brut && !ancien && texte(vus.get(c.cle))) {
      if (saisieEnPlace(avant, c.cle)?.valeur === "") continue;
      marquer(c, "", "");
      continue;
    }
    // Valeur affichée inchangée (date réécrite JJ/MM/AAAA, montant tel qu'enregistré) : rien à faire
    if (brut === ancien || brut === valeurDeSaisie(c, ancien)) continue;
    const lue = lireSaisie(c, brut, ancien);
    if (!lue.ok) { erreurs.push(lue.message); continue; }
    // La même valeur écrite autrement (« 189,90 » pour « 189.90 ») : rien ne change
    if (lue.valeur === ancien || memeValeur(c, lue.valeur, ancien)) continue;
    if (lue.valeur) champs[c.cle] = lue.valeur; else delete champs[c.cle];
    marquer(c, lue.valeur, ancien);
  }
  if (erreurs.length) return { champs: objet(avant), changements: [], erreurs };
  if (changements.length) champs[CLE_SAISIES] = saisies;
  return { champs, changements, erreurs };
}

/**
 * Les lectures que l'opticien a corrigées sur ce champ, que Miya ne lui réimpose jamais : les valeurs refusées de sa
 * marque (même si Miya a écrit une autre valeur depuis), et elles seules. Sa propre valeur n'en fait pas partie.
 */
export function lecturesCorrigees(champs: unknown, cle: string): string[] {
  const marque = saisieOpticien(champs, cle);
  if (!marque) return [];
  return (marque.refusees ?? []).filter((v) => v && v !== marque.valeur);
}

// ---------------------------------------------------------------- Champs d'état : un fait nouveau lève la correction

/**
 * Les champs d'ÉTAT : une liste de choix (« Statut de la commande », « Offre »…) ou Oui / Non. Une valeur que l'opticien
 * y a corrigée peut être remise par Miya si elle voit un fait nouveau (faitNouveau) ; les champs texte, nombre, montant
 * et date gardent la règle simple : seule une valeur différente remplace sa correction.
 */
export const estChampEtat = (c: Pick<ChampDossier, "type">) => c.type === "choix" || c.type === "oui_non";

/**
 * Une autre valeur que Miya écrit dans la MÊME lecture (une seule par champ : sa valeur finale), avec ce que la fiche
 * avait avant cette lecture.
 */
export type ValeurNouvelle = Pick<ChampDossier, "cle" | "nom" | "type"> & {
  valeur: string;
  /** La valeur que la fiche avait avant cette lecture ("" : case vide). */
  avant: string;
  /** La valeur remplacée était la saisie de l'opticien encore en place (une valeur tapée par lui, ou une case qu'il avait vidée). */
  opticien?: boolean;
};
/** Un document d'où vient la lecture : sa date d'arrivée dans le dossier (`documents.created_at`) et son nom. */
export type DocumentLu = { le: string; nom?: string };
/** Ce que Miya sait de la lecture en cours, pour reconnaître un fait nouveau (faitNouveau). Tout est facultatif. */
export type ContexteLecture = {
  /** Les autres valeurs écrites par cette même lecture (n° de commande, date, n° de PEC, n° de facture…). */
  autres?: readonly ValeurNouvelle[];
  /** La mission d'où vient la lecture, et sa date de création. */
  mission?: { id: string; creeeLe?: string | null } | null;
  /**
   * Les documents lus, avec leur date d'arrivée dans le dossier. Seulement quand on SAIT de quels documents vient la
   * lecture (assistants de document) ; jamais deviné d'après la phrase de la source.
   */
  documents?: readonly DocumentLu[];
  /** Les champs, pour lire dans l'historique ce que la mission a déjà noté (nom et type de chaque champ). */
  liste?: readonly Pick<ChampDossier, "cle" | "nom" | "type">[];
};

const instant = (v: unknown): number | null => {
  const t = typeof v === "string" && v ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? null : t;
};
const sansAccents = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Les champs qui peuvent prouver un fait nouveau pour un état : un numéro (n° de commande, de PEC, de facture, de
 * vente…), une date ou un montant. Jamais un texte libre (mutuelle, verres, monture, couleur, fournisseur…), qu'une même
 * source pas à jour peut retranscrire autrement d'une lecture à l'autre, ni un nombre (quantité), ni un autre état.
 */
export function prouveUnFait(c: Pick<ChampDossier, "cle" | "nom" | "type">): boolean {
  if (c.type === "date" || c.type === "montant") return true;
  return c.type === "texte" && (/^(numero|num|no|n)_/.test(c.cle) || /^(n°|no\.?\s|num[ée]ro\b)/i.test(c.nom.trim()));
}
/** L'empreinte d'un numéro : ses seuls chiffres (« CDE-1234 » = « 1234 » = « 001234 ») ; sans chiffre, ses lettres sans casse, accents, espaces ni ponctuation. */
const empreinte = (v: string) => v.replace(/\D/g, "").replace(/^0+(?=\d)/, "") || sansAccents(v).replace(/[^a-z0-9]/g, "");
/** Deux écritures du même fait : même valeur (memeValeur : date, montant), ou même numéro écrit autrement (empreinte). */
function memeFait(c: Pick<ChampDossier, "type">, a: unknown, b: unknown): boolean {
  const x = texte(a), y = texte(b);
  if (!x || !y) return !x && !y;
  return memeValeur(c, x, y) || (c.type === "texte" && empreinte(x) === empreinte(y));
}

/**
 * Une autre valeur écrite par Miya prouve-t-elle un fait nouveau depuis la correction de l'opticien (`corrigeeLe`) ?
 * Seulement si c'est :
 * - un numéro, une date ou un montant (prouveUnFait) ;
 * - qui REMPLACE une valeur : une valeur non vide qui n'était pas la saisie de l'opticien, ou une case qu'il avait vidée
 *   lui-même. Une case vide remplie pour la première fois ne prouve rien (la même source pas à jour l'avait peut-être
 *   déjà, sans que Miya l'ait notée), ni une valeur qui remplace la saisie de l'opticien ;
 * - qui diffère VRAIMENT (memeFait : « CDE-1234 » = « 1234 ») de la valeur remplacée, des valeurs que l'opticien a
 *   refusées dans ce champ, et de toutes celles que ce champ a eues jusqu'à la correction (historique des lectures) :
 *   une valeur déjà connue quand il a corrigé n'est pas nouvelle.
 */
function estFaitNouveau(champs: unknown, a: ValeurNouvelle, corrigeeLe: number): boolean {
  const v = texte(a.valeur), avant = texte(a.avant);
  if (!v || !prouveUnFait(a)) return false;
  // Valeur non vide : elle ne doit pas être celle de l'opticien ; case vide : il doit l'avoir vidée lui-même
  if (avant ? a.opticien === true : a.opticien !== true) return false;
  const h = objet(champs)[CLE_HISTORIQUE];
  const avantCorrection = (Array.isArray(h) ? h : []).map(objet)
    // Une date inconnue compte comme une valeur d'avant (prudence : elle était peut-être connue)
    .filter((e) => e.cle === a.cle && (instant(e.le) ?? -Infinity) <= corrigeeLe)
    .flatMap((e) => [texte(e.avant), texte(e.apres)]);
  const connues = [avant, ...lecturesCorrigees(champs, a.cle), ...avantCorrection];
  return !connues.some((x) => x && memeFait(a, x, v));
}
// Premier mot féminin ou pluriel d'un nom de champ, pour écrire « nouvelle date de commande », « nouveaux verres »
const FEMININS = /^(date|part|quantite|plateforme|mutuelle|monture|couleur|offre|reference|remise|valeur|teinte|livraison|facture|commande|duree|adresse|ordonnance|lentilles?|marque|garantie|prise|demande|options)$/;
const PLURIELS = /^(verres|lentilles|traitements|frais|options)$/;
/** « nouveau n° de commande 1234 », « nouvelle date de commande 05/01/2027 » : l'autre valeur nouvelle, en clair. */
function phraseValeurNouvelle(a: ValeurNouvelle): string {
  const nom = a.nom.trim().replace(/\s+/g, " ");
  const premier = sansAccents(nom.split(" ")[0] ?? "");
  const nouveau = PLURIELS.test(premier) ? (FEMININS.test(premier) ? "nouvelles" : "nouveaux") : FEMININS.test(premier) ? "nouvelle" : "nouveau";
  // « N° de commande » → « n° de commande » ; un sigle (« TTC ») garde ses majuscules
  const debut = nom.split(" ")[0] ?? "";
  const minuscule = /^[A-ZÀ-Ý]{2,}$/.test(debut) ? nom : nom.charAt(0).toLowerCase() + nom.slice(1);
  return `${nouveau} ${minuscule} ${valeurAffichee(a, a.valeur)}`;
}

/**
 * Un champ d'état que l'opticien a corrigé : Miya voit-elle un FAIT NOUVEAU depuis sa correction (la date de sa marque) ?
 * Rend la raison en clair (« nouveau n° de commande 1234 ») ou null. Un fait nouveau, c'est :
 * 1. dans la même lecture, une AUTRE valeur vraiment nouvelle (estFaitNouveau : un numéro, une date ou un montant qui
 *    remplace une autre valeur et que la fiche ne connaissait pas à la correction) ; jamais un texte libre ni un autre
 *    état. Une lecture faite seulement dans des documents déjà là à la correction n'en apporte pas ;
 * 2. une mission créée APRÈS la correction, qui a déjà noté une telle valeur, toujours en place (historique) ;
 * 3. une lecture faite dans des documents tous arrivés dans le dossier APRÈS la correction (seulement quand on sait
 *    quels documents ont été lus : assistants de document).
 * Relire la même information (même mission, même document, même numéro écrit autrement, case vide remplie par la même
 * source) n'en est pas un.
 */
export function faitNouveau(champs: unknown, c: Pick<ChampDossier, "cle">, contexte: ContexteLecture = {}): string | null {
  const corrigeeLe = instant(saisieOpticien(champs, c.cle)?.le);
  if (corrigeeLe === null) return null;
  const docs = contexte.documents ?? [];
  // Lecture faite seulement dans des documents déjà là à la correction (date inconnue comprise) : relire un vieux
  // document n'apporte rien de nouveau, même quand il donne une valeur que Miya n'avait pas encore notée
  const vieuxDocuments = docs.length > 0 && docs.every((d) => (instant(d.le) ?? -Infinity) <= corrigeeLe);
  if (!vieuxDocuments) {
    const autre = (contexte.autres ?? []).find((a) => a.cle !== c.cle && estFaitNouveau(champs, a, corrigeeLe));
    if (autre) return phraseValeurNouvelle(autre);
  }
  const m = contexte.mission;
  const creee = instant(m?.creeeLe);
  if (m?.id && creee !== null && creee > corrigeeLe && contexte.liste?.length) {
    const valeurs = objet(champs);
    const h = valeurs[CLE_HISTORIQUE];
    const notees = (Array.isArray(h) ? h : []).map(objet).reverse();
    for (const e of notees) {
      const champ = contexte.liste.find((x) => x.cle === e.cle);
      if (e.mission !== m.id || e.gardee === true || !champ || champ.cle === c.cle) continue;
      const apres = texte(e.apres);
      // Toujours en place, et vraiment nouvelle (même règle qu'une valeur de la lecture en cours)
      if (apres && memeValeur(champ, apres, valeurs[champ.cle])
        && estFaitNouveau(champs, { ...champ, valeur: apres, avant: texte(e.avant), opticien: e.opticien === true }, corrigeeLe)) {
        return phraseValeurNouvelle({ ...champ, valeur: apres, avant: texte(e.avant) });
      }
    }
  }
  if (docs.length && docs.every((d) => (instant(d.le) ?? -Infinity) > corrigeeLe)) {
    const recent = [...docs].sort((a, b) => (instant(b.le) ?? 0) - (instant(a.le) ?? 0))[0];
    const nom = texte(recent.nom).replace(/\s+/g, " ").slice(0, 80);
    const d = lireDate(recent.le);
    return nom ? `nouveau document « ${nom} »` : `nouveau document reçu${d ? ` le ${jjmmaaaa(d)}` : ""}`;
  }
  return null;
}

/**
 * Miya remet une valeur d'état que l'opticien avait corrigée : elle sort de ses valeurs refusées (même écrite autrement).
 * Sa marque garde sa date et sa valeur ; sa correction reste lisible dans l'historique des champs. `champs` est la copie
 * à enregistrer.
 */
export function leverRefus(champs: Record<string, unknown>, c: Pick<ChampDossier, "cle" | "type">, valeur: string): void {
  const saisies = objet(champs[CLE_SAISIES]);
  const s = objet(saisies[c.cle]);
  if (!Array.isArray(s.refusees)) return;
  const { refusees: _avant, ...reste } = s;
  const refusees = s.refusees.map(texte).filter((r) => r && !memeValeur(c, r, valeur));
  champs[CLE_SAISIES] = { ...saisies, [c.cle]: refusees.length ? { ...reste, refusees } : reste };
}

export type EcritureMiya = {
  ecrire: boolean; note: string | null;
  /**
   * Champ d'état : la valeur que l'opticien avait corrigée est remise grâce à un fait nouveau. L'appelant la retire de
   * ses valeurs refusées (leverRefus) et garde dans l'historique sa correction (date) et la raison.
   */
  remise?: { refusee: string; raison: string; corrigeeLe: string };
};
/**
 * Miya a lu une valeur pour un champ (dans un document, le logiciel, une plateforme…). Sa lecture passe devant, même
 * sur une valeur saisie par l'opticien : elle l'écrit et, quand elle remplace la valeur de l'opticien, elle le dit
 * (« J'ai lu 14265 dans le document, vous aviez mis 14256 : j'ai mis 14265. Si c'est une erreur, corrigez-le dans la
 * fiche. »). Une seule exception : une lecture que l'opticien a corrigée (lecturesCorrigees) n'est pas réimposée,
 * rien n'est écrit ni dit. Pour un champ d'ÉTAT (estChampEtat), et seulement avec `contexte`, cette exception tombe
 * quand Miya voit un fait nouveau (faitNouveau) : elle remet la valeur et le dit, avec la raison (« J'ai remis
 * « Commandée » dans Statut de la commande : nouveau n° de commande 1234 (vous aviez mis « Annulée »). … ») ; si la
 * fiche montrait entre-temps une autre lecture de Miya, la phrase dit cette valeur remplacée (« (la fiche disait
 * « Reçue » ; vous aviez corrigé en « Annulée » le 05/01) »).
 * Quand elle écrit sur la valeur de l'opticien encore en place, l'appelant marque sa saisie dépassée (depasserSaisie).
 * La même valeur écrite autrement (« 189,90 » lu, « 189.90 » en place) n'est pas une autre valeur : rien n'est écrit
 * ni dit, la saisie de l'opticien reste la sienne.
 * C'est la seule décision, partout où Miya écrit ce qu'elle a lu : robot (noter_dossier et compte rendu de mission,
 * lib/robot-champs.ts) et assistants du site (lib/champs-appris.ts).
 */
export function ecritureMiya(champs: unknown, c: Pick<ChampDossier, "cle" | "type"> & { nom?: string }, lue: string, ou = "dans le logiciel",
  contexte?: ContexteLecture): EcritureMiya {
  const actuelle = texte(objet(champs)[c.cle]);
  const v = texte(lue);
  if (v === actuelle || memeValeur(c, v, actuelle)) return { ecrire: false, note: null };
  const refusee = lecturesCorrigees(champs, c.cle).find((r) => memeValeur(c, r, v));
  if (refusee !== undefined) {
    const raison = contexte && estChampEtat(c) ? faitNouveau(champs, c, contexte) : null;
    const marque = saisieOpticien(champs, c.cle);
    if (!raison || !marque) return { ecrire: false, note: null };
    // Sa saisie est encore en place : c'est elle que Miya remplace. Sinon (Miya a écrit autre chose depuis), la phrase
    // dit la valeur vraiment remplacée, puis sa correction et sa date
    const sienne = marque.valeur ? `« ${valeurAffichee(c, marque.valeur)} »` : "";
    const quand = jourMois(marque.le);
    const vous = saisieEnPlace(champs, c.cle)
      ? (sienne ? `vous aviez mis ${sienne}` : "vous aviez vidé ce champ")
      : `${actuelle ? `la fiche disait « ${valeurAffichee(c, actuelle)} »` : "la case était vide"} ; vous aviez ${sienne ? `corrigé en ${sienne}` : "vidé ce champ"}${quand ? ` le ${quand}` : ""}`;
    return {
      ecrire: true,
      note: `J'ai remis « ${valeurAffichee(c, v)} » dans ${c.nom || c.cle} : ${raison} (${vous}). Si c'est une erreur, corrigez-le dans la fiche.`,
      remise: { refusee, raison, corrigeeLe: marque.le },
    };
  }
  if (!saisieEnPlace(champs, c.cle)) return { ecrire: true, note: null };
  const lueAffichee = valeurAffichee(c, v);
  return {
    ecrire: true,
    note: actuelle
      ? `J'ai lu ${lueAffichee} ${ou}, vous aviez mis ${valeurAffichee(c, actuelle)} : j'ai mis ${lueAffichee}. Si c'est une erreur, corrigez-le dans la fiche.`
      : `J'ai lu ${lueAffichee} ${ou}, vous aviez vidé ce champ : je l'ai rempli. Si c'est une erreur, videz-le dans la fiche.`,
  };
}
