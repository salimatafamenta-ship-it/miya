// Classement dans « À facturer sur les plateformes » (demande de l'opticienne du 23/12 : une facture faite dans le
// logiciel et à déposer par l'opticien sur le portail n'entrait pas toujours dans la liste).
// UNE décision, partagée par l'enregistrement d'une facture, la fin de mission, le rattrapage des anciennes factures et
// les contrôles (lib/classement-portail-passage.ts l'applique).
// Précision de l'opticienne (23/12, 19h20), qui prime : « les missions qui s'arrêtent et qui de base sont à facturer
// par Miya sur la plateforme, c'est Miya qui facture, pas l'opticien, à part pour les plateformes où le robot ne passe
// pas ». Une facture faite dans le logiciel est donc « à déposer par vous sur X » SEULEMENT quand
//   - elle est émise dans le logiciel, envoi à la mutuelle pas fait (`details.envoi_mutuelle = "a_faire"`), ni annulée
//     ni brouillon, et pas encore classée ;
//   - ET le robot ne passe pas sur ce portail : la fiche de la plateforme (ou de la mutuelle qui a son propre portail,
//     ou de la seule plateforme par laquelle passe la mutuelle du dossier) dit « L'opticien facture lui-même sur le
//     portail », ou ce portail n'accepte pas les robots (règle regleFacturationPortail, la même que celle des missions) ;
//   - ET aucune mission de Miya en route pour cette facture ne risque de la déposer : une mission en route qui ne porte
//     pas déjà cette règle (créée ou reprise avant le réglage) bloque le classement jusqu'à sa fin (pas de double dépôt) ;
//     une mission arrêtée que l'opticien a dite réglée (« C'est réglé ») ne repart pas seule et ne bloque plus ;
//   - ET aucune mission de facturation de la facture (la sienne, ou une lancée depuis pour la déposer) ne dit l'avoir
//     déjà déposée (envoyé, envoi à vérifier, en attente de vérification) sans connaître la règle : jamais de double
//     dépôt ; sauf si l'opticien a vérifié sur le portail qu'elle n'y est pas (« Pas déposée », lib/envoi-par-miya.ts),
//     et seulement tant que cette mission n'est pas repartie depuis.
// Rien d'autre n'y fait entrer une facture : une mission arrêtée, échouée, annulée ou en pause, une facture « préparée
// sans envoyer », un accès absent laissent la facture à Miya (le motif le dit, pour le rapport du rattrapage).
// Toutes les plateformes et mutuelles : aucun nom n'est écrit ici, tout vient des fiches de « La norme » et du dossier.
// Fonctions pures (sans base), utilisées par le site et par le robot ; testées dans tests/classement-portail.test.ts.
import { estMissionFacturation, TRANSMISSION_PORTAIL_OPTICIEN, type MissionAFacturer } from "./facture-logiciel";
import { memePlateforme, portailSansRobot, regleDeMission, valeurFactureParOpticien, CLE_FACTURATION_PORTAIL, type CarteFacturationPortail, type ReglePortail } from "./facturation-portail";
import { estSansEnvoi } from "./robot-garde";
import { regleeEnregistree, STATUTS_ARRETES } from "./fiche-dossier";
import { plateformesVia, plateformeUniqueVia } from "./via-mutuelle";
import type { MentionAccord } from "./accord-facture";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Statuts d'une facture émise que rien n'a encore réglée : ni brouillon, ni annulée, ni payée. */
export const STATUTS_A_DEPOSER = ["emise", "en_retard", "payee_partiel"];

/**
 * Une mission de Miya pas finie (en route, ou arrêtée en attendant l'opticien et qu'il peut reprendre) : tant qu'elle
 * l'est sans connaître la règle du portail, rien n'est classé pour sa facture.
 */
export const MISSION_EN_ROUTE = ["en_attente", "a_valider", "en_cours", "prise_en_main", "pause_budget", "attente_document", "besoin_humain", "en_pause"];

/** États d'envoi rendus par une mission qui dit avoir déposé la facture (preuve à vérifier) : jamais à redéposer. */
const ENVOI_DIT = ["envoye", "envoi_a_verifier", "attente_verification"];

