// Facture enregistrée dans Miya dès la fin de la mission de facturation (demande du 23/12) : la décision « quand
// enregistrer » (factureAEnregistrerEnFin, mêmes règles que retrouverFacturesLogiciel), le passage lui-même
// (enregistrerFactureEnFin : ce dossier et ce magasin seulement, jamais d'erreur, délai court) et son appel en fin de
// mission dans worker/robot.ts. Un faux client enregistre chaque requête : aucune base, aucun site. Valeurs inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DELAI_FACTURE_FIN_MS, enregistrerFactureEnFin, factureAEnregistrerEnFin, type MissionFinie } from "../lib/facture-fin-mission";
import { facturesRetrouvees, libelleEtapeDossier, plateformeAFacturer, STATUTS_FACTURE_RETROUVEE, type MissionLueFacture } from "../lib/facture-logiciel";
import { PARCOURS } from "../lib/departs";

const PORTAIL = { par: "opticien", plateforme: "Plateforme Exemple", noms: ["Plateforme Exemple"] };
/** Compte rendu d'une facturation réussie dans le logiciel : n° de facture à sa place, accord et date relevés. */
const FIN_OK = {
  succes: true, numero: "5501", numero_facture: "5501",
  resume: "Facture n°5501 émise le 22/12/2026 dans le logiciel. Accord de prise en charge n° AC-2026-0001.",
};

/** Mission « Facturation · Vente prête à facturer » telle que le robot vient de la finir. */
const vente = (autre: Partial<MissionFinie> = {}): MissionFinie => ({
  owner_id: "o1", dossier_id: "d1", type: "executer_savoir_faire", titre: "Facturation · Vente prête à facturer",
  donnees: { savoir_faire_id: PARCOURS.facturer, vente: { choix: "facturer" } }, numero: null, statut: "terminee", resultat: FIN_OK,
  ...autre,
});
/** Mission « Facturer et télétransmettre » d'une facture préparée par Miya (référence F-2026-0007). */
const facturerLogiciel = (autre: Partial<MissionFinie> = {}): MissionFinie => ({
  owner_id: "o1", dossier_id: "d1", type: "facturer_logiciel", titre: "Facturer et télétransmettre",
  donnees: { numero: "F-2026-0007" }, numero: "F-2026-0007", statut: "terminee", resultat: FIN_OK,
  ...autre,
});

// ---------------------------------------------------------------- Décision « quand enregistrer » (fonction pure)

test("décision : mission de facturation terminée avec le n° du logiciel → enregistrer tout de suite", () => {
  assert.equal(factureAEnregistrerEnFin(vente()), true);
  assert.equal(factureAEnregistrerEnFin(facturerLogiciel()), true);
  assert.equal(factureAEnregistrerEnFin(vente({ donnees: { vente: { choix: "facturer" }, facturation_portail: PORTAIL } })), true);
});

test("décision : arrêtée (échec, besoin d'aide) avec un n° de facture rendu → enregistrer ; sans numéro → rien", () => {
  for (const statut of ["echec", "besoin_humain"]) {
    assert.equal(factureAEnregistrerEnFin(vente({ statut, resultat: { succes: false, numero_facture: "5501", resume: "PDF introuvable." } })), true, statut);
    // Ancien champ `numero` seul : pris pour une facture seulement si le compte rendu le dit
    assert.equal(factureAEnregistrerEnFin(vente({ statut, resultat: { succes: false, numero: "5501", resume: "Facture mutuelle n°5501 émise, PDF introuvable." } })), true, statut);
    assert.equal(factureAEnregistrerEnFin(vente({ statut, resultat: { succes: false, numero: "5501", resume: "Dossier n°5501 ouvert." } })), false, statut);
    assert.equal(factureAEnregistrerEnFin(vente({ statut, resultat: { raison: "Le logiciel ne répond pas." } })), false, statut);
  }
});

test("décision : jamais pour une mission annulée, en cours, en attente, sans dossier, ou qui ne facture pas", () => {
  for (const statut of ["annulee", "en_cours", "en_attente", "a_valider", "prise_en_main", "attente_document", "pause_budget", "en_pause"]) {
    assert.equal(factureAEnregistrerEnFin(vente({ statut })), false, statut);
  }
  assert.equal(factureAEnregistrerEnFin(vente({ dossier_id: null })), false);
  assert.equal(factureAEnregistrerEnFin(vente({ owner_id: "" })), false);
  // Demande de prise en charge, autre parcours publié : leur numéro n'est pas une facture
  assert.equal(factureAEnregistrerEnFin(vente({ type: "envoyer_pec", titre: "Demande de prise en charge", donnees: {}, resultat: { succes: true, numero: "5501", numero_pec: "5501" } })), false);
  assert.equal(factureAEnregistrerEnFin(vente({ titre: "Suivi des paiements", donnees: { savoir_faire_id: PARCOURS.suivi_paiements }, resultat: { succes: true, numero: "5501", resume: "Facture n°5501 relancée." } })), false);
});

