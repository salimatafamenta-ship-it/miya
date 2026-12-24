// Session du robot du magasin (worker/robot.ts) : vérifiée, rouverte quand elle a été fermée ailleurs, et jamais de mission
// prise ni d'écriture de fin perdue sans bruit quand elle manque.
//
// Pourquoi (24/12) : « Se déconnecter » sur le site fermait toutes les sessions du compte, y compris celle du robot. Son
// client effaçait alors sa session et toutes ses requêtes partaient en anonyme : images refusées, journal et fin de
// mission non écrits (0 ligne, sans erreur), mission restée « en cours » qui bloquait la file du magasin.
//
// Ici : les décisions seules (aucun appel réseau, aucune base), testées dans tests/session-robot.test.ts. Le robot fournit
// la lecture de l'utilisateur et la réouverture (creerGardeSession). Importé par le robot (paquet esbuild) : seulement
// @supabase/supabase-js, déjà dans le paquet.
import {
  AuthSessionMissingError, isAuthError, isAuthRetryableFetchError, isAuthSessionMissingError, type SupabaseClient, type User,
} from "@supabase/supabase-js";

/** Après une vérification : valide (« ok »), rouverte à l'instant (« rouverte »), ou fermée et pas rouverte (« perdue »). */
export type EtatSession = "ok" | "rouverte" | "perdue";
/** Ce que dit la réponse du serveur d'authentification. */
export type ConstatSession = "valide" | "manquante" | "incertaine";

/** Au plus une vérification par minute hors mission (sauf session vue fermée par le client lui-même). */
export const INTERVALLE_VERIFICATION_MS = 60_000;
/** Session perdue et pas rouverte : nouvel essai au plus toutes les 30 s, jamais en boucle sur le serveur. */
export const NOUVEL_ESSAI_PERDUE_MS = 30_000;
/** Le serveur d'authentification ne répond pas dans ce délai : session supposée valide (rien n'est bloqué). */
export const DELAI_VERIFICATION_MS = 15_000;

/** Codes du serveur d'authentification qui disent vraiment que la session n'existe plus. */
const CODES_SESSION_MANQUANTE = new Set([
  "session_not_found", "session_expired", "refresh_token_not_found", "refresh_token_already_used", "user_not_found",
]);

/** Code court d'une erreur, pour le journal du robot (ex. « session_not_found (403) », « AuthRetryableFetchError (503) »). */
export function codeErreur(e: unknown): string {
  if (e === null || e === undefined) return "aucune";
  if (typeof e !== "object") return String(e);
  const o = e as { code?: unknown; name?: unknown; status?: unknown; message?: unknown };
  const nom = typeof o.code === "string" && o.code ? o.code
    : typeof o.name === "string" && o.name && o.name !== "Error" ? o.name
      : typeof o.message === "string" && o.message ? o.message : "erreur inconnue";
  return typeof o.status === "number" ? `${nom} (${o.status})` : nom;
}

/**
 * La session manque-t-elle vraiment ? Seulement si le client l'a lui-même effacée (SIGNED_OUT), si l'erreur le dit
 * (session absente, 401/403, code de session disparue) ou si la réponse n'a pas d'utilisateur. Une coupure réseau, une
 * erreur 5xx, un délai dépassé ou une erreur inattendue : « incertaine » (on ne rouvre pas, on ne bloque pas).
 */
export function constatSession(r: { erreur: unknown; utilisateur: unknown; fermeeParLeClient?: boolean }): ConstatSession {
  if (!r.erreur && r.utilisateur) return "valide";
  // Le client a effacé sa session : toutes ses requêtes partent désormais en anonyme, quelle que soit l'erreur
  if (r.fermeeParLeClient) return "manquante";
  if (!r.erreur) return "manquante"; // réponse sans utilisateur
  if (isAuthSessionMissingError(r.erreur)) return "manquante";
  if (isAuthRetryableFetchError(r.erreur)) return "incertaine"; // réseau coupé, serveur en erreur 5xx
  const { status, code } = r.erreur as { status?: unknown; code?: unknown };
  if (status === 401 || status === 403) return "manquante";
  if (isAuthError(r.erreur) && typeof code === "string" && CODES_SESSION_MANQUANTE.has(code)) return "manquante";
  return "incertaine";
}

/**
 * Faut-il interroger le serveur d'authentification maintenant ? Au plus une fois par `intervalle` ; tout de suite si le
 * client a vu sa session fermée (`signalee`, sans appel réseau) ; une session perdue est réessayée au plus toutes les 30 s.
 * `intervalle` 0 : toujours (écriture de fin qui n'a rien écrit) ; Infinity : seulement si signalée ou perdue.
 */
