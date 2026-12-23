// Classement dans « À facturer sur les plateformes » (demande de l'opticienne du 23/12 : une facture faite dans le
// logiciel et à déposer par l'opticien sur le portail n'entrait pas toujours dans la liste).
// UNE décision, partagée par l'enregistrement d'une facture, la fin de mission, le rattrapage des anciennes factures et
// les contrôles (lib/classement-portail-passage.ts l'applique) : une facture faite dans le logiciel est « à déposer par
// vous sur X » quand
//   - elle est émise dans le logiciel, envoi à la mutuelle pas fait (`details.envoi_mutuelle = "a_faire"`), ni annulée
//     ni brouillon, et pas encore classée ;
//   - ET Miya ne la déposera pas elle-même, par règle : la fiche de la plateforme (ou de la mutuelle qui a son propre
//     portail) dit « L'opticien facture lui-même sur le portail » ; ou ce portail n'accepte pas les robots ; ou la
//     facture a été préparée par Miya « sans envoyer » (elle attend l'accord de l'opticien) et l'organisme se facture
//     sur un portail.
// Un arrêt de mission (échec, arrêt, annulation, besoin d'aide) n'est JAMAIS une raison : c'est à Miya de reprendre
// et de déposer elle-même (consigne de l'opticienne, 23/12 : « les arrêts de mission ne font pas partie des à facturer
// par l'opticien »). Pendant qu'une mission de Miya est en route pour cette facture, rien n'est classé (pas de double
// dépôt).
// Toutes les plateformes et mutuelles : aucun nom n'est écrit ici, tout vient des fiches de « La norme » et du dossier.
// Fonctions pures (sans base), utilisées par le site et par le robot ; testées dans tests/classement-portail.test.ts.
import { estMissionFacturation, TRANSMISSION_PORTAIL_OPTICIEN, type MissionAFacturer } from "./facture-logiciel";
import { memePlateforme, portailSansRobot, valeurFactureParOpticien, CLE_FACTURATION_PORTAIL, type CarteFacturationPortail, type ReglePortail } from "./facturation-portail";
import { estSansEnvoi } from "./robot-garde";
import { PROPRE_PORTAIL, SELON_CARTE } from "./norme";
import type { MentionAccord } from "./accord-facture";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Statuts d'une facture émise que rien n'a encore réglée : ni brouillon, ni annulée, ni payée. */
export const STATUTS_A_DEPOSER = ["emise", "en_retard", "payee_partiel"];

/** Une mission de Miya encore en route (pas finie) : tant qu'elle l'est, rien n'est classé pour sa facture. */
export const MISSION_EN_ROUTE = ["en_attente", "a_valider", "en_cours", "prise_en_main", "pause_budget", "attente_document", "besoin_humain"];

/** Une facture telle que le passage la lit. */
export type FactureAClasser = {
  id: string; owner_id: string | null; dossier_id: string | null; numero: string; statut: string;
  date_emission?: string | null; echeance?: string | null; part_mutuelle?: unknown; details?: unknown;
};

/** Une mission du dossier telle que le passage la lit (sans son résultat ni ses instructions). */
export type MissionDuDossier = MissionAFacturer & {
  id: string; owner_id?: string | null; dossier_id: string | null; statut: string;
  /** `donnees.sans_envoi` et `donnees.vente.mode` : « Préparer sans envoyer ». */
  sans_envoi?: unknown; vente_mode?: unknown;
  created_at?: string | null; updated_at?: string | null;
};

/** Une fiche du catalogue commun (plateforme ou mutuelle) avec ses réponses de « La norme ». */
export type FicheCatalogue = {
  id: string; genre: "plateforme" | "mutuelle"; nom: string; reponses: Record<string, unknown>;
  url?: string | null; domaines?: readonly string[] | null;
};

/** Où déposer la facture : nom, identifiant de fiche (« p:… » ou « m:… »), comment il se facture. */
export type Organisme = {
  nom: string; fiche: string | null; genre: "plateforme" | "mutuelle";
  /** « portail » : la facture se dépose sur un site ; « autre » : télétransmission, logiciel ou e-mail ; null : inconnu. */
  mode: "portail" | "autre" | null;
  /** Un portail est connu (une plateforme, ou une mutuelle avec son propre portail ou une adresse au catalogue). */
  portailConnu: boolean;
};

