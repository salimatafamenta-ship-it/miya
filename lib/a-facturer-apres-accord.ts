// « À facturer » quelques jours après l'accord (demande de l'opticienne du 24/12 : « programmation « À facturer »
// (7 jours après l'accord, selon la règle du magasin) »). C'est le SITE qui le fait, à son passage horaire
// (app/api/cron/route.ts → lib/a-facturer-apres-accord-serveur.ts) : le robot n'a rien à programmer.
//
// Règle, de la plus récente à la plus générale :
// - la réponse « Dans X jours » donnée pour ce dossier en confiant « Ventes à facturer » (champs.reponses_taches,
//   lib/tache-questions.ts classement.quand / classement.jours), sauf si la vente a été changée depuis ;
// - le choix de la vente (Nouvelle vente, « Quand classer dans À facturer ? », champs.vente.fiche.apresAccord.classement) ;
// - la règle du magasin : « Quand classer un dossier À facturer ? » = « Quelques jours après l'accord (du lundi au
//   vendredi) » et « Combien de jours après l'accord ? » (inscription du magasin, relues par habitudesVente).
// Une autre réponse (dès l'accord, à réception, sur consigne…) n'est pas faite ici : elle garde son fonctionnement d'avant.
//
// Garde-fous : seulement un dossier pas encore « À facturer » (ni plus loin, ni clos, ni sans suite, ni en attente de
// document), sans facture faite (ni notée à la vente), dont l'accord est reçu et daté ; le N-ième jour du lundi au vendredi après l'accord,
// une seule fois par accord (champs.a_facturer_auto) ; jamais si l'opticien a fait reculer l'étape ou changé de tâche
// depuis l'accord (son choix reste) ; jamais tant qu'une mission du dossier tourne, attend, ou s'est arrêtée sans être
// réglée (une commande en échec ne doit jamais devenir « réglée » parce que le dossier passe « À facturer » : un accord
// ne vaut ni commande ni facture). Le classement n'émet aucune facture : la facturation est lancée ensuite, à part,
// selon « Facturer le dossier » et les choix de la vente (lib/facturation-apres-classement.ts). Fonctions pures,
// testées dans tests/a-facturer-apres-accord.test.ts.
import { lireDate } from "./champs-dossier";
import { ETAPES, ETAPE_LIBELLE } from "./dossiers";
import { missionReglee, type MissionAReglee } from "./fiche-dossier";
import { habitudesVente } from "./vente-habitudes";

/** Où la marque du classement fait par Miya est gardée dans `dossiers.champs` (clé réservée : une seule fois par accord). */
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
export const CORRECTION_ETAPE = "Correction — Étape :";
/** Missions finies : elles ne retiennent jamais le classement. */
const MISSIONS_FINIES = ["terminee", "annulee"];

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

export type RegleAFacturer = { jours: number; source: "magasin" | "vente" | "tache" };

const nombreDeJours = (v: unknown) => (/^\d{1,2}$/.test(texte(v)) ? Number(texte(v)) : null);

/** La règle du magasin seule (« Quelques jours après l'accord » avec un nombre de jours), ou null. */
export function regleDuMagasin(parametres: Record<string, unknown> | null | undefined): RegleAFacturer | null {
  const c = habitudesVente(parametres).classement;
  const jours = c.quand === "jours" ? nombreDeJours(c.valeur) : null;
  return jours === null ? null : { jours, source: "magasin" };
}

/** Une réponse de tâche gardée dans le dossier : { valeur, date } (lib/tache-serveur.ts retenirReponses) ou la valeur seule. */
const reponseGardee = (champs: Record<string, unknown>, id: string): { valeur: string; date: string | null } => {
  const v = objet(champs.reponses_taches)[id];
  const o = objet(v);
  return { valeur: texte(v && typeof v === "object" ? o.valeur : v), date: lireDate(o.date) };
};

/**
 * La réponse « Quand classer cette vente dans « À facturer » ? » donnée en confiant « Ventes à facturer » pour ce
 * dossier : « Dans X jours » avec son nombre de jours, une autre réponse (« Dès accord », « À réception complète »,
 * « Sur consigne » : Miya ne classe rien d'elle-même), ou null (aucune réponse utilisable). Une réponse plus ancienne que
 * la vente actuelle (« Changer de tâche » fait depuis) ne compte plus.
 */
