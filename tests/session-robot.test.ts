// La session du robot du magasin ne doit jamais être perdue sans qu'il la rouvre (24/12 : une déconnexion du site avait
// fermé toutes les sessions du compte ; le robot travaillait sans pouvoir rien enregistrer, ni image ni journal, et la
// mission restait « en cours »). Décisions : lib/robot-session.ts — `npm test`. Aucun appel réel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  AuthApiError, AuthRetryableFetchError, AuthSessionMissingError, AuthUnknownError, createClient, type SupabaseClient,
} from "@supabase/supabase-js";
import {
  attendreSessionUtilisable, avecDelai, codeErreur, constatSession, creerGardeSession, ecrireAvecReprise, ecritureFaite,
  lireUtilisateurSansEffacer, NOUVEL_ESSAI_PERDUE_MS, PAS_ATTENTE_SESSION_MS, peutPrendreMission, verificationDue, type EtatSession,
  type ReponseEcriture,
} from "../lib/robot-session";

const robot = readFileSync(new URL("../worker/robot.ts", import.meta.url), "utf8");
const connexion = readFileSync(new URL("../app/login/actions.ts", import.meta.url), "utf8");
const utilisateur = { id: "u1" };
const silencieux = { info() {}, avertir() {}, erreur() {} };

test("la déconnexion du site ne ferme que la session de ce navigateur", () => {
  const corps = connexion.slice(connexion.indexOf("export async function seDeconnecter"));
  assert.match(corps, /signOut\(\{ scope: "local" \}\)/);
  assert.doesNotMatch(corps.slice(0, corps.indexOf("redirect(")), /signOut\(\)/);
});

// --- Faut-il rouvrir, vu la réponse du serveur d'authentification ? ---------------------------------------------------

test("session valide : rien à rouvrir", () => {
  assert.equal(constatSession({ erreur: null, utilisateur }), "valide");
});

test("session vraiment absente : à rouvrir (session effacée, 401/403, codes de session disparue, réponse sans utilisateur)", () => {
  assert.equal(constatSession({ erreur: new AuthSessionMissingError(), utilisateur: null }), "manquante");
  assert.equal(constatSession({ erreur: new AuthApiError("JWT invalide", 403, "bad_jwt"), utilisateur: null }), "manquante");
  assert.equal(constatSession({ erreur: new AuthApiError("Non autorisé", 401, undefined), utilisateur: null }), "manquante");
  assert.equal(constatSession({ erreur: new AuthApiError("Jeton introuvable", 400, "refresh_token_not_found"), utilisateur: null }), "manquante");
  assert.equal(constatSession({ erreur: new AuthApiError("Session", 404, "session_not_found"), utilisateur: null }), "manquante");
  assert.equal(constatSession({ erreur: null, utilisateur: null }), "manquante");
});

test("coupure réseau, 5xx, délai dépassé, limite de débit ou erreur inattendue : rien n'est rouvert ni bloqué", () => {
  assert.equal(constatSession({ erreur: new AuthRetryableFetchError("fetch failed", 0), utilisateur: null }), "incertaine");
  assert.equal(constatSession({ erreur: new AuthRetryableFetchError("Service indisponible", 503), utilisateur: null }), "incertaine");
  assert.equal(constatSession({ erreur: new AuthApiError("Trop de requêtes", 429, "over_request_rate_limit"), utilisateur: null }), "incertaine");
  assert.equal(constatSession({ erreur: new AuthUnknownError("pas du JSON", null), utilisateur: null }), "incertaine");
  assert.equal(constatSession({ erreur: Object.assign(new Error("Délai dépassé"), { code: "delai_depasse" }), utilisateur: null }), "incertaine");
  assert.equal(constatSession({ erreur: new TypeError("fetch failed"), utilisateur: null }), "incertaine");
});

test("session effacée par le client pendant la lecture (SIGNED_OUT) : à rouvrir, quelle que soit l'erreur", () => {
  assert.equal(constatSession({ erreur: new AuthRetryableFetchError("fetch failed", 0), utilisateur: null, fermeeParLeClient: true }), "manquante");
});

