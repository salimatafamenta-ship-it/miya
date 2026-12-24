// Après « Préparer sans envoyer » : l'opticien a vérifié la préparation et clique sur « C'est bon, envoyer ».
// La même mission repart en mode normal (statut « en_attente »), une seule fois :
// - la consigne « Préparer sans envoyer » est retirée des instructions, la fiche et les autorisations reprennent leur
//   forme normale, et une consigne de reprise prudente est écrite en tête (le robot en service ne lit que ce texte) ;
// - les autorisations du magasin sont relues : le clic vaut validation de l'opticien, pour cette mission seulement,
//   des opérations réglées sur « Miya prépare, je valide » ; « Je m'en occupe » reste refusé ;
// - rien ne repart si le dossier a avancé depuis (demande déjà envoyée, facture déjà émise, même opération en cours),
//   sauf une facture déjà faite que Miya doit encore envoyer : la mission repart pour la déposer seulement, avec la
//   consigne de ne pas en refaire une (lib/envoi-par-miya.ts, 23/12).
// Les fonctions pures sont testées dans tests/envoi-apres-preparation.test.ts ; l'écriture en base est à la fin.
import type { SupabaseClient } from "@supabase/supabase-js";
import { consigneDecision, decisionPour, libelleOperation, reponseOperation, type Decision } from "./autorisations";
import { autorisationsSansEnvoi, blocAutorisationsVente } from "./departs";
import { factureEnAttente } from "./facture-emission";
import { missionMemeOperation, operationsDuSavoir, pecDejaEnvoyee, type OperationsMission } from "./garde-mission";
import { OPERATIONS } from "./inscription";
import { estSansEnvoi, gestesFaits } from "./robot-garde";
import { numeroDuResultat } from "./numero-resultat";
import { piecesALaReprise } from "./pieces-reprise";
import { sitesAJourALaReprise } from "./sites-reprise";
import { BLOC_REPRISE, ENTETE_REPRISE, instructionsDeReprise } from "./reprise-mission";
import { CONSIGNE_RESULTAT } from "./tache-confier";
import { remplacerAutorisations } from "./tache-mission";
import { CONSIGNE_SANS_ENVOI, MODE_SANS_ENVOI, QUI_FAIT, SUITES_APRES_ACCORD } from "./vente";
import { ecrireSurChampsRelus } from "./champs-ecriture";
import { decisionDoubleFacture, type FactureGardee } from "./double-facture";
import { instructionsAvecDepot } from "./envoi-par-miya";
import { STATUTS_A_DEPOSER, verifieePasDeposee } from "./classement-portail";
import { estMissionFacturation } from "./facture-logiciel";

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
  /** Les pièces de la mission : complétées par les documents actuels du dossier quand elle repart (piecesALaReprise). */
  document_ids?: string[] | null;
  /** Ses sites : complétés par ceux que sa tâche donne aujourd'hui au magasin quand elle repart (sitesAJourALaReprise). */
  acces_id?: string | null; autres_acces_ids?: string[] | null;
};
/** Ce qui est lu du magasin et du dossier pour décider. */
export type ContexteEnvoi = {
  parametres: Objet | null; autonomie: string | null;
  /** savoir_faire.declencheur de la tâche suivie (une tâche du magasin réglée sur un départ de vente). */
  declencheur?: string | null;
  pecs?: readonly { statut?: string | null; numero_pec?: string | null; organisme?: string | null; details?: unknown }[];
  /** Nombre de factures du dossier ni brouillon ni annulées. */
  facturesEmises?: number;
  /**
   * Le n° de la facture déjà faite dans le logiciel que Miya doit encore envoyer (lib/double-facture.ts, « envoi
   * seul ») : la mission repart pour la déposer, sans en refaire une (lib/envoi-par-miya.ts).
   */
  envoiSeul?: string | null;
  facturesBrouillon?: readonly { numero: string }[];
  /** Les autres missions du dossier (celle-ci peut y figurer : elle est écartée). */
  missionsDossier?: readonly { id: string; type: string; statut: string; titre?: string | null; donnees?: unknown; resultat?: unknown }[];
  /**
   * Les missions dont l'opticien a vérifié sur le portail que la facture n'y est pas (« Pas déposée »,
   * lib/envoi-par-miya.ts), depuis leur dernière exécution : ce qu'elles disent de l'envoi ne compte plus.
   */
  dementies?: readonly string[];
  /** Une lecture a échoué (ou le magasin est introuvable) : rien n'est décidé sans avoir relu. */
  illisible?: boolean;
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
    /**
     * Opérations de la mission inconnues (tâche libre, parcours hors des 15 publiés) : le clic ne valide rien,
     * les opérations « Miya prépare, je valide » restent à valider geste par geste (listées ici).
     */
    aValider: string[];
    precises: boolean;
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
export function decisionsPourEnvoi(m: MissionLue, c: Pick<ContexteEnvoi, "parametres" | "autonomie" | "declencheur">): { principale: string | null; lignes: LigneEnvoi[]; precises: boolean } {
  const ops = operationsDeMission(m, c.declencheur);
  const vente = demandeTache(objet(m.donnees)) ? [] : lignesVente(m.donnees);
  const toutes = [...new Set([...(ops.principale ? [ops.principale] : []), ...ops.autres])];
  const lignes = toutes.map((operation) => {
    let decision = decisionPour(operation, c.parametres, c.autonomie);
    for (const l of vente.filter((x) => x.operation === operation)) decision = plusPrudente(decision, decisionAvantSansEnvoi(l));
    return { operation, decision };
  });
  // operationsDuSavoir rend toutes les opérations du magasin quand il ne connaît pas le parcours (tâche libre) :
  // on ne sait pas alors ce que la mission engage, et le clic ne doit rien valider en bloc.
  const precises = !(ops.principale === null && ops.autres.length >= OPERATIONS.length);
  return { principale: ops.principale, lignes, precises };
}

const ETATS_PARTIS = ["attente_verification", "envoi_a_verifier", "envoye"];
const STATUTS_PEC_PARTIS = ["envoyee", "accordee", "refusee", "annulee"];

/** Gestes faits dans le logiciel pour la facture elle-même : rien n'est parti vers la mutuelle. */
const GESTES_DE_LA_FACTURE = ["auto.facture", "auto.vente"];
const compact = (s: string) => s.replace(/\s+/g, "").toUpperCase();

/**
 * Ce que le résultat de la préparation montre d'un envoi : une phrase si quelque chose est peut-être parti, sinon null.
 * `factureFaite` : le n° de la facture déjà faite dans le logiciel que Miya doit encore envoyer ; ni ce numéro (ancien
 * champ `numero` du compte rendu) ni les gestes faits pour la facture elle-même ne sont un envoi.
 */
export function traceDEnvoi(resultat: unknown, donnees: unknown, factureFaite?: string | null): string | null {
  const r = objet(resultat);
  // D'abord `resultat.numero_pec` (robot actuel), puis l'ancien `resultat.numero`
  const numero = numeroDuResultat(r, "numero_pec")?.numero ?? null;
  if (numero && !(factureFaite && compact(numero) === compact(factureFaite))) return `un numéro de dépôt est noté sur cette mission (n° ${numero})`;
  if (ETATS_PARTIS.includes(texte(r.etat_envoi)) || Object.keys(objet(r.preuve)).length) return "un envoi est noté sur cette mission";
  if (STATUTS_PEC_PARTIS.includes(texte(r.statut_pec))) return "un statut de prise en charge est noté sur cette mission";
  const gestes = gestesFaits(objet(donnees)).filter((g) => !factureFaite || g.operations.some((op) => !GESTES_DE_LA_FACTURE.includes(op)));
  if (gestes.length) return "un bouton d'envoi a déjà été cliqué pendant la préparation";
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
    // La facture déjà faite que Miya doit encore envoyer : la mission repart pour la déposer, pas pour en refaire une
    if ((c.facturesEmises ?? 0) > 0 && !c.envoiSeul) return "une facture a déjà été émise pour ce dossier";
    const facturation = (c.missionsDossier ?? []).filter((x) => x.id !== m.id && x.type === "facturer_logiciel")
      .map((x) => ({ statut: x.statut, numero: texte(objet(x.donnees).numero) || null }));
    if (factureEnAttente(c.facturesBrouillon ?? [], facturation)) return "une facture est déjà préparée pour ce dossier et attend sa création dans le logiciel";
  }
  // Facture à déposer (déjà faite dans le logiciel, ou envoi de la facture) : une autre mission de facturation du dossier
  // dit l'avoir déjà déposée (quel que soit son statut : terminée, en échec, en attente de vérification), sans démenti de
  // l'opticien : jamais de second dépôt
  if (principale === "auto.envoi_facture" || c.envoiSeul) {
    const partie = (c.missionsDossier ?? []).some((x) => x.id !== m.id && estMissionFacturation(x)
      && ETATS_PARTIS.includes(texte(objet(x.resultat).etat_envoi)) && !(c.dementies ?? []).includes(x.id));
    if (partie) return "une autre mission de ce dossier dit avoir déjà déposé la facture (vérifiez d’abord sur le portail)";
  }
  const autres = (c.missionsDossier ?? []).filter((x) => x.id !== m.id);
  const d = objet(m.donnees);
  const sf = typeof d.savoir_faire_id === "string" ? d.savoir_faire_id : null;
  if (missionMemeOperation(autres, { type: m.type ?? "executer_savoir_faire", savoirFaireId: sf, donnees: m.donnees })) {
    return "la même opération est déjà en cours sur ce dossier dans une autre mission";
  }
  // Une autre mission du même parcours a déjà abouti avec une preuve d'envoi
  const faite = sf && autres.find((x) => x.statut === "terminee" && texte(objet(x.donnees).savoir_faire_id) === sf
    && (numeroDuResultat(x.resultat, "numero_pec") || texte(objet(x.resultat).etat_envoi) === "envoye"));
  if (faite) return "une autre mission a déjà fait cet envoi pour ce dossier";
  return null;
}

