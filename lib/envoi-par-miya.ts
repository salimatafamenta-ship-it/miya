// Les factures que Miya doit envoyer elle-même (règle de l'opticienne du 23/12 : « les missions qui s'arrêtent et qui
// de base sont à facturer par Miya sur la plateforme, c'est Miya qui facture, pas l'opticien, à part pour les
// plateformes où le robot ne passe pas »).
// Une facture faite dans le logiciel, émise, « envoi à faire » (`details.envoi_mutuelle = "a_faire"`), qui n'est pas
// à déposer par l'opticien (`details.transmission` absente) reste à Miya : elle n'entre jamais dans « À facturer sur
// les plateformes ». Ce module dit, sans base, où elle en est (« À envoyer par Miya sur X », « Miya s'en occupe »,
// « à vérifier », « accès à ajouter », « Préparée par Miya, pas encore envoyée »), si une mission arrêtée peut être
// relancée automatiquement (une seule fois, panne passagère seulement), et les textes affichés ou écrits pour le robot.
// Garde-fous : jamais de double dépôt (une mission de facturation de la facture qui dit avoir déposé, la sienne ou une
// lancée depuis, n'est jamais relancée d'office ; « Pas déposée » ne vaut que jusqu'à sa prochaine exécution), jamais de
// relance d'une mission arrêtée par l'opticien ou qui lui a passé la main, jamais pour un portail où l'opticien facture
// lui-même ou que les robots ne passent pas (la règle « Qui facture sur le portail » laisse alors la facture au
// classement), jamais quand le magasin, ou la vente, a répondu « Je m'en occupe » pour l'envoi des factures ; une
// facture que le magasin envoie par télétransmission ou par e-mail n'est pas un dépôt sur le portail (rien ici). Le
// suivi du paiement ne démarre qu'au dépôt (aucune échéance n'est posée ici).
// Testé dans tests/envoi-par-miya.test.ts, tests/envoi-miya-fin.test.ts et tests/envoi-miya-reprises.test.ts (missions
// qui partent ou repartent sur une facture déjà faite). Le côté base :
// lib/envoi-par-miya-serveur.ts.
import { estMissionFacturation } from "./facture-logiciel";
import { consigneEnvoiSeul, DEBUT_ENVOI_SEUL, factureAEnvoyerParMiya, FIN_DOUBLE_FACTURE } from "./double-facture";
import {
  depotDitPar, missionDeLaFacture, missionSansEnvoi, missionsEnRoute, verifieePasDeposee, type FactureAClasser, type MissionDuDossier, type Organisme,
} from "./classement-portail";
import { regleeEnregistree } from "./fiche-dossier";
import { accesDeLaFiche, siteNomme, type AccesConnu } from "./versions-action";
import { mutuelleEnDirect, mutuelleParPlateforme, operationsSurLeSite } from "./sites-dossier";
import type { ReglePortail } from "./facturation-portail";
import { BLOC_REPRISE, ENTETE_REPRISE } from "./reprise-mission";
import { autorisationsDeLaVente } from "./robot-garde";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Une mission du dossier telle que l'état d'envoi la lit (celle du classement, avec son compte rendu et ses marques). */
export type MissionEnvoi = MissionDuDossier & {
  /** `resultat.raison`, `resultat.erreur`, `resultat.resume`, `resultat.motif` : pourquoi elle s'est arrêtée. */
  raison?: string | null; erreur?: string | null; resume?: string | null; motif?: string | null;
  /** `donnees.relance_envoi` : la trace d'une relance de l'envoi (par l'opticien ou automatique). */
  relance_envoi?: unknown;
  /** `donnees.envoi_accorde` : « C'est bon, envoyer » déjà cliqué après « Préparer sans envoyer ». */
  envoi_accorde?: unknown;
  /** `donnees.reprise` : `attente_verification` (sans `verifiee`) = un geste a peut-être abouti, à vérifier avant toute reprise. */
  reprise?: unknown;
  /** `donnees.gestes_faits` : les gestes qui engagent déjà faits pendant la mission. */
  gestes_faits?: unknown;
  /** `donnees.vente.autorisations` : les choix de la vente (« Transmission à la mutuelle : Je m'en occupe »…). */
  vente_autorisations?: unknown;
};

/** États d'envoi rendus par une mission qui dit avoir déposé la facture (la même liste que le classement). */
export const ENVOI_DIT = ["envoye", "envoi_a_verifier", "attente_verification"];
/** Missions de Miya au travail (ou dans la file) : « Miya s'en occupe ». */
export const MISSION_AU_TRAVAIL = ["en_attente", "en_cours"];
/** Missions qui se relancent pour l'envoi (même chemin que « Reprendre ») ; une mission terminée ne repart pas, une nouvelle est lancée. */
export const MISSION_A_RELANCER = ["echec", "annulee"];

export type CasEnvoi = "en_route" | "attend_opticien" | "a_verifier" | "preparee" | "acces_manquant" | "a_envoyer";

