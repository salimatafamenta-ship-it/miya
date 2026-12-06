// Contrôle du budget IA : réservation de la BORNE HAUTE avant chaque appel, enregistrement du coût réel après.
// Module pur (aucun import serveur) : l'application lui passe son client Supabase « service »,
// le robot en mode cloud aussi ; le robot jumelé passe par le relais, qui l'appelle côté serveur.
//
// Règles (contrôle obligatoire par défaut) :
//  - refus (budget de campagne, plafond du magasin, plafond cumulé de l'opération) → BudgetAtteint, aucun appel ;
//  - suivi non installé, base injoignable, réponse inattendue → refus aussi : on ne dépense pas sans pouvoir compter ;
//  - seule exception : IA_BUDGET=desactive (variable d'environnement posée volontairement) → ancien fonctionnement ;
//  - chaque tentative est réservée séparément : les réessais automatiques du SDK doivent être désactivés (maxRetries: 0),
//    suivreAppel fait lui-même jusqu'à 2 réessais (surcharge, réseau), jamais après un refus du modèle ;
//  - coût inconnu (coupure, arrêt) → la borne haute est retenue ; enregistrement impossible → la réservation reste
//    et devient une dépense à son montant maximal (ia_regulariser) : aucun budget n'est rendu à tort.
import { coutUsage, compteurs, type Usage } from "./modeles";
import { borneRequete, estimerRequete } from "./estimation";

export type Categorie = "simple" | "standard" | "complexe" | "decouverte";

export type Suivi = {
  ownerId?: string | null;
  /** Regroupe les appels d'une même opération (mission, passage d'un assistant…) pour le plafond cumulé. */
  operationId?: string | null;
  missionId?: string | null;
  route: string;
  /** Catégorie (« simple »…) ou clé du tableau des catégories (« mission:envoyer_pec », « agent »…). Figée au premier appel. */
  categorie?: Categorie | string | null;
  /** Étiquette d'essai du banc de tests. */
  banc?: string | null;
  /** Rang de l'essai dans l'escalade du routeur (0 = premier modèle essayé). */
  escalade?: number;
};

/** Ce dont le module a besoin d'un client Supabase. */
export type ClientRpc = {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
};

export type RaisonBudget = "campagne" | "magasin" | "operation" | "config" | "indisponible" | "non_installe";

export class BudgetAtteint extends Error {
  constructor(public raison: RaisonBudget, public detail: Record<string, unknown> = {}) {
    super(MESSAGES[raison]);
    this.name = "BudgetAtteint";
  }
}

const MESSAGES: Record<RaisonBudget, string> = {
  campagne: "Budget IA de la campagne atteint : Miya est momentanément indisponible jusqu'à la décision du créateur.",
  magasin: "Plafond de dépense IA du magasin atteint : Miya est momentanément indisponible pour ce magasin.",
  operation: "Plafond de dépense de cette opération atteint : Miya s'arrête proprement, la créatrice peut accorder un supplément.",
  config: "Réglages du budget IA introuvables : Miya est momentanément indisponible.",
  indisponible: "Contrôle du budget IA injoignable : Miya est momentanément indisponible, réessayez dans quelques minutes.",
  non_installe: "Contrôle du budget IA non installé : aucun appel à l'IA n'est autorisé tant qu'il ne l'est pas.",
};

export const estBudgetAtteint = (e: unknown): e is BudgetAtteint => e instanceof BudgetAtteint
  || (e instanceof Error && e.name === "BudgetAtteint");

/** Contrôle désactivé volontairement (retour à l'ancien fonctionnement) : uniquement IA_BUDGET=desactive. */
export const controleDesactive = () => (typeof process !== "undefined" ? process.env.IA_BUDGET : undefined) === "desactive";

/** Fonction absente : la migration n'est pas appliquée. */
const suiviAbsent = (err: { message: string; code?: string }) =>
  err.code === "PGRST202" || err.code === "42883" || /could not find the function|does not exist/i.test(err.message);

let avertiDesactive = false;

export type Reservation = { id: string | null; montantUsd: number; estimationUsd: number };

/**
 * Réserve `montantUsd` (borne haute) avant un appel. Lève BudgetAtteint si l'appel n'est pas autorisé.
 * `estimationUsd` (coût attendu) sert seulement à l'affichage.
 */
export async function reserver(db: ClientRpc, suivi: Suivi, montantUsd: number, estimationUsd = montantUsd): Promise<Reservation> {
  if (controleDesactive()) {
    if (!avertiDesactive) { avertiDesactive = true; console.warn("[budget IA] contrôle DÉSACTIVÉ (IA_BUDGET=desactive) : appels non plafonnés."); }
    return { id: null, montantUsd, estimationUsd };
  }
  let res;
  try {
    res = await db.rpc("ia_reserver", {
      p_owner: suivi.ownerId ?? null, p_operation: suivi.operationId ?? null, p_route: suivi.route,
      p_categorie: suivi.categorie ?? null, p_montant: Number(montantUsd.toFixed(6)),
      p_estimation: Number(estimationUsd.toFixed(6)), p_mission: suivi.missionId ?? null,
    });
  } catch {
    throw new BudgetAtteint("indisponible");
  }
  if (res.error) throw new BudgetAtteint(suiviAbsent(res.error) ? "non_installe" : "indisponible");
  const r = res.data as { ok?: boolean; id?: string; raison?: string } | null;
  if (r?.ok && r.id) return { id: r.id, montantUsd, estimationUsd };
  const raisons: RaisonBudget[] = ["campagne", "magasin", "operation", "config"];
  throw new BudgetAtteint(raisons.includes(r?.raison as RaisonBudget) ? (r!.raison as RaisonBudget) : "indisponible", (r ?? {}) as Record<string, unknown>);
}