export type RaisonClassement = "opticien" | "sans_robot" | "preparee";
/** La raison telle que la note du dossier la dit. */
export const RAISONS_CLASSEMENT: Record<RaisonClassement, string> = {
  opticien: "la fiche de ce portail dit que c'est vous qui facturez",
  sans_robot: "ce portail n'accepte pas les robots",
  preparee: "préparée par Miya sans envoyer, pas encore déposée",
};
/** La mention de la ligne de la liste pour une facture préparée par Miya sans envoyer. */
export const MENTION_PREPAREE = "Préparée par Miya, pas encore déposée";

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

/**
 * Comment l'organisme se facture, d'après sa fiche : « Qui facture sur le portail » réglé, puis « Comment le magasin est
 * payé de la part mutuelle » (reglement), puis « Ce qu'il faut envoyer après la facture » (facturation). null : inconnu.
 */
export function modeFacturation(reponses: Record<string, unknown>): "portail" | "autre" | null {
  const fp = texte(reponses[CLE_FACTURATION_PORTAIL]);
  if (fp) return "portail";
  for (const cle of ["reglement", "facturation"]) {
    const v = reponses[cle];
    const t = sansAccent(Array.isArray(v) ? v.map(String).join(" ") : texte(v));
    if (!t) continue;
    if (/\bportail|sur (son|le|leur) site|en ligne|depos|depot/.test(t)) return "portail";
    if (/teletransmi|noemie|automatiquement|logiciel|e-?mail|courriel|par mail|courrier/.test(t)) return "autre";
  }
  return null;
}

/** « Par quelle plateforme passe cette mutuelle ? » (réponse `via`) : les plateformes nommées, son propre portail, « ça dépend ». */
export function plateformesVia(reponses: Record<string, unknown>): { plateformes: string[]; propre: boolean; selon: boolean } {
  const v = reponses.via;
  const items = (Array.isArray(v) ? v.map(String) : texte(v).split(/\s*;\s*/)).map((x) => x.trim()).filter(Boolean);
  const est = (x: string, y: string) => sansAccent(x) === sansAccent(y);
  return {
    plateformes: items.filter((x) => !est(x, PROPRE_PORTAIL) && !est(x, SELON_CARTE)),
    propre: items.some((x) => est(x, PROPRE_PORTAIL)), selon: items.some((x) => est(x, SELON_CARTE)),
  };
}

const ficheDe = (fiches: readonly FicheCatalogue[], nom: string, genre: FicheCatalogue["genre"]) =>
  fiches.find((f) => f.genre === genre && f.nom.trim().toLowerCase() === nom.trim().toLowerCase())
  ?? fiches.find((f) => f.genre === genre && memePlateforme(f.nom, nom));

/** La seule plateforme par laquelle passe la mutuelle du dossier (réponse `via` de sa fiche), sinon null (aucune, plusieurs, « ça dépend »). */
function plateformeViaMutuelle(mutuelle: string | undefined, fiches: readonly FicheCatalogue[]): string | null {
  const fm = mutuelle ? ficheDe(fiches, mutuelle, "mutuelle") : undefined;
  if (!fm) return null;
  const via = plateformesVia(fm.reponses);
  return !via.selon && !via.propre && via.plateformes.length === 1 ? via.plateformes[0] : null;
}

/**
 * Les noms qui décident de la règle « Qui facture sur le portail » (regleFacturationPortail) : ceux du dossier ; si le
 * dossier ne nomme aucune plateforme, la plateforme par laquelle passe sa mutuelle (réponse `via`, une seule).
 */
export function nomsPourRegle(noms: { plateformes: readonly string[]; mutuelles: readonly string[] }, fiches: readonly FicheCatalogue[]) {
  if (noms.plateformes.length) return { plateformes: [...noms.plateformes], mutuelles: [...noms.mutuelles] };
  const via = plateformeViaMutuelle(noms.mutuelles[0], fiches);
  return { plateformes: via ? [via] : [], mutuelles: [...noms.mutuelles] };
}