test("le code d'erreur est lisible dans le journal du robot", () => {
  assert.equal(codeErreur(new AuthApiError("x", 403, "bad_jwt")), "bad_jwt (403)");
  assert.equal(codeErreur(new AuthRetryableFetchError("fetch failed", 503)), "AuthRetryableFetchError (503)");
  assert.equal(codeErreur(new AuthSessionMissingError()), "AuthSessionMissingError (400)");
  assert.equal(codeErreur(Object.assign(new Error("Délai dépassé"), { code: "delai_depasse" })), "delai_depasse");
  assert.equal(codeErreur(new Error("fetch failed")), "fetch failed");
  assert.equal(codeErreur(null), "aucune");
});

// --- Quand interroger le serveur, et peut-on prendre une mission ? ----------------------------------------------------

test("vérification : au plus une par minute, tout de suite si le client l'a vue fermée, et toujours quand c'est forcé", () => {
  const base = { verifieeLe: 1_000_000, signalee: false, perdue: false, intervalle: 60_000 };
  assert.equal(verificationDue({ ...base, maintenant: 1_000_000 + 59_000 }), false);
  assert.equal(verificationDue({ ...base, maintenant: 1_000_000 + 60_000 }), true);
  assert.equal(verificationDue({ ...base, maintenant: 1_000_000 + 1_000, signalee: true }), true);
  assert.equal(verificationDue({ ...base, maintenant: 1_000_000, intervalle: 0 }), true);
  // Infinity : seulement si signalée (aucun appel réseau sinon)
  assert.equal(verificationDue({ ...base, maintenant: 9e12, intervalle: Infinity }), false);
  assert.equal(verificationDue({ ...base, maintenant: 1_000_001, intervalle: Infinity, signalee: true }), true);
});

test("session perdue : nouvel essai au plus toutes les 30 s, jamais en boucle", () => {
  const base = { verifieeLe: 1_000_000, signalee: true, perdue: true, intervalle: Infinity };
  assert.equal(verificationDue({ ...base, maintenant: 1_000_000 + NOUVEL_ESSAI_PERDUE_MS - 1 }), false);
  assert.equal(verificationDue({ ...base, maintenant: 1_000_000 + NOUVEL_ESSAI_PERDUE_MS }), true);
  assert.equal(verificationDue({ ...base, maintenant: 1_000_000, intervalle: 0 }), true);
});

test("une session perdue ne laisse jamais prendre une mission", () => {
  assert.equal(peutPrendreMission("perdue"), false);
  assert.equal(peutPrendreMission("ok"), true);
  assert.equal(peutPrendreMission("rouverte"), true);
});

// --- La garde de session (comportement complet, sans réseau) ----------------------------------------------------------

function garde(o: { reponses: { erreur: unknown; utilisateur: unknown }[]; rouvertureEchoue?: boolean; actif?: boolean; pendantLecture?: () => void }) {
  let t = 1_000_000;
  const appels = { lectures: 0, reouvertures: 0 };
  const g = creerGardeSession({
    actif: o.actif ?? true,
    maintenant: () => t,
    journal: silencieux,
    lireUtilisateur: async () => {
      const r = o.reponses[Math.min(appels.lectures, o.reponses.length - 1)];
      appels.lectures++;
      o.pendantLecture?.();
      return r;
    },
    rouvrir: async () => {
      appels.reouvertures++;
      if (o.rouvertureEchoue) throw new Error("Serveur Miya : 503");
      g.ouverte();
    },
  });
  return { g, appels, avancer: (ms: number) => { t += ms; } };
}

test("session fermée ailleurs : rouverte, la mission peut être prise", async () => {
  const { g, appels } = garde({ reponses: [{ erreur: new AuthSessionMissingError(), utilisateur: null }] });
  const etat = await g.verifier(60_000);
  assert.equal(etat, "rouverte");
  assert.equal(peutPrendreMission(etat), true);
  assert.deepEqual(appels, { lectures: 1, reouvertures: 1 });
});