/** Où en est l'envoi d'une facture laissée à Miya. */
export type EtatEnvoi = {
  cas: CasEnvoi;
  /** Le portail ou la plateforme où la facture se dépose (X), ou null s'il n'est pas connu. */
  portail: string | null;
  /** La mission concernée : en route, qui attend l'opticien, qui dit avoir déposé, préparée, ou à relancer. */
  mission: MissionEnvoi | null;
  /** La pastille de la facture (fiche du dossier, page Factures). */
  libelle: string;
  /** La phrase sous la pastille. */
  detail: string;
  /** « Prochaine action » du dossier. */
  action: string;
  /** Le bouton à côté de l'état : « Relancer l'envoi », « Envoyer », ou aucun. */
  bouton: "relancer" | "envoyer" | null;
};

/** Ce que l'état sait du magasin et du dossier, lu par le serveur. */
export type ContexteEtat = {
  missions: readonly MissionEnvoi[];
  /** Où la facture se dépose (organismeDuDossier). */
  organisme: Organisme | null;
  /** La règle « Qui facture sur le portail » du dossier : l'opticien facture lui-même, ou portail sans robots. */
  regle: ReglePortail | null;
  /**
   * « Je m'en occupe » pour « Envoyer la facture à la mutuelle », réglé pour le magasin ou pour cette vente
   * (« Transmission à la mutuelle ») : la facture n'est pas à Miya.
   */
  envoiParOpticien?: boolean;
  /**
   * Le magasin envoie la facture de ce site autrement que sur le portail (télétransmission depuis son logiciel, e-mail :
   * réponse « reglement » de sa fiche) : ce n'est pas un dépôt sur le portail, l'affichage d'avant reste (null).
   */
  horsPortail?: boolean;
  /**
   * Le magasin a-t-il un accès utilisable au portail ? true : oui ; false : à ajouter (ou à remettre en service) ;
   * null : pas vérifiable (portail inconnu, mutuelle qui passe par une plateforme, lecture impossible) : rien n'est
   * réclamé, pas de relance d'office.
   */
  acces: boolean | null;
  /** Accès manquant : « absent » (à ajouter dans « Sites & accès »), « non_utilise » (réponse « Je ne l'utilise pas »). */
  accesMotif?: MotifAcces | null;
};

/** Pourquoi l'accès au portail manque. */
export type MotifAcces = "absent" | "non_utilise";

/**
 * La trace écrite sur la facture (`details.envoi_miya`) : relance automatique faite, vérifications « Pas déposée » de
 * l'opticien (`pas_deposee` : mission → date ; `verification` : la dernière).
 */
export type TraceEnvoi = {
  relance_auto?: { le: string; mission: string | null };
  verification?: { resultat: "pas_deposee"; le: string; mission: string | null };
  pas_deposee?: Record<string, string>;
};
export const traceEnvoi = (details: unknown): TraceEnvoi => objet(objet(details).envoi_miya) as TraceEnvoi;

/** Les détails de la facture après « Pas déposée » : la dernière vérification, et sa date pour cette mission. */
export function detailsAvecPasDeposee(details: unknown, missionId: string, le: string): Record<string, unknown> {
  const d = objet(details);
  const trace = traceEnvoi(d);
  return { ...d, envoi_miya: { ...trace, verification: { resultat: "pas_deposee", le, mission: missionId }, pas_deposee: { ...objet(trace.pas_deposee), [missionId]: le } } };
}

/**
 * La facture est-elle laissée à Miya (pas encore envoyée, pas à déposer par l'opticien) ? Émise (ni brouillon, ni
 * annulée, ni payée), envoi « à faire », sans transmission par le portail de l'opticien, d'un dossier.
 */
export function factureLaisseeAMiya(f: Pick<FactureAClasser, "dossier_id" | "statut" | "details">): boolean {
  // La même règle que la garde des doubles factures (decisionDoubleFacture) : émise, en retard ou payée en partie
  return !!f.dossier_id && factureAEnvoyerParMiya(f);
}

/** La mission qui dit avoir déposé la facture a été vérifiée « Pas déposée » par l'opticien : elle ne compte plus. */
export { verifieePasDeposee };

/** La dernière mission de facturation du dossier (celle de la facture d'abord), comme le classement. */
export function derniereFacturation(f: FactureAClasser, missions: readonly MissionEnvoi[]): MissionEnvoi | null {
  const sienne = missionDeLaFacture(f, missions) as MissionEnvoi | null;
  const duDossier = [...missions].filter((m) => m.dossier_id === f.dossier_id && estMissionFacturation(m))
    .sort((a, b) => texte(b.updated_at ?? b.created_at).localeCompare(texte(a.updated_at ?? a.created_at)));
  // Une facturation relancée ou lancée ensuite pour la déposer passe devant celle qui l'a faite
  const plusRecente = duDossier[0] ?? null;
  if (sienne && plusRecente && plusRecente.id !== sienne.id && texte(plusRecente.created_at) > texte(sienne.updated_at ?? sienne.created_at)) return plusRecente;
  return sienne ?? plusRecente;
}

/** La mission dit-elle avoir déposé la facture (et l'opticien ne l'a pas démentie depuis sa dernière exécution) ? */
export function ditDeposee(m: MissionEnvoi | null, details: unknown): boolean {
  return !!m && ENVOI_DIT.includes(texte(m.etat_envoi)) && !verifieePasDeposee(details, m);
}

