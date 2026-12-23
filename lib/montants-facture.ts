// Les montants d'une facture faite dans le logiciel du magasin (23/12 : les factures faites par Miya restaient à
// « 0,00 € · Montant à compléter » alors que la fiche du dossier avait tous les montants ; « En attente de paiement »
// du tableau de bord ne les comptait donc pas). Dans l'ordre de confiance :
// (a) les montants que la mission a lus sur la facture elle-même (`resultat.montants_facture`, lib/robot-resultat.ts),
//     contrôlés comme (b) : part mutuelle lue différente du montant accordé par la mission, de celle déjà connue sur la
//     facture ou de celle de la fiche, total ou part différents de la fiche (si la fiche vaut pour cette vente) : (a)
//     n'est pas pris, (b) le remplace s'il est lui-même valable, sinon « Montant à compléter » (incohérents) ;
// (b) les montants de la fiche du dossier (`montant_total`, `part_mutuelle`, `part_secu`, `reste_a_charge`), quelle que
//     soit leur date d'écriture (saisis à la vente, par l'opticien ou notés par Miya), SAUF :
//     - signe clair qu'ils viennent d'une autre vente : un « Changer de tâche » (vente rouverte sur le dossier, qui garde
//       les champs de l'ancienne vente, lib/changer-tache.ts) les sépare de la facture, sans nouvelle écriture depuis ;
//     - dossier avec un « Changer de tâche » et un montant sans aucune trace d'écriture (écrit par l'assistant qui lit un
//       document, historique tronqué, ancienne version) : sa vente est inconnue, rien n'est affirmé ;
//     - incohérence : parts très différentes du total, part mutuelle différente du montant accordé rendu par la mission
//       ou de celle déjà connue sur la facture.
// Sinon « Montant à compléter », avec la raison. Aucun montant n'est deviné ni recalculé.
// Facture enregistrée par l'opticien avec son montant (controleFactureSaisie) : jamais son total ni sa part mutuelle ;
// seulement la part Sécu et le reste à charge restés à 0, si la fiche dit exactement le même total et la même part
// mutuelle ; un total ou une part mutuelle différents de la fiche sont signalés « à vérifier ».
// Fonctions pures, testées dans tests/montants-facture.test.ts et tests/montants-facture-controles.test.ts.
import { montantRendu, montantsFactureRendus } from "./robot-resultat";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const instant = (v: unknown) => { const n = Date.parse(texte(v)); return Number.isFinite(n) ? n : null; };

/** Les montants retenus pour une facture : un total TTC connu, et chaque part connue ou null. */
export type MontantsFacture = { montantTtc: number; partMutuelle: number | null; partSecu: number | null; resteACharge: number | null };

/** Pourquoi le montant reste à compléter. */
export type RaisonACompleter = "aucun_montant" | "sans_total" | "autre_vente" | "non_dates" | "incoherents";

/** Ce qui s'affiche après « Montant à compléter » (page Factures). */
export const RAISONS_A_COMPLETER: Record<RaisonACompleter, string> = {
  aucun_montant: "aucun montant dans le dossier",
  sans_total: "pas de total TTC dans le dossier",
  autre_vente: "montants d'une autre vente",
  non_dates: "montants non datés depuis le changement de vente",
  incoherents: "montants incohérents (dossier, facture ou accord)",
};

/** La raison lisible d'une facture à compléter (`details.montant_raison`), ou "" si elle n'est pas connue. */
export function raisonACompleter(details: unknown): string {
  const r = texte(objet(details).montant_raison);
  return r in RAISONS_A_COMPLETER ? RAISONS_A_COMPLETER[r as RaisonACompleter] : "";
}

/**
 * Montants retenus (`source` : lus sur la facture, ou repris de la fiche du dossier), ou la raison qui les laisse à
 * compléter. `raison: null` : la fiche du dossier n'a pas pu être lue (rien n'est affirmé, pas même une raison).
 */