test("session fermée et réouverture impossible : « perdue », aucune mission, et elle le reste jusqu'à réouverture", async () => {
  const { g, appels, avancer } = garde({ reponses: [{ erreur: new AuthSessionMissingError(), utilisateur: null }], rouvertureEchoue: true });
  assert.equal(await g.verifier(60_000), "perdue");
  // Moins de 30 s après : pas de nouvel appel, toujours perdue (jamais « ok » supposé)
  avancer(10_000);
  assert.equal(await g.verifier(60_000), "perdue");
  assert.equal(await g.verifier(Infinity), "perdue");
  assert.equal(appels.lectures, 1);
  // 30 s après : nouvel essai
  avancer(NOUVEL_ESSAI_PERDUE_MS);
  assert.equal(await g.verifier(60_000), "perdue");
  assert.equal(appels.lectures, 2);
  // Une session rouverte par ailleurs (boucle du robot) remet tout à zéro
  g.ouverte();
  assert.equal(await g.verifier(60_000), "ok");
  assert.equal(appels.lectures, 2);
});

test("coupure réseau ou délai dépassé : « ok » supposé, rien n'est rouvert ni bloqué, le code est écrit au journal", async () => {
  const lignes: string[] = [];
  let t = 1_000_000;
  const g = creerGardeSession({
    actif: true, maintenant: () => t,
    journal: { info: (m) => lignes.push(m), avertir: (m) => lignes.push(m), erreur: (m) => lignes.push(m) },
    lireUtilisateur: async () => ({ erreur: new AuthRetryableFetchError("fetch failed", 0), utilisateur: null }),
    rouvrir: async () => { throw new Error("ne doit pas être appelé"); },
  });
  assert.equal(await g.verifier(60_000), "ok");
  assert.match(lignes.join("\n"), /AuthRetryableFetchError \(0\)/);
  t += 1;
  const lente = creerGardeSession({
    actif: true, journal: silencieux,
    lireUtilisateur: () => avecDelai(new Promise<never>(() => {}), 5),
    rouvrir: async () => { throw new Error("ne doit pas être appelé"); },
  });
  assert.equal(await lente.verifier(0), "ok");
});

test("au plus une vérification par minute hors mission ; SIGNED_OUT du client : vérifiée tout de suite", async () => {
  const { g, appels, avancer } = garde({ reponses: [{ erreur: null, utilisateur }] });
  assert.equal(await g.verifier(60_000), "ok");
  avancer(30_000);
  assert.equal(await g.verifier(60_000), "ok");
  assert.equal(appels.lectures, 1, "pas de second appel avant une minute");
  g.signalerFermeture();
  assert.equal(await g.verifier(60_000), "ok");
  assert.equal(appels.lectures, 2, "signalée : vérifiée sans attendre");
  avancer(1_000);
  assert.equal(await g.verifier(Infinity), "ok");
  assert.equal(appels.lectures, 2, "rien de signalé : aucun appel");
});

test("session effacée par le client pendant la lecture elle-même : rouverte", async () => {
  // auth-js : 403 session_not_found → efface la session et émet SIGNED_OUT avant de rendre la réponse
  let g: ReturnType<typeof creerGardeSession> | null = null;
  const r = garde({ reponses: [{ erreur: new AuthRetryableFetchError("coupé", 0), utilisateur: null }], pendantLecture: () => g?.signalerFermeture() });
  g = r.g;
  assert.equal(await g.verifier(0), "rouverte");
  assert.equal(r.appels.reouvertures, 1);
});

test("deux vérifications en même temps n'en font qu'une (une seule réouverture)", async () => {
  const { g, appels } = garde({ reponses: [{ erreur: new AuthSessionMissingError(), utilisateur: null }] });
  const [a, b] = await Promise.all([g.verifier(0), g.verifier(0)]);
  assert.equal(a, "rouverte");
  assert.equal(b, "rouverte");
  assert.deepEqual(appels, { lectures: 1, reouvertures: 1 });
});

test("robot non jumelé (clé serveur) : jamais d'appel, toujours « ok »", async () => {
  const { g, appels } = garde({ reponses: [{ erreur: new AuthSessionMissingError(), utilisateur: null }], actif: false });
  assert.equal(await g.verifier(0), "ok");
  assert.deepEqual(appels, { lectures: 0, reouvertures: 0 });
});

// --- Écritures de fin : jamais perdues sans bruit ----------------------------------------------------------------------

test("une écriture n'est faite que si une ligne est revenue sans erreur (en anonyme : 0 ligne, sans erreur)", () => {
  assert.equal(ecritureFaite({ data: [{ id: "m1" }], error: null }), true);
  assert.equal(ecritureFaite({ data: [], error: null }), false);
  assert.equal(ecritureFaite({ data: null, error: { message: "refus" } }), false);
  assert.equal(ecritureFaite(null), false);
});

