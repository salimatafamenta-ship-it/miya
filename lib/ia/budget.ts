// Contrôle du budget IA : réservation avant chaque appel, enregistrement du coût réel après.
// Module pur (aucun import serveur) : l'application lui passe son client Supabase « service »,
// le robot en mode cloud aussi ; le robot jumelé passe par le relais, qui l'appelle côté serveur.
//
// Règles :
//  - refus explicite (budget de campagne ou plafond de l'opération atteint) → BudgetAtteint, aucun appel ;
//  - base injoignable ou erreur inattendue → refus aussi (on ne dépense pas sans pouvoir compter) ;
//  - suivi pas encore installé (migration non appliquée) → l'appel passe, comme avant, avec un avertissement.
import { coutUsage, compteurs, type Usage } from "./modeles";
import { estimerRequete } from "./estimation";

export type Categorie = "simple" | "standard" | "complexe" | "decouverte";

export type Suivi = {
  ownerId?: string | null;
  /** Regroupe les appels d'une même opération (mission, passage d'un assistant…) pour le plafond. */
  operationId?: string | null;
  missionId?: string | null;
  route: string;
  /** Catégorie (« simple »…) ou clé du tableau des catégories réglable par le créateur (« mission:envoyer_pec », « agent »…). */
  categorie?: Categorie | string | null;
  /** Étiquette d'essai du banc de tests. */
  banc?: string | null;
};

/** Ce dont le module a besoin d'un client Supabase. */
export type ClientRpc = {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
};

export class BudgetAtteint extends Error {
  constructor(public raison: "campagne" | "operation" | "config" | "indisponible", public detail: Record<string, unknown> = {}) {
    super(MESSAGES[raison]);
    this.name = "BudgetAtteint";
  }
}

const MESSAGES: Record<BudgetAtteint["raison"], string> = {
  campagne: "Budget IA de la campagne atteint : Miya est momentanément indisponible jusqu'à la décision du créateur.",
  operation: "Plafond de dépense de cette opération atteint : Miya s'arrête proprement, la reprise reste possible.",
  config: "Réglages du budget IA introuvables : Miya est momentanément indisponible.",
  indisponible: "Contrôle du budget IA injoignable : Miya est momentanément indisponible, réessayez dans quelques minutes.",
};

export const estBudgetAtteint = (e: unknown): e is BudgetAtteint => e instanceof BudgetAtteint
  || (e instanceof Error && e.name === "BudgetAtteint");

/** Fonction absente : la migration n'est pas encore appliquée. */
const suiviAbsent = (err: { message: string; code?: string }) =>
  err.code === "PGRST202" || err.code === "42883" || /could not find the function|does not exist/i.test(err.message);

let avertiAbsent = false;
const avertir = () => {
  if (avertiAbsent) return;
  avertiAbsent = true;
  console.warn("[budget IA] suivi non installé (migration 20261217_ia_budget.sql non appliquée) : appels non plafonnés.");
};

export type Reservation = { id: string | null; estimationUsd: number };

export async function reserver(db: ClientRpc, suivi: Suivi, estimationUsd: number): Promise<Reservation> {
  let res;
  try {
    res = await db.rpc("ia_reserver", {
      p_owner: suivi.ownerId ?? null, p_operation: suivi.operationId ?? null, p_route: suivi.route,
      p_categorie: suivi.categorie ?? null, p_estimation: Number(estimationUsd.toFixed(6)),
    });
  } catch {
    throw new BudgetAtteint("indisponible");
  }
  if (res.error) {
    if (suiviAbsent(res.error)) { avertir(); return { id: null, estimationUsd }; }
    throw new BudgetAtteint("indisponible");
  }
  const r = res.data as { ok?: boolean; id?: string; raison?: string } | null;
  if (!r?.ok) {
    const raison = r?.raison === "operation" || r?.raison === "config" ? r.raison : "campagne";
    throw new BudgetAtteint(raison, (r ?? {}) as Record<string, unknown>);
  }
  return { id: r.id ?? null, estimationUsd };
}

export type Bilan = {
  modele: string; effort?: string | null; usage?: Usage | null; dureeMs?: number;
  succes: boolean; arret?: string | null; erreur?: string | null;
  /** Coût à retenir quand l'usage est inconnu (appel interrompu) : par défaut l'estimation, par prudence. */
  coutSiInconnu?: number;
};