/** Ce qu'une facture déjà faite dans le logiciel a déjà fait : la vente et la facture (jamais refaites). */
const DEJA_FAIT_PAR_LA_FACTURE = new Set(["auto.facture", "auto.vente"]);

/**
 * Envoi seul (la facture n° … existe déjà) : la vente et la facture ne sont ni affichées dans « Ce que Miya fera » ni
 * validées par le clic ; l'opération principale devient l'envoi de la facture. Sans envoi seul, rien ne change.
 */
function sansCeQuiEstFait(d: { principale: string | null; lignes: LigneEnvoi[]; precises: boolean }, envoiSeul?: string | null) {
  if (!envoiSeul) return d;
  const lignes = d.lignes.filter((l) => !DEJA_FAIT_PAR_LA_FACTURE.has(l.operation));
  const principale = d.principale && DEJA_FAIT_PAR_LA_FACTURE.has(d.principale)
    ? (lignes.some((l) => l.operation === "auto.envoi_facture") ? "auto.envoi_facture" : null) : d.principale;
  return { principale, lignes, precises: d.precises };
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
  if (c.illisible) {
    return { cas: "bloque", aVous: [], raison: "Impossible de vérifier le dossier et vos autorisations pour l’instant : Miya n’envoie rien. Réessayez dans un instant." };
  }
  const { principale, lignes, precises } = sansCeQuiEstFait(decisionsPourEnvoi(m, c), c.envoiSeul);
  const aVous = lignes.filter((l) => l.decision === "jamais").map((l) => l.operation);
  const bloque = (raison: string): Evaluation => ({ cas: "bloque", raison, aVous });
  if (texte(demandeTache(d)?.resultat) === "analyser") {
    return bloque("Cette tâche a été confiée pour analyser et rendre compte : il n’y a rien à envoyer.");
  }
  const trace = traceDEnvoi(m.resultat, d, c.envoiSeul);
  if (trace) return bloque(`Miya ne renvoie rien : ${trace}. Vérifiez sur le site ce qui est déjà parti.`);
  if (principale && aVous.includes(principale)) {
    return bloque(`Vous avez répondu « Je m’en occupe » pour « ${libelleOperation(principale)} » : Miya ne l’envoie pas. Le dossier est prêt pour que vous le fassiez.`);
  }
  // Parcours de suivi ou de contrôle : aucune opération, donc rien à envoyer (et aucun choix de l'opticien en cause)
  if (!lignes.length) return bloque("Cette mission ne contient rien à envoyer : Miya n’a rien à faire de plus.");
  if (lignes.every((l) => l.decision === "jamais")) {
    return bloque("Vous vous occupez vous-même de toutes les opérations de cette mission : Miya n’envoie rien.");
  }
  const avance = dossierAvance(m, principale, c);
  if (avance) return bloque(`Miya n’envoie pas : ${avance}. Envoyer la préparation ferait un doublon.`);
  const aValider = lignes.filter((l) => l.decision === "valider").map((l) => l.operation);
  return {
    cas: "pret", lignes, aVous, precises,
    // Le clic ne vaut validation que pour les opérations connues de la mission, jamais pour tout le magasin
    accordees: precises ? aValider : [],
    aValider: precises ? [] : aValider,
    seules: lignes.filter((l) => l.decision === "seule").map((l) => l.operation),
  };
}