/**
 * La mission de facturation qui dit avoir déposé la facture, sans démenti de l'opticien : la sienne ou une facturation
 * du dossier lancée depuis, la plus récente d'abord (la même règle que le classement : jamais de double dépôt).
 */
export const depotDit = (f: FactureAClasser, missions: readonly MissionEnvoi[]): MissionEnvoi | null => depotDitPar(f, missions);

/**
 * « Je m'en occupe » pour l'envoi de la facture, choisi pour cette vente (« Transmission à la mutuelle »), dans les
 * choix figés du dossier (`champs.vente.autorisations`) ou dans une mission de facturation du dossier.
 */
export function venteGardeLEnvoi(champsVente: unknown, missions: readonly MissionEnvoi[]): boolean {
  const jamais = (vente: unknown) => autorisationsDeLaVente({ vente })["auto.envoi_facture"] === "jamais";
  return jamais(champsVente) || missions.some((m) => estMissionFacturation(m) && jamais({ autorisations: m.vente_autorisations }));
}

const sur = (portail: string | null) => (portail ? ` sur ${portail}` : "");

/** La pastille « À envoyer par Miya sur X ». */
export const libelleAEnvoyer = (portail: string | null) => `À envoyer par Miya${sur(portail)}`;
/** Le titre de la tâche « accès à ajouter » (une seule par portail pour le magasin). */
export const titreAccesManquant = (portail: string) => `Ajouter l'accès ${portail} dans Sites & accès`;
/** Le titre de la tâche quand l'accès existe mais que le magasin a répondu « Je ne l'utilise pas » pour ce site. */
export const titreAccesNonUtilise = (portail: string) => `Remettre en service l'accès ${portail} (réponse « Je ne l'utilise pas »)`;
/** Le titre de la tâche de vérification (une seule par facture). */
export const titreVerification = (numero: string, portail: string | null) =>
  `Vérifier${portail ? ` sur ${portail}` : ""} que la facture n° ${numero} est bien déposée`;
/** La note écrite une fois dans le dossier quand Miya relance d'elle-même. */
export const noteRelanceAuto = (numero: string, portail: string | null) =>
  `Miya relance l'envoi de la facture n° ${numero}${sur(portail)} (panne passagère).`;
/** La note écrite quand l'opticien demande la relance. */
export const noteRelanceOpticien = (numero: string, portail: string | null) =>
  `Vous avez demandé à Miya de relancer l'envoi de la facture n° ${numero}${sur(portail)}. Elle ne refait pas la facture : elle la dépose.`;
/** La note écrite quand l'opticien dit que la facture n'est pas déposée. */
export const notePasDeposee = (numero: string, portail: string | null) =>
  `Facture n° ${numero} : vous avez vérifié qu'elle n'est pas déposée${sur(portail)}. Elle est de nouveau à envoyer par Miya.`;

/**
 * Où en est l'envoi d'une facture, ou null quand elle n'est pas laissée à Miya (déjà envoyée, à déposer par
 * l'opticien, annulée, payée…) : l'affichage d'avant reste.
 * Ordre : une mission au travail (« Miya s'en occupe ») ; une mission arrêtée qui attend l'opticien (« Miya attend
 * votre réponse sur le dossier ») ; une mission de facturation de la facture (la sienne ou une lancée depuis) qui dit
 * avoir déposé (« à vérifier », jamais de redépôt) ; accès manquant ; « Préparer sans envoyer » ; sinon « À envoyer
 * par Miya sur X ».
 * Portail réglé « l'opticien facture lui-même » ou sans robots, ou « Je m'en occupe » pour l'envoi des factures (magasin
 * ou vente) : la facture n'est pas à Miya. Seuls « Miya attend votre réponse » (le classement attend « C'est réglé ») et
 * « à vérifier » (pas de double dépôt) se montrent ; sinon null (le classement, ou l'opticien, s'en charge).
 * Facture de ce site envoyée par télétransmission ou par e-mail (réponse du magasin) : pas un dépôt sur le portail, null.
 */