test("écriture faite du premier coup : la session n'est pas revérifiée", async () => {
  let reouvertures = 0;
  const r = await ecrireAvecReprise(async () => ({ data: [{ id: "m1" }], error: null }), async () => { reouvertures++; return "ok"; });
  assert.deepEqual(r, { ecrite: true, essais: 1, etat: null, erreur: null });
  assert.equal(reouvertures, 0);
});

test("0 ligne écrite (session fermée ailleurs) : session rouverte, écriture refaite UNE fois avec le nouveau client", async () => {
  let client: "ancien" | "nouveau" = "ancien";
  const ecritures: string[] = [];
  const r = await ecrireAvecReprise(
    async (): Promise<ReponseEcriture> => { ecritures.push(client); return client === "nouveau" ? { data: [{ id: "m1" }], error: null } : { data: [], error: null }; },
    async (): Promise<EtatSession> => { client = "nouveau"; return "rouverte"; },
  );
  assert.deepEqual(r, { ecrite: true, essais: 2, etat: "rouverte", erreur: null });
  assert.deepEqual(ecritures, ["ancien", "nouveau"]);
});

test("toujours rien d'écrit après la reprise : pas de troisième essai, l'erreur est rendue pour le journal", async () => {
  let essais = 0;
  let reouvertures = 0;
  const r = await ecrireAvecReprise(
    async () => { essais++; return { data: null, error: { code: "42501", message: "permission refusée" } }; },
    async () => { reouvertures++; return "perdue"; },
  );
  assert.equal(r.ecrite, false);
  assert.equal(r.etat, "perdue");
  assert.equal(r.erreur, "42501 : permission refusée");
  assert.equal(essais, 2);
  assert.equal(reouvertures, 1);
  const vide = await ecrireAvecReprise(async () => ({ data: [], error: null }), async () => "ok");
  assert.equal(vide.erreur, "aucune ligne écrite");
});

test("une écriture qui lève une exception ou une réouverture qui échoue ne font jamais planter le robot", async () => {
  let n = 0;
  const r = await ecrireAvecReprise(
    async () => { n++; if (n === 1) throw new TypeError("fetch failed"); return { data: [{ id: "m1" }], error: null }; },
    async () => { throw new Error("réseau"); },
  );
  assert.deepEqual(r, { ecrite: true, essais: 2, etat: "perdue", erreur: null });
});

test("délai dépassé : rejet avec le code delai_depasse ; réponse à temps : rendue telle quelle", async () => {
  assert.equal(await avecDelai(Promise.resolve(42), 1_000), 42);
  await assert.rejects(avecDelai(new Promise(() => {}), 5), (e: unknown) => (e as { code?: string }).code === "delai_depasse");
});

// --- Pendant une mission : session perdue → aucun nouveau geste, en restant arrêtable ----------------------------------

test("mission : session utilisable → aucune attente ; perdue → attente sans nouveau geste jusqu'à sa réouverture", async () => {
  const lignes: string[] = [];
  const journal = { info: (m: string) => lignes.push(m), avertir: (m: string) => lignes.push(m), erreur: (m: string) => lignes.push(m) };
  const attentes: number[] = [];
  const attendre = async (ms: number) => { attentes.push(ms); };
  assert.equal(await attendreSessionUtilisable({ verifier: async () => "ok", arretDemande: () => null, attendre, journal }), null);
  assert.equal(await attendreSessionUtilisable({ verifier: async () => "rouverte", arretDemande: () => null, attendre, journal }), null);
  assert.equal(attentes.length, 0);
  assert.equal(lignes.length, 0);
  const etats: EtatSession[] = ["perdue", "perdue", "rouverte"];
  let verifications = 0;
  const r = await attendreSessionUtilisable({ verifier: async () => etats[verifications++], arretDemande: () => null, attendre, journal });
  assert.equal(r, null);
  assert.equal(verifications, 3);
  assert.deepEqual(attentes, [PAS_ATTENTE_SESSION_MS, PAS_ATTENTE_SESSION_MS]);
  assert.equal(lignes.filter((l) => l.startsWith("ATTENTION")).length, 1, "annoncée une seule fois");
  assert.match(lignes.at(-1) ?? "", /rouverte : la mission reprend/);
});

