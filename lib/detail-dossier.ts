// Le détail visible de la fiche du dossier : ce que les onglets Prise en charge, Équipement et Facturation montrent
// en plus des champs (lib/champs-dossier.ts), et ce que « Où en est le dossier » en tire. Fonctions pures, testées
// dans tests/detail-dossier.test.ts. Règle commune : rien d'inventé ; une valeur absente s'affiche « à compléter ».
//
// Les valeurs viennent de ce qui est enregistré : les champs du dossier d'abord (ce que Miya ou l'opticien y ont noté),
// puis la demande de prise en charge, la facture et le suivi de la vente quand le champ est vide.
import { A_COMPLETER, CLE_SAISIES, genreDuDossier, saisieOpticien, valeurAffichee } from "./champs-dossier";
import { preuveDeCommande } from "./accord-pec";
import { envoiMutuelle } from "./facture-logiciel";
import { CLE_DATE_DEPOT, dernierDepot } from "./date-depot";
import type { LigneInfo } from "./fiche-dossier";

const texte = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "");
const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const montant = (v: unknown) => valeurAffichee({ type: "montant" }, v);
const date = (v: unknown) => valeurAffichee({ type: "date" }, v);
/** Une ligne « libellé : valeur » ; vide = « à compléter ». */
const ligne = (label: string, valeur: string, detail?: string): LigneInfo =>
  valeur && valeur !== A_COMPLETER ? { label, valeur, ...(detail ? { detail } : {}) } : { label, valeur: A_COMPLETER, absent: true, ...(detail ? { detail } : {}) };

export type DemandeDetail = {
  id?: string | null; statut: string; organisme?: string | null; plateforme?: string | null; numero_pec?: string | null;
  montant_demande?: number | string | null; montant_accorde?: number | string | null; motif?: string | null;
  date_validite?: string | null; details?: unknown; created_at?: string | null;
};
export type FactureDetail = {
  numero?: string | null; statut: string; date_emission?: string | null; details?: unknown; created_at?: string | null;
};

const ANNULEES = ["annulee", "annulation_demandee"];
const recentes = <T extends { created_at?: string | null }>(l: readonly T[]) =>
  [...l].sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));

/** La demande qui décrit le dossier : la plus récente qui n'est pas annulée, sinon la plus récente. */
export function demandePrincipale<T extends DemandeDetail>(pecs: readonly T[] | null | undefined): T | null {
  const l = recentes(pecs ?? []);
  return l.find((p) => !ANNULEES.includes(p.statut)) ?? l[0] ?? null;
}
/** La facture qui décrit le dossier : la plus récente vraiment faite (ni préparée, ni annulée). */
export function factureActive<T extends FactureDetail>(factures: readonly T[] | null | undefined): T | null {
  return recentes(factures ?? []).find((f) => !["brouillon", "annulee"].includes(f.statut)) ?? null;
}
const nomDemande = (p: DemandeDetail) => texte(p.organisme) || texte(p.plateforme);
const accordee = (p: DemandeDetail | null) => p?.statut === "accordee";

// ---------------------------------------------------------------- Valeurs connues ailleurs que dans les champs

/** Une valeur connue par la demande, la facture ou le suivi de la vente, quand le champ du dossier est vide. */
export type Complement = { valeur: string; source: string };

/**
 * Pour chaque champ VIDE du dossier dont la valeur est déjà enregistrée ailleurs : cette valeur (au format du champ :
 * montant « 450 », date « AAAA-MM-JJ ») et sa source. Un champ rempli n'est jamais remplacé (la valeur de Miya ou de
 * l'opticien prime), ni un champ que l'opticien a vidé. Rien n'est écrit : la fiche l'affiche seulement, avec sa source.
 */
export function complementsChamps(o: { champs: unknown; pecs?: readonly DemandeDetail[] | null; factures?: readonly FactureDetail[] | null }): Record<string, Complement> {
  const champs = objet(o.champs);
  const r: Record<string, Complement> = {};
  const mettre = (cle: string, valeur: unknown, source: string) => {
    const v = texte(valeur);
    // Un champ que l'opticien a vidé lui-même (marque « saisi par l'opticien ») reste vide
    if (v && !texte(champs[cle]) && !r[cle] && !saisieOpticien(champs, cle)) r[cle] = { valeur: v, source };
  };
  const p = demandePrincipale(o.pecs);
  if (p) {
    const source = `d’après la demande${nomDemande(p) ? ` ${nomDemande(p)}` : " de prise en charge"}`;
    mettre("numero_pec", p.numero_pec, source);
    mettre("mutuelle", p.organisme, source);
    mettre("plateforme", p.plateforme, source);
    if (accordee(p)) {
      mettre("montant_accorde", typeof p.montant_accorde === "number" ? String(p.montant_accorde).replace(".", ",") : p.montant_accorde, source);
      mettre("date_validite", p.date_validite, source);
    }
  }
  mettre("plateforme", objet(champs.vente).plateforme, "d’après la vente");
  const f = factureActive(o.factures);
  if (f) {
    const d = objet(f.details);
    mettre("numero_facture", texte(d.numero_logiciel) || f.numero, "d’après la facture enregistrée");
    mettre("date_facture", f.date_emission ?? d.emise_le, "d’après la facture enregistrée");
  }
  // Date de dépôt sur le portail ou d'envoi à la mutuelle (lib/date-depot.ts) : une seule, celle enregistrée sur la
  // facture partie le plus récemment (d'où part le suivi du paiement), même si l'opticien a vidé la case : c'est un fait
  const depot = dernierDepot(o.factures ?? []);
  if (depot && !texte(champs[CLE_DATE_DEPOT]) && !r[CLE_DATE_DEPOT]) r[CLE_DATE_DEPOT] = { valeur: depot, source: "d’après la facture enregistrée" };
  const reference = preuveDeCommande(champs);
  if (reference) {
    mettre("numero_commande", reference, "d’après le suivi de la vente");
    mettre("statut_commande", "Commandée", "d’après le suivi de la vente");
  }
  return r;
}