export function verificationDue(p: { maintenant: number; verifieeLe: number; intervalle: number; signalee: boolean; perdue: boolean }): boolean {
  const ecoule = p.maintenant - p.verifieeLe;
  if (p.perdue) return ecoule >= Math.min(p.intervalle, NOUVEL_ESSAI_PERDUE_MS);
  if (p.signalee) return true;
  return ecoule >= p.intervalle;
}

/**
 * Une mission ne se prend qu'avec une session qui peut écrire : prise sans elle, elle resterait « en cours » avec son bail
 * (la libération refuse une mission en cours) et bloquerait la file du magasin. Perdue : pas de mission ce tour-ci.
 */
export function peutPrendreMission(etat: EtatSession): boolean {
  return etat !== "perdue";
}

/**
 * Utilisateur de la session en service, vérifié auprès du serveur d'authentification SANS toucher au client en service.
 * Pourquoi : sur un client, getUser() qui reçoit « session fermée » (403 session_not_found) efface aussitôt sa session
 * (auth-js, _removeSession), alors que son jeton est encore accepté par la base jusqu'à son expiration. Si la réouverture
 * échouait ensuite, le robot aurait lui-même jeté un jeton qui marchait. Ici : le jeton est lu sur le client en service
 * (getSession, sans appel réseau tant qu'il n'est pas près d'expirer), puis vérifié par `verificateur`, un client sans
 * session à lui (s'il efface quelque chose, c'est sa propre session vide).
 */
export async function lireUtilisateurSansEffacer(
  enService: { auth: Pick<SupabaseClient["auth"], "getSession"> } | null | undefined,
  verificateur: { auth: Pick<SupabaseClient["auth"], "getUser"> } | null | undefined,
): Promise<{ erreur: unknown; utilisateur: User | null }> {
  if (!enService || !verificateur) return { erreur: new AuthSessionMissingError(), utilisateur: null };
  const { data, error } = await enService.auth.getSession();
  if (error) return { erreur: error, utilisateur: null };
  const jeton = data.session?.access_token;
  if (!jeton) return { erreur: new AuthSessionMissingError(), utilisateur: null };
  const lu = await verificateur.auth.getUser(jeton);
  return { erreur: lu.error, utilisateur: lu.data.user };
}

/** Une mission qui attend la réouverture de sa session regarde de nouveau toutes les 5 s (sans appel réseau). */
export const PAS_ATTENTE_SESSION_MS = 5_000;

/**
 * Pendant une mission, avant de lire les ordres de l'opticien et de lancer un geste. `verifier` : la garde, sans appel
 * réseau sauf session vue fermée par le client (rouverte tout de suite) ou perdue (nouvel essai au plus toutes les 30 s).
 * Perdue : les ordres (« Arrêter », « Pause »…) seraient lus en anonyme, donc invisibles ; aucun nouveau geste, la
 * mission attend la réouverture en restant arrêtable (`arretDemande` : arrêt du poste ; il peut aussi lever une
 * exception). Rend null quand la session est utilisable, ou le motif d'arrêt demandé entre-temps.
 */
export async function attendreSessionUtilisable<M>(o: {
  verifier: () => Promise<EtatSession>;
  arretDemande: () => M | null;
  attendre: (ms: number) => Promise<void>;
  journal?: Journal;
}): Promise<M | null> {
  const journal: Journal = o.journal ?? { info: console.log, avertir: console.warn, erreur: console.error };
  let annoncee = false;
  for (;;) {
    if (await o.verifier() !== "perdue") {
      if (annoncee) journal.info("Session du magasin rouverte : la mission reprend.");
      return null;
    }
    const motif = o.arretDemande();
    if (motif) return motif;
    if (!annoncee) {
      annoncee = true;
      journal.erreur("ATTENTION : session du magasin perdue pendant la mission. Aucun nouveau geste avant sa réouverture " +
        "(nouvel essai toutes les 30 s) ; « Redémarrer », « Quitter » et la pause du poste restent possibles.");
    }
    await o.attendre(PAS_ATTENTE_SESSION_MS);
  }
}

/** Rejette avec le code « delai_depasse » si la promesse ne répond pas à temps. */
export function avecDelai<T>(promesse: PromiseLike<T>, ms: number): Promise<T> {
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  const delai = new Promise<never>((_, rejeter) => {
    minuterie = setTimeout(() => rejeter(Object.assign(new Error("Délai dépassé"), { code: "delai_depasse" })), ms);
  });
  return Promise.race([Promise.resolve(promesse), delai]).finally(() => clearTimeout(minuterie));
}

/** Réponse d'une écriture Supabase suivie de .select("id"). */
export type ReponseEcriture = { data?: unknown; error?: unknown };

/** Écrite : pas d'erreur ET au moins une ligne revenue (en anonyme, la base répond 0 ligne sans erreur). */
export function ecritureFaite(r: ReponseEcriture | null | undefined): boolean {
  return !!r && !r.error && Array.isArray(r.data) && r.data.length > 0;
}