test("mission : session perdue et arrêt demandé au poste → l'arrêt est rendu tout de suite ; un arrêt forcé lève l'exception", async () => {
  let demandes = 0;
  const motif = await attendreSessionUtilisable<"redemarrage">({
    verifier: async () => "perdue", arretDemande: () => (++demandes >= 2 ? "redemarrage" : null), attendre: async () => {}, journal: silencieux,
  });
  assert.equal(motif, "redemarrage");
  assert.equal(demandes, 2);
  await assert.rejects(attendreSessionUtilisable({
    verifier: async () => "perdue", arretDemande: () => { throw new Error("arrêt extérieur"); }, attendre: async () => {}, journal: silencieux,
  }), /arrêt extérieur/);
});

// --- Scénario du 24/12 avec le vrai client supabase-js (faux serveur, aucun appel réel) --------------------------------

/**
 * Faux serveur Supabase : /auth/v1/user refuse (403 session_not_found) une session fermée ; la base, comme la vraie, ne
 * regarde que le jeton (signature, expiration) : un jeton d'une session fermée y marche encore jusqu'à son expiration ;
 * en anonyme (clé publique), la ligne de la mission est invisible → 0 ligne, sans erreur.
 */
function fauxSupabase() {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const jeton = (s: string) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: "u1", session_id: s, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
  const revoquees = new Set<string>();
  const ecritures: string[] = [];
  const json = (corps: unknown, status = 200) => new Response(JSON.stringify(corps), { status, headers: { "content-type": "application/json", "x-supabase-api-version": "2024-01-01" } });
  const fauxServeur = async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    const auth = new Headers(init?.headers).get("authorization") ?? "";
    const session = auth.startsWith("Bearer ey") ? JSON.parse(Buffer.from(auth.slice(7).split(".")[1], "base64url").toString()).session_id as string : null;
    if (u.includes("/auth/v1/user")) {
      return session && !revoquees.has(session) ? json({ id: "u1", aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-12-24" })
        : json({ code: "session_not_found", msg: "Session from session_id claim in JWT does not exist" }, 403);
    }
    ecritures.push(session ?? "anonyme");
    return json(session ? [{ id: "m1" }] : []);
  };
  const client = () => createClient("https://x.supabase.co", "cle-publique", { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: fauxServeur } });
  return { jeton, revoquees, ecritures, client };
}

test("vérifier la session ne l'efface jamais : fermée ailleurs et pas rouverte, le jeton du robot écrit encore", async () => {
  const f = fauxSupabase();
  const db = f.client();
  assert.equal((await db.auth.setSession({ access_token: f.jeton("s1"), refresh_token: "r" })).error, null);
  let signaux = 0;
  db.auth.onAuthStateChange((evenement) => { if (evenement === "SIGNED_OUT") signaux++; });
  const verificateur = f.client();
  const g = creerGardeSession({
    actif: true, journal: silencieux,
    lireUtilisateur: () => lireUtilisateurSansEffacer(db, verificateur),
    rouvrir: async () => { throw new Error("Serveur Miya : 500"); },
  });
  assert.equal(await g.verifier(0), "ok");
  // Mot de passe changé sur un autre appareil : la session du robot est fermée côté serveur ; le site Miya est en panne
  f.revoquees.add("s1");
  const etat = await g.verifier(0);
  assert.equal(etat, "perdue");
  assert.equal(peutPrendreMission(etat), false, "aucune nouvelle mission");
  // Le client en service n'a rien effacé : pas de SIGNED_OUT, session encore là, la fin de mission s'écrit avec son jeton
  assert.equal(signaux, 0);
  assert.ok((await db.auth.getSession()).data.session);
  assert.ok(ecritureFaite(await db.from("missions").update({ statut: "terminee" }).eq("id", "m1").select("id")));
  assert.deepEqual(f.ecritures, ["s1"]);
  // Pour comparaison, ce que faisait l'ancienne vérification (getUser sur le client en service) : session effacée
  await db.auth.getUser();
  assert.equal(signaux, 1);
  assert.equal((await db.auth.getSession()).data.session, null);
  // Sans client en service ou sans vérificateur : session manquante (jamais « valide » supposée)
  assert.equal(constatSession(await lireUtilisateurSansEffacer(null, verificateur)), "manquante");
  assert.equal(constatSession(await lireUtilisateurSansEffacer(db, null)), "manquante");
});

