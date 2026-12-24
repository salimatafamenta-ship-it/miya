// Ce que le magasin a autorisé, appliqué au moment où le site crée une mission : pas de mission qui envoie si
// l'opticien s'en occupe lui-même, et les décisions écrites dans les instructions lues par le robot.
// Fonctions pures : aucune lecture de base ici.
import { consigneDecision, decisionPour, libelleOperation, reponseOperation, type Decision } from "./autorisations";
import { PARCOURS } from "./departs";
import { OPERATIONS } from "./inscription";

/** Ce qu'une mission engage : l'opération qui envoie ou valide (s'il y en a une), puis les autres gestes concernés. */
export type OperationsMission = { principale: string | null; autres: string[] };
type Parametres = Record<string, unknown> | null | undefined;

/** Les 15 parcours publiés. Un parcours de suivi ou de contrôle n'a pas d'opération principale : il consulte. */
const PAR_PARCOURS: Record<string, OperationsMission> = {
  [PARCOURS.devis]: { principale: "auto.devis", autres: ["auto.visite"] },
  [PARCOURS.annuler_pec]: { principale: "auto.annuler_pec", autres: [] },
  [PARCOURS.commander]: { principale: "auto.commande", autres: [] },
  [PARCOURS.derogation]: { principale: "auto.derogation", autres: [] },
  [PARCOURS.refaire_pec]: { principale: "auto.modifier_pec", autres: ["auto.annuler_pec", "auto.pec"] },
  [PARCOURS.controle]: { principale: null, autres: [] },
  [PARCOURS.refus]: { principale: null, autres: ["auto.modifier_pec", "auto.derogation", "auto.pec"] },
  [PARCOURS.facturer]: { principale: "auto.facture", autres: ["auto.vente", "auto.teletransmission", "auto.envoi_facture"] },
  [PARCOURS.suivi_commandes]: { principale: null, autres: ["auto.relance_fournisseur"] },
  [PARCOURS.suivi_paiements]: { principale: null, autres: ["auto.relance", "auto.lettrage"] },
  [PARCOURS.suivi_pec]: { principale: null, autres: [] },
  [PARCOURS.ventes_a_facturer]: { principale: null, autres: ["auto.facture", "auto.teletransmission", "auto.envoi_facture"] },
  [PARCOURS.lentilles]: { principale: null, autres: ["auto.visite", "auto.devis", "auto.pec", "auto.commande_lentilles"] },
  [PARCOURS.vente_pec]: { principale: "auto.pec", autres: ["auto.visite", "auto.devis", "auto.vente", "auto.commande", "auto.commande_lentilles"] },
  [PARCOURS.ra]: { principale: null, autres: ["auto.visite"] },
};
/** Une tâche du magasin réglée sur un départ de vente engage la même chose que le parcours publié de ce départ. */
const PAR_DECLENCHEUR: Record<string, string> = { pec: PARCOURS.vente_pec, devis: PARCOURS.devis, facturer: PARCOURS.facturer, ra: PARCOURS.ra };
/** Les anciennes missions des assistants : ce que chacune envoie ou valide. */
const PAR_TYPE: Record<string, string> = {
  envoyer_pec: "auto.pec", dossier_pec_complet: "auto.pec", annuler_pec: "auto.annuler_pec",
  commander_verres: "auto.commande", facturer_logiciel: "auto.facture",
};

/**
 * Les opérations d'un parcours ou d'une action. Inconnu de cette liste (action lancée seule, tâche du magasin) :
 * aucune opération principale n'est devinée d'après le nom, et toutes les réponses du magasin sont rappelées au robot.
 */
export function operationsDuSavoir(sf: { id?: string | null; declencheur?: string | null }): OperationsMission {
  return PAR_PARCOURS[sf.id ?? ""] ?? PAR_PARCOURS[PAR_DECLENCHEUR[sf.declencheur ?? ""] ?? ""]
    ?? { principale: null, autres: OPERATIONS.map((o) => o.id) };
}
export const operationDuType = (type: string): string | null => PAR_TYPE[type] ?? null;
/**
 * Les opérations d'un parcours publié, ou d'une tâche réglée sur un départ de vente ; null pour une action inconnue de
 * cette liste (operationsDuSavoir lui donne alors toutes les opérations, par prudence pour les autorisations).
 */
export const operationsConnues = (sf: { id?: string | null; declencheur?: string | null }): OperationsMission | null =>
  PAR_PARCOURS[sf.id ?? ""] ?? PAR_PARCOURS[PAR_DECLENCHEUR[sf.declencheur ?? ""] ?? ""] ?? null;
/** Les opérations d'un des 15 parcours publiés, ou null pour tout autre identifiant. */
export const operationsDuParcours = (id: string | null | undefined): OperationsMission | null => PAR_PARCOURS[id ?? ""] ?? null;

export type GardeMission = {
  /** false : aucune mission n'est créée, l'opticien s'occupe lui-même de l'opération principale. */
  creer: boolean;
  statut: "en_attente" | "a_valider";
  /** Lignes écrites dans les instructions. Vide pour un ancien compte en autonomie totale qui n'a rien répondu. */
  consignes: string[];
  /** Ce que l'opticien lit quand la mission n'est pas créée. */
  message: string | null;
  principale: { operation: string; decision: Decision } | null;
};