/** La consigne écrite en tête des instructions quand l'opticien accorde l'envoi. */
export function consigneEnvoiAccorde(o: { accordees: readonly string[]; aVous: readonly string[]; aValider?: readonly string[]; preparation?: string | null }): string {
  const noms = (ops: readonly string[]) => ops.map((op) => `« ${libelleOperation(op)} »`).join(", ");
  return [
    ENTETE_ENVOI_ACCORDE,
    `Cette mission avait d'abord été faite en « Préparer sans envoyer »${o.preparation ? ` (${o.preparation})` : ""}. ` +
      "L'opticien a vérifié la préparation et demande maintenant d'envoyer, pour cette mission seulement.",
    PHRASE_REPRISE,
    o.accordees.length ? `L'opticien a déjà donné sa validation pour ${noms(o.accordees)} : fais chaque geste une seule fois, sans redemander la validation.` : "",
    o.aValider?.length ? "L'opticien n'a validé à l'avance aucun geste qui engage : pour chaque opération réglée sur « Miya prépare, je valide », " +
      "prépare jusqu'au dernier écran puis demande sa validation, comme le disent les autorisations ci-dessous." : "",
    o.aVous.length ? `Reste interdit, l'opticien s'en occupe lui-même : ${noms(o.aVous)}. Ne le fais jamais.` : "",
    "Pour le reste, suis les autorisations écrites ci-dessous.",
  ].filter(Boolean).join("\n");
}

