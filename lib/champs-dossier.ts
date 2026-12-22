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