export type Bilan = {
  modele: string; effort?: string | null; usage?: Usage | null; dureeMs?: number;
  succes: boolean; arret?: string | null; erreur?: string | null;
  /** Coût à retenir quand l'usage est inconnu : par défaut la borne haute réservée (jamais moins). */
  coutSiInconnu?: number;
};

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Enregistre le coût réel (3 essais). Ne lève jamais : un échec d'écriture ne doit pas casser le travail déjà fait.
 * Si l'enregistrement échoue, la réservation reste en base et sera régularisée à son montant maximal.
 * Renvoie le coût retenu et si l'enregistrement a réussi.
 */
export async function finaliser(db: ClientRpc, r: Reservation, suivi: Suivi, b: Bilan, essais = 3): Promise<{ cout: number; enregistre: boolean }> {
  const c = compteurs(b.usage);
  const cout = b.usage ? coutUsage(b.modele, b.usage) : (b.coutSiInconnu ?? r.montantUsd);
  if (r.id === null) return { cout, enregistre: false }; // contrôle désactivé
  const ligne = {
    owner_id: suivi.ownerId ?? null, operation_id: suivi.operationId ?? null, mission_id: suivi.missionId ?? null,
    route: suivi.route, categorie: suivi.categorie ?? null, modele: b.modele, effort: b.effort ?? null,
    tokens_entree: c.entree, tokens_cache_ecriture: c.cacheEcriture, tokens_cache_lecture: c.cacheLecture, tokens_sortie: c.sortie,
    cout_usd: Number(cout.toFixed(6)), estimation_usd: Number(r.estimationUsd.toFixed(6)), duree_ms: b.dureeMs ?? null,
    succes: b.succes, arret: b.arret ?? null, erreur: b.erreur ? codeErreur(b.erreur) : null, banc: suivi.banc ?? null,
    escalade: suivi.escalade ?? 0,
  };
  for (let i = 0; i < essais; i++) {
    try {
      const res = await db.rpc("ia_finaliser", { p_reservation: r.id, p_ligne: ligne });
      if (!res.error) return { cout, enregistre: true };
      console.warn("[budget IA] coût non enregistré (essai", i + 1, ") :", res.error.message);
    } catch (e) {
      console.warn("[budget IA] coût non enregistré (essai", i + 1, ") :", e instanceof Error ? e.message : e);
    }
    if (i < essais - 1) await attendre(300 * 2 ** i);
  }
  // La réservation reste : elle sera comptée à son montant maximal (régularisation)
  return { cout, enregistre: false };
}

/** Code d'erreur court et sans contenu : jamais le message brut (il peut citer la demande). */
export function codeErreur(e: unknown): string {
  if (typeof e === "string") return e.slice(0, 80).replace(/[^a-z0-9_:.-]/gi, "_");
  const o = e as { status?: number; name?: string } | null;
  if (o?.status) return `http_${o.status}`;
  if (o?.name === "AbortError" || o?.name === "APIUserAbortError") return "abandon";
  if (o?.name === "APIConnectionError" || o?.name === "APIConnectionTimeoutError") return "reseau";
  return (o?.name ?? "erreur").slice(0, 80);
}

/** Réponse d'erreur de l'API (4xx, 5xx, surcharge) : l'API ne facture pas une requête en erreur. */
export const nonFacture = (e: unknown) => typeof (e as { status?: unknown } | null)?.status === "number";

/** Erreur passagère qui justifie un réessai (avec une nouvelle réservation). Jamais un refus du modèle. */
export const reessayable = (e: unknown) => {
  const o = e as { status?: number; name?: string } | null;
  if (typeof o?.status === "number") return o.status === 408 || o.status === 409 || o.status === 429 || o.status >= 500;
  return o?.name === "APIConnectionError" || o?.name === "APIConnectionTimeoutError";
};

export const REESSAIS_MAX = 2;

type Params = {
  model: string; max_tokens?: number; system?: unknown; messages?: unknown; tools?: unknown;
  output_config?: { effort?: string | null } | null;
};

export const BUDGET_SORTIE_MINIMALE = "budget_insuffisant_pour_sortie_minimale";
const SORTIE_MIN_ROBOT = 1_024;

const chiffreBudget = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;