/**
 * Pour ces champs, la valeur reprise d'ailleurs (demande, facture, suivi de la vente) que la fiche montre quand le champ
 * est vide et sans saisie de l'opticien : complementsChamps, comme si chacun de ces champs était vide. Le serveur s'en
 * sert pour vérifier la valeur qu'une case montrait à l'opticien (enregistrerChampsDossier), sans croire le formulaire.
 */
export function valeursReprises(o: { champs: unknown; pecs?: readonly DemandeDetail[] | null; factures?: readonly FactureDetail[] | null },
  cles: readonly string[]): Record<string, string> {
  const champs = { ...objet(o.champs) };
  const saisies = { ...objet(champs[CLE_SAISIES]) };
  for (const cle of cles) { delete champs[cle]; delete saisies[cle]; }
  champs[CLE_SAISIES] = saisies;
  const comp = complementsChamps({ champs, pecs: o.pecs, factures: o.factures });
  return Object.fromEntries(cles.filter((cle) => comp[cle]).map((cle) => [cle, comp[cle].valeur]));
}

// ---------------------------------------------------------------- Onglet Prise en charge

const ETAT_DEMANDE: Record<string, string> = {
  a_envoyer: "À envoyer", envoyee: "Envoyée", accordee: "Accordée", refusee: "Refusée",
  annulation_demandee: "Annulation demandée", annulee: "Annulée",
};

/** La date d'envoi d'une demande : celle de sa preuve de dépôt, sinon celle où l'envoi a été constaté. */
function envoyeeLe(p: DemandeDetail): string {
  const d = objet(p.details);
  const preuve = texte(objet(d.preuve).date);
  if (preuve) return preuve;
  return d.etat_envoi === "envoye" ? texte(d.etat_envoi_le) : "";
}

/**
 * Ce que l'onglet Prise en charge montre autour des champs : avant, la demande (état, date d'envoi, montant demandé) ;
 * après, le refus et son motif. L'accord (n°, date, montant, validité) est dans les champs eux-mêmes.
 */
export function lignesDemande(o: { champs: unknown; pecs?: readonly DemandeDetail[] | null }): { avant: LigneInfo[]; apres: LigneInfo[] } {
  const champs = objet(o.champs);
  const p = demandePrincipale(o.pecs);
  const couverture = texte(objet(champs.vente).couverture);
  const avant: LigneInfo[] = couverture ? [{ label: "Couverture", valeur: couverture }] : [];
  if (!p) {
    avant.push({ label: "Demande", valeur: "aucune demande enregistrée", absent: true });
    return { avant, apres: [] };
  }
  const nom = nomDemande(p);
  avant.push({ label: "Demande", valeur: `${ETAT_DEMANDE[p.statut] ?? p.statut}${nom ? ` · ${nom}` : ""}` });
  avant.push(p.statut === "a_envoyer" ? { label: "Demandée le", valeur: "pas encore envoyée", absent: true } : ligne("Demandée le", date(envoyeeLe(p))));
  avant.push(ligne("Montant demandé", montant(p.montant_demande)));
  const apres = p.statut === "refusee" ? [ligne("Motif du refus", texte(p.motif))] : [];
  return { avant, apres };
}

// ---------------------------------------------------------------- Onglet Facturation

const ENVOI_PAR_STATUT: Record<string, string> = {
  envoyee: "Envoyée", payee: "Envoyée et payée", payee_partiel: "Envoyée, payée en partie", en_retard: "Envoyée, paiement en retard",
};
/** L'envoi de la facture du dossier, d'après la facture enregistrée ; inconnu = « à compléter ». */
export function envoiDeLaFacture(factures: readonly FactureDetail[] | null | undefined): LigneInfo {
  const f = factureActive(factures);
  const label = "Envoi de la facture";
  if (!f) return ligne(label, "");
  const e = envoiMutuelle(f.details);
  if (e) return { label, valeur: e.valeur, ...(e.detail ? { detail: e.detail } : {}) };
  return ligne(label, ENVOI_PAR_STATUT[f.statut] ?? "");
}

// ---------------------------------------------------------------- Commande, et « Où en est le dossier »