export function reponseTacheClassement(champsDossier: unknown): { jours: number | null } | null {
  const champs = objet(champsDossier);
  const quand = reponseGardee(champs, "classement.quand");
  if (!quand.valeur) return null;
  const venteDu = jourParis(objet(objet(champs.vente).changement).le);
  if (venteDu && (!quand.date || quand.date < venteDu)) return null;
  if (/dans\s*x\s*jours|quelques\s+jours/i.test(quand.valeur)) {
    const jours = nombreDeJours(reponseGardee(champs, "classement.jours").valeur);
    // « Dans X jours » sans nombre : rien de nouveau, la vente ou le magasin disent combien
    return jours === null ? null : { jours };
  }
  return { jours: null };
}

/**
 * La règle qui vaut pour ce dossier : la réponse de la tâche « Ventes à facturer » s'il y en a une (« Dans X jours » :
 * celle-ci ; une autre réponse : aucune), sinon le choix de sa vente (« Dans X jours » : celle-ci ; un autre choix :
 * aucune), sinon celle du magasin. null : rien à faire pour ce dossier.
 */
export function regleAFacturer(parametres: Record<string, unknown> | null | undefined, champsDossier: unknown): RegleAFacturer | null {
  const tache = reponseTacheClassement(champsDossier);
  if (tache) return tache.jours === null ? null : { jours: tache.jours, source: "tache" };
  const c = objet(objet(objet(objet(objet(champsDossier).vente).fiche).apresAccord).classement);
  const quand = texte(c.quand);
  if (quand) {
    const jours = quand === "jours" ? nombreDeJours(c.valeur) : null;
    return jours === null ? null : { jours, source: "vente" };
  }
  return regleDuMagasin(parametres);
}

/**
 * Ce que le robot lit pour un dossier dont Miya fait elle-même le classement (worker/robot.ts, premier message de la
 * mission) : il ne programme rien et ne change pas l'étape pour ça. null quand aucune règle ne vaut pour ce dossier
 * (le robot suit alors les consignes du magasin et de la vente, comme avant).
 */