test("24/12 : session fermée ailleurs → le client la signale, la garde la rouvre, la fin de mission est écrite avec la nouvelle", async () => {
  const f = fauxSupabase();
  const { revoquees, ecritures } = f;
  const verificateur = f.client();
  let n = 0;
  let db: SupabaseClient = null as unknown as SupabaseClient;
  const ouvrir = async () => {
    const client = f.client();
    const { error } = await client.auth.setSession({ access_token: f.jeton(`s${++n}`), refresh_token: "r" });
    assert.equal(error, null);
    client.auth.onAuthStateChange((evenement) => { if (evenement === "SIGNED_OUT" && db === client) g.signalerFermeture(); });
    db = client;
    g.ouverte();
  };
  const g = creerGardeSession({
    actif: true, journal: silencieux,
    lireUtilisateur: () => lireUtilisateurSansEffacer(db, verificateur),
    rouvrir: ouvrir,
  });
  await ouvrir();
  const ecrireFin = () => db.from("missions").update({ statut: "terminee" }).eq("id", "m1").select("id");
  assert.ok(ecritureFaite(await ecrireFin()));
  // « Se déconnecter » sur le site (toutes les sessions), puis le client en service efface sa session (ce que faisait
  // l'ancienne lecture de l'utilisateur le 24/12 ; aujourd'hui : un renouvellement de jeton refusé)
  revoquees.add("s1");
  const { error } = await db.auth.getUser();
  assert.equal(error?.name, "AuthSessionMissingError");
  // Le client a effacé sa session : ses écritures partent en anonyme, 0 ligne sans erreur (ce qui s'est passé le 24/12)
  assert.equal(ecritureFaite(await ecrireFin()), false);
  // La garde a été prévenue sans appel réseau : vérifiée tout de suite, rouverte
  assert.equal(await g.verifier(Infinity), "rouverte");
  assert.ok(ecritureFaite(await ecrireFin()));
  assert.deepEqual(ecritures, ["s1", "anonyme", "s2"]);
  // Écriture de fin perdue en anonyme : reprise une fois avec la session rouverte
  revoquees.add("s2");
  await db.auth.getUser();
  const bilan = await ecrireAvecReprise(ecrireFin, () => g.verifier(0));
  assert.deepEqual(bilan, { ecrite: true, essais: 2, etat: "rouverte", erreur: null });
  assert.deepEqual(ecritures.slice(-2), ["anonyme", "s3"]);
});

// --- Branchements dans le robot ---------------------------------------------------------------------------------------