/** « Qui fait la suite : … » tel que lignesFiche l'écrit, pour des choix donnés (null si aucun). */
export function ligneQuiFait(suites: Objet): string | null {
  const morceaux = SUITES_APRES_ACCORD.filter((s) => texte(suites[s.id]))
    .map((s) => `${s.label} : ${QUI_FAIT.find((q) => q.id === suites[s.id])?.label ?? texte(suites[s.id])}`);
  return morceaux.length ? `Qui fait la suite : ${morceaux.join(" ; ")}` : null;
}

/** Retire toutes les occurrences d'un bloc de texte, avec les retours à la ligne qui le suivent. */
function retirer(t: string, bloc: string): string {
  if (!bloc) return t;
  return t.split(bloc).map((morceau, i) => (i === 0 ? morceau : morceau.replace(/^\n{1,2}/, ""))).join("");
}

/** Les consignes d'autorisation d'une tâche confiée par formulaire, une ligne par opération (comme gardeMission). */
function consignesTache(lignes: readonly LigneEnvoi[], accordees: readonly string[], parametres: Objet | null): string[] {
  return lignes
    .filter((l) => l.decision !== "seule" || reponseOperation(parametres, l.operation) !== "")
    .map((l) => l.decision === "valider" && accordees.includes(l.operation)
      ? `- ${consigneDecision(l.operation, "seule")} (${NOTE_ACCORD})` : `- ${consigneDecision(l.operation, l.decision)}`);
}

