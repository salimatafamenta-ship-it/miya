// « À facturer » quelques jours après l'accord (demande de l'opticienne du 24/12 : « programmation « À facturer »
// (7 jours après l'accord, selon la règle du magasin) »). C'est le SITE qui le fait, à son passage horaire
// (app/api/cron/route.ts → lib/a-facturer-apres-accord-serveur.ts) : le robot n'a rien à programmer.
//
// Règle : « Quand classer un dossier À facturer ? » = « Quelques jours après l'accord (du lundi au vendredi) » et
// « Combien de jours après l'accord ? » (inscription du magasin, relues par habitudesVente). Une vente qui a son propre
// choix (Nouvelle vente, « Quand classer dans À facturer ? », champs.vente.fiche.apresAccord.classement) le garde : il
// passe devant celui du magasin. Les autres réponses (dès l'accord, à réception, à une date, sur autorisation, autre
// condition) ne sont pas faites ici : elles gardent leur fonctionnement d'avant.
//
// Garde-fous : seulement un dossier pas encore « À facturer » (ni plus loin, ni clos, ni sans suite, ni en attente de
// document), sans facture faite, dont l'accord est reçu et daté ; le N-ième jour du lundi au vendredi après l'accord,
// une seule fois (champs.a_facturer_auto) ; jamais si l'opticien a changé l'étape lui-même depuis l'accord. Un accord ne
// vaut ni commande ni facture : le classement n'émet aucune facture. Fonctions pures, testées dans
// tests/a-facturer-apres-accord.test.ts.
import { lireDate } from "./champs-dossier";
import { ETAPE_LIBELLE } from "./dossiers";
import { habitudesVente } from "./vente-habitudes";

/** Où la marque du classement fait par Miya est gardée dans `dossiers.champs` (clé réservée : une seule fois). */
export const CLE_A_FACTURER_AUTO = "a_facturer_auto";
/** Les étapes d'avant « À facturer » : seules celles-ci peuvent y passer. */
export const ETAPES_AVANT_A_FACTURER = ["processus", "pec_a_faire", "devis", "commande"] as const;
/**
 * Rattrapage : un passage horaire manqué (site indisponible) est rattrapé dans les jours qui suivent ; au-delà, le
 * dossier n'est plus déplacé d'office (un ancien dossier n'est jamais déplacé en masse le jour de la mise en ligne).
 */
export const RATTRAPAGE_JOURS = 15;
/** Factures sans effet : elles ne disent pas que le dossier est déjà facturé. */
const FACTURES_SANS_EFFET = ["brouillon", "annulee"];
/** Demandes refusées ou annulées : sans demande accordée, l'accord ne vaut plus. */
const DEMANDES_FERMEES = ["refusee", "annulee", "annulation_demandee"];
/** La correction écrite par « Changer d'étape » et le glisser-déposer (changerEtape, app/espace/actions.ts). */
const CORRECTION_ETAPE = "Correction — Étape :";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/** Le jour (AAAA-MM-JJ) d'un instant, heure de Paris ; null s'il ne se lit pas. */
export function jourParis(v: unknown): string | null {
  const d = v instanceof Date ? v : new Date(texte(v));
  return Number.isNaN(d.getTime()) ? null : new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(d);
}

/** « 2026-12-14 » → « 14/12/2026 ». */
const jjmmaaaa = (jour: string) => `${jour.slice(8, 10)}/${jour.slice(5, 7)}/${jour.slice(0, 4)}`;

/** Le N-ième jour du lundi au vendredi après ce jour (N = 0 : le jour même). */
export function jourOuvreApres(jour: string, n: number): string {
  const d = new Date(`${jour}T12:00:00Z`);
  for (let reste = Math.max(0, Math.floor(n)); reste > 0;) {
    d.setUTCDate(d.getUTCDate() + 1);
    const j = d.getUTCDay();
    if (j !== 0 && j !== 6) reste--;
  }
  return d.toISOString().slice(0, 10);
}

/** Nombre de jours entre deux jours AAAA-MM-JJ (b − a). */
const ecartJours = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

export type RegleAFacturer = { jours: number; source: "magasin" | "vente" };

const nombreDeJours = (v: unknown) => (/^\d{1,2}$/.test(texte(v)) ? Number(texte(v)) : null);

/** La règle du magasin seule (« Quelques jours après l'accord » avec un nombre de jours), ou null. */
export function regleDuMagasin(parametres: Record<string, unknown> | null | undefined): RegleAFacturer | null {
  const c = habitudesVente(parametres).classement;
  const jours = c.quand === "jours" ? nombreDeJours(c.valeur) : null;
  return jours === null ? null : { jours, source: "magasin" };
}

/**
 * La règle qui vaut pour ce dossier : le choix de sa vente s'il y en a un (« Dans X jours » : celle-ci ; un autre
 * choix : aucune, la vente a choisi autre chose), sinon celle du magasin. null : rien à faire pour ce dossier.
 */
export function regleAFacturer(parametres: Record<string, unknown> | null | undefined, champsDossier: unknown): RegleAFacturer | null {
  const c = objet(objet(objet(objet(objet(champsDossier).vente).fiche).apresAccord).classement);
  const quand = texte(c.quand);
  if (quand) {
    const jours = quand === "jours" ? nombreDeJours(c.valeur) : null;
    return jours === null ? null : { jours, source: "vente" };
  }
  return regleDuMagasin(parametres);
}

export type DemandeAccord = { statut?: string | null; updated_at?: string | null };
export type AccordDuDossier = { jour: string; source: "champ" | "vente" | "demande" };