export type EtatCommande = "a_commander" | "commandee" | "recue" | "annulee";
export type FaitCommande = { etat: EtatCommande; texte: string } | null;

/** Ce que le dossier produit : « les lentilles », « les verres » (lunettes), sinon « l'équipement ». */
export function produitDuDossier(type: string | null | undefined): string {
  const genre = genreDuDossier(type);
  return genre === "lentilles" ? "les lentilles" : genre === "lunettes" ? "les verres" : "l’équipement";
}

/** Où en est la commande, d'après les champs du dossier (statut, n°, fournisseur, dates) et le suivi de la vente. */
export function faitCommande(champsDossier: unknown, type?: string | null): FaitCommande {
  const champs = objet(champsDossier);
  const statut = sansAccent(texte(champs.statut_commande));
  const n = texte(champs.numero_commande) || preuveDeCommande(champs) || "";
  const numero = n ? ` n° ${n}` : "";
  const fournisseur = texte(champs.fournisseur);
  const quand = (v: unknown) => { const j = date(v); return j === A_COMPLETER ? "" : ` le ${j}`; };
  if (statut === "a commander") return { etat: "a_commander", texte: `${produitDuDossier(type).replace(/^les |^l’/, "")} à commander` };
  if (statut === "annulee") return { etat: "annulee", texte: `commande${numero} annulée` };
  if (statut === "recue") return { etat: "recue", texte: `commande${numero} reçue${quand(champs.date_livraison)}` };
  if (statut === "commandee" || n) {
    const livraison = quand(champs.date_livraison);
    return { etat: "commandee", texte: `commande${numero}${fournisseur ? ` chez ${fournisseur}` : ""} passée${quand(champs.date_commande)}${livraison ? `, livraison prévue${livraison}` : ""}` };
  }
  return null;
}

/** Un accord est-il connu (demande accordée, ou montant / date de l'accord notés dans la fiche) ? */
export function accordConnu(champsDossier: unknown, pecs?: readonly DemandeDetail[] | null): boolean {
  const champs = objet(champsDossier);
  return (pecs ?? []).some((p) => p.statut === "accordee") || !!texte(champs.montant_accorde) || !!texte(champs.date_accord);
}

/**
 * Le fait que les champs ajoutent à « État », quand ni facture ni demande ne le disent déjà : la facture notée
 * (n°, date), sinon la commande, sinon l'accord noté. "" : rien.
 */
export function faitDesChamps(champsDossier: unknown, type?: string | null): string {
  const champs = objet(champsDossier);
  const nFacture = texte(champs.numero_facture);
  if (nFacture) { const j = date(champs.date_facture); return `facture n° ${nFacture}${j === A_COMPLETER ? "" : ` du ${j}`}`; }
  const c = faitCommande(champs, type);
  if (c) return c.texte;
  if (texte(champs.montant_accorde) || texte(champs.date_accord)) {
    const n = texte(champs.numero_pec);
    const m = texte(champs.montant_accorde) ? montant(champs.montant_accorde) : "";
    return `accord reçu${n ? ` (n° ${n})` : ""}${m ? ` pour ${m}` : ""}`;
  }
  return "";
}

const RANG: Readonly<Record<string, number>> = { processus: 0, pec_a_faire: 1, devis: 2, commande: 3, a_facturer: 4, facture: 5 };

/**
 * La prochaine action que les champs du dossier imposent, ou null (l'étape décide alors, comme avant) :
 * - « À commander » noté : « Commander les lentilles » (avec « l'accord est reçu » quand il l'est) ;
 * - accord reçu, rien sur la commande, dossier pas plus loin que « Devis » : « Commander … : l'accord est reçu. » ;
 * - commande passée, pas encore reçue (dossier pas plus loin que « Commandé ») : « Attendre la livraison … » ;
 * - commande reçue, aucune facture (ni enregistrée, ni notée) : « Faire la facture : la commande est reçue. »
 * Rien pour un dossier payé, clos, sans suite ou en attente de document. Un accord ne vaut jamais commande.
 */
export function actionDesChamps(o: {
  etape: string; type?: string | null; champs: unknown; pecs?: readonly DemandeDetail[] | null; factures?: readonly FactureDetail[] | null;
}): string | null {
  const rang = RANG[o.etape];
  if (rang === undefined) return null;
  const champs = objet(o.champs);
  const c = faitCommande(champs, o.type);
  const accord = accordConnu(champs, o.pecs);
  const produit = produitDuDossier(o.type);
  const commander = `Commander ${produit}${accord ? " : l’accord est reçu" : ""}.`;
  if (c?.etat === "a_commander" && rang <= RANG.a_facturer) return commander;
  if (!c && accord && rang <= RANG.devis) return commander;
  if (c?.etat === "commandee" && rang <= RANG.commande) {
    const j = date(champs.date_livraison);
    return `Attendre la livraison${j === A_COMPLETER ? "" : ` prévue le ${j}`}.`;
  }
  if (c?.etat === "recue" && rang <= RANG.a_facturer && !factureActive(o.factures) && !texte(champs.numero_facture)) return "Faire la facture : la commande est reçue.";
  return null;
}