export type BilanEcriture = { ecrite: boolean; essais: 1 | 2; etat: EtatSession | null; erreur: string | null };

/**
 * Écrit ; sans ligne revenue ou en erreur : la session est revérifiée (rouverte si elle manque) puis l'écriture refaite
 * UNE seule fois. `ecrire` doit relire le client du moment (après réouverture, ce n'est plus le même). Jamais d'exception.
 */
export async function ecrireAvecReprise(ecrire: () => PromiseLike<ReponseEcriture>, rouvrir: () => Promise<EtatSession>): Promise<BilanEcriture> {
  const essayer = async (): Promise<ReponseEcriture> => {
    try { return await ecrire(); } catch (e) { return { data: null, error: e }; }
  };
  const premier = await essayer();
  if (ecritureFaite(premier)) return { ecrite: true, essais: 1, etat: null, erreur: null };
  let etat: EtatSession;
  try { etat = await rouvrir(); } catch { etat = "perdue"; }
  const second = await essayer();
  if (ecritureFaite(second)) return { ecrite: true, essais: 2, etat, erreur: null };
  const message = (second.error as { message?: unknown } | null | undefined)?.message;
  return {
    ecrite: false, essais: 2, etat,
    erreur: second.error ? `${codeErreur(second.error)}${typeof message === "string" && message ? ` : ${message}` : ""}` : "aucune ligne écrite",
  };
}

type Journal = { info(m: string): void; avertir(m: string): void; erreur(m: string): void };

/**
 * Garde de la session du robot. `lireUtilisateur` interroge le serveur d'authentification (avec délai) ; `rouvrir` ouvre
 * une nouvelle session avec le jeton du robot et appelle `ouverte()` (exception si impossible). `signalerFermeture` :
 * appelé par l'écouteur SIGNED_OUT du client en service, sans appel réseau. Deux vérifications en même temps n'en font
 * qu'une. Jamais d'exception.
 */
export function creerGardeSession(o: {
  actif: boolean;
  lireUtilisateur: () => Promise<{ erreur: unknown; utilisateur: unknown }>;
  rouvrir: () => Promise<void>;
  maintenant?: () => number;
  journal?: Journal;
}) {
  const maintenant = o.maintenant ?? (() => Date.now());
  const journal: Journal = o.journal ?? { info: console.log, avertir: console.warn, erreur: console.error };
  let verifieeLe = 0;
  let signalee = false;
  let perdue = false;
  let enCours: Promise<EtatSession> | null = null;
  const lireSignal = () => signalee;

  const verifierMaintenant = async (): Promise<EtatSession> => {
    verifieeLe = maintenant();
    signalee = false;
    let lu: { erreur: unknown; utilisateur: unknown };
    try { lu = await o.lireUtilisateur(); } catch (e) { lu = { erreur: e, utilisateur: null }; }
    // Effacée par le client pendant la lecture (403 session_not_found) : l'écouteur l'a signalée entre-temps
    const constat = constatSession({ ...lu, fermeeParLeClient: lireSignal() });
    const code = codeErreur(lu.erreur);
    if (constat === "valide") { perdue = false; return "ok"; }
    if (constat === "incertaine") {
      journal.avertir(`Session du magasin non vérifiée (${code}) : supposée valide, rien n'est rouvert ni bloqué.`);
      return perdue ? "perdue" : "ok";
    }
    try {
      await o.rouvrir();
      perdue = false;
      journal.info(`Session du magasin fermée ailleurs (${code} ; déconnexion du site ?) : rouverte, le robot continue.`);
      return "rouverte";
    } catch (e) {
      perdue = true;
      journal.erreur(`ATTENTION : session du magasin fermée (${code}) et pas rouverte (${e instanceof Error ? e.message : codeErreur(e)}). ` +
        "Aucune mission n'est prise avant sa réouverture.");
      return "perdue";
    }
  };

  return {
    /** Vérifie si c'est dû (voir verificationDue) ; sinon rend le dernier état connu, sans appel réseau. */
    verifier(intervalle: number = INTERVALLE_VERIFICATION_MS): Promise<EtatSession> {
      if (!o.actif) return Promise.resolve("ok");
      if (enCours) return enCours;
      if (!verificationDue({ maintenant: maintenant(), verifieeLe, intervalle, signalee, perdue })) {
        return Promise.resolve(perdue ? "perdue" : "ok");
      }
      enCours = verifierMaintenant().finally(() => { enCours = null; });
      return enCours;
    },
    /** Le client en service a vu sa session fermée (SIGNED_OUT) : revérifiée au prochain appel, sans attendre. */
    signalerFermeture() { signalee = true; },
    /** Une nouvelle session vient d'être ouverte : tout repart de zéro. */
    ouverte() { verifieeLe = maintenant(); signalee = false; perdue = false; },
  };
}