test("le robot vérifie sa session AVANT de prendre une mission et n'en prend aucune quand elle est perdue", () => {
  const boucle = robot.slice(robot.indexOf("async function boucle()"));
  const verif = boucle.indexOf("peutPrendreMission(await gardeSession.verifier(INTERVALLE_VERIFICATION_MS))");
  assert.ok(verif > 0, "vérification dans la boucle");
  assert.ok(verif < boucle.indexOf("prendreMissionProtegee()"), "avant la prise de mission");
  // Perdue : exception → le catch existant attend 30 s et recommence, sans prendre de mission
  assert.match(boucle.slice(verif, verif + 300), /throw new Error\("Session du magasin perdue/);
  // Plus d'appel en double juste avant executerMission
  assert.doesNotMatch(boucle, /gardeSession\.verifier\([^)]*\);\s*await executerMission/);
});

test("le client en service signale sa session fermée (SIGNED_OUT) sans appel réseau ; l'ancien client ne fait plus rien", () => {
  const fn = robot.slice(robot.indexOf("async function sessionAJour"));
  const corps = fn.slice(0, fn.indexOf("\n}\n"));
  assert.match(corps, /onAuthStateChange\(\(evenement\) => \{\s*if \(evenement === "SIGNED_OUT" && db === client\) gardeSession\.signalerFermeture\(\);/);
  assert.match(corps, /ecouteSession\?\.unsubscribe\(\)/);
  assert.match(corps, /gardeSession\.ouverte\(\)/);
});

test("écritures de fin : vérifiées (.select(\"id\")) et refaites une fois après réouverture", () => {
  const ecritures = [...robot.matchAll(/ecrireFinMission\(m\.id, [^\n]*\n?[^\n]*\.select\("id"\)\)/g)];
  assert.ok(ecritures.length >= 7, `écritures protégées : ${ecritures.length}`);
  assert.match(robot, /ecrireFinMission\(m\.id, `fin de mission \(statut \$\{statut\}, résultat, journal\)`,\s*\(\) => db\.from\("missions"\)\.update\(ecritureFin\)\.eq\("id", m\.id\)\.select\("id"\)\)/);
  assert.match(robot, /ecrireAvecReprise\(ecrire, \(\) => gardeSession\.verifier\(0\)\)/);
  // Plus aucune écriture de statut de fin non vérifiée dans la boucle
  const boucle = robot.slice(robot.indexOf("async function boucle()"));
  assert.doesNotMatch(boucle, /await db\.from\("missions"\)\.update\(\{\s*statut/);
});

test("le rôle de la créatrice n'est jamais gardé en mémoire quand sa lecture a échoué", () => {
  const fn = robot.slice(robot.indexOf("async function estCreateur"));
  const corps = fn.slice(0, fn.indexOf("\n}\n"));
  const garde = corps.indexOf("createurs.set(ownerId, r)");
  assert.ok(garde > 0 && garde < corps.indexOf("} catch (e) {"), "gardé seulement dans le bloc réussi");
  assert.equal(corps.split("createurs.set(").length - 1, 1);
  assert.match(corps, /if \(erreur\) throw erreur;[\s\S]*if \(error\) throw error;/);
});

test("le robot ne lit jamais son utilisateur sur le client en service (ça effacerait un jeton encore valable)", () => {
  assert.doesNotMatch(robot, /db\.auth\.getUser\(/);
  assert.match(robot, /lireUtilisateur: \(\) => avecDelai\(lireUtilisateurDuMagasin\(\), DELAI_VERIFICATION_MS\)/);
  assert.match(robot, /const lireUtilisateurDuMagasin = \(\) => lireUtilisateurSansEffacer\(db, verificateurSession\);/);
  const fn = robot.slice(robot.indexOf("async function estCreateur"));
  assert.match(fn.slice(0, fn.indexOf("\n}\n")), /await lireUtilisateurDuMagasin\(\)/);
  // Le vérificateur n'a ni session ni écouteur : seul le client en service signale une fermeture
  const session = robot.slice(robot.indexOf("async function sessionAJour"));
  const corps = session.slice(0, session.indexOf("\n}\n"));
  assert.match(corps, /verificateurSession = createClient\(s\.supabase_url, s\.supabase_cle, \{ auth: \{ persistSession: false, autoRefreshToken: false \} \}\);/);
  assert.doesNotMatch(corps, /verificateurSession\.auth\.(onAuthStateChange|verifyOtp|setSession)/);
  // Réouverture ratée : l'ancien client reste en service (db n'est remplacé qu'après une session vraiment ouverte)
  assert.ok(corps.indexOf("db = client") > corps.indexOf("if (error) throw new Error(`Session refusée"));
});

test("pendant une mission, la session est rouverte AVANT de lire les ordres de l'opticien ; perdue : aucun nouveau geste", () => {
  const tour = robot.slice(robot.indexOf("for (let tour = 0; tour < maxTours"));
  const attente = tour.indexOf("arretPoint = await attendreSessionUtilisable({");
  assert.ok(attente > 0, "attente de session au début de chaque tour");
  assert.ok(attente < tour.indexOf('const { data: etatMissionCourante } = await db.from("missions").select("statut")'), "avant de lire le statut");
  assert.ok(attente < tour.indexOf("rep = await appelIA("), "avant tout nouveau geste");
  assert.match(tour.slice(attente, attente + 500), /verifier: sessionSiSignalee,[\s\S]*if \(sortieForcee\) throw new Error\(ARRET_EXTERIEUR\);[\s\S]*if \(arretPoint\) break;/);
  const main = robot.slice(robot.indexOf("const priseEnMain = async"));
  const signal = main.indexOf("await sessionSiSignalee();");
  assert.ok(signal > 0 && signal < main.indexOf('const { data: etatCourant } = await db.from("missions").select("statut")'), "prise en main : rouverte avant de lire");
});