const instant = (v: unknown) => { const t = typeof v === "string" && v ? new Date(v).getTime() : NaN; return Number.isNaN(t) ? null : t; };

/**
 * L'opticien a vérifié sur le portail que la facture n'y est pas, alors que cette mission disait l'avoir déposée
 * (« Pas déposée », lib/envoi-par-miya.ts : `details.envoi_miya.pas_deposee[<mission>]` = date, et
 * `details.envoi_miya.verification` pour la dernière) : ce que la mission disait ne compte plus. Seulement tant que la
 * mission n'est pas repartie depuis (mise à jour après la vérification) : relancée, ce qu'elle dit ensuite compte de
 * nouveau (jamais de double dépôt).
 */
export function verifieePasDeposee(details: unknown, m: { id: string; updated_at?: string | null; created_at?: string | null } | null | undefined): boolean {
  if (!m?.id) return false;
  const e = objet(objet(details).envoi_miya);
  const v = objet(e.verification);
  const le = texte(objet(e.pas_deposee)[m.id]) || (v.resultat === "pas_deposee" && v.mission === m.id ? texte(v.le) || "?" : "");
  if (!le) return false;
  const verifiee = instant(le), maj = instant(m.updated_at ?? m.created_at);
  return !(verifiee !== null && maj !== null && maj > verifiee);
}
/** La mission dit avoir déposé la facture, et l'opticien ne l'a pas démentie depuis. */
const ditDeposee = (f: FactureAClasser, m: MissionDuDossier | null) => !!m && ENVOI_DIT.includes(texte(m.etat_envoi)) && !verifieePasDeposee(f.details, m);

/** Une facture telle que le passage la lit. */
export type FactureAClasser = {
  id: string; owner_id: string | null; dossier_id: string | null; numero: string; statut: string;
  date_emission?: string | null; echeance?: string | null; part_mutuelle?: unknown; details?: unknown;
};

/** Une mission du dossier telle que le passage la lit (sans son résultat complet). */
export type MissionDuDossier = MissionAFacturer & {
  id: string; owner_id?: string | null; dossier_id: string | null; statut: string;
  /** `donnees.sans_envoi` et `donnees.vente.mode` : « Préparer sans envoyer ». */
  sans_envoi?: unknown; vente_mode?: unknown;
  /** `donnees.facturation_portail` : la règle que la mission porte (regleDeMission). */
  regle_portail?: unknown;
  /** Les instructions, lues seulement pour une mission en route sans règle dans ses données (regleDeMission). */
  instructions?: string | null;
  /** `resultat.etat_envoi` : ce que la mission dit de l'envoi. */
  etat_envoi?: string | null;
  /** `donnees.reglee` : « C'est réglé » (lib/missions-reglees.ts), compté tant que la mission n'est pas repartie. */
  reglee?: unknown;
  created_at?: string | null; updated_at?: string | null;
};

/** Une fiche du catalogue commun (plateforme ou mutuelle) avec ses réponses de « La norme ». */
export type FicheCatalogue = {
  id: string; genre: "plateforme" | "mutuelle"; nom: string; reponses: Record<string, unknown>;
  url?: string | null; domaines?: readonly string[] | null;
};

/** Où déposer la facture : nom, identifiant de fiche (« p:… » ou « m:… ») quand il est connu. */
export type Organisme = { nom: string; fiche: string | null; genre: "plateforme" | "mutuelle" };

export type RaisonClassement = "opticien" | "sans_robot";
/** La raison telle que la note du dossier la dit. */
export const RAISONS_CLASSEMENT: Record<RaisonClassement, string> = {
  opticien: "la fiche de ce portail dit que c'est vous qui facturez",
  sans_robot: "ce portail n'accepte pas les robots",
};

export type DecisionClassement =
  | { classer: true; plateforme: string; fiche: string | null; raison: RaisonClassement }
  | { classer: false; motif: string };

/**
 * Une facture faite dans le logiciel du magasin (`details.source = "logiciel"`, ou facture préparée par Miya qui a reçu
 * son numéro du logiciel), émise, envoi à faire, pas encore classée sur un portail.
 */