/** Les lignes d'autorisation de la vente une fois l'envoi accordé (écrites dans donnees.vente.autorisations). */
export function lignesVenteApres(donnees: unknown, lignes: readonly LigneEnvoi[], accordees?: readonly string[]): { operation: string; decision: Decision; exception?: string }[] {
  return lignesVente(donnees).map((l) => {
    const decision = lignes.find((x) => x.operation === l.operation)?.decision ?? decisionAvantSansEnvoi(l);
    const accordee = decision === "valider" && (!accordees || accordees.includes(l.operation));
    const exception = accordee ? "envoi accordé par l'opticien après la préparation"
      : l.exception === EXCEPTION_SANS_ENVOI ? undefined : l.exception;
    return { operation: l.operation, decision, ...(exception ? { exception } : {}) };
  });
}

/**
 * Les instructions de la mission qui repart : reprise prudente en tête, consigne d'envoi accordé, puis le texte
 * d'avant sans « Préparer sans envoyer » (en tête et dans les informations), avec la fiche et les autorisations
 * dans leur forme normale. Le reste du texte (procédure, dossier, demande de l'opticien) ne change pas.
 */
export function instructionsPourEnvoi(instructions: string | null | undefined, m: MissionLue, e: Extract<Evaluation, { cas: "pret" }>, o: {
  parametres: Objet | null; preparation?: string | null;
}): string {
  const d = objet(m.donnees);
  let t = instructions ?? "";
  // Une reprise déjà écrite en tête est remise une seule fois, au-dessus de tout
  if (t.startsWith(ENTETE_REPRISE)) t = retirer(t, BLOC_REPRISE);
  if (t.startsWith(ENTETE_ENVOI_ACCORDE)) t = t.slice(t.indexOf("\n\n") >= 0 ? t.indexOf("\n\n") + 2 : t.length);
  t = retirer(t, CONSIGNE_SANS_ENVOI);
  const demande = demandeTache(d);
  if (demande) {
    // Tâche confiée par formulaire : le bloc d'autorisations est réécrit avec les décisions du jour
    t = remplacerAutorisations(t, consignesTache(e.lignes, e.accordees, o.parametres));
    if (texte(demande.resultat) === "preparer") t = t.split(CONSIGNE_RESULTAT.preparer).join(CONSIGNE_RESULTAT.executer);
  } else {
    // Vente : le bloc « Autorisations pour cette vente » d'avant est remplacé par celui du jour
    const avant = lignesVente(d);
    if (avant.length) {
      const blocAvant = blocAutorisationsVente(avant.map((l) => ({ ...l, consigne: consigneDecision(l.operation, l.decision) })) as LignesBloc);
      const apres = lignesVenteApres(d, e.lignes, e.accordees).map((l) => l.decision === "valider" && e.accordees.includes(l.operation)
        ? { operation: l.operation, decision: "seule" as const, consigne: consigneDecision(l.operation, "seule"), exception: NOTE_ACCORD }
        : { ...l, consigne: consigneDecision(l.operation, l.decision) });
      t = t.split(blocAvant).join(blocAutorisationsVente(apres as LignesBloc));
    }
    // La fiche reprend « Qui fait la suite » tel que l'opticien l'a choisi
    const suites = objet(objet(objet(objet(d.vente).fiche).apresAccord).suites);
    const normale = ligneQuiFait(suites);
    const sansEnvoi = ligneQuiFait(Object.fromEntries(Object.entries(suites).map(([k, v]) => [k, v === "seule" ? "valider" : v])));
    if (normale && sansEnvoi && normale !== sansEnvoi) t = t.split(sansEnvoi).join(normale);
    if (e.accordees.length) t = t.split(LIGNE_VALIDER_AVANT_ENVOI).join(LIGNE_VALIDATION_DONNEE);
  }
  // Toute exception « préparer sans envoyer » restée dans le texte (format plus ancien) ne dit plus « rien ne part » ;
  // elle ne devient une validation que si les opérations de la mission sont connues
  if (EXCEPTION_SANS_ENVOI) t = t.split(` (${EXCEPTION_SANS_ENVOI})`).join(e.precises ? ` (${NOTE_ACCORD})` : "");
  return instructionsDeReprise(`${consigneEnvoiAccorde({ accordees: e.accordees, aVous: e.aVous, aValider: e.aValider, preparation: o.preparation })}\n\n${t}`);
}