/** Les décisions propres à une vente, opération par opération (choix faits dans « Nouvelle vente »). */
export type DecisionsVente = Readonly<Partial<Record<string, Decision>>>;
const PRUDENCE: Record<Decision, number> = { jamais: 0, valider: 1, seule: 2 };

/**
 * Ce que le site fait d'une mission selon les autorisations du magasin.
 * - « Je m'en occupe » sur l'opération principale : pas de mission, l'opticien est prévenu.
 * - « Miya prépare, je valide » : la mission prépare jusqu'au dernier écran puis demande la validation ; une
 *   mission planifiée, que personne ne vient de demander, attend d'abord le feu vert (« à valider »).
 * - Une décision n'est écrite que si l'opticien a répondu, ou si elle n'est pas « seule » : un ancien compte en
 *   autonomie totale sans réponse garde exactement ses missions d'avant.
 * - `vente` : les choix faits pour cette vente (« Qui fait la suite », « Validation avant envoi »). Ils ne peuvent que
 *   rendre Miya plus prudente que le magasin, jamais l'autoriser davantage ; sans eux, rien ne change.
 */
export function gardeMission(
  ops: OperationsMission, parametres: Parametres, autonomie: string | null | undefined, origine: "manuel" | "planifie" | "vente", titre = "",
  vente: DecisionsVente = {},
): GardeMission {
  const duMagasin = (operation: string) => decisionPour(operation, parametres, autonomie);
  // Le choix de la vente, seulement s'il est plus prudent que celui du magasin
  const deLaVente = (operation: string): Decision | null => {
    const v = vente[operation];
    return v && PRUDENCE[v] !== undefined && PRUDENCE[v] < PRUDENCE[duMagasin(operation)] ? v : null;
  };
  const decision = (operation: string) => deLaVente(operation) ?? duMagasin(operation);
  const principale = ops.principale ? { operation: ops.principale, decision: decision(ops.principale) } : null;
  if (principale?.decision === "jamais") {
    const nom = libelleOperation(principale.operation);
    return {
      creer: false, statut: "en_attente", consignes: [], principale,
      message: deLaVente(principale.operation)
        ? `Je ne lance pas ${titre ? `« ${titre} »` : "cette mission"} : pour cette vente, vous avez choisi « Je m’en occupe » pour « ${nom} ». Rien n'est parti.`
        : `Je ne lance pas ${titre ? `« ${titre} »` : "cette mission"} : vous avez répondu « Je m’en occupe » pour « ${nom} ». ` +
          "Rien n'est parti. Pour me le confier, changez cette réponse dans « Mes habitudes et autorisations ».",
    };
  }
  const concernees = [...new Set([...(ops.principale ? [ops.principale] : []), ...ops.autres])];
  const consignes = concernees
    .map((operation) => ({ operation, decision: decision(operation) }))
    .filter((d) => d.decision !== "seule" || reponseOperation(parametres, d.operation) !== "")
    .map((d) => `- ${consigneDecision(d.operation, d.decision)}${deLaVente(d.operation) ? " (choix de cette vente)" : ""}`);
  if (concernees.some((operation) => decision(operation) === "valider")) {
    consignes.push("- Pour demander la validation : arrête-toi sur le dernier écran sans cliquer sur l'envoi ni sur la validation, " +
      "puis appelle attendre_validation_humaine si tu as cet outil, sinon demander_prise_en_main, en disant ce qui est prêt.");
  }
  const attendre = origine === "planifie" && (principale ? principale.decision === "valider" : autonomie === "validation");
  return { creer: true, statut: attendre ? "a_valider" : "en_attente", consignes, message: null, principale };
}

/**
 * Statuts d'une mission qui n'est pas finie : elle tourne, attend le robot, une validation, une réponse, un document
 * ou du budget, ou elle est en pause (« Reprendre »). Pour un même dossier, une autre mission de la même opération
 * n'est pas créée tant qu'elle existe.
 */
export const STATUTS_EN_COURS = ["en_attente", "a_valider", "en_cours", "prise_en_main", "besoin_humain", "attente_document", "pause_budget", "en_pause"] as const;
export type MissionDuDossier = { id: string; type: string; statut: string; donnees?: unknown };

/** L'opération principale qu'une mission envoie ou valide (parcours publié ou ancienne mission d'assistant), ou null. */
function operationDeMission(m: { type: string; savoirFaireId?: string | null }): string | null {
  return m.type === "executer_savoir_faire" ? (m.savoirFaireId ? PAR_PARCOURS[m.savoirFaireId]?.principale ?? null : null) : operationDuType(m.type);
}
const savoirDe = (donnees: unknown): string | null => {
  const id = donnees && typeof donnees === "object" ? (donnees as { savoir_faire_id?: unknown }).savoir_faire_id : null;
  return typeof id === "string" ? id : null;
};