export function etatEnvoi(f: FactureAClasser, c: ContexteEtat): EtatEnvoi | null {
  if (!factureLaisseeAMiya(f) || c.horsPortail) return null;
  const portail = c.organisme?.nom?.trim() || null;
  const n = f.numero;
  const pasAMiya = !!c.regle || !!c.envoiParOpticien;
  const base = { portail };
  const enRoute = missionsEnRoute(f, c.missions) as MissionEnvoi[];
  const auTravail = enRoute.find((m) => MISSION_AU_TRAVAIL.includes(m.statut));
  const attend = auTravail ? null : enRoute[0] ?? null;
  const derniere = derniereFacturation(f, c.missions);
  if (auTravail && !pasAMiya) {
    return { ...base, cas: "en_route", mission: auTravail, bouton: null, libelle: libelleAEnvoyer(portail),
      detail: "Miya s'en occupe : sa mission est en route.", action: `Miya doit envoyer la facture n° ${n}${sur(portail)} : elle s'en occupe.` };
  }
  if (attend) {
    return { ...base, cas: "attend_opticien", mission: attend, bouton: null,
      libelle: pasAMiya ? "Miya attend votre réponse sur le dossier" : libelleAEnvoyer(portail),
      detail: pasAMiya
        ? "Sa mission pour ce dossier est arrêtée : répondez-lui, ou cliquez sur « C'est réglé » sur la mission."
        : "Miya attend votre réponse sur le dossier.",
      action: `Miya attend votre réponse sur le dossier pour la facture n° ${n}.` };
  }
  // Une mission de facturation de la facture (la sienne, ou une lancée depuis) qui dit avoir déposé : à vérifier, même
  // quand le portail est celui de l'opticien, même si une autre facturation a échoué depuis (jamais de double dépôt)
  const deposee = auTravail ? null : depotDit(f, c.missions);
  if (deposee) {
    return { ...base, cas: "a_verifier", mission: deposee, bouton: null,
      libelle: `Miya dit l'avoir déposée${sur(portail)} : à vérifier`,
      detail: `Vérifiez${portail ? ` sur ${portail}` : " sur le portail"} que la facture est bien déposée : Miya ne la redépose jamais d'elle-même.`,
      action: `${titreVerification(n, portail)}.` };
  }
  if (pasAMiya || auTravail) return null;
  if (c.acces === false && portail) {
    const nonUtilise = c.accesMotif === "non_utilise";
    return { ...base, cas: "acces_manquant", mission: derniere, bouton: null,
      libelle: `${libelleAEnvoyer(portail)} : ${nonUtilise ? "accès indiqué non utilisé" : "accès à ajouter"}`,
      detail: nonUtilise
        ? `Votre accès ${portail} est indiqué « Je ne l'utilise pas » : changez cette réponse dans « Mes outils » (ou vérifiez l'accès dans « Sites & accès »). Miya enverra ensuite la facture elle-même.`
        : `Ajoutez l'accès ${portail} dans « Sites & accès » : Miya enverra ensuite la facture elle-même.`,
      action: nonUtilise
        ? `Remettre en service l'accès ${portail} pour la facture n° ${n}.`
        : `Ajouter l'accès ${portail} dans « Sites & accès » pour la facture n° ${n}.` };
  }
  if (derniere && derniere.statut === "terminee" && missionSansEnvoi(derniere) && !Object.keys(objet(derniere.envoi_accorde)).length) {
    return { ...base, cas: "preparee", mission: derniere, bouton: "envoyer", libelle: "Préparée par Miya, pas encore envoyée",
      detail: "Vous avez demandé de vérifier avant l'envoi : cliquez sur « C’est bon, envoyer » quand tout est juste.",
      action: `Facture n° ${n} préparée par Miya : cliquez sur « C’est bon, envoyer ».` };
  }
  const reglee = derniere ? regleeEnregistree(derniere.reglee, derniere.updated_at ?? null) : null;
  return { ...base, cas: "a_envoyer", mission: derniere, bouton: "relancer", libelle: libelleAEnvoyer(portail),
    detail: reglee?.par === "opticien"
      ? "Vous avez indiqué avoir réglé sa mission vous-même : si vous avez déjà déposé la facture, notez-le avec « Envoyée à la mutuelle »."
      : derniere && MISSION_A_RELANCER.includes(derniere.statut)
        ? "Sa mission s'est arrêtée : Miya la reprend avec « Relancer l'envoi », sans refaire la facture."
        : "Miya la dépose avec « Relancer l'envoi », sans refaire la facture.",
    action: `Miya doit envoyer la facture n° ${n}${sur(portail)}.` };
}

// ---------------------------------------------------------------- Accès au portail

/**
 * Le magasin envoie-t-il la facture de ce site autrement qu'en la déposant sur le portail (télétransmission depuis son
 * logiciel, e-mail : réponse « reglement » de sa fiche) ?
 */
export const factureHorsPortail = (organisme: Organisme | null, reponses: Readonly<Record<string, string>> = {}): boolean =>
  !!organisme && siteNomme(organisme.nom) && !operationsSurLeSite(reponses, organisme.nom).surLeSite.includes("facture");

/**
 * Le magasin a-t-il un accès utilisable au portail où la facture se dépose ? Seulement l'existence d'un accès (nom,
 * type, adresse), jamais un identifiant. Un accès « Je ne l'utilise pas » n'est pas utilisable (marquerNonUtilises l'a
 * marqué) : motif « non_utilise ». Rien n'est affirmé ni réclamé (null) : portail inconnu, lecture impossible, ou
 * mutuelle dont le magasin n'a pas dit qu'elle passe « Par son site, en direct » (elle passe peut-être par une
 * plateforme : la même règle que accesDesSitesDuDossier). Pas besoin d'accès (true) : facture envoyée par e-mail ou
 * par télétransmission.
 */