test("décision : ni la référence Miya, ni un envoi « préparé » (rien n'est parti) ne font une facture", () => {
  assert.equal(factureAEnregistrerEnFin(facturerLogiciel({ resultat: { succes: true, numero_facture: "F-2026-0007" } })), false);
  assert.equal(factureAEnregistrerEnFin(vente({ resultat: { succes: true, numero: null, numero_facture: "5501", etat_envoi: "prepare", resume: "Préparé sans envoyer : rien n'est parti." } })), false);
});

test("décision : aucune nouvelle règle, elle suit exactement retrouverFacturesLogiciel (facturesRetrouvees)", () => {
  const cas: MissionFinie[] = [
    vente(), facturerLogiciel(), facturerLogiciel({ resultat: { succes: true, numero_facture: "F-2026-0007" } }),
    ...STATUTS_FACTURE_RETROUVEE.map((statut) => vente({ statut, resultat: { succes: false, numero: "5501", resume: "Facture n°5501 émise." } })),
    vente({ statut: "annulee" }), vente({ statut: "en_cours" }), vente({ resultat: { succes: true, resume: "Rien à facturer." } }),
    vente({ type: "envoyer_pec", titre: "Demande de prise en charge", donnees: {}, resultat: { succes: true, numero: "5501" } }),
    vente({ resultat: { succes: true, numero_facture: "5501", etat_envoi: "prepare" } }),
  ];
  for (const m of cas) {
    const lue = { ...m, id: "m1", created_at: "2026-12-22T09:00:00Z", updated_at: "2026-12-22T09:30:00Z" } as MissionLueFacture;
    assert.equal(factureAEnregistrerEnFin(m), facturesRetrouvees([lue], [], [], "2026-12-23").length > 0, `${m.type} ${m.statut} ${JSON.stringify(m.resultat)}`);
  }
});

// ---------------------------------------------------------------- Le passage en fin de mission (faux client)

type Appel = { table: string; op: "select" | "insert" | "update"; filtres: [string, string, unknown][]; valeur?: unknown; colonnes?: string };
type Reponse = { data?: unknown; error?: unknown };