export type MontantsRetenus =
  | { montants: MontantsFacture; source: "facture" | "dossier" }
  | { raison: RaisonACompleter | null; detail?: string };

/**
 * Écart accepté entre le total et la somme des parts : les arrondis au centime de parts saisies à la main. Au-delà, les
 * parts sont « très différentes » du total et rien n'est repris.
 */
export const ECART_TOLERE_EUROS = 1;
/** Deux montants « égaux » (part mutuelle et montant accordé) : au centime près. */
const CENTIME = 0.005;

/** Les champs de la fiche du dossier qui portent les montants de la facture. */
export const CHAMPS_MONTANTS = ["montant_total", "part_mutuelle", "part_secu", "reste_a_charge"] as const;
type CleMontant = (typeof CHAMPS_MONTANTS)[number];

/**
 * Les parts sont-elles cohérentes avec le total ? Chaque part au plus le total ; les trois parts connues : leur somme
 * vaut le total (à ECART_TOLERE_EUROS près) ; sinon les parts connues ne dépassent pas le total.
 */
export function partsCoherentes(m: MontantsFacture): boolean {
  const parts = [m.partMutuelle, m.partSecu, m.resteACharge];
  if (parts.some((p) => p != null && p > m.montantTtc + ECART_TOLERE_EUROS)) return false;
  const connues = parts.filter((p): p is number => p != null);
  const somme = connues.reduce((s, p) => s + p, 0);
  return connues.length === 3 ? Math.abs(somme - m.montantTtc) <= ECART_TOLERE_EUROS : somme <= m.montantTtc + ECART_TOLERE_EUROS;
}

/** (a) Les montants lus sur la facture par la mission (`resultat.montants_facture`), s'ils sont lisibles et cohérents ; sinon null. */
export function montantsLusSurFacture(resultat: unknown): MontantsFacture | null {
  const r = objet(resultat);
  // Rien n'est parti (« Préparer sans envoyer ») : la facture n'existe pas
  if (r.etat_envoi === "prepare") return null;
  const lus = montantsFactureRendus(r.montants_facture);
  if (!lus) return null;
  const m: MontantsFacture = { montantTtc: lus.total_ttc, partMutuelle: lus.part_mutuelle, partSecu: lus.part_secu, resteACharge: lus.reste_a_charge };
  return partsCoherentes(m) ? m : null;
}

/** Un champ de montant de la fiche (« 272 », « 259,91 », 12) : positif ou nul, au centime ; vide ou illisible → null. */
const montantDuChamp = (v: unknown) => (typeof v === "string" && !v.trim() ? null : montantRendu(v));

/** Deux dates d'un même « Changer de tâche » (`vente.changement.le` et `remplacee_le`, écrites à la suite) : une minute au plus. */
const MEME_CHANGEMENT_MS = 60_000;

/**
 * Les « Changer de tâche » du dossier, du plus ancien au plus récent : la vente en cours (`vente.changement.le`) et
 * chaque vente remplacée (`ventes_precedentes[].remplacee_le`). Les deux dates d'un même changement n'en font qu'un.
 */
export function changementsDeVente(champs: unknown): number[] {
  const c = objet(champs);
  const dates = [instant(objet(objet(c.vente).changement).le),
    ...(Array.isArray(c.ventes_precedentes) ? c.ventes_precedentes : []).map((v) => instant(objet(v).remplacee_le))];
  const triees = dates.filter((d): d is number => d != null).sort((a, b) => a - b);
  return triees.filter((d, i) => i === 0 || d - triees[i - 1] > MEME_CHANGEMENT_MS);
}

/**
 * Quand ce montant a été écrit pour la dernière fois avec sa valeur actuelle : par Miya (`historique_champs`, hors
 * lecture gardée de côté) ou par l'opticien (`saisies_opticien`). null : aucune trace (saisi à la création de la vente,
 * ou par une ancienne version de Miya).
 */