/**
 * Où se dépose la facture du dossier : la plateforme que le dossier nomme ; sinon la plateforme par laquelle passe sa
 * mutuelle (une seule, réponse `via`) ; sinon la mutuelle elle-même (son propre portail). null : rien n'est nommé, ou
 * la mutuelle passe par plusieurs plateformes (« ça dépend de la carte ») : Miya ne choisit pas à la place du dossier.
 */
export function organismeDuDossier(noms: { plateformes: readonly string[]; mutuelles: readonly string[] }, fiches: readonly FicheCatalogue[]): Organisme | null {
  const plateforme = (nom: string): Organisme => {
    const f = ficheDe(fiches, nom, "plateforme");
    return { nom: f?.nom ?? nom.trim(), fiche: f ? `p:${f.id}` : null, genre: "plateforme", mode: f ? modeFacturation(f.reponses) : null, portailConnu: true };
  };
  if (noms.plateformes[0]) return plateforme(noms.plateformes[0]);
  const mutuelle = noms.mutuelles[0];
  if (!mutuelle) return null;
  const fm = ficheDe(fiches, mutuelle, "mutuelle");
  if (!fm) return { nom: mutuelle.trim(), fiche: null, genre: "mutuelle", mode: null, portailConnu: false };
  const via = plateformesVia(fm.reponses);
  if (!via.selon && !via.propre && via.plateformes.length === 1) return plateforme(via.plateformes[0]);
  if (via.selon || via.plateformes.length > 1) return null;
  return { nom: fm.nom, fiche: `m:${fm.id}`, genre: "mutuelle", mode: modeFacturation(fm.reponses),
    portailConnu: via.propre || !!texte(fm.url) || !!fm.domaines?.length };
}

/** L'identifiant de fiche (« p:… » ou « m:… ») de la carte qui porte la règle, quand il est connu. */
export function ficheDeLaRegle(r: ReglePortail, cartes: readonly CarteFacturationPortail[]): string | null {
  const c = cartes.filter((x) => valeurFactureParOpticien(objet(x.reponses)[CLE_FACTURATION_PORTAIL]))
    .find((x) => (portailSansRobot(r) ? !!x.mutuelle_id && !x.plateforme_id : !!x.plateforme_id) && memePlateforme(x.nom, r.plateforme))
    ?? cartes.find((x) => memePlateforme(x.nom, r.plateforme));
  return c?.plateforme_id ? `p:${c.plateforme_id}` : c?.mutuelle_id ? `m:${c.mutuelle_id}` : null;
}

/** « Préparer sans envoyer » sur cette mission (lib/robot-garde.ts, estSansEnvoi). */
export const missionSansEnvoi = (m: MissionDuDossier) => estSansEnvoi({ sans_envoi: m.sans_envoi, vente: { mode: m.vente_mode } });

/** La mission qui a fait la facture (`details.mission_id`, ou `details.mission_facturation` d'une facture préparée). */
export function missionDeLaFacture(f: FactureAClasser, missions: readonly MissionDuDossier[]): MissionDuDossier | null {
  const d = objet(f.details);
  const id = texte(d.mission_id) || texte(d.mission_facturation);
  return id ? missions.find((m) => m.id === id && (!m.owner_id || !f.owner_id || m.owner_id === f.owner_id)) ?? null : null;
}

/** Une mission de Miya est-elle en route pour faire ou déposer cette facture (sa mission, ou une facturation du dossier) ? */
export function missionEnRoute(f: FactureAClasser, missions: readonly MissionDuDossier[]): boolean {
  const sienne = missionDeLaFacture(f, missions);
  return missions.some((m) => m.dossier_id === f.dossier_id && (!m.owner_id || !f.owner_id || m.owner_id === f.owner_id)
    && MISSION_EN_ROUTE.includes(m.statut) && (m.id === sienne?.id || estMissionFacturation(m)));
}