export function accesDuPortail(liste: readonly AccesConnu[] | null, organisme: Organisme | null, reponses: Readonly<Record<string, string>> = {}): { acces: boolean | null; motif: MotifAcces | null } {
  if (!organisme || !siteNomme(organisme.nom)) return { acces: null, motif: null };
  if (factureHorsPortail(organisme, reponses)) return { acces: true, motif: null };
  if (!liste) return { acces: null, motif: null };
  const sites = liste.filter((a) => a.type !== "logiciel" && a.type !== "email");
  const trouves = accesDeLaFiche(sites, { cle: organisme.fiche, nom: organisme.nom });
  if (trouves.some((a) => !a.indisponible)) return { acces: true, motif: null };
  if (organisme.genre === "mutuelle" && (mutuelleParPlateforme(organisme.nom, reponses) || (!trouves.length && !mutuelleEnDirect(organisme.nom, reponses)))) {
    return { acces: null, motif: null };
  }
  return { acces: false, motif: trouves.length ? "non_utilise" : "absent" };
}

/** accesDuPortail, sans le motif. */
export const accesPourPortail = (liste: readonly AccesConnu[] | null, organisme: Organisme | null, reponses: Readonly<Record<string, string>> = {}): boolean | null =>
  accesDuPortail(liste, organisme, reponses).acces;

// ---------------------------------------------------------------- Relance automatique

/**
 * Ce qui ne se règle pas seul : CAPTCHA, accès, identifiants, sécurité, budget, refus, vérification à faire, facture
 * peut-être déjà sur le portail (« a déjà été déposée », « existe déjà », « doublon »…), motif du dossier (adhérent,
 * bénéficiaire, droits, conditions de prise en charge).
 */
const BLOQUANT = new RegExp([
  "captcha", "anti-?robot", "robot (?:d[ée]tect|bloqu)", "identifiant", "mot de passe", "authentif",
  "acc[èe]s (?:manquant|refus|introuvable|absent|bloqu|interdit|non autoris|au compte)", "(?:ajoutez l|pas d|aucun|sans l?)\\W{0,2}acc[èe]s(?![a-z])",
  "s[ée]curit[ée]", "budget", "plafond", "cr[ée]dit", "service miya", "refus(?:é|ée|és|ées|e|ent)?(?![a-z])", "rejet",
  "interdit", "non autoris", "v[ée]rifie[zr]", "je m.en occupe", "nombre d.[ée]tapes",
  "d[ée]j[àa]\\s+(?:[ée]t[ée]\\s+)?(?:envoy|d[ée]pos|factur|transmi|pr[ée]sent|enregistr|saisi|cr[ée]|t[ée]l[ée]transmi)",
  "existe(?:nt)?\\s+d[ée]j[àa]", "doublon", "d[ée]j[àa]\\s+(?:sur|dans)\\s+(?:le|la|ce|cette)\\s+(?:portail|plateforme|site)",
  "adh[ée]rent", "b[ée]n[ée]ficiaire", "droits", "conditions", "inconnu",
  // L'opticien en cause (arrêt demandé, réponse attendue) : jamais une panne
  "opticien",
].join("|"), "i");

/**
 * Une panne passagère : site indisponible, délai dépassé, coupure réseau, robot arrêté ou redémarré en chemin. Pas un
 * motif du dossier : « tiers payant indisponible », « réseau de soins », « ne répond pas aux conditions » n'en sont pas.
 */
const PASSAGERE = new RegExp([
  "(?:site|portail|plateforme|serveur|service|page|application|espace)\\b[^.;:]{0,40}\\bindisponible",
  "(?:temporairement|momentan[ée]ment)\\s+indisponible", "indisponible pour maintenance",
  "maintenance", "ne r[ée]pond (?:pas|plus)(?!\\s+(?:aux?\\s|à\\s+(?:la|l['’]|ce|cette|votre|vos|ses)\\b))", "hors service", "surcharg", "erreur (?:serveur|interne|5\\d\\d)",
  "(?:erreur|error|code|http|statut)\\s*:?\\s*50[0234]\\b", "bad gateway", "service unavailable", "time ?out", "timed out", "d[ée]lai (?:d[ée]pass|expir|d.attente)",
  "net::err", "econn(?:reset|refused|aborted)", "enotfound", "eai_again", "socket hang up", "fetch failed", "network (?:error|issue|changed)",
  "(?:erreur|coupure|panne|probl[èe]me|perte)\\s+(?:de\\s+|du\\s+)?r[ée]seau", "r[ée]seau\\s+(?:indisponible|coup[ée]|instable|interrompu)",
  "connexion (?:perdue|interrompue|coup[ée]e)", "coupure", "navigation (?:failed|interrompue)",
  "target (?:page|closed)", "browser has been closed", "context (?:was destroyed|closed)", "has been closed",
  "red[ée]marr", "robot (?:arr[êe]t|coup|interrompu|relanc)",
].join("|"), "i");

/** Le compte rendu d'arrêt d'une mission, tel que la décision le lit. */
const compteRendu = (m: MissionEnvoi) => [m.erreur, m.raison, m.resume, m.motif].map(texte).filter(Boolean).join(" · ");

/**
 * La mission s'est-elle arrêtée pour une raison passagère ? Seulement une mission en échec dont le compte rendu dit
 * une panne du site, un délai dépassé, une coupure réseau ou un robot arrêté en chemin, et rien de bloquant (CAPTCHA,
 * accès, identifiants, sécurité, budget, refus, vérification demandée). Annulée, en attente de l'opticien ou d'un
 * document, en pause : jamais.
 */