/** Enregistre le coût réel. Ne lève jamais : un échec d'écriture ne doit pas casser le travail déjà fait. */
export async function finaliser(db: ClientRpc, r: Reservation, suivi: Suivi, b: Bilan): Promise<number> {
  const c = compteurs(b.usage);
  const cout = b.usage ? coutUsage(b.modele, b.usage) : (b.coutSiInconnu ?? r.estimationUsd);
  if (r.id === null && avertiAbsent) return cout;
  try {
    const res = await db.rpc("ia_finaliser", {
      p_reservation: r.id,
      p_ligne: {
        owner_id: suivi.ownerId ?? null, operation_id: suivi.operationId ?? null, mission_id: suivi.missionId ?? null,
        route: suivi.route, categorie: suivi.categorie ?? null, modele: b.modele, effort: b.effort ?? null,
        tokens_entree: c.entree, tokens_cache_ecriture: c.cacheEcriture, tokens_cache_lecture: c.cacheLecture, tokens_sortie: c.sortie,
        cout_usd: Number(cout.toFixed(6)), estimation_usd: Number(r.estimationUsd.toFixed(6)), duree_ms: b.dureeMs ?? null,
        succes: b.succes, arret: b.arret ?? null, erreur: b.erreur ? codeErreur(b.erreur) : null, banc: suivi.banc ?? null,
      },
    });
    if (res.error && !suiviAbsent(res.error)) console.warn("[budget IA] coût non enregistré :", res.error.message);
  } catch (e) {
    console.warn("[budget IA] coût non enregistré :", e instanceof Error ? e.message : e);
  }
  return cout;
}

/** Libère une réservation (appel refusé par l'API avant toute facturation). Ne lève jamais. */
export async function liberer(db: ClientRpc, r: Reservation): Promise<void> {
  if (!r.id) return;
  try { await db.rpc("ia_liberer", { p_reservation: r.id }); } catch { /* expire seule après 15 minutes */ }
}

/**
 * Code d'erreur court et sans contenu : jamais le message brut (il peut citer la demande).
 * Ex. « http_429 », « http_529 », « abandon », « reseau ».
 */
export function codeErreur(e: unknown): string {
  if (typeof e === "string") return e.slice(0, 80).replace(/[^a-z0-9_:.-]/gi, "_");
  const o = e as { status?: number; name?: string } | null;
  if (o?.status) return `http_${o.status}`;
  if (o?.name === "AbortError" || o?.name === "APIUserAbortError") return "abandon";
  if (o?.name === "APIConnectionError" || o?.name === "APIConnectionTimeoutError") return "reseau";
  return (o?.name ?? "erreur").slice(0, 80);
}

/** Réponse d'erreur de l'API (4xx, 5xx, surcharge) : rien n'est facturé. Une coupure réseau, elle, a pu l'être. */
export const nonFacture = (e: unknown) => typeof (e as { status?: unknown } | null)?.status === "number";

/**
 * Enveloppe un appel : estimation → réservation → appel → coût réel.
 * `appel` reçoit les paramètres et renvoie un message avec `usage`, `model` et `stop_reason`.
 */
export async function suivreAppel<P extends { model: string; max_tokens?: number; system?: unknown; messages?: unknown; tools?: unknown; output_config?: { effort?: string | null } | null }, R extends { usage?: Usage | null; stop_reason?: string | null; model?: string }>(
  db: ClientRpc, suivi: Suivi, params: P, appel: (p: P) => Promise<R>, opts: { prefixeEnCache?: number } = {},
): Promise<R> {
  const est = estimerRequete(params, suivi.route, opts.prefixeEnCache);
  const r = await reserver(db, suivi, est.usd);
  const debut = Date.now();
  try {
    const rep = await appel(params);
    await finaliser(db, r, suivi, {
      modele: rep.model ?? params.model, effort: params.output_config?.effort ?? null, usage: rep.usage,
      dureeMs: Date.now() - debut, succes: rep.stop_reason !== "refusal", arret: rep.stop_reason ?? null,
    });
    return rep;
  } catch (e) {
    // L'échec est compté (taux de réussite, nombre d'appels) ; coût nul si l'API a répondu par une erreur
    await finaliser(db, r, suivi, {
      modele: params.model, effort: params.output_config?.effort ?? null, usage: null,
      dureeMs: Date.now() - debut, succes: false, erreur: codeErreur(e), coutSiInconnu: nonFacture(e) ? 0 : undefined,
    });
    throw e;
  }
}

/** Clé de catégorie d'une mission du robot ; la correspondance avec un plafond se règle dans Consommation IA. */
export function categorieMission(type: string, decouverte: boolean): string {
  return decouverte ? "decouverte" : `mission:${type}`;
}
