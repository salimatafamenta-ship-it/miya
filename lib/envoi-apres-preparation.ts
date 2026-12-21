// Après « Préparer sans envoyer » : l'opticien a vérifié la préparation et clique sur « C'est bon, envoyer ».
// La même mission repart en mode normal (statut « en_attente »), une seule fois :
// - la consigne « Préparer sans envoyer » est retirée des instructions, la fiche et les autorisations reprennent leur
//   forme normale, et une consigne de reprise prudente est écrite en tête (le robot en service ne lit que ce texte) ;
// - les autorisations du magasin sont relues : le clic vaut validation de l'opticien, pour cette mission seulement,
//   des opérations réglées sur « Miya prépare, je valide » ; « Je m'en occupe » reste refusé ;
// - rien ne repart si le dossier a avancé depuis (demande déjà envoyée, facture déjà émise, même opération en cours).
// Les fonctions pures sont testées dans tests/envoi-apres-preparation.test.ts ; l'écriture en base est à la fin.
import type { SupabaseClient } from "@supabase/supabase-js";
import { consigneDecision, decisionPour, libelleOperation, reponseOperation, type Decision } from "./autorisations";
import { autorisationsSansEnvoi, blocAutorisationsVente } from "./departs";
import { factureEnAttente } from "./facture-emission";
import { missionMemeOperation, operationsDuSavoir, pecDejaEnvoyee, type OperationsMission } from "./garde-mission";
import { estSansEnvoi, gestesFaits } from "./robot-garde";
import { numeroValable } from "./robot-resultat";
import { BLOC_REPRISE, ENTETE_REPRISE, instructionsDeReprise } from "./reprise-mission";
import { CONSIGNE_RESULTAT } from "./tache-confier";
import { remplacerAutorisations } from "./tache-mission";
import { CONSIGNE_SANS_ENVOI, MODE_SANS_ENVOI, QUI_FAIT, SUITES_APRES_ACCORD } from "./vente";