export function consigneClassementPourRobot(parametres: Record<string, unknown> | null | undefined, champsDossier: unknown): string | null {
  const r = regleAFacturer(parametres, champsDossier);
  if (!r) return null;
  const selon = r.source === "tache" ? "réponse donnée pour ce dossier" : r.source === "vente" ? "choix de la vente" : "règle du magasin";
  return `Classement « À facturer » de ce dossier : Miya le fait toute seule ${r.jours} jour${r.jours > 1 ? "s" : ""} du lundi au vendredi ` +
    `après l'accord (${selon}). Tu n'as rien à programmer, ni dans Miya ni dans le logiciel, et tu ne changes pas l'étape du dossier pour ça.`;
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

/** L'étape d'un libellé affiché (« Commandé » → commande), ou null. */
const etapeDuLibelle = (libelle: string): string | null =>
  Object.entries(ETAPE_LIBELLE).find(([, l]) => l === libelle)?.[0] ?? ((ETAPES as readonly string[]).includes(libelle) ? libelle : null);

/**
 * Le changement va-t-il en arrière (« Commandé » → « Devis », « Devis » → « En attente de document », « À facturer » →
 * « Commandé ») ? Une étape inconnue compte comme un retour en arrière : dans le doute, Miya ne classe pas.
 */
export function etapeRecule(de: string | null | undefined, vers: string | null | undefined): boolean {
  const rang = (e: string | null | undefined) => (ETAPES as readonly string[]).indexOf(texte(e));
  const a = rang(de), b = rang(vers);
  return a < 0 || b < 0 || b <= a;
}

/** « Correction — Étape : « Commandé » → « Devis ». » → { de: "commande", vers: "devis" } (null si illisible). */
export function changementDeLaCorrection(t: string): { de: string | null; vers: string | null } {
  const m = /« ([^»]*) » → « ([^»]*) »/.exec(t);
  return m ? { de: etapeDuLibelle(m[1].trim()), vers: etapeDuLibelle(m[2].trim()) } : { de: null, vers: null };
}

/**
 * L'opticien a-t-il repris la main sur l'étape depuis le jour de l'accord (ce jour-là compte) ? Oui s'il l'a fait
 * reculer (« Changer d'étape », glisser-déposer : correction « Correction — Étape : … » ; conversation :
 * champs.etape_changee), ou s'il a changé de tâche (« Changer de tâche » : champs.vente.changement.le, et
 * champs.ventes_precedentes[].remplacee_le). Un passage en
 * avant (« Devis » → « Commandé » après avoir commandé) ne l'empêche pas : il suit le même chemin que la règle.
 */
export function etapeChangeeDepuis(jourAccord: string, champsDossier: unknown, corrections: readonly CorrectionLue[]): boolean {
  const depuis = (v: unknown) => { const j = jourParis(v); return !!j && j >= jourAccord; };
  const champs = objet(champsDossier);
  if (corrections.some((c) => {
    const t = texte(c.texte);
    if (!t.startsWith(CORRECTION_ETAPE) || !depuis(c.created_at)) return false;
    const { de, vers } = changementDeLaCorrection(t);
    return etapeRecule(de, vers);
  })) return true;
  const marque = objet(champs.etape_changee);
  if ((marque.par === "opticien" || marque.par === "conversation") && depuis(marque.le) && etapeRecule(texte(marque.de), texte(marque.vers))) return true;
  // « Changer de tâche » : la vente actuelle le note (vente.changement.le), l'ancienne vente aussi (remplacee_le)
  if (depuis(objet(objet(champs.vente).changement).le)) return true;
  return Array.isArray(champs.ventes_precedentes) && champs.ventes_precedentes.some((v) => depuis(objet(v).remplacee_le));
}

/** Une mission du dossier, telle que le passage horaire la lit (colonnes de missionReglee, lib/missions-reglees.ts). */
export type MissionLue = MissionAReglee & { id?: string };

/**
 * La mission qui retient le classement, ou null : une mission qui tourne, attend son tour, une validation ou sa date ;
 * ou une mission arrêtée (échec, besoin de vous, attente de document, pause) que rien n'a réglée à l'étape actuelle.
 * Passer le dossier « À facturer » la ferait voir comme réglée (une commande dépassée par l'étape, lib/fiche-dossier.ts
 * ETAPE_QUI_REGLE) et fermerait sa tâche dans « À traiter » : l'opticien doit d'abord la régler.
 */
export function missionQuiRetient(missions: readonly MissionLue[], etape: string): MissionLue | null {
  return missions.find((m) => {
    if (MISSIONS_FINIES.includes(texte(m.statut))) return false;
    return !missionReglee(m, { etape, factures: [] });
  }) ?? null;
}

export type FactureLue = { statut?: string | null };

/**
 * Une facture déjà faite, notée à la vente (« Facture existante » de Nouvelle vente : n° de facture, date de la
 * facture ou « Facture envoyée à la mutuelle ? » répondu) : la vente dit que la facture existe dans le logiciel.
 * Rend son n° ("" s'il n'est pas noté), ou null si la vente n'en dit rien.
 */
export function factureNoteeALaVente(champsDossier: unknown): string | null {
  const f = objet(objet(objet(objet(champsDossier).vente).fiche).facture);
  const numero = texte(f.numero);
  return (numero || texte(f.date) || ["oui", "non"].includes(texte(f.envoyee))) ? numero : null;
}

export type DossierAFacturer = {
  etape: string | null | undefined;
  champs: unknown;
  pecs: readonly DemandeAccord[];
  factures: readonly FactureLue[];
  corrections: readonly CorrectionLue[];
  /** Les missions du dossier pas encore finies (au moins) ; [] : aucune. */
  missions: readonly MissionLue[];
};
export type MarqueAFacturer = { le: string; accord: string; jours: number; source: RegleAFacturer["source"]; de: string };
export type RaisonSansClassement = "etape" | "deja" | "facture" | "regle" | "accord" | "pas_encore" | "trop_ancien" | "manuel" | "mission";
export type DecisionAFacturer =
  | { classer: true; jour: string; note: string; marque: MarqueAFacturer }
  | { classer: false; raison: RaisonSansClassement; jour?: string };

/** « 7 jours » / « 1 jour ». */
const jours = (n: number) => `${n} jour${n > 1 ? "s" : ""}`;

/**
 * La marque d'un classement déjà fait pour cet accord ? Une marque sans date d'accord (illisible) compte aussi : une
 * seule fois. Un nouvel accord (date différente, après un changement de tâche par exemple) peut être classé à son tour.
 */
const dejaClasse = (champs: Record<string, unknown>, jourAccord: string) => {
  const m = champs[CLE_A_FACTURER_AUTO];
  if (m === undefined || m === null) return false;
  const accord = lireDate(objet(m).accord);
  return !accord || accord === jourAccord;
};

/**
 * Faut-il passer ce dossier à « À facturer » maintenant ? Le jour venu (N-ième jour du lundi au vendredi après
 * l'accord, heure de Paris) ou dans les RATTRAPAGE_JOURS qui suivent ; une seule fois par accord ; jamais un dossier
 * déjà « À facturer » ou plus loin, clos, sans suite, en attente de document, déjà facturé, dont l'opticien a fait
 * reculer l'étape ou changé la tâche depuis l'accord, ni tant qu'une mission du dossier n'est pas finie ou réglée.
 */
export function decisionAFacturer(d: DossierAFacturer, regle: RegleAFacturer | null, maintenant: Date): DecisionAFacturer {
  const etape = texte(d.etape);
  if (!(ETAPES_AVANT_A_FACTURER as readonly string[]).includes(etape)) return { classer: false, raison: "etape" };
  const champs = objet(d.champs);
  if (texte(champs.numero_facture) || factureNoteeALaVente(champs) !== null
    || d.factures.some((f) => !FACTURES_SANS_EFFET.includes(texte(f.statut) || "brouillon"))) return { classer: false, raison: "facture" };
  if (!regle) return { classer: false, raison: "regle" };
  const accord = accordDuDossier(champs, d.pecs);
  if (!accord) return { classer: false, raison: "accord" };
  if (dejaClasse(champs, accord.jour)) return { classer: false, raison: "deja" };
  const jour = jourOuvreApres(accord.jour, regle.jours);
  const aujourdhui = jourParis(maintenant);
  if (!aujourdhui || aujourdhui < jour) return { classer: false, raison: "pas_encore", jour };
  if (ecartJours(jour, aujourdhui) > RATTRAPAGE_JOURS) return { classer: false, raison: "trop_ancien", jour };
  if (etapeChangeeDepuis(accord.jour, champs, d.corrections)) return { classer: false, raison: "manuel", jour };
  if (missionQuiRetient(d.missions, etape)) return { classer: false, raison: "mission", jour };
  const selon = regle.source === "vente" ? "choix de cette vente" : regle.source === "tache" ? "réponse donnée pour ce dossier" : "règle du magasin";
  return {
    classer: true, jour,
    note: `Étape : ${ETAPE_LIBELLE[etape] ?? etape} → ${ETAPE_LIBELLE.a_facturer} (${jours(regle.jours)} après l'accord du ${jjmmaaaa(accord.jour)}, ` +
      `du lundi au vendredi : ${selon}). Miya l'a classé d'elle-même ; la facture suit votre réglage « Facturer le dossier » et vos choix pour cette vente.`,
    marque: { le: maintenant.toISOString(), accord: accord.jour, jours: regle.jours, source: regle.source, de: etape },
  };
}

/**
 * Les champs du dossier avec la marque du classement (les autres clés restent telles quelles). La marque empêche un
 * second classement pour le même accord, même si l'opticien remet ensuite le dossier à une étape d'avant.
 */
export function champsAvecClassement(champs: unknown, marque: MarqueAFacturer): Record<string, unknown> {
  return { ...objet(champs), [CLE_A_FACTURER_AUTO]: marque };
}