/**
 * L'accord reçu et sa date : la date lue sur l'accord (champ « Date de l'accord »), sinon celle notée à la vente
 * (« Accord reçu le »), sinon le jour où la demande accordée a été enregistrée (la plus récente). Une demande refusée
 * ou annulée, sans aucune demande accordée : pas d'accord. null : pas d'accord connu, ou pas de date.
 */
export function accordDuDossier(champsDossier: unknown, pecs: readonly DemandeAccord[]): AccordDuDossier | null {
  const champs = objet(champsDossier);
  const accordees = pecs.filter((p) => texte(p.statut) === "accordee");
  if (!accordees.length && pecs.some((p) => DEMANDES_FERMEES.includes(texte(p.statut)))) return null;
  const champ = lireDate(champs.date_accord);
  if (champ) return { jour: champ, source: "champ" };
  const vente = lireDate(objet(objet(objet(champs.vente).fiche).accord).date);
  if (vente) return { jour: vente, source: "vente" };
  const jours = accordees.map((p) => jourParis(p.updated_at)).filter((j): j is string => !!j).sort();
  return jours.length ? { jour: jours[jours.length - 1], source: "demande" } : null;
}

export type CorrectionLue = { texte?: string | null; created_at?: string | null };

/**
 * L'opticien a-t-il changé l'étape lui-même depuis le jour de l'accord ? (« Changer d'étape », glisser-déposer :
 * correction « Correction — Étape : … » ; conversation du dossier : champs.etape_changee.) Ce jour-là compte.
 */
export function etapeChangeeDepuis(jourAccord: string, champsDossier: unknown, corrections: readonly CorrectionLue[]): boolean {
  const depuis = (v: unknown) => { const j = jourParis(v); return !!j && j >= jourAccord; };
  if (corrections.some((c) => texte(c.texte).startsWith(CORRECTION_ETAPE) && depuis(c.created_at))) return true;
  const marque = objet(objet(champsDossier).etape_changee);
  return (marque.par === "opticien" || marque.par === "conversation") && depuis(marque.le);
}

export type FactureLue = { statut?: string | null };
export type DossierAFacturer = {
  etape: string | null | undefined;
  champs: unknown;
  pecs: readonly DemandeAccord[];
  factures: readonly FactureLue[];
  corrections: readonly CorrectionLue[];
};
export type MarqueAFacturer = { le: string; accord: string; jours: number; source: RegleAFacturer["source"]; de: string };
export type RaisonSansClassement = "etape" | "deja" | "facture" | "regle" | "accord" | "pas_encore" | "trop_ancien" | "manuel";
export type DecisionAFacturer =
  | { classer: true; jour: string; note: string; marque: MarqueAFacturer }
  | { classer: false; raison: RaisonSansClassement; jour?: string };

/** « 7 jours » / « 1 jour ». */
const jours = (n: number) => `${n} jour${n > 1 ? "s" : ""}`;

/**
 * Faut-il passer ce dossier à « À facturer » maintenant ? Le jour venu (N-ième jour du lundi au vendredi après
 * l'accord, heure de Paris) ou dans les RATTRAPAGE_JOURS qui suivent ; une seule fois ; jamais un dossier déjà
 * « À facturer » ou plus loin, clos, sans suite, en attente de document, déjà facturé, ni un dossier dont l'opticien
 * a changé l'étape lui-même depuis l'accord.
 */
export function decisionAFacturer(d: DossierAFacturer, regle: RegleAFacturer | null, maintenant: Date): DecisionAFacturer {
  const etape = texte(d.etape);
  if (!(ETAPES_AVANT_A_FACTURER as readonly string[]).includes(etape)) return { classer: false, raison: "etape" };
  const champs = objet(d.champs);
  if (champs[CLE_A_FACTURER_AUTO] !== undefined && champs[CLE_A_FACTURER_AUTO] !== null) return { classer: false, raison: "deja" };
  if (texte(champs.numero_facture) || d.factures.some((f) => !FACTURES_SANS_EFFET.includes(texte(f.statut) || "brouillon"))) return { classer: false, raison: "facture" };
  if (!regle) return { classer: false, raison: "regle" };
  const accord = accordDuDossier(champs, d.pecs);
  if (!accord) return { classer: false, raison: "accord" };
  const jour = jourOuvreApres(accord.jour, regle.jours);
  const aujourdhui = jourParis(maintenant);
  if (!aujourdhui || aujourdhui < jour) return { classer: false, raison: "pas_encore", jour };
  if (ecartJours(jour, aujourdhui) > RATTRAPAGE_JOURS) return { classer: false, raison: "trop_ancien", jour };
  if (etapeChangeeDepuis(accord.jour, champs, d.corrections)) return { classer: false, raison: "manuel", jour };
  const selon = regle.source === "vente" ? "choix de cette vente" : "règle du magasin";
  return {
    classer: true, jour,
    note: `Étape : ${ETAPE_LIBELLE[etape] ?? etape} → ${ETAPE_LIBELLE.a_facturer} (${jours(regle.jours)} après l'accord du ${jjmmaaaa(accord.jour)}, ` +
      `du lundi au vendredi : ${selon}). Miya l'a classé d'elle-même ; aucune facture n'est émise.`,
    marque: { le: maintenant.toISOString(), accord: accord.jour, jours: regle.jours, source: regle.source, de: etape },
  };
}

/**
 * Les champs du dossier avec la marque du classement (les autres clés restent telles quelles). La marque empêche un
 * second classement, même si l'opticien remet ensuite le dossier à une étape d'avant.
 */
export function champsAvecClassement(champs: unknown, marque: MarqueAFacturer): Record<string, unknown> {
  return { ...objet(champs), [CLE_A_FACTURER_AUTO]: marque };
}