/**
 * Les données de la mission qui repart : drapeaux « sans envoi » retirés, lignes de la vente du jour, validation de
 * l'opticien pour les opérations « je valide » (lue par le robot à jour), et la trace du clic (envoi_accorde).
 */
export function donneesPourEnvoi(donnees: unknown, e: Extract<Evaluation, { cas: "pret" }>, o: { le: string; par: string; resultatAvant?: unknown }): Objet {
  const d: Objet = { ...objet(donnees) };
  delete d.sans_envoi;
  if (d.mode === MODE_SANS_ENVOI) delete d.mode;
  const vente = objet(d.vente);
  if (Object.keys(vente).length) {
    const lignes = lignesVenteApres(d, e.lignes, e.accordees);
    d.vente = { ...vente, ...(vente.mode === MODE_SANS_ENVOI ? { mode: "confier" } : {}), ...(lignes.length ? { autorisations: lignes } : {}) };
  }
  if (e.accordees.length) {
    d.validation_geste = {
      operation: e.accordees[0], operations: [...e.accordees], libelle: "C’est bon, envoyer", site: "", motif: "autorisation",
      etat: "accordee", demandee_le: o.le, accordee_le: o.le, accordee_par: o.par,
    };
  }
  const r = objet(o.resultatAvant);
  d.envoi_accorde = {
    le: o.le, par: o.par, operations: [...e.accordees, ...e.seules], a_vous: [...e.aVous],
    preparation: { ...(texte(r.resume) ? { resume: texte(r.resume) } : {}) },
  };
  return d;
}

/** Les libellés affichés à l'opticien pour une liste d'opérations. */
export const libelles = (ops: readonly string[]) => ops.map((op) => libelleOperation(op));

/**
 * Ce que le bouton affiche (props de components/EnvoyerApresPreparation.tsx), ou null quand il n'y a rien à montrer :
 * mission qui n'est pas « préparée sans envoyer », ou déjà envoyée par ce bouton.
 */
export function propsBouton(m: Pick<MissionLue, "id" | "resultat">, e: Evaluation): { missionId: string; envoie: string[]; aVous: string[]; raison: string | null; resume: string | null; note: string | null } | null {
  const resume = texte(objet(m.resultat).resume) || null;
  if (e.cas === "pret" && !e.precises) {
    // Tâche libre : on ne sait pas quelles opérations elle engage, donc pas de liste « Ce que Miya fera »
    const note = "Miya reprend la demande en suivant vos autorisations" + (e.aValider.length
      ? " : elle vous demandera encore votre validation avant chaque geste réglé sur « Miya prépare, je valide »." : ".");
    return { missionId: m.id, envoie: [], aVous: libelles(e.aVous), raison: null, resume, note };
  }
  if (e.cas === "pret") return { missionId: m.id, envoie: libelles([...e.accordees, ...e.seules]), aVous: libelles(e.aVous), raison: null, resume, note: null };
  if (e.cas === "bloque") return { missionId: m.id, envoie: [], aVous: libelles(e.aVous), raison: e.raison, resume, note: null };
  return null;
}

// ------------------------------------------------------------------ Lecture et écriture en base (magasin du compte)

type Db = SupabaseClient;
const COLONNES = "id, statut, type, titre, instructions, donnees, resultat, dossier_id, updated_at, document_ids, acces_id, autres_acces_ids";

/**
 * Le magasin et le dossier, lus pour décider. Toute lecture est limitée au magasin (owner_id). Une lecture en erreur
 * (ou un magasin introuvable) n'est jamais prise pour « rien trouvé » : le contexte est marqué illisible.
 */