export function factureAClasser(f: FactureAClasser): boolean {
  const d = objet(f.details);
  return !!f.id && !!f.dossier_id && STATUTS_A_DEPOSER.includes(f.statut) && d.envoi_mutuelle === "a_faire"
    && !texte(d.transmission) && (d.source === "logiciel" || !!texte(d.numero_logiciel));
}

/** La facture attend-elle, classée, que l'opticien la dépose sur un portail (elle doit être dans la liste) ? */
export function factureClassee(f: FactureAClasser): boolean {
  const d = objet(f.details);
  return !!f.dossier_id && STATUTS_A_DEPOSER.includes(f.statut) && d.envoi_mutuelle === "a_faire" && d.transmission === TRANSMISSION_PORTAIL_OPTICIEN;
}

const ficheDe = (fiches: readonly FicheCatalogue[], nom: string, genre: FicheCatalogue["genre"]) =>
  fiches.find((f) => f.genre === genre && f.nom.trim().toLowerCase() === nom.trim().toLowerCase())
  ?? fiches.find((f) => f.genre === genre && memePlateforme(f.nom, nom));

/**
 * Où se dépose la facture du dossier (pour dire où Miya l'enverra, ou où l'opticien la déposera) : la plateforme que
 * le dossier nomme ; sinon la seule plateforme par laquelle passe sa mutuelle (réponse `via`, complétée par les liens
 * du catalogue : lib/via-mutuelle.ts) ; sinon la mutuelle elle-même (son propre portail). null : rien n'est nommé, ou
 * la mutuelle passe par plusieurs plateformes (« ça dépend de la carte ») : Miya ne choisit pas à la place du dossier.
 */
export function organismeDuDossier(noms: { plateformes: readonly string[]; mutuelles: readonly string[] }, fiches: readonly FicheCatalogue[]): Organisme | null {
  const plateforme = (nom: string): Organisme => {
    const f = ficheDe(fiches, nom, "plateforme");
    return { nom: f?.nom ?? nom.trim(), fiche: f ? `p:${f.id}` : null, genre: "plateforme" };
  };
  if (noms.plateformes[0]) return plateforme(noms.plateformes[0]);
  const mutuelle = noms.mutuelles[0];
  if (!mutuelle) return null;
  const fm = ficheDe(fiches, mutuelle, "mutuelle");
  if (!fm) return { nom: mutuelle.trim(), fiche: null, genre: "mutuelle" };
  const seule = plateformeUniqueVia(fm.reponses);
  if (seule) return plateforme(seule);
  const via = plateformesVia(fm.reponses);
  if (via.selon || via.plateformes.length > 1) return null;
  return { nom: fm.nom, fiche: `m:${fm.id}`, genre: "mutuelle" };
}

/** L'identifiant de fiche (« p:… » ou « m:… ») de la carte « opticien » qui porte la règle, quand il est connu. */
export function ficheDeLaRegle(r: ReglePortail, cartes: readonly CarteFacturationPortail[]): string | null {
  const opticien = cartes.filter((x) => valeurFactureParOpticien(objet(x.reponses)[CLE_FACTURATION_PORTAIL]));
  const c = opticien.find((x) => (portailSansRobot(r) ? !!x.mutuelle_id && !x.plateforme_id : !!x.plateforme_id) && memePlateforme(x.nom, r.plateforme))
    ?? opticien.find((x) => memePlateforme(x.nom, r.plateforme));
  return c?.plateforme_id ? `p:${c.plateforme_id}` : c?.mutuelle_id ? `m:${c.mutuelle_id}` : null;
}

/** « Préparer sans envoyer » sur cette mission (lib/robot-garde.ts, estSansEnvoi). */
export const missionSansEnvoi = (m: MissionDuDossier) => estSansEnvoi({ sans_envoi: m.sans_envoi, vente: { mode: m.vente_mode } });

const memeMagasin = (m: MissionDuDossier, f: FactureAClasser) => !m.owner_id || !f.owner_id || m.owner_id === f.owner_id;