export function causePassagere(m: Pick<MissionEnvoi, "statut" | "erreur" | "raison" | "resume" | "motif">): boolean {
  if (m.statut !== "echec") return false;
  const t = compteRendu(m as MissionEnvoi);
  return !!t && PASSAGERE.test(t) && !BLOQUANT.test(t);
}

/** Les gestes qui engagent déjà faits pendant la mission comprennent-ils l'envoi de la facture ? */
const envoiTente = (m: MissionEnvoi) => (Array.isArray(m.gestes_faits) ? m.gestes_faits : [])
  .some((g) => Array.isArray(objet(g).operations) && (objet(g).operations as unknown[]).includes("auto.envoi_facture"));

export type DecisionRelance = { relancer: true; mission: MissionEnvoi } | { relancer: false; raison: string };

/**
 * Miya relance-t-elle d'elle-même l'envoi de cette facture (passage horaire) ? Une seule fois par facture
 * (`details.envoi_miya.relance_auto`, ou la trace sur la mission), seulement pour sa mission de facturation en ÉCHEC
 * pour une raison passagère (causePassagere), facture toujours « à envoyer par Miya » (état « a_envoyer » : aucune
 * mission en route, rien à vérifier ; accès au portail présent et lu), jamais une mission arrêtée ou dite réglée par l'opticien, jamais
 * quand un envoi a peut-être abouti (vérification demandée, geste d'envoi déjà fait), jamais une facture que l'opticien a
 * vérifiée « Pas déposée » (une mission disait l'avoir déposée : elle repart seulement à sa demande, « Relancer l'envoi »).
 */
export function relanceAutomatique(f: FactureAClasser, etat: EtatEnvoi | null, c: Pick<ContexteEtat, "acces">): DecisionRelance {
  if (!etat) return { relancer: false, raison: "facture qui n'est pas à envoyer par Miya" };
  if (etat.cas !== "a_envoyer") return { relancer: false, raison: `état « ${etat.libelle} »` };
  // Accès au portail pas vérifié (portail inconnu, illisible) : rien n'est affirmé, pas de relance d'office
  // (l'opticien peut toujours relancer)
  if (c.acces !== true) return { relancer: false, raison: "accès au portail pas vérifié" };
  const m = etat.mission;
  if (!m) return { relancer: false, raison: "aucune mission de facturation à relancer" };
  const trace = traceEnvoi(f.details);
  if (trace.relance_auto) return { relancer: false, raison: "déjà relancée une fois automatiquement" };
  if (trace.verification || Object.keys(objet(trace.pas_deposee)).length) {
    return { relancer: false, raison: "vérifiée « Pas déposée » par l'opticien : relance seulement à sa demande" };
  }
  if (objet(m.relance_envoi).auto === true) return { relancer: false, raison: "sa mission a déjà été relancée automatiquement" };
  if (m.statut !== "echec") return { relancer: false, raison: m.statut === "annulee" ? "mission arrêtée par l'opticien" : `mission « ${m.statut} »` };
  if (regleeEnregistree(m.reglee, m.updated_at ?? null)?.par === "opticien") return { relancer: false, raison: "mission réglée par l'opticien" };
  if (objet(m.reprise).attente_verification && !objet(m.reprise).verifiee) return { relancer: false, raison: "un envoi est peut-être parti : vérification demandée" };
  if (envoiTente(m)) return { relancer: false, raison: "un geste d'envoi a déjà été fait" };
  if (!causePassagere(m)) return { relancer: false, raison: "arrêt qui n'est pas une panne passagère" };
  return { relancer: true, mission: m };
}

// ---------------------------------------------------------------- « Reprendre » une mission de facturation

/** La fin de chaque refus de « Reprendre » : rien n'est écrit. */
export const PAS_REPRISE = "La mission n'est pas reprise.";
/** La fin d'un refus au départ d'une mission prévue (lib/tache-serveur.ts) : elle ne part pas. */
export const PAS_DE_DEPART = "La mission prévue ne part pas.";

/** Une facture du dossier laissée à Miya et son état relu comme si la mission reprise était arrêtée (undefined : illisible). */
export type FactureReprise = { factureId: string; numero: string; etat: (EtatEnvoi & { accesMotif?: MotifAcces | null }) | null | undefined };

/**
 * Ce qu'une mission de facturation qui part ou repart fait d'une facture déjà faite : rien de plus, la consigne d'envoi
 * seul avec le dépôt (« À envoyer par Miya »), la consigne d'envoi seul sans dépôt (Miya ne dépose pas cette facture),
 * ou un refus (rien n'est écrit).
 */
export type RepriseEnvoi =
  | { genre: "libre" }
  | { genre: "depot"; factureId: string; numero: string; portail: string | null }
  | { genre: "envoi_seul"; numero: string }
  /** `illisible` : rien n'a pu être vérifié (lecture impossible) ; un nouvel essai plus tard peut aboutir. */
  | { genre: "refus"; message: string; illisible?: true };