/**
 * La décision pour une facture : à déposer par l'opticien sur un portail (avec où et pourquoi), ou non (avec le motif,
 * pour le rapport du rattrapage). `regle` : la règle « Qui facture sur le portail » trouvée pour le dossier
 * (regleFacturationPortail avec nomsPourRegle) ; `organisme` : organismeDuDossier ; `ficheRegle` : ficheDeLaRegle.
 */
export function decisionClassement(f: FactureAClasser, c: {
  regle: ReglePortail | null; ficheRegle?: string | null; organisme: Organisme | null; missions: readonly MissionDuDossier[];
}): DecisionClassement {
  if (!factureAClasser(f)) return { classer: false, motif: "déjà classée, déjà déposée, annulée, ou pas faite dans le logiciel" };
  if (c.regle) {
    return { classer: true, plateforme: c.regle.plateforme, fiche: c.ficheRegle ?? null, raison: portailSansRobot(c.regle) ? "sans_robot" : "opticien" };
  }
  if (missionEnRoute(f, c.missions)) return { classer: false, motif: "une mission de Miya est en route pour cette facture" };
  const m = missionDeLaFacture(f, c.missions);
  if (m && missionSansEnvoi(m)) {
    if (!c.organisme) return { classer: false, motif: "préparée sans envoyer, mais la plateforme où la déposer n'est pas connue" };
    const surPortail = c.organisme.mode === "portail" || (c.organisme.mode == null && c.organisme.portailConnu);
    if (!surPortail) return { classer: false, motif: `préparée sans envoyer, mais ${c.organisme.nom} ne se facture pas sur un portail` };
    return { classer: true, plateforme: c.organisme.nom, fiche: c.organisme.fiche, raison: "preparee" };
  }
  if (m && ["echec", "besoin_humain", "annulee"].includes(m.statut)) {
    return { classer: false, motif: "mission arrêtée : c'est à Miya de reprendre et de déposer (pas à vous)" };
  }
  return { classer: false, motif: "Miya envoie elle-même cette facture (aucune règle ne la laisse à l'opticien)" };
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

/** La facture a-t-elle déjà eu sa note de classement (classée une première fois, puis reprise par Miya) ? */
export const noteDejaEcrite = (f: FactureAClasser) => objet(objet(f.details).classement).note === true;

const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** La note écrite dans le dossier, une seule fois par facture. */
export function noteClassement(numero: string, d: Extract<DecisionClassement, { classer: true }>, mention: MentionAccord): string {
  return `Facture n° ${numero} : à déposer par vous sur ${d.plateforme} (${RAISONS_CLASSEMENT[d.raison]}). Elle est dans « À facturer sur les plateformes ».`
    + (mention ? ` ${majuscule(mention.texte)}.` : "");
}

/**
 * Une facture classée « préparée sans envoyer » dont l'opticien a confié l'envoi à Miya (sa mission repart, sans
 * « Préparer sans envoyer ») : elle sort de la liste pendant que Miya dépose (pas de double dépôt). Les `details` sans
 * `transmission` ni `portail`, la trace du classement gardée ; null : rien à changer.
 */
export function declassement(f: FactureAClasser, missions: readonly MissionDuDossier[], quand: string): Record<string, unknown> | null {
  const d = objet(f.details);
  const cl = objet(d.classement);
  if (cl.raison !== "preparee" || cl.par !== "miya" || d.transmission !== TRANSMISSION_PORTAIL_OPTICIEN || d.envoi_mutuelle !== "a_faire") return null;
  const m = missionDeLaFacture(f, missions);
  if (!m || !MISSION_EN_ROUTE.includes(m.statut) || missionSansEnvoi(m)) return null;
  const { transmission: _t, portail: _p, ...reste } = d;
  return { ...reste, classement: { ...cl, retiree_le: quand, retiree_car: "envoi confié à Miya" } };
}

/** La phrase de la tâche quand une facture qui doit être dans la liste n'y est pas (même titre : pas de doublon). */
export const titreAbsenceListe = (numero: string, plateforme: string) =>
  `Facture n° ${numero} à déposer sur ${plateforme} : elle n'apparaît pas dans À facturer sur les plateformes`;