export async function lireContexteEnvoi(db: Db, ownerId: string, m: MissionLue): Promise<ContexteEnvoi> {
  const d = objet(m.donnees);
  const sf = typeof d.savoir_faire_id === "string" ? d.savoir_faire_id : null;
  const dossier = m.dossier_id ?? null;
  const vide = Promise.resolve({ data: [] as never[], error: null });
  const [mag, savoir, pecs, emises, brouillons, missions] = await Promise.all([
    db.from("magasins").select("parametres, autonomie").eq("owner_id", ownerId).maybeSingle(),
    sf ? db.from("savoir_faire").select("declencheur").eq("id", sf).maybeSingle() : Promise.resolve({ data: null, error: null }),
    dossier ? db.from("prises_en_charge").select("statut, numero_pec, organisme, details").eq("owner_id", ownerId).eq("dossier_id", dossier) : vide,
    dossier ? db.from("factures").select("id, numero, statut, details").eq("owner_id", ownerId).eq("dossier_id", dossier).not("statut", "in", "(brouillon,annulee)") : vide,
    dossier ? db.from("factures").select("numero").eq("owner_id", ownerId).eq("dossier_id", dossier).eq("statut", "brouillon") : vide,
    dossier ? db.from("missions").select("id, type, statut, titre, donnees, resultat, created_at, updated_at").eq("owner_id", ownerId).eq("dossier_id", dossier) : vide,
  ]);
  const illisible = !mag.data || [mag, savoir, pecs, emises, brouillons, missions].some((r) => !!r.error);
  // Factures déjà faites, toutes à envoyer par Miya (pas sur un portail où l'opticien facture lui-même) : envoi seul. Une
  // facture en retard ou déjà payée en partie par le client reste à déposer, comme une facture émise
  const lues = (emises.data ?? []) as (FactureGardee & { details?: unknown })[];
  const doubleFacture = emises.error ? null : decisionDoubleFacture(lues.map((f) => (STATUTS_A_DEPOSER.includes(f.statut) ? { ...f, statut: "emise" } : f)));
  // « Pas déposée » noté par l'opticien sur une facture du dossier pour une mission (tant qu'elle n'est pas repartie)
  const dementies = ((missions.data ?? []) as { id: string; updated_at?: string | null; created_at?: string | null }[])
    .filter((x) => lues.some((f) => verifieePasDeposee(f.details, x))).map((x) => x.id);
  return {
    parametres: (mag.data?.parametres as Objet | null) ?? null, autonomie: (mag.data?.autonomie as string | null) ?? null,
    declencheur: (savoir.data as { declencheur?: string | null } | null)?.declencheur ?? null,
    pecs: (pecs.data ?? []) as ContexteEnvoi["pecs"], facturesEmises: (emises.data ?? []).length,
    ...(doubleFacture?.genre === "envoi_seul" ? { envoiSeul: doubleFacture.numero } : {}),
    facturesBrouillon: (brouillons.data ?? []) as { numero: string }[],
    missionsDossier: (missions.data ?? []) as ContexteEnvoi["missionsDossier"],
    ...(dementies.length ? { dementies } : {}),
    ...(illisible ? { illisible: true } : {}),
  };
}

/** L'évaluation d'une mission de ce magasin (null si elle n'est pas lisible), avec le contexte relu s'il l'a été. */
export async function evaluerMission(db: Db, ownerId: string, missionId: string): Promise<{ mission: MissionLue; evaluation: Evaluation; contexte: ContexteEnvoi | null } | null> {
  const { data } = await db.from("missions").select(COLONNES).eq("id", missionId).eq("owner_id", ownerId).maybeSingle();
  if (!data) return null;
  const mission = data as MissionLue;
  const d = objet(mission.donnees);
  // Lecture du dossier seulement pour une mission qui pourrait être concernée
  if (mission.statut !== "terminee" || !estSansEnvoi(d) || Object.keys(objet(d.envoi_accorde)).length) {
    return { mission, evaluation: evaluerEnvoi(mission, { parametres: null, autonomie: null }), contexte: null };
  }
  const contexte = await lireContexteEnvoi(db, ownerId, mission);
  return { mission, evaluation: evaluerEnvoi(mission, contexte), contexte };
}

export type IssueEnvoi = { ok: true; message: string; dossierId: string | null } | { ok: false; message: string };

/**
 * Le clic « Je confirme l'envoi » : revérifie tout, puis fait repartir la même mission en une seule écriture,
 * conditionnée au statut et à la date lus (deux clics ou deux onglets n'en font partir qu'une). Note dans le dossier.
 */