/**
 * « Reprendre » (relancerMission) une mission de facturation d'un dossier dont une facture est laissée à Miya, d'après
 * l'état de chaque facture relu comme si cette mission était arrêtée (lib/envoi-par-miya-serveur.ts) ; `missionId` null :
 * une NOUVELLE mission de facturation (aucune mission n'est la sienne, le refus le dit) ; `fin` : la fin des refus
 * (par défaut « La mission n'est pas reprise. », ou pour une nouvelle mission « Aucune nouvelle mission… ») :
 * - « À envoyer par Miya » : elle part avec la consigne d'envoi seul et le dépôt (jamais de nouvelle facture), comme
 *   « Relancer l'envoi » ; la facture dont elle est la mission d'abord ;
 * - refus, rien n'est écrit : Miya dit l'avoir déposée (« à vérifier » : jamais de double dépôt), accès au portail
 *   manquant, une AUTRE mission en route ou qui attend l'opticien pour cette facture (jamais deux missions), facture
 *   préparée (« C'est bon, envoyer »), état illisible (jamais à l'aveugle) ;
 * - pas d'état (facture d'un portail où l'opticien facture lui-même, « Je m'en occupe », télétransmission) : rien ici ;
 *   l'appelant met la consigne d'envoi seul sans dépôt (lib/envoi-par-miya-serveur.ts).
 */
export function repriseEnvoi(factures: readonly FactureReprise[], missionId: string | null, o: { fin?: string } = {}): RepriseEnvoi {
  const fin = o.fin ?? (missionId ? PAS_REPRISE : FIN_DOUBLE_FACTURE);
  let depot: Extract<RepriseEnvoi, { genre: "depot" }> | null = null;
  let sienne = false;
  for (const { factureId, numero: n, etat: e } of factures) {
    if (e === undefined) {
      return { genre: "refus", illisible: true, message: `Je n'ai pas pu vérifier où en est l'envoi de la facture n° ${n} : réessayez dans un instant. ${fin}` };
    }
    if (!e) continue;
    const autre = !!e.mission && e.mission.id !== missionId;
    // Le dernier geste de CETTE mission attend la vérification de l'opticien : « J'ai vérifié, reprendre » sur la mission
    // (l'onglet Facturation montre « Miya attend votre réponse » tant qu'elle attend)
    const sonGeste = !!missionId && e.mission?.id === missionId && !!e.mission && objet(e.mission.reprise).attente_verification === true && !objet(e.mission.reprise).verifiee;
    if (e.cas === "a_verifier" && sonGeste) {
      return { genre: "refus", message: `Miya a peut-être déjà déposé la facture n° ${n}${sur(e.portail)} à son dernier essai : elle ne la redépose jamais sans vérification. `
        + `Vérifiez sur ${e.portail ?? "le portail"}, puis cliquez sur « J’ai vérifié, reprendre » sur la mission (dans le dossier ou dans Missions). ${fin}` };
    }
    if (e.cas === "a_verifier") {
      return { genre: "refus", message: `Miya dit avoir déjà déposé la facture n° ${n}${sur(e.portail)} : elle ne la redépose jamais. `
        + `Vérifiez sur ${e.portail ?? "le portail"}, puis dans le dossier (onglet Facturation) cliquez sur « C’est déposé » ou « Pas déposée ». ${fin}` };
    }
    if (e.cas === "acces_manquant") {
      return { genre: "refus", message: e.accesMotif === "non_utilise"
        ? `Votre accès ${e.portail} est indiqué « Je ne l'utilise pas » : changez cette réponse dans « Mes outils » (ou vérifiez l'accès dans « Sites & accès »), puis Miya enverra la facture n° ${n} elle-même. ${fin}`
        : `Ajoutez d'abord l'accès ${e.portail} dans « Sites & accès » : Miya enverra ensuite la facture n° ${n} elle-même. ${fin}` };
    }
    if (e.cas === "en_route" && autre) {
      return { genre: "refus", message: `Miya s'en occupe déjà : une ${missionId ? "autre " : ""}de ses missions est en route pour la facture n° ${n}. ${fin}` };
    }
    if (e.cas === "attend_opticien" && autre) {
      return { genre: "refus", message: `Miya attend votre réponse sur une ${missionId ? "autre mission" : "de ses missions"} pour la facture n° ${n} : répondez-lui d'abord (ou cliquez sur « C'est réglé » sur cette mission). ${fin}` };
    }
    if (e.cas === "preparee") {
      return { genre: "refus", message: `La facture n° ${n} est préparée par Miya : cliquez sur « C’est bon, envoyer » dans le dossier. ${fin}` };
    }
    if (e.cas === "a_envoyer" && (!depot || (!sienne && !!missionId && e.mission?.id === missionId))) {
      depot = { genre: "depot", factureId, numero: n, portail: e.portail };
      sienne = !!missionId && e.mission?.id === missionId;
    }
  }
  return depot ?? { genre: "libre" };
}

/** Les instructions d'une mission qui part ou repart, selon la décision : la consigne en tête (une seule fois), ou telles quelles. */
export function instructionsALaReprise(r: RepriseEnvoi, instructions: string | null): string | null {
  if (r.genre === "depot") return instructionsAvecDepot(instructions, r.numero, r.portail);
  if (r.genre === "envoi_seul") return instructionsAvecEnvoiSeul(instructions, r.numero);
  return instructions;
}