export function ecritLe(champs: unknown, cle: CleMontant): number | null {
  const c = objet(champs);
  const actuel = montantDuChamp(c[cle]);
  if (actuel == null) return null;
  const memeValeur = (v: unknown) => { const n = montantDuChamp(v); return n != null && Math.abs(n - actuel) < CENTIME; };
  const dates = (Array.isArray(c.historique_champs) ? c.historique_champs : []).map(objet)
    .filter((h) => h.cle === cle && h.gardee !== true && memeValeur(h.apres)).map((h) => instant(h.le));
  const saisie = objet(objet(c.saisies_opticien)[cle]);
  if (memeValeur(saisie.valeur)) dates.push(instant(saisie.le));
  const connues = dates.filter((d): d is number => d != null);
  return connues.length ? Math.max(...connues) : null;
}

/** Le numéro de la vente (0 = la première) en cours à cet instant, entre les « Changer de tâche ». */
const venteA = (t: number, changements: readonly number[]) => changements.filter((c) => c <= t).length;

export type ContexteFacture = {
  /** Début de la mission qui a fait la facture, sinon l'enregistrement de la facture dans Miya : situe sa vente. */
  debut?: string | null;
  /** Montant accordé rendu par cette mission (`resultat.montant_accorde`). */
  montantAccorde?: unknown;
  /** Part mutuelle déjà connue sur la facture (colonne, ou montant pris en charge à saisir sur le portail). */
  partMutuelleConnue?: number | null;
};

/**
 * (b) Les montants de la fiche du dossier pour cette facture, ou la raison qui les laisse à compléter :
 * - aucun des quatre champs : « aucun montant dans le dossier » ; parts sans total : « pas de total TTC » ;
 * - un montant écrit pendant une autre vente que celle de la facture (les « Changer de tâche » les séparent) :
 *   « montants d'une autre vente » ;
 * - dossier avec un « Changer de tâche » et un montant sans trace d'écriture (sa vente est inconnue) : « montants non
 *   datés depuis le changement de vente », pour toutes les factures du dossier ;
 * - parts incohérentes avec le total (partsCoherentes), part mutuelle différente du montant accordé par la mission ou de
 *   celle déjà connue sur la facture : « montants incohérents ».
 */
export function montantsDeLaFiche(champs: unknown, ctx: ContexteFacture = {}): MontantsRetenus {
  const c = objet(champs);
  const brut = (cle: CleMontant) => c[cle] != null && String(c[cle]).trim() !== "";
  const presents = CHAMPS_MONTANTS.filter(brut);
  if (!presents.length) return { raison: "aucun_montant" };
  const changements = changementsDeVente(c);
  if (changements.length) {
    const debut = instant(ctx.debut);
    const vente = debut == null ? changements.length : venteA(debut, changements);
    const ecrits = presents.map((cle) => ({ cle, le: ecritLe(c, cle) }));
    const autre = ecrits.find((e) => e.le != null && venteA(e.le, changements) !== vente);
    if (autre) return { raison: "autre_vente", detail: `« ${autre.cle} » a été écrit pendant une autre vente que celle de la facture` };
    const sansDate = ecrits.find((e) => e.le == null);
    if (sansDate) return { raison: "non_dates", detail: `« ${sansDate.cle} » n'a aucune date d'écriture depuis le changement de vente` };
  }
  const total = montantDuChamp(c.montant_total);
  if (total == null || total <= 0) return { raison: "sans_total" };
  const m: MontantsFacture = { montantTtc: total, partMutuelle: montantDuChamp(c.part_mutuelle), partSecu: montantDuChamp(c.part_secu), resteACharge: montantDuChamp(c.reste_a_charge) };
  if (!partsCoherentes(m)) return { raison: "incoherents", detail: "la part mutuelle, la part Sécu et le reste à charge ne font pas le total" };
  const accorde = montantRendu(ctx.montantAccorde);
  if (m.partMutuelle != null && accorde != null && accorde > 0 && Math.abs(accorde - m.partMutuelle) > CENTIME) {
    return { raison: "incoherents", detail: "la part mutuelle n'est pas le montant accordé" };
  }
  const connue = ctx.partMutuelleConnue;
  if (m.partMutuelle != null && connue != null && connue > 0 && Math.abs(connue - m.partMutuelle) > CENTIME) {
    return { raison: "incoherents", detail: "la part mutuelle n'est pas celle déjà notée sur la facture" };
  }
  return { montants: m, source: "dossier" };
}