export async function accorderEnvoi(db: Db, ownerId: string, userId: string, missionId: string, maintenant = new Date()): Promise<IssueEnvoi> {
  const lu = await evaluerMission(db, ownerId, missionId);
  if (!lu) return { ok: false, message: "Cette mission est introuvable dans votre magasin." };
  const { mission: m, evaluation: e } = lu;
  if (e.cas === "deja_accorde") return { ok: false, message: "L’envoi de cette mission a déjà été accordé : Miya s’en occupe, rien ne part une deuxième fois." };
  if (e.cas === "hors_sujet") return { ok: false, message: "Cette mission n’attend pas votre accord pour envoyer." };
  if (e.cas === "bloque") return { ok: false, message: e.raison };
  const le = maintenant.toISOString();
  const resume = texte(objet(m.resultat).resume);
  // Les réglages déjà relus pour décider (evaluerMission) : pas de seconde lecture qui pourrait échouer en silence
  const pourEnvoi = instructionsPourEnvoi(m.instructions, m, e, {
    parametres: lu.contexte?.parametres ?? null,
    preparation: m.updated_at ? `préparation terminée le ${new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date(m.updated_at))}` : null,
  });
  // Facture déjà faite dans le logiciel : la mission la dépose, sans en refaire une (consigne juste après la reprise)
  const envoiSeul = lu.contexte?.envoiSeul ?? null;
  const instructions = envoiSeul ? instructionsAvecDepot(pourEnvoi, envoiSeul, null) : pourEnvoi;
  const donnees = donneesPourEnvoi(m.donnees, e, { le, par: userId, resultatAvant: m.resultat });
  // Les documents actuels du dossier rejoignent les pièces de la mission (la facture rangée pendant la préparation,
  // une pièce ajoutée depuis) : rien n'est retiré ; une lecture en erreur ne bloque pas l'envoi accordé
  const pieces = await piecesALaReprise(db, ownerId, m, maintenant);
  // Les sites que sa tâche donne aujourd'hui au magasin la rejoignent (comme relancerMission) ; rien n'est retiré, une
  // lecture impossible les laisse tels quels
  const sites = await sitesAJourALaReprise(db, ownerId, { ...m, donnees });
  let q = db.from("missions").update({
    statut: "en_attente", tentatives: 0, instructions, donnees, resultat: resume ? { preparation: resume } : {}, updated_at: le,
    ...(pieces ? { document_ids: pieces } : {}), ...sites,
  }).eq("id", m.id).eq("owner_id", ownerId).eq("statut", "terminee");
  if (m.updated_at) q = q.eq("updated_at", m.updated_at);
  const { data: partie, error } = await q.select("id").maybeSingle();
  if (error) return { ok: false, message: "L’envoi n’a pas pu être enregistré : rien n’est parti. Réessayez dans un instant." };
  if (!partie) return { ok: false, message: "Cette mission a changé entre-temps (peut-être un autre clic) : rien n’est reparti en double. Rechargez la page." };
  if (m.dossier_id) {
    await db.from("observations").insert({ owner_id: ownerId, dossier_id: m.dossier_id, auteur: "opticien", texte: `${NOTE_ENVOI_ACCORDE} Miya reprend « ${texte(m.titre) || "la mission"} ».` });
    // La fiche du dossier ne dit plus « Préparé sans envoi… confier l'envoi à Miya » (etatDuDossier lit champs.vente.mode),
    // et les missions confiées ensuite sur ce dossier ne reprennent plus ce mode : seul vente.mode change, le reste est
    // gardé. Le dossier est relu juste avant d'écrire, et l'écriture ne passe que s'il n'a pas bougé (ecrireSurChampsRelus) :
    // une saisie de l'opticien ou une note de Miya faite entre-temps n'est pas effacée
    await ecrireSurChampsRelus(db, ownerId, m.dossier_id, (lus) => {
      const champs = objet(lus);
      const venteDossier = objet(champs.vente);
      return { maj: venteDossier.mode === MODE_SANS_ENVOI ? { champs: { ...champs, vente: { ...venteDossier, mode: "confier" } } } : {}, resultat: null };
    });
  }
  return { ok: true, message: "C’est parti : Miya reprend la mission et envoie ce qui a été préparé.", dossierId: m.dossier_id ?? null };
}