/** Les données d'une mission qui repart : la trace de la relance pour un dépôt (`donnees.relance_envoi`), sinon les mêmes. */
export function donneesALaReprise<T>(r: RepriseEnvoi, donnees: T, le: string): T | Record<string, unknown> {
  return r.genre === "depot" ? donneesAvecRelance(donnees, { le, par: "opticien", facture: r.factureId, portail: r.portail }) : donnees;
}

/** La consigne à écrire en tête d'une NOUVELLE mission, selon la décision (vide : aucune). */
export function consigneFactureFaite(r: RepriseEnvoi): string {
  if (r.genre === "depot") return consigneDepot(r.numero, r.portail);
  if (r.genre === "envoi_seul") return consigneEnvoiSeul(r.numero);
  return "";
}

// ---------------------------------------------------------------- Consigne pour le robot

/** Première ligne de la consigne d'envoi seul : sert aussi à ne pas l'écrire deux fois. */
export const ENTETE_ENVOI_SEUL = "ENVOI D'UNE FACTURE DÉJÀ FAITE — consigne prioritaire, plus forte que la procédure ci-dessous.";

/** « La facture n° … existe déjà, il reste à la déposer sur X », avec la vérification avant tout geste. */
export const phraseDepot = (numero: string, portail: string | null) =>
  `La facture n° ${numero} existe déjà : il reste à la déposer${portail ? ` sur ${portail}` : " sur le portail de la mutuelle"}. `
  + "Avant tout geste, vérifie sur le portail qu'elle n'y est pas déjà ; si elle y est, ne la redépose pas et note-le dans ton compte rendu.";

/** La consigne écrite en tête des instructions d'une mission relancée pour déposer une facture qui existe déjà. */
export function consigneDepot(numero: string, portail: string | null): string {
  return [ENTETE_ENVOI_SEUL, consigneEnvoiSeul(numero), phraseDepot(numero, portail)].join("\n");
}

/**
 * Les instructions avec la consigne d'envoi seul en tête, une seule fois (une consigne plus ancienne est remplacée).
 * Le bloc de reprise prudente (lib/reprise-mission.ts), s'il est en tête, y reste : la consigne vient juste après.
 */
export function instructionsAvecDepot(instructions: string | null | undefined, numero: string, portail: string | null): string {
  return avecConsigneEnTete(instructions, consigneDepot(numero, portail));
}

/**
 * Les instructions avec la consigne d'envoi seul SANS dépôt en tête (Miya ne dépose pas cette facture : portail où
 * l'opticien facture lui-même, « Je m'en occupe », télétransmission), une seule fois, comme instructionsAvecDepot.
 */
export function instructionsAvecEnvoiSeul(instructions: string | null | undefined, numero: string): string {
  return avecConsigneEnTete(instructions, consigneEnvoiSeul(numero));
}

/** Retire chaque paragraphe qui commence par `debut` (en tête, ou après une ligne vide). */
function sansParagraphe(texte: string, debut: string): string {
  let t = texte;
  for (let i = t.startsWith(debut) ? 0 : t.indexOf(`\n\n${debut}`); i >= 0; i = t.startsWith(debut) ? 0 : t.indexOf(`\n\n${debut}`)) {
    const d = i === 0 && t.startsWith(debut) ? 0 : i + 2;
    const fin = t.indexOf("\n\n", d);
    t = fin >= 0 ? `${t.slice(0, d)}${t.slice(fin + 2)}` : t.slice(0, i);
  }
  return t;
}

/**
 * La consigne en tête des instructions, une seule fois : une consigne plus ancienne (dépôt, ou envoi seul écrit à la
 * création de la mission) est retirée. Le bloc de reprise prudente (lib/reprise-mission.ts), s'il est en tête, y reste.
 */
function avecConsigneEnTete(instructions: string | null | undefined, consigne: string): string {
  let t = instructions ?? "";
  const reprise = t.startsWith(ENTETE_REPRISE);
  // Le bloc de reprise n'a pas de ligne vide : il finit au premier saut de paragraphe
  if (reprise) t = t.indexOf("\n\n") >= 0 ? t.slice(t.indexOf("\n\n") + 2) : "";
  t = sansParagraphe(sansParagraphe(t, ENTETE_ENVOI_SEUL), DEBUT_ENVOI_SEUL);
  const avec = `${consigne}\n\n${t}`;
  return reprise ? `${BLOC_REPRISE}\n\n${avec}` : avec;
}

/** La trace de la relance écrite dans `donnees.relance_envoi` de la mission relancée. */
export function donneesAvecRelance(donnees: unknown, o: { le: string; par: "opticien" | "miya"; facture: string; portail: string | null }): Record<string, unknown> {
  const d = objet(donnees);
  const avant = objet(d.relance_envoi);
  return { ...d, relance_envoi: { ...avant, le: o.le, par: o.par, facture: o.facture, ...(o.portail ? { portail: o.portail } : {}),
    ...(o.par === "miya" || avant.auto === true ? { auto: true } : {}) } };
}