/** La mission qui a fait la facture (`details.mission_id`, ou `details.mission_facturation` d'une facture préparée). */
export function missionDeLaFacture(f: FactureAClasser, missions: readonly MissionDuDossier[]): MissionDuDossier | null {
  const d = objet(f.details);
  const id = texte(d.mission_id) || texte(d.mission_facturation);
  return id ? missions.find((m) => m.id === id && memeMagasin(m, f)) ?? null : null;
}

/**
 * Une mission arrêtée que l'opticien (ou une facture) a dite réglée (`donnees.reglee`, encore valable : elle n'est pas
 * repartie depuis) : elle ne repart pas d'elle-même (lib/attente.ts, lib/robot-arret.ts), elle ne bloque plus rien.
 */
export const missionArreteeReglee = (m: MissionDuDossier) =>
  (STATUTS_ARRETES as readonly string[]).includes(m.statut) && !!regleeEnregistree(m.reglee, m.updated_at ?? null);

/**
 * Les missions de Miya pas finies qui peuvent faire ou déposer cette facture (sa mission, ou une facturation du
 * dossier). Une mission arrêtée dite réglée n'en est plus une (sinon « C'est réglé » bloquerait le classement pour
 * toujours).
 */
export function missionsEnRoute(f: FactureAClasser, missions: readonly MissionDuDossier[]): MissionDuDossier[] {
  const sienne = missionDeLaFacture(f, missions);
  return missions.filter((m) => m.dossier_id === f.dossier_id && memeMagasin(m, f)
    && MISSION_EN_ROUTE.includes(m.statut) && !missionArreteeReglee(m) && (m.id === sienne?.id || estMissionFacturation(m)));
}

/** Une mission de Miya est-elle en route pour faire ou déposer cette facture ? */
export const missionEnRoute = (f: FactureAClasser, missions: readonly MissionDuDossier[]) => missionsEnRoute(f, missions).length > 0;

/**
 * La mission porte-t-elle déjà la règle de ce portail (dans ses données ou ses instructions) ? Alors elle ne le
 * facturera pas : Miya s'arrête avant « Facturer » sur ce portail, ou ne l'ouvre pas du tout.
 */
export function missionPorteLaRegle(m: MissionDuDossier, regle: ReglePortail): boolean {
  const r = regleDeMission({ facturation_portail: m.regle_portail }, m.instructions ?? null);
  if (!r) return false;
  return [r.plateforme, ...r.noms].some((n) => memePlateforme(n, regle.plateforme) || regle.noms.some((x) => memePlateforme(n, x)));
}

/** La dernière mission de facturation du dossier (la sienne d'abord) : pour dire pourquoi la facture reste à Miya. */
function derniereFacturation(f: FactureAClasser, missions: readonly MissionDuDossier[]): MissionDuDossier | null {
  const sienne = missionDeLaFacture(f, missions);
  if (sienne) return sienne;
  return [...missions].filter((m) => m.dossier_id === f.dossier_id && memeMagasin(m, f) && estMissionFacturation(m))
    .sort((a, b) => texte(b.updated_at ?? b.created_at).localeCompare(texte(a.updated_at ?? a.created_at)))[0] ?? null;
}

/**
 * Les missions de facturation qui ont pu déposer cette facture, les plus récentes d'abord : la sienne, et les
 * facturations du dossier lancées depuis (relance, nouvelle mission pour la déposer) ; sans la sienne, toutes les
 * facturations du dossier. Une date inconnue compte (prudence : jamais de double dépôt).
 */
export function facturationsDeLaFacture<T extends MissionDuDossier>(f: FactureAClasser, missions: readonly T[]): T[] {
  const sienne = missionDeLaFacture(f, missions) as T | null;
  const depuis = sienne ? instant(sienne.created_at) : null;
  return missions.filter((m) => (sienne && m.id === sienne.id) || (m.dossier_id === f.dossier_id && memeMagasin(m, f) && estMissionFacturation(m)
    && (depuis === null || (instant(m.created_at) ?? Infinity) >= depuis)))
    .sort((a, b) => texte(b.updated_at ?? b.created_at).localeCompare(texte(a.updated_at ?? a.created_at)));
}