const nomCommande = (donnees: unknown, cle: "verrier" | "reference_commande") => {
  const v = donnees && typeof donnees === "object" ? (donnees as Record<string, unknown>)[cle] : null;
  return typeof v === "string" || typeof v === "number" ? String(v).trim().toLowerCase() : "";
};
/**
 * Deux commandes de verres sont la même commande si elles vont chez le même verrier, avec la même référence quand
 * les deux en ont une. Une seconde paire chez un autre verrier est une autre commande.
 */
function autreCommande(a: unknown, b: unknown): boolean {
  const va = nomCommande(a, "verrier"), vb = nomCommande(b, "verrier");
  if (va && vb && va !== vb) return true;
  const ra = nomCommande(a, "reference_commande"), rb = nomCommande(b, "reference_commande");
  return !!(ra && rb && ra !== rb);
}

/**
 * La mission déjà en cours sur ce dossier pour la même opération, ou null : même parcours ou même action, même
 * type d'ancienne mission, ou même opération principale (une demande de prise en charge lancée par un parcours et
 * par l'assistant). L'archivage d'un document n'est jamais retenu : chaque pièce a sa propre mission. Une commande
 * de verres d'un autre verrier ou d'une autre référence (« donnees » de la nouvelle commande) n'est pas un doublon.
 */
export function missionMemeOperation(
  missions: readonly MissionDuDossier[], cible: { type: string; savoirFaireId?: string | null; donnees?: unknown },
): string | null {
  if (cible.type === "archiver_document") return null;
  const operation = operationDeMission(cible);
  const trouvee = missions.find((m) => {
    if (!(STATUTS_EN_COURS as readonly string[]).includes(m.statut) || m.type === "archiver_document") return false;
    if (cible.type === "commander_verres" && m.type === "commander_verres" && autreCommande(m.donnees, cible.donnees)) return false;
    const savoir = savoirDe(m.donnees);
    if (cible.type === "executer_savoir_faire" && m.type === "executer_savoir_faire") {
      if (cible.savoirFaireId && savoir === cible.savoirFaireId) return true;
    } else if (m.type === cible.type) return true;
    return !!operation && operationDeMission({ type: m.type, savoirFaireId: savoir }) === operation;
  });
  return trouvee?.id ?? null;
}

/** Ce que l'opticien lit quand Miya ne lance pas une deuxième fois la même opération. */
export const messageDejaEnCours = (titre: string) =>
  `« ${titre} » est déjà en cours sur ce dossier : je ne lance pas la même opération une deuxième fois. Suivez la mission en cours.`;

/**
 * Une demande de prise en charge du dossier déjà envoyée ou accordée : une nouvelle demande n'est pas créée.
 * Rend cette demande, ou null s'il n'y en a pas.
 */
export function pecDejaEnvoyee<P extends { statut?: string | null }>(pecs: readonly P[]): P | null {
  return pecs.find((p) => p.statut === "envoyee" || p.statut === "accordee") ?? null;
}
export function messagePecDejaEnvoyee(p: { statut?: string | null; numero_pec?: string | null; organisme?: string | null }): string {
  const quoi = p.statut === "accordee" ? "accordée" : "envoyée";
  return `Une demande de prise en charge est déjà ${quoi} pour ce dossier` +
    `${p.organisme ? ` (${p.organisme}${p.numero_pec ? `, n° ${p.numero_pec}` : ""})` : p.numero_pec ? ` (n° ${p.numero_pec})` : ""}` +
    " : je n'en crée pas une nouvelle. Pour la refaire, annulez d'abord celle-ci, ou dites-moi ce qui doit changer.";
}

/** Le bloc des autorisations, tel qu'il est écrit dans les instructions d'une mission ("" s'il n'y a rien à dire). */
export const blocAutorisations = (consignes: readonly string[]): string =>
  consignes.length ? `\nAutorisations du magasin pour cette mission (à respecter strictement) :\n${consignes.join("\n")}\n` : "";

/**
 * Les instructions d'une mission qui fait suivre un parcours ou une action. Sans autorisation à rappeler ni
 * méthode du magasin à signaler, le texte est exactement celui d'avant.
 */
export function instructionsSavoir(o: {
  titre: string; procedure: string; contexte?: string;
  /** D'où vient le contexte : saisi par l'opticien à la vente, ou relu dans le dossier enregistré. */
  source?: "opticien" | "dossier";
  autorisations?: readonly string[]; methodes?: readonly string[];
}): string {
  const enTete = o.source === "dossier" ? "Informations du dossier enregistrées dans Miya :" : "Informations données par l'opticien pour ce dossier :";
  return `Exécute la tâche « ${o.titre} » en suivant exactement cette procédure apprise par le créateur de Miya :\n${o.procedure}\n` +
    (o.contexte ? `\n${enTete}\n${o.contexte}\n` : "") +
    blocAutorisations(o.autorisations ?? []) +
    (o.methodes?.length ? `\nMéthode du magasin pour ce dossier :\n${o.methodes.map((m) => `- ${m}`).join("\n")}\n` : "") +
    `Si une étape ne correspond pas à ce que tu vois à l'écran : signaler_blocage_technique si tu as cet outil, sinon demander_prise_en_main.`;
}