const differents = (a: number | null | undefined, b: number | null | undefined) => a != null && b != null && Math.abs(a - b) > CENTIME;

/**
 * Ce qui contredit les montants lus sur la facture (a), ou null : leur part mutuelle n'est pas le montant accordé rendu
 * par la mission, ni celle déjà connue sur la facture ; un montant de la fiche du dossier (seulement si elle vaut pour
 * cette facture : `fiche`) n'est pas le même. Un montant absent d'un côté ne contredit rien.
 */
export function ecartLuSurFacture(lus: MontantsFacture, ctx: { montantAccorde?: unknown; partMutuelleConnue?: number | null; fiche?: MontantsFacture | null }): string | null {
  const accorde = montantRendu(ctx.montantAccorde);
  if (accorde != null && accorde > 0 && differents(lus.partMutuelle, accorde)) return "la part mutuelle lue sur la facture n'est pas le montant accordé";
  const connue = ctx.partMutuelleConnue;
  if (connue != null && connue > 0 && differents(lus.partMutuelle, connue)) return "la part mutuelle lue sur la facture n'est pas celle déjà notée sur la facture";
  const f = ctx.fiche;
  if (f) {
    if (differents(lus.montantTtc, f.montantTtc)) return "le total lu sur la facture n'est pas celui du dossier";
    if (differents(lus.partMutuelle, f.partMutuelle)) return "la part mutuelle lue sur la facture n'est pas celle du dossier";
    if (differents(lus.partSecu, f.partSecu)) return "la part Sécu lue sur la facture n'est pas celle du dossier";
    if (differents(lus.resteACharge, f.resteACharge)) return "le reste à charge lu sur la facture n'est pas celui du dossier";
  }
  return null;
}

/**
 * Les montants d'une facture faite par Miya : (a) lus sur la facture par la mission, s'ils ne sont contredits par rien
 * (ecartLuSurFacture) ; sinon (b) la fiche du dossier, si elle est valable pour cette facture ; sinon « Montant à
 * compléter » avec la raison (montants lus contredits : « incohérents »). `champs` null (fiche illisible) et rien de lu
 * sur la facture : `raison: null`.
 */
export function montantsPourFacture(e: { resultat?: unknown; champs: unknown | null } & Omit<ContexteFacture, "montantAccorde">): MontantsRetenus {
  const montantAccorde = objet(e.resultat).montant_accorde;
  const fiche = e.champs == null ? null : montantsDeLaFiche(e.champs, { debut: e.debut, montantAccorde, partMutuelleConnue: e.partMutuelleConnue });
  const valable = fiche && "montants" in fiche ? fiche : null;
  const lus = montantsLusSurFacture(e.resultat);
  if (lus) {
    const ecart = ecartLuSurFacture(lus, { montantAccorde, partMutuelleConnue: e.partMutuelleConnue, fiche: valable?.montants ?? null });
    if (!ecart) return { montants: lus, source: "facture" };
    return valable ?? { raison: "incoherents", detail: ecart };
  }
  return fiche ?? { raison: null };
}