/**
 * La mission de facturation la plus récente qui dit avoir déposé la facture sans démenti de l'opticien (la sienne ou
 * une facturation lancée depuis), ou null. `filtre` : seulement certaines (le classement écarte celles qui portent la règle).
 */
export function depotDitPar<T extends MissionDuDossier>(f: FactureAClasser, missions: readonly T[], filtre: (m: T) => boolean = () => true): T | null {
  return facturationsDeLaFacture(f, missions).find((m) => ditDeposee(f, m) && filtre(m)) ?? null;
}

/** Pourquoi une facture sans règle « opticien » reste à Miya (jamais « à déposer par vous »). */
function motifMiya(f: FactureAClasser, missions: readonly MissionDuDossier[], organisme: Organisme | null): string {
  const sur = organisme ? ` sur ${organisme.nom}` : "";
  if (missionEnRoute(f, missions)) return `à Miya${sur} : une de ses missions est en route ou attend une réponse pour cette facture`;
  if (depotDitPar(f, missions)) return `Miya dit l'avoir envoyée${sur} : envoi à vérifier, pas à déposer par vous`;
  const m = derniereFacturation(f, missions);
  if (m && missionSansEnvoi(m)) return `à envoyer par Miya${sur} : préparée sans envoyer (jamais à déposer par vous)`;
  if (m && ["echec", "annulee"].includes(m.statut)) return `à envoyer par Miya${sur} : sa mission s'est arrêtée, elle est à relancer (jamais à déposer par vous)`;
  return `à envoyer par Miya${sur} : aucune règle ne laisse ce portail à l'opticien`;
}

/**
 * La décision pour une facture : à déposer par l'opticien sur un portail (avec où et pourquoi), ou non (avec le motif,
 * pour le rapport du rattrapage). `regle` : la règle « Qui facture sur le portail » du dossier, telle que les missions
 * la reçoivent (regleFacturationPortail) ; `organisme` : organismeDuDossier (seulement pour le motif) ; `ficheRegle` :
 * ficheDeLaRegle.
 */
export function decisionClassement(f: FactureAClasser, c: {
  regle: ReglePortail | null; ficheRegle?: string | null; organisme?: Organisme | null; missions: readonly MissionDuDossier[];
}): DecisionClassement {
  if (!factureAClasser(f)) return { classer: false, motif: "déjà classée, déjà déposée, annulée, ou pas faite dans le logiciel" };
  if (!c.regle) return { classer: false, motif: motifMiya(f, c.missions, c.organisme ?? null) };
  // Une mission en route qui ne connaît pas la règle pourrait encore déposer la facture : rien tant qu'elle n'est pas finie
  if (missionsEnRoute(f, c.missions).some((m) => !missionPorteLaRegle(m, c.regle as ReglePortail))) {
    return { classer: false, motif: `une mission de Miya est en route pour cette facture sans connaître la règle de ${c.regle.plateforme} : rien n'est classé avant sa fin (pas de double dépôt)` };
  }
  // Une mission de facturation de la facture (la sienne ou une lancée depuis, sans la règle) dit l'avoir déposée : à
  // vérifier, jamais à redéposer
  if (depotDitPar(f, c.missions, (m) => !missionPorteLaRegle(m, c.regle as ReglePortail))) {
    return { classer: false, motif: `Miya dit l'avoir déposée sur ${c.regle.plateforme} : envoi à vérifier, pas à déposer par vous (pas de double dépôt)` };
  }
  return { classer: true, plateforme: c.regle.plateforme, fiche: c.ficheRegle ?? null, raison: portailSansRobot(c.regle) ? "sans_robot" : "opticien" };
}