type Objet = Record<string, unknown>;
type LignesBloc = Parameters<typeof blocAutorisationsVente>[0];
const objet = (v: unknown): Objet => (v && typeof v === "object" && !Array.isArray(v) ? v as Objet : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** La note écrite dans la conversation du dossier au moment du clic. */
export const NOTE_ENVOI_ACCORDE = "Envoi accordé par l'opticien après la préparation.";
/** Ajoutée aux opérations que le clic autorise, dans le bloc d'autorisations de la mission. */
export const NOTE_ACCORD = "validation donnée par l'opticien pour cette mission, après la préparation : fais-le une seule fois, " +
  "après avoir vérifié à l'écran que rien n'est déjà parti";
/** Première ligne de la consigne écrite en tête des instructions : sert aussi à ne pas l'écrire deux fois. */
export const ENTETE_ENVOI_ACCORDE = "ENVOI ACCORDÉ PAR L'OPTICIEN APRÈS LA PRÉPARATION — consigne prioritaire, plus forte que la procédure ci-dessous.";
/** La phrase de reprise demandée par la créatrice, mot pour mot. */
export const PHRASE_REPRISE = "Une préparation a déjà été faite : vérifie à l'écran ce qui existe déjà avant tout geste, " +
  "ne refais jamais un envoi, un dépôt, une commande ou une facture qui existe.";
/** La ligne de la fiche « Validation avant envoi demandée » (lignesFiche) : le clic de l'opticien est cette validation. */
export const LIGNE_VALIDER_AVANT_ENVOI = "Validation avant envoi demandée pour cette vente : prépare, n'envoie rien et demande la validation de l'opticien avant chaque envoi.";
export const LIGNE_VALIDATION_DONNEE = "Validation avant envoi demandée pour cette vente : l'opticien l'a donnée après la préparation, pour cette mission (chaque envoi une seule fois).";
/** L'exception que « Préparer sans envoyer » écrit sur une ligne d'autorisation abaissée (autorisationsSansEnvoi). */
export const EXCEPTION_SANS_ENVOI = autorisationsSansEnvoi([{ operation: "auto.pec", decision: "seule", consigne: "" }], true)[0].exception ?? "";

/** Ce qui est lu d'une mission. */
export type MissionLue = {
  id: string; statut: string; type?: string | null; titre?: string | null;
  instructions?: string | null; donnees?: unknown; resultat?: unknown; dossier_id?: string | null; updated_at?: string | null;
};
/** Ce qui est lu du magasin et du dossier pour décider. */
export type ContexteEnvoi = {
  parametres: Objet | null; autonomie: string | null;
  /** savoir_faire.declencheur de la tâche suivie (une tâche du magasin réglée sur un départ de vente). */
  declencheur?: string | null;
  pecs?: readonly { statut?: string | null; numero_pec?: string | null; organisme?: string | null; details?: unknown }[];
  /** Nombre de factures du dossier ni brouillon ni annulées. */
  facturesEmises?: number;
  facturesBrouillon?: readonly { numero: string }[];
  /** Les autres missions du dossier (celle-ci peut y figurer : elle est écartée). */
  missionsDossier?: readonly { id: string; type: string; statut: string; donnees?: unknown; resultat?: unknown }[];
};

export type LigneEnvoi = { operation: string; decision: Decision };
export type Evaluation =
  /** Pas une mission préparée sans envoi (ou pas encore terminée) : rien à afficher. */
  | { cas: "hors_sujet" }
  /** Déjà envoyée par ce bouton. */
  | { cas: "deja_accorde"; le: string }
  /** Préparée sans envoi, mais rien ne peut partir : la phrase l'explique. */
  | { cas: "bloque"; raison: string; aVous: string[] }
  | {
    cas: "pret"; lignes: LigneEnvoi[];
    /** Réglées sur « Miya prépare, je valide » : le clic les valide pour cette mission. */
    accordees: string[];
    /** Réglées sur « Miya le fait seule ». */
    seules: string[];
    /** Réglées sur « Je m'en occupe » : restent refusées. */
    aVous: string[];
  };

const PRUDENCE: Record<Decision, number> = { jamais: 0, valider: 1, seule: 2 };
const plusPrudente = (a: Decision, b: Decision): Decision => (PRUDENCE[a] <= PRUDENCE[b] ? a : b);
const DECISIONS: readonly Decision[] = ["seule", "valider", "jamais"];

/** Les lignes d'autorisation écrites par « Nouvelle vente » dans la mission (donnees.vente.autorisations). */
export function lignesVente(donnees: unknown): { operation: string; decision: Decision; exception?: string }[] {
  const l = objet(objet(donnees).vente).autorisations;
  if (!Array.isArray(l)) return [];
  return l.map(objet).filter((x) => typeof x.operation === "string" && DECISIONS.includes(x.decision as Decision))
    .map((x) => ({ operation: x.operation as string, decision: x.decision as Decision, ...(typeof x.exception === "string" ? { exception: x.exception } : {}) }));
}

/** Avant « Préparer sans envoyer » : une ligne abaissée de « seule » à « valider » retrouve sa décision. */
const decisionAvantSansEnvoi = (l: { decision: Decision; exception?: string }): Decision =>
  l.decision === "valider" && l.exception === EXCEPTION_SANS_ENVOI ? "seule" : l.decision;

/** Une mission de formation ou un essai : jamais concernée. */
function estEssai(m: MissionLue, d: Objet): boolean {
  return m.type === "apprentissage" || !!d.mode_formation || !!d.entrainement_rejeu || !!d.essai;
}

/** La demande d'une tâche confiée par formulaire, si c'en est une. */
const demandeTache = (d: Objet): Objet | null => {
  const t = objet(d.tache);
  return Object.keys(t).length ? objet(t.demande) : null;
};

/** Les opérations que la mission engage : celles du parcours suivi, et pour une vente celles de ses lignes. */
export function operationsDeMission(m: MissionLue, declencheur?: string | null): OperationsMission {
  const d = objet(m.donnees);
  const sf = typeof d.savoir_faire_id === "string" ? d.savoir_faire_id : null;
  const duSavoir = operationsDuSavoir({ id: sf, declencheur: declencheur ?? null });
  const vente = demandeTache(d) ? [] : lignesVente(d);
  if (!vente.length) return duSavoir;
  const autres = [...new Set(vente.map((l) => l.operation))].filter((o) => o !== duSavoir.principale);
  return { principale: duSavoir.principale, autres };
}

/**
 * Les décisions d'aujourd'hui pour chaque opération de la mission : la plus prudente entre la règle actuelle du
 * magasin (decisionPour) et le choix de la vente (avant « Préparer sans envoyer »).
 */
export function decisionsPourEnvoi(m: MissionLue, c: Pick<ContexteEnvoi, "parametres" | "autonomie" | "declencheur">): { principale: string | null; lignes: LigneEnvoi[] } {
  const ops = operationsDeMission(m, c.declencheur);
  const vente = demandeTache(objet(m.donnees)) ? [] : lignesVente(m.donnees);
  const toutes = [...new Set([...(ops.principale ? [ops.principale] : []), ...ops.autres])];
  const lignes = toutes.map((operation) => {
    let decision = decisionPour(operation, c.parametres, c.autonomie);
    for (const l of vente.filter((x) => x.operation === operation)) decision = plusPrudente(decision, decisionAvantSansEnvoi(l));
    return { operation, decision };
  });
  return { principale: ops.principale, lignes };
}

const ETATS_PARTIS = ["attente_verification", "envoi_a_verifier", "envoye"];
const STATUTS_PEC_PARTIS = ["envoyee", "accordee", "refusee", "annulee"];

/** Ce que le résultat de la préparation montre d'un envoi : une phrase si quelque chose est peut-être parti, sinon null. */
export function traceDEnvoi(resultat: unknown, donnees: unknown): string | null {
  const r = objet(resultat);
  const numero = numeroValable(typeof r.numero === "string" ? r.numero : null);
  if (numero) return `un numéro de dépôt est noté sur cette mission (n° ${numero})`;
  if (ETATS_PARTIS.includes(texte(r.etat_envoi)) || Object.keys(objet(r.preuve)).length) return "un envoi est noté sur cette mission";
  if (STATUTS_PEC_PARTIS.includes(texte(r.statut_pec))) return "un statut de prise en charge est noté sur cette mission";
  if (gestesFaits(objet(donnees)).length) return "un bouton d'envoi a déjà été cliqué pendant la préparation";
  return null;
}

/** Le dossier a-t-il avancé d'une façon qui rendrait l'envoi faux ? Rend la raison, ou null. */
export function dossierAvance(m: MissionLue, principale: string | null, c: ContexteEnvoi): string | null {
  if (!m.dossier_id) return null;
  if (principale === "auto.pec") {
    const envoyee = pecDejaEnvoyee(c.pecs ?? []);
    if (envoyee) {
      return `une demande de prise en charge est déjà ${envoyee.statut === "accordee" ? "accordée" : "envoyée"} pour ce dossier` +
        `${envoyee.organisme ? ` (${envoyee.organisme}${envoyee.numero_pec ? `, n° ${envoyee.numero_pec}` : ""})` : ""}`;
    }
    if ((c.pecs ?? []).some((p) => ETATS_PARTIS.includes(texte(objet(p.details).etat_envoi)))) {
      return "une demande de prise en charge de ce dossier est déjà partie ou attend une vérification";
    }
  }
  if (principale === "auto.facture") {
    if ((c.facturesEmises ?? 0) > 0) return "une facture a déjà été émise pour ce dossier";
    const facturation = (c.missionsDossier ?? []).filter((x) => x.id !== m.id && x.type === "facturer_logiciel")
      .map((x) => ({ statut: x.statut, numero: texte(objet(x.donnees).numero) || null }));
    if (factureEnAttente(c.facturesBrouillon ?? [], facturation)) return "une facture est déjà préparée pour ce dossier et attend sa création dans le logiciel";
  }
  const autres = (c.missionsDossier ?? []).filter((x) => x.id !== m.id);
  const d = objet(m.donnees);
  const sf = typeof d.savoir_faire_id === "string" ? d.savoir_faire_id : null;
  if (missionMemeOperation(autres, { type: m.type ?? "executer_savoir_faire", savoirFaireId: sf, donnees: m.donnees })) {
    return "la même opération est déjà en cours sur ce dossier dans une autre mission";
  }
  // Une autre mission du même parcours a déjà abouti avec une preuve d'envoi
  const faite = sf && autres.find((x) => x.statut === "terminee" && texte(objet(x.donnees).savoir_faire_id) === sf
    && (numeroValable(texte(objet(x.resultat).numero)) || texte(objet(x.resultat).etat_envoi) === "envoye"));
  if (faite) return "une autre mission a déjà fait cet envoi pour ce dossier";
  return null;
}

/**
 * La mission peut-elle repartir pour envoyer ? Terminée, préparée sans envoi, sans trace d'envoi, pas déjà envoyée
 * par ce bouton, dossier qui n'a pas avancé, et au moins l'opération principale permise par le magasin.
 */
export function evaluerEnvoi(m: MissionLue, c: ContexteEnvoi): Evaluation {
  const d = objet(m.donnees);
  if (estEssai(m, d)) return { cas: "hors_sujet" };
  const accorde = objet(d.envoi_accorde);
  if (Object.keys(accorde).length) return { cas: "deja_accorde", le: texte(accorde.le) };
  if (m.statut !== "terminee" || !estSansEnvoi(d)) return { cas: "hors_sujet" };
  const { principale, lignes } = decisionsPourEnvoi(m, c);
  const aVous = lignes.filter((l) => l.decision === "jamais").map((l) => l.operation);
  const bloque = (raison: string): Evaluation => ({ cas: "bloque", raison, aVous });
  if (texte(demandeTache(d)?.resultat) === "analyser") {
    return bloque("Cette tâche a été confiée pour analyser et rendre compte : il n’y a rien à envoyer.");
  }
  const trace = traceDEnvoi(m.resultat, d);
  if (trace) return bloque(`Miya ne renvoie rien : ${trace}. Vérifiez sur le site ce qui est déjà parti.`);
  if (principale && aVous.includes(principale)) {
    return bloque(`Vous avez répondu « Je m’en occupe » pour « ${libelleOperation(principale)} » : Miya ne l’envoie pas. Le dossier est prêt pour que vous le fassiez.`);
  }
  if (!lignes.length || lignes.every((l) => l.decision === "jamais")) {
    return bloque("Vous vous occupez vous-même de toutes les opérations de cette mission : Miya n’envoie rien.");
  }
  const avance = dossierAvance(m, principale, c);
  if (avance) return bloque(`Miya n’envoie pas : ${avance}. Envoyer la préparation ferait un doublon.`);
  return {
    cas: "pret", lignes, aVous,
    accordees: lignes.filter((l) => l.decision === "valider").map((l) => l.operation),
    seules: lignes.filter((l) => l.decision === "seule").map((l) => l.operation),
  };
}

// ------------------------------------------------------------------ Lecture en base (magasin du compte)

type Db = SupabaseClient;
const COLONNES = "id, statut, type, titre, instructions, donnees, resultat, dossier_id, updated_at";

/** Le magasin et le dossier, lus pour décider. Toute lecture est limitée au magasin (owner_id). */
export async function lireContexteEnvoi(db: Db, ownerId: string, m: MissionLue): Promise<ContexteEnvoi> {
  const d = objet(m.donnees);
  const sf = typeof d.savoir_faire_id === "string" ? d.savoir_faire_id : null;
  const dossier = m.dossier_id ?? null;
  const vide = Promise.resolve({ data: [] as never[] });
  const [{ data: mag }, savoir, pecs, emises, brouillons, missions] = await Promise.all([
    db.from("magasins").select("parametres, autonomie").eq("owner_id", ownerId).maybeSingle(),
    sf ? db.from("savoir_faire").select("declencheur").eq("id", sf).maybeSingle().then((r) => r.data) : Promise.resolve(null),
    dossier ? db.from("prises_en_charge").select("statut, numero_pec, organisme, details").eq("owner_id", ownerId).eq("dossier_id", dossier) : vide,
    dossier ? db.from("factures").select("id").eq("owner_id", ownerId).eq("dossier_id", dossier).not("statut", "in", "(brouillon,annulee)") : vide,
    dossier ? db.from("factures").select("numero").eq("owner_id", ownerId).eq("dossier_id", dossier).eq("statut", "brouillon") : vide,
    dossier ? db.from("missions").select("id, type, statut, donnees, resultat").eq("owner_id", ownerId).eq("dossier_id", dossier) : vide,
  ]);
  return {
    parametres: (mag?.parametres as Objet | null) ?? null, autonomie: (mag?.autonomie as string | null) ?? null,
    declencheur: (savoir as { declencheur?: string | null } | null)?.declencheur ?? null,
    pecs: (pecs.data ?? []) as ContexteEnvoi["pecs"], facturesEmises: (emises.data ?? []).length,
    facturesBrouillon: (brouillons.data ?? []) as { numero: string }[],
    missionsDossier: (missions.data ?? []) as ContexteEnvoi["missionsDossier"],
  };
}

/** L'évaluation d'une mission de ce magasin (null si elle n'est pas lisible). */
export async function evaluerMission(db: Db, ownerId: string, missionId: string): Promise<{ mission: MissionLue; evaluation: Evaluation } | null> {
  const { data } = await db.from("missions").select(COLONNES).eq("id", missionId).eq("owner_id", ownerId).maybeSingle();
  if (!data) return null;
  const mission = data as MissionLue;
  const d = objet(mission.donnees);
  // Lecture du dossier seulement pour une mission qui pourrait être concernée
  if (mission.statut !== "terminee" || !estSansEnvoi(d) || Object.keys(objet(d.envoi_accorde)).length) {
    return { mission, evaluation: evaluerEnvoi(mission, { parametres: null, autonomie: null }) };
  }
  return { mission, evaluation: evaluerEnvoi(mission, await lireContexteEnvoi(db, ownerId, mission)) };
}