/** La part mutuelle déjà connue sur une facture : la colonne, sinon le montant pris en charge à saisir sur le portail. */
export function partMutuelleDeFacture(f: { part_mutuelle?: unknown; details?: unknown }): number | null {
  const colonne = montantRendu(f.part_mutuelle);
  if (colonne != null && colonne > 0) return colonne;
  const portail = montantRendu(objet(objet(f.details).portail).montant);
  return portail != null && portail > 0 ? portail : null;
}

/** « 272,00 € » (notes de la conversation). */
export const enEuros = (n: number) => `${n.toFixed(2).replace(".", ",")} €`;

// ---------------------------------------------------------------- Facture enregistrée par l'opticien avec son montant

/** Les parts qu'une facture enregistrée avec son montant peut recevoir de la fiche : jamais le total ni la part mutuelle. */
export type PartsAReprendre = Partial<Record<"part_secu" | "reste_a_charge", number>>;

/**
 * Le contrôle d'une facture enregistrée par l'opticien avec son montant (« Facture déjà faite dans le logiciel », dont
 * le formulaire n'a que le total et la part mutuelle), d'après la fiche du dossier valable pour sa vente (`fiche`,
 * montantsDeLaFiche) :
 * - total, ou part mutuelle saisie, différents de la fiche : un écart à vérifier (rien n'est complété) ;
 * - sinon, seulement si la fiche a la même part mutuelle (au centime), une part Sécu et un reste à charge connus, et que
 *   les trois font exactement le total : la part Sécu et le reste à charge restés à 0 (`dejaConnues` : déjà repris)
 *   sont repris de la fiche ;
 * - fiche non valable (aucun montant, autre vente, non datés, incohérente) : rien, pas même un écart.
 * Le total et la part mutuelle de la facture ne changent jamais.
 */
export function controleFactureSaisie(
  f: { montant_ttc?: unknown; part_mutuelle?: unknown; part_secu?: unknown; reste_a_charge?: unknown },
  fiche: MontantsRetenus, dejaConnues: readonly string[] = [],
): { ecart: { montantTtc?: number; partMutuelle?: number } | null; parts: PartsAReprendre } | null {
  if (!("montants" in fiche)) return null;
  const m = fiche.montants;
  const total = montantRendu(f.montant_ttc), mutuelle = montantRendu(f.part_mutuelle) ?? 0;
  if (total == null || total <= 0) return null;
  const ecart = {
    ...(differents(total, m.montantTtc) ? { montantTtc: m.montantTtc } : {}),
    ...(mutuelle > 0 && differents(mutuelle, m.partMutuelle) ? { partMutuelle: m.partMutuelle as number } : {}),
  };
  if (Object.keys(ecart).length) return { ecart, parts: {} };
  const parts: PartsAReprendre = {};
  const exacts = m.partMutuelle != null && !differents(mutuelle, m.partMutuelle) && m.partSecu != null && m.resteACharge != null
    && !differents(m.partMutuelle + m.partSecu + m.resteACharge, total);
  if (exacts) {
    if (!(Number(f.part_secu) > 0) && !dejaConnues.includes("part_secu")) parts.part_secu = m.partSecu as number;
    if (!(Number(f.reste_a_charge) > 0) && !dejaConnues.includes("reste_a_charge")) parts.reste_a_charge = m.resteACharge as number;
  }
  return { ecart: null, parts };
}

/** L'écart avec la fiche noté sur une facture (`details.ecart_dossier_total`, `details.ecart_dossier_mutuelle`), lisible ; "" sinon. */
export function ecartAVerifier(details: unknown): string {
  const d = objet(details);
  const total = montantRendu(d.ecart_dossier_total), mutuelle = montantRendu(d.ecart_dossier_mutuelle);
  const dits = [total != null ? `total ${enEuros(total)}` : "", mutuelle != null ? `part mutuelle ${enEuros(mutuelle)}` : ""].filter(Boolean);
  return dits.length ? `Écart à vérifier : le dossier dit ${dits.join(", ")}` : "";
}