/** Ce qui est écrit sur la facture classée : `details` complétés (rien n'est retiré) et plus d'échéance avant le dépôt. */
export function majClassement(f: FactureAClasser, d: Extract<DecisionClassement, { classer: true }>, o: { accord: string; quand: string }) {
  const det = objet(f.details);
  const avant = objet(det.portail);
  const montant = typeof avant.montant === "number" && Number.isFinite(avant.montant) && avant.montant > 0 ? avant.montant : null;
  return {
    details: {
      ...det,
      transmission: TRANSMISSION_PORTAIL_OPTICIEN,
      portail: {
        ...avant, plateforme: d.plateforme, ...(d.fiche ? { fiche: d.fiche } : {}),
        accord: texte(avant.accord) || o.accord, date_delivrance: texte(avant.date_delivrance) || texte(f.date_emission) || texte(det.emise_le),
        montant,
      },
      classement: { ...objet(det.classement), raison: d.raison, le: o.quand, par: "miya", note: true },
    },
    echeance: null,
  };
}

/** La facture a-t-elle déjà eu sa note de classement (classée une première fois, puis remise à Miya) ? */
export const noteDejaEcrite = (f: FactureAClasser) => objet(objet(f.details).classement).note === true;

const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** La note écrite dans le dossier, une seule fois par facture. */
export function noteClassement(numero: string, d: Extract<DecisionClassement, { classer: true }>, mention: MentionAccord): string {
  return `Facture n° ${numero} : à déposer par vous sur ${d.plateforme} (${RAISONS_CLASSEMENT[d.raison]}). Elle est dans « À facturer sur les plateformes ».`
    + (mention ? ` ${majuscule(mention.texte)}.` : "");
}

/**
 * Une facture classée par ce classement (`details.classement.par = "miya"`) qui n'a plus de raison d'être dans la liste
 * de l'opticien : son portail n'est plus réglé « l'opticien facture lui-même » ni sans robots (`regleActuelle` nulle).
 * Tant qu'il l'est, elle reste dans la liste, quelle que soit la raison notée à son classement (même « préparée sans
 * envoyer », raison retirée le 23/12). Elle est remise à Miya : `details` sans `transmission` ni
 * `portail`, la trace du classement gardée. Jamais une facture classée autrement (fin de mission avec la règle,
 * bouton de l'opticien) ni déjà déposée. null : rien à changer. L'appelant ne l'applique que si toutes les fiches ont
 * été lues (une lecture en échec ne retire jamais une règle).
 */
export function declassement(f: FactureAClasser, regleActuelle: ReglePortail | null, quand: string): Record<string, unknown> | null {
  const d = objet(f.details);
  const cl = objet(d.classement);
  if (cl.par !== "miya" || d.transmission !== TRANSMISSION_PORTAIL_OPTICIEN || d.envoi_mutuelle !== "a_faire" || !STATUTS_A_DEPOSER.includes(f.statut)) return null;
  if (regleActuelle) return null;
  const { transmission: _t, portail: _p, ...reste } = d;
  return { ...reste, classement: { ...cl, retiree_le: quand, retiree_car: cl.raison === "preparee" ? "préparée sans envoyer : à envoyer par Miya" : "plus réglée « l'opticien facture lui-même » : à envoyer par Miya" } };
}

/**
 * La note du dossier quand une facture est remise à Miya (une seule fois). La facture prend alors son état « À envoyer
 * par Miya sur X » (lib/envoi-par-miya.ts) : « Relancer l'envoi » dans le dossier et sur la page Factures, relance
 * automatique au passage horaire après une panne passagère de sa mission.
 */
export const noteRemiseAMiya = (numero: string, plateforme: string) =>
  `Facture n° ${numero} : retirée de « À facturer sur les plateformes ». ${plateforme ? `${plateforme} est facturée par Miya` : "Ce portail est facturé par Miya"} : c'est Miya qui l'envoie, pas vous. `
  + "Son état est dans le dossier (« Relancer l'envoi » pour que Miya la dépose) ; si vous l'avez déjà déposée vous-même, notez-le avec « Envoyée à la mutuelle ».";

/** La phrase de la tâche quand une facture qui doit être dans la liste n'y est pas (même titre : pas de doublon). */
export const titreAbsenceListe = (numero: string, plateforme: string) =>
  `Facture n° ${numero} à déposer sur ${plateforme} : elle n'apparaît pas dans À facturer sur les plateformes`;