function fauxClient(repondre: (a: Appel) => Reponse | Promise<Reponse>) {
  const appels: Appel[] = [];
  const from = (table: string) => {
    const a: Appel = { table, op: "select", filtres: [] };
    const fin = async () => { appels.push(a); const r = await repondre(a); return { data: r.data ?? null, error: r.error ?? null }; };
    const filtre = (op: string) => (k: string, v: unknown, w?: unknown) => { a.filtres.push([k, op, w === undefined ? v : [v, w]]); return q; };
    const q: Record<string, unknown> = {
      select: (c?: string) => { if (a.op === "select") a.colonnes = c; return q; },
      insert: (v: unknown) => { a.op = "insert"; a.valeur = v; return q; },
      update: (v: unknown) => { a.op = "update"; a.valeur = v; return q; },
      eq: filtre("eq"), neq: filtre("neq"), not: filtre("not"), in: filtre("in"), is: filtre("is"),
      or: (v: string) => { a.filtres.push(["or", "or", v]); return q; },
      order: () => q, limit: () => q,
      single: fin, maybeSingle: fin,
      then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => fin().then(ok, ko),
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, appels };
}
const filtre = (a: Appel, k: string) => a.filtres.find(([c]) => c === k)?.[2];

/** La mission telle que la base la rend à retrouverFacturesLogiciel (lectures à plat de `donnees`). */
const ligneMission = (m: MissionFinie) => {
  const d = (m.donnees ?? {}) as Record<string, unknown>;
  const v = (d.vente ?? {}) as Record<string, unknown>;
  return {
    id: "m1", owner_id: m.owner_id, dossier_id: m.dossier_id, statut: m.statut, type: m.type, titre: m.titre, resultat: m.resultat,
    created_at: "2026-12-22T09:00:00Z", updated_at: "2026-12-22T09:30:00Z", numero: d.numero ?? null,
    savoir_faire_id: d.savoir_faire_id ?? null, vente_choix: v.choix ?? null, vente_point: null, facturation_portail: d.facturation_portail ?? null,
  };
};

/** Base d'un magasin : la mission qui vient de finir, aucune facture dans le dossier. */
function base(m: MissionFinie, o: { brouillons?: unknown[] } = {}) {
  return fauxClient((a) => {
    if (a.table === "missions") return { data: [ligneMission(m)] };
    // Les factures du dossier (lecture des brouillons, puis de toutes) : seulement le brouillon s'il y en a un
    if (a.table === "factures" && a.op === "select") return { data: o.brouillons ?? [] };
    if (a.table === "factures" && a.op === "insert") return { data: { id: "f1" } };
    if (a.table === "factures" && a.op === "update") return { data: [{ id: "f7" }] };
    if (a.table === "dossiers" && a.op === "select") return { data: { id: "d1", titre: "CLIENT Exemple — progressifs", etape: "a_facturer" } };
    return { data: [] };
  });
}

/**
 * Chaque requête reste dans le magasin et le dossier de la mission (`facturesDuDossier` : factures lues dans ce dossier,
 * mises à jour ensuite par leur identifiant).
 */
function toutDansLeDossier(appels: Appel[], facturesDuDossier: string[] = []) {
  assert.ok(appels.length > 0);
  for (const a of appels) {
    if (a.op === "insert") {
      assert.equal((a.valeur as { owner_id?: string }).owner_id, "o1", `${a.table} insert`);
      assert.equal((a.valeur as { dossier_id?: string }).dossier_id, "d1", `${a.table} insert`);
      continue;
    }
    assert.equal(filtre(a, "owner_id"), "o1", `${a.table} ${a.op}`);
    if (a.table === "factures" && a.op === "update" && facturesDuDossier.includes(String(filtre(a, "id")))) continue;
    // Le dossier de la mission, nommé (« eq ») ou seul dans la liste (« in »)
    const dossier = a.filtres.filter(([k, op]) => (k === "dossier_id" || (a.table === "dossiers" && k === "id")) && (op === "eq" || op === "in"));
    assert.ok(dossier.length, `${a.table} ${a.op} sans dossier : ${JSON.stringify(a.filtres)}`);
    for (const [, , v] of dossier) assert.ok(v === "d1" || (Array.isArray(v) && v.length > 0 && v.every((x) => x === "d1")), `${a.table} ${a.op} : ${JSON.stringify(v)}`);
  }
}

test("fin de mission : plateforme où l'opticien facture lui-même → facture enregistrée, dossier aussitôt « À facturer sur les plateformes »", async () => {
  const m = vente({ donnees: { savoir_faire_id: PARCOURS.facturer, vente: { choix: "facturer" }, facturation_portail: PORTAIL } });
  const { db, appels } = base(m);
  assert.equal(await enregistrerFactureEnFin(db, m), 1);
  const ligne = appels.find((a) => a.table === "factures" && a.op === "insert")!.valeur as { statut: string; numero: string; details: Record<string, unknown> };
  assert.equal(ligne.numero, "5501");
  assert.equal(ligne.statut, "emise");
  assert.equal(ligne.details.transmission, "portail_opticien");
  assert.equal(ligne.details.envoi_mutuelle, "a_faire");
  // Les champs à saisir sur la plateforme, relevés dans le compte rendu
  assert.deepEqual(ligne.details.portail, { plateforme: "Plateforme Exemple", accord: "AC-2026-0001", date_delivrance: "2026-12-22", montant: null });
  // Ce que lisent la pastille du menu (compterAFacturer), la liste et la liste « Dossiers »
  assert.equal(plateformeAFacturer(ligne), "Plateforme Exemple");
  assert.equal(libelleEtapeDossier("facture", {}, [ligne]), "Facturé sur le logiciel · à facturer sur Plateforme Exemple");
  // Le dossier passe « Facturé », et la conversation le dit
  const etape = appels.find((a) => a.table === "dossiers" && a.op === "update")!;
  assert.deepEqual(etape.valeur, { etape: "facture" });
  const note = appels.find((a) => a.table === "observations")!.valeur as { texte: string };
  assert.match(note.texte, /Facture n°5501 .*enregistrée dans Miya\. .*À facturer par vous sur Plateforme Exemple\./);
  toutDansLeDossier(appels);
});

test("fin de mission : autre plateforme → facture enregistrée comme aujourd'hui, « pas encore envoyée »", async () => {
  const m = vente();
  const { db, appels } = base(m);
  assert.equal(await enregistrerFactureEnFin(db, m), 1);
  const ligne = appels.find((a) => a.table === "factures" && a.op === "insert")!.valeur as { statut: string; details: Record<string, unknown> };
  assert.equal(ligne.details.envoi_mutuelle, "a_faire");
  assert.equal("transmission" in ligne.details, false);
  assert.equal(plateformeAFacturer(ligne), null);
  assert.equal(libelleEtapeDossier("facture", {}, [ligne]), "Facturé · pas encore envoyé");
  toutDansLeDossier(appels);
});

test("fin de mission : facture préparée par Miya → émise avec le n° du logiciel, sa règle du portail gardée", async () => {
  const m = facturerLogiciel();
  const brouillon = { id: "f7", owner_id: "o1", numero: "F-2026-0007", dossier_id: "d1", statut: "brouillon", date_emission: "2026-12-20", echeance: null,
    details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Plateforme Exemple", accord: "", date_delivrance: "", montant: null } } };
  const { db, appels } = base(m, { brouillons: [brouillon] });
  assert.equal(await enregistrerFactureEnFin(db, m), 1);
  const maj = appels.find((a) => a.table === "factures" && a.op === "update")!;
  assert.equal(filtre(maj, "statut"), "brouillon");
  const v = maj.valeur as { statut: string; details: Record<string, unknown> };
  assert.equal(v.statut, "emise");
  assert.equal(v.details.numero_logiciel, "5501");
  assert.equal(plateformeAFacturer(v), "Plateforme Exemple");
  // Aucune seconde facture : le brouillon a son propre chemin
  assert.equal(appels.some((a) => a.table === "factures" && a.op === "insert"), false);
  toutDansLeDossier(appels, ["f7"]);
});

test("fin de mission : rien à enregistrer → aucune lecture", async () => {
  for (const m of [vente({ statut: "annulee" }), vente({ dossier_id: null }), vente({ resultat: { succes: true, resume: "Rien à facturer." } }),
    vente({ type: "envoyer_pec", titre: "Demande de prise en charge", donnees: {}, resultat: { succes: true, numero: "5501" } })]) {
    const { db, appels } = base(m);
    assert.equal(await enregistrerFactureEnFin(db, m), 0);
    assert.equal(appels.length, 0);
  }
});

test("fin de mission : une erreur de la base ne remonte jamais, et le passage n'attend pas plus que le délai", async () => {
  const m = vente();
  // Client qui lève une erreur à la première requête
  const casse = { from: () => { throw new Error("base indisponible"); } } as unknown as SupabaseClient;
  assert.equal(await enregistrerFactureEnFin(casse, m), null);
  // Requêtes refusées : rien n'est enregistré, aucune erreur
  const refus = fauxClient(() => ({ error: { message: "refusé" } }));
  assert.equal(await enregistrerFactureEnFin(refus.db, m), 0);
  // Base qui ne répond plus : le robot passe à la suite au bout du délai. La fausse requête garde la boucle active,
  // comme une vraie requête en attente dans le robot (le cas « rien d'autre en attente » est contrôlé à part, plus bas,
  // dans un processus séparé : ici, un minuteur fautif ferait annuler les contrôles du robot qui suivent)
  let garde: ReturnType<typeof setInterval> | undefined;
  const muet = fauxClient(() => new Promise<Reponse>(() => { garde ??= setInterval(() => {}, 1_000); }));
  try {
    const debut = Date.now();
    assert.equal(await enregistrerFactureEnFin(muet.db, m, 50), null);
    assert.ok(Date.now() - debut < 2_000);
  } finally {
    clearInterval(garde);
  }
  // Délai par défaut : court (quelques secondes), jamais une attente longue
  assert.ok(DELAI_FACTURE_FIN_MS > 0 && DELAI_FACTURE_FIN_MS <= 15_000);
});

test("fin de mission : le délai garde Node en vie jusqu'à sa fin, et ne retient jamais le robot une fois la réponse reçue", () => {
  // Processus Node séparé où rien d'autre n'est en attente : avec un minuteur détaché de la boucle (`unref`), Node
  // s'arrêtait avant la fin du délai sans rendre de résultat (code 13). Puis base qui refuse aussitôt avec un délai de
  // 60 s : le minuteur est effacé, Node s'arrête tout de suite au lieu d'attendre la fin du délai.
  const racine = process.cwd();
  const adresse = pathToFileURL(path.join(racine, "lib/facture-fin-mission.ts")).href;
  const code = `
    import { enregistrerFactureEnFin } from ${JSON.stringify(adresse)};
    const m = ${JSON.stringify(vente())};
    // Fausse base : chaque appel rend la même chaîne de requête, dont la réponse est donnée par « reponse »
    const base = (reponse) => {
      const q = new Proxy({}, { get: (_, k) => (k === "then" ? (ok, ko) => reponse().then(ok, ko) : () => q) });
      return { from: () => q };
    };
    let t = Date.now();
    const muet = await enregistrerFactureEnFin(base(() => new Promise(() => {})), m, 50);
    const dureeMuet = Date.now() - t;
    t = Date.now();
    const refus = await enregistrerFactureEnFin(base(() => Promise.resolve({ data: null, error: { message: "refusé" } })), m, 60000);
    const dureeRefus = Date.now() - t;
    process.stdout.write(JSON.stringify({ muet, dureeMuet, refus, dureeRefus }));
  `;
  const r = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { cwd: racine, encoding: "utf8", timeout: 30_000 });
  assert.equal(r.signal, null, "le processus a été arrêté de force : le minuteur de 60 s le retenait");
  assert.equal(r.status, 0, `sortie ${r.status} sans résultat : ${r.stderr}`);
  const sortie = JSON.parse(r.stdout) as { muet: unknown; dureeMuet: number; refus: unknown; dureeRefus: number };
  assert.equal(sortie.muet, null);
  assert.ok(sortie.dureeMuet >= 40 && sortie.dureeMuet < 2_000, String(sortie.dureeMuet));
  assert.equal(sortie.refus, 0);
  assert.ok(sortie.dureeRefus < 2_000, String(sortie.dureeRefus));
});

// ---------------------------------------------------------------- L'appel en fin de mission (worker/robot.ts)

const RACINE = process.cwd();
const robot = readFileSync(path.join(RACINE, "worker/robot.ts"), "utf8");

test("robot : la facture est enregistrée à la fin de la mission, après le compte rendu écrit, pour ce dossier et ce magasin", () => {
  assert.match(robot, /import \{ enregistrerFactureEnFin \} from "\.\.\/lib\/facture-fin-mission";/);
  const debut = robot.indexOf("async function executerMission(");
  const fin = robot.indexOf("\nasync function ", debut + 10);
  const mission = robot.slice(debut, fin);
  // Le compte rendu écrit dans la mission est celui relu pour la facture
  const ecrit = mission.indexOf("resultat: resultatFin, journal, capture,");
  const applique = mission.indexOf("else await appliquerResultat(m, statut, finRetenue");
  const appel = mission.indexOf("await enregistrerFactureEnFin(db, {");
  const sortie = mission.indexOf("} finally {", appel);
  assert.ok(ecrit > 0 && applique > ecrit && appel > applique && sortie > appel, "ordre : compte rendu écrit, conséquences, facture, sortie");
  const bloc = mission.slice(appel, sortie);
  assert.match(bloc, /owner_id: m\.owner_id, dossier_id: m\.dossier_id/);
  assert.match(bloc, /statut, resultat: resultatFin/);
  assert.match(bloc, /numero: typeof donnees\.numero === "string" \? donnees\.numero : null/);
  // Un seul appel, et la fonction du site n'est jamais appelée sans magasin ni dossier par le robot
  assert.equal(robot.split("enregistrerFactureEnFin(").length - 1, 1);
  assert.equal(/confirmerFacturesEmises|retrouverFacturesLogiciel/.test(robot), false);
});

test("robot : le paquet du robot ne tire ni module « server-only » ni Next par ce passage", () => {
  // Graphe des imports relatifs depuis lib/facture-fin-mission.ts : chaque module externe atteint
  const vus = new Set<string>();
  const externes = new Set<string>();
  const resoudre = (de: string, spec: string) => {
    const base = path.resolve(path.dirname(de), spec);
    return [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].find((f) => existsSync(f));
  };
  const parcourir = (fichier: string) => {
    if (vus.has(fichier)) return;
    vus.add(fichier);
    const code = readFileSync(fichier, "utf8");
    // Imports de types compris (prudence : ils seraient effacés du paquet, mais rien n'est oublié)
    for (const [, spec] of code.matchAll(/(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?(?:[^"';]*?\s+from\s+)?["']([^"']+)["']/g)) {
      if (spec.startsWith(".")) {
        const cible = resoudre(fichier, spec);
        assert.ok(cible, `${spec} introuvable depuis ${fichier}`);
        parcourir(cible);
      } else externes.add(spec);
    }
  };
  parcourir(path.join(RACINE, "lib/facture-fin-mission.ts"));
  assert.ok(vus.has(path.join(RACINE, "lib/facture-emission.ts")));
  for (const x of externes) {
    assert.notEqual(x, "server-only");
    assert.equal(/^(next|react)(\/|$)|^@\//.test(x), false, x);
  }
});