/** Ajuste la sortie à partir du constat SQL, puis soumet la nouvelle borne au même verrou budgétaire. */
export async function reserverAppel<P extends Params>(
  db: ClientRpc, suivi: Suivi, params: P,
  opts: { prefixeEnCache?: number; sortieAdaptative?: boolean } = {},
): Promise<{ reservation: Reservation; params: P }> {
  const reserverPour = async (p: P) => {
    const borne = borneRequete(p).usd;
    const estimation = estimerRequete(p, suivi.route, opts.prefixeEnCache).usd;
    try {
      return { reservation: await reserver(db, suivi, borne, Math.min(estimation, borne)), params: p };
    } catch (e) {
      if (e instanceof BudgetAtteint && suivi.missionId) {
        const { montant, reserve, depense, plafond, budget } = e.detail;
        console.warn("[budget IA] réservation refusée", {
          mission: suivi.missionId, route: suivi.route, modele: p.model, sortie: p.max_tokens,
          raison: e.raison, borneUsd: borne, montantUsd: chiffreBudget(montant),
          reserveUsd: chiffreBudget(reserve), depenseUsd: chiffreBudget(depense), plafondUsd: chiffreBudget(plafond ?? budget),
        });
      }
      throw e;
    }
  };
  const thinking = (params as Params & { thinking?: { type?: string } }).thinking;
  try {
    return await reserverPour(params);
  } catch (e) {
    if (!opts.sortieAdaptative || suivi.route !== "robot:tour" || !suivi.operationId
      || typeof params.max_tokens !== "number" || !Number.isInteger(params.max_tokens) || params.max_tokens <= SORTIE_MIN_ROBOT
      || (thinking !== undefined && thinking?.type !== "adaptive" && thinking?.type !== "disabled")
      || !(e instanceof BudgetAtteint) || e.raison !== "operation"
      || e.detail.ok !== false || e.detail.categorie !== "simple") throw e;

    const plafond = chiffreBudget(e.detail.plafond);
    const depense = chiffreBudget(e.detail.depense);
    const reserve = chiffreBudget(e.detail.reserve);
    const montant = chiffreBudget(e.detail.montant);
    if (plafond === undefined || depense === undefined || reserve === undefined || !montant) throw e;

    const initial = Number(borneRequete(params).usd.toFixed(6));
    const marge = montant / initial;
    if (!Number.isFinite(marge) || marge < 1) throw e;
    const disponible = (plafond - depense - reserve) / marge;
    let min = SORTIE_MIN_ROBOT, max = params.max_tokens - 1;
    while (min <= max) {
      const milieu = Math.floor((min + max) / 2);
      const borne = Number(borneRequete({ ...params, max_tokens: milieu }).usd.toFixed(6));
      if (borne <= disponible) min = milieu + 1;
      else max = milieu - 1;
    }
    if (max < SORTIE_MIN_ROBOT) {
      console.warn("[budget IA] sortie minimale hors budget", { mission: suivi.missionId, modele: params.model, sortieMin: SORTIE_MIN_ROBOT });
      e.detail.diagnostic = BUDGET_SORTIE_MINIMALE;
      throw e;
    }
    const ajustement = await reserverPour({ ...params, max_tokens: max });
    console.info("[budget IA] réservation adaptée", { mission: suivi.missionId, modele: params.model, sortie: max });
    return ajustement;
  }
}

/**
 * Enveloppe un appel : borne haute → réservation → appel → coût réel, pour CHAQUE tentative.
 * `appel` doit désactiver les réessais du SDK (option maxRetries: 0).
 * Un refus du modèle (stop_reason « refusal ») est renvoyé tel quel : jamais de nouvel essai ni d'autre modèle.
 */
export async function suivreAppel<P extends Params, R extends { usage?: Usage | null; stop_reason?: string | null; model?: string }>(
  db: ClientRpc, suivi: Suivi, params: P, appel: (p: P) => Promise<R>, opts: { prefixeEnCache?: number; pauseMs?: number; sortieAdaptative?: boolean } = {},
): Promise<R> {
  for (let tentative = 0; ; tentative++) {
    const { reservation: r, params: p } = await reserverAppel(db, suivi, params, opts);
    const debut = Date.now();
    try {
      const rep = await appel(p);
      await finaliser(db, r, suivi, {
        modele: rep.model ?? params.model, effort: params.output_config?.effort ?? null, usage: rep.usage,
        dureeMs: Date.now() - debut, succes: rep.stop_reason !== "refusal", arret: rep.stop_reason ?? null,
      });
      return rep;
    } catch (e) {
      // L'échec est compté (taux de réussite) ; coût nul si l'API a répondu par une erreur, borne haute sinon
      await finaliser(db, r, suivi, {
        modele: params.model, effort: params.output_config?.effort ?? null, usage: null,
        dureeMs: Date.now() - debut, succes: false, erreur: codeErreur(e), coutSiInconnu: nonFacture(e) ? 0 : undefined,
      });
      if (!reessayable(e) || tentative >= REESSAIS_MAX) throw e;
      await attendre((opts.pauseMs ?? 1000) * 2 ** tentative);
    }
  }
}

/** Clé de catégorie d'une mission du robot ; la correspondance avec un plafond se règle dans Consommation IA. */
export function categorieMission(type: string, decouverte: boolean): string {
  return decouverte ? "decouverte" : `mission:${type}`;
}
