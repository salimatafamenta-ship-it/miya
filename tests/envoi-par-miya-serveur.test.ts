// Le suivi des factures que Miya doit envoyer elle-même (lib/envoi-par-miya-serveur.ts) : état lu par magasin, tâches
// sans doublon (accès à ajouter, dépôt à vérifier), « Pas déposée », « Relancer l'envoi » sans double mission, relance
// automatique une seule fois après une panne passagère. Base en mémoire (tests/faux-db-classement.ts), noms et numéros
// inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { FausseBase } from "./faux-db-classement";
import { PARCOURS } from "../lib/departs";

// Module réservé au serveur : le marqueur « server-only » est remplacé par sa version vide (comme tests/sites-dossier.test.ts)
const M = Module as unknown as { _resolveFilename: (demande: string, ...reste: unknown[]) => string };
const resoudre = M._resolveFilename;
M._resolveFilename = function (this: unknown, demande: string, ...reste: unknown[]) {
  return resoudre.call(this, demande === "server-only" ? path.join(process.cwd(), "node_modules/server-only/empty.js") : demande, ...reste);
};

const OPTICIEN = "L'opticien facture lui-même sur le portail";
const CATALOGUE = {
  plateformes_tp: [{ id: "pa", nom: "Plateforme Alpha", owner_id: null }, { id: "pc", nom: "Plateforme Gamma", owner_id: null }],
  mutuelles: [{ id: "ma", nom: "Mutuelle Une", owner_id: null, url: null, domaines: null }],
  cartes_catalogue: [
    { id: "c1", plateforme_id: "pa", mutuelle_id: null, reponses: { facturation_portail: OPTICIEN } },
    { id: "c2", plateforme_id: "pc", mutuelle_id: null, reponses: { reglement: "En déposant la facture sur le portail" } },
  ],
  mutuelle_plateformes: [],
};
const facture = (p: Record<string, unknown> = {}, details: Record<string, unknown> = {}) => ({
  id: "f1", owner_id: "o1", dossier_id: "d1", numero: "F-900", statut: "emise", date_emission: "2026-12-20", echeance: null,
  part_mutuelle: 120, created_at: "2026-12-20T10:00:00Z",
  details: { source: "logiciel", envoi_mutuelle: "a_faire", mission_id: "m1", ...details }, ...p,
});
const mission = (p: Record<string, unknown> = {}) => ({
  id: "m1", owner_id: "o1", dossier_id: "d1", statut: "echec", type: "executer_savoir_faire", titre: "Facturation",
  instructions: "Procédure de facturation", journal: [{ t: "x", texte: "début" }], tentatives: 2,
  donnees: { savoir_faire_id: PARCOURS.facturer }, resultat: { erreur: "page.goto: Timeout 30000ms exceeded" },
  created_at: "2026-12-20T08:00:00Z", updated_at: "2026-12-20T09:00:00Z", ...p,
});
function base(o: { plateforme?: string; missions?: Record<string, unknown>[]; factures?: Record<string, unknown>[]; acces?: Record<string, unknown>[] } = {}) {
  return new FausseBase({
    ...CATALOGUE,
    dossiers: [{ id: "d1", owner_id: "o1", champs: { mutuelle: "Mutuelle Une" } }, { id: "d2", owner_id: "o2", champs: { mutuelle: "Mutuelle Une" } }],
    prises_en_charge: [{ owner_id: "o1", dossier_id: "d1", organisme: "Mutuelle Une", plateforme: o.plateforme ?? "Plateforme Gamma", numero_pec: "AC-0001", statut: "accordee", created_at: "2026-12-10" }],
    missions: o.missions ?? [mission()],
    factures: o.factures ?? [facture()],
    magasins: [{ owner_id: "o1", autonomie: "autonome", parametres: {} }, { owner_id: "o2", autonomie: "autonome", parametres: {} }],
    acces: o.acces ?? [{ id: "a1", owner_id: "o1", nom: "Plateforme Gamma", type: "plateforme", url: "https://gamma.example" }],
    observations: [], taches: [], commandes_mission: [], documents: [],
  });
}
const serveur = () => import("../lib/envoi-par-miya-serveur");
const taches = (db: FausseBase) => db.lignes("taches").filter((t) => t.statut === "a_faire").map((t) => t.titre);

test("état lu : « À envoyer par Miya sur Plateforme Gamma », seulement les factures du magasin", async () => {
  const { lireEtatsEnvoi } = await serveur();
  const db = base({ factures: [facture(), facture({ id: "f2", owner_id: "o2", dossier_id: "d2" })] });
  const factures = db.lignes("factures") as never[];
  const etats = await lireEtatsEnvoi(db.client, "o1", factures);
  assert.equal(etats.get("f1")?.libelle, "À envoyer par Miya sur Plateforme Gamma");
  assert.equal(etats.get("f1")?.cas, "a_envoyer");
  assert.equal(etats.has("f2"), false);
  // Lecture des missions impossible : rien n'est affirmé
  db.enPanne.add("missions");
  assert.equal((await lireEtatsEnvoi(db.client, "o1", factures)).has("f1"), false);
});

test("portail où l'opticien facture lui-même : pas d'état, pas de tâche, pas de relance", async () => {
  const { suivreEnvoisMiya } = await serveur();
  const db = base({ plateforme: "Plateforme Alpha", acces: [] });
  const r = await suivreEnvoisMiya(db.client, "o1", { relancer: true });
  assert.equal(r.etats.get("f1"), null);
  assert.equal(r.relancees.length, 0);
  assert.deepEqual(taches(db), []);
  assert.equal(db.lignes("missions")[0].statut, "echec");
});

test("accès manquant : une seule tâche avec le lien vers « Sites & accès », fermée quand l'accès existe", async () => {
  const { suivreEnvoisMiya } = await serveur();
  const db = base({ acces: [] });
  const r = await suivreEnvoisMiya(db.client, "o1", { relancer: true });
  assert.equal(r.etats.get("f1")?.libelle, "À envoyer par Miya sur Plateforme Gamma : accès à ajouter");
  assert.equal(r.relancees.length, 0);
  await suivreEnvoisMiya(db.client, "o1", { relancer: true });
  // La fiche du dossier ouverte ne la double pas
  await suivreEnvoisMiya(db.client, "o1", { dossierId: "d1" });
  assert.deepEqual(taches(db), ["Ajouter l'accès Plateforme Gamma dans Sites & accès"]);
  // Une tâche du magasin (l'accès manque pour tous les dossiers), qui dit quelles factures attendent
  const t = db.lignes("taches")[0] as { lien: Record<string, unknown>; facture_id?: string | null; dossier_id?: string | null; detail: string };
  assert.equal(t.lien.page, "/espace/acces");
  assert.equal(t.lien.envoi_miya, "acces");
  assert.deepEqual(t.lien.factures, ["f1"]);
  assert.equal(t.dossier_id ?? null, null);
  assert.match(t.detail, /F-900/);
  assert.equal(db.lignes("missions")[0].statut, "echec");
  // L'accès ajouté : la tâche se ferme, l'état redevient normal et la relance automatique part (une fois)
  db.lignes("acces").push({ id: "a1", owner_id: "o1", nom: "Plateforme Gamma", type: "plateforme", url: null });
  const apres = await suivreEnvoisMiya(db.client, "o1", { relancer: true });
  assert.deepEqual(taches(db), []);
  assert.equal(apres.relancees.length, 1);
});

test("relance automatique : une seule fois, consigne de ne pas refaire la facture, une note", async () => {
  const { suivreEnvoisMiya, passageEnvoisMiya } = await serveur();
  const db = base();
  assert.equal(await passageEnvoisMiya(db.client), 1);
  const m = db.lignes("missions")[0] as { statut: string; instructions: string; donnees: Record<string, unknown>; tentatives: number };
  assert.equal(m.statut, "en_attente");
  // Une seule exécution : le robot la passe à 2 en la prenant et ne la remet pas dans la file après une erreur
  assert.equal(m.tentatives, 1);
  assert.match(m.instructions, /^REPRISE D'UNE MISSION DÉJÀ COMMENCÉE/);
  assert.match(m.instructions, /La facture n° F-900 existe déjà : il reste à la déposer sur Plateforme Gamma/);
  assert.match(m.instructions, /ne refais jamais de facture/);
  assert.equal((m.donnees.relance_envoi as Record<string, unknown>).auto, true);
  assert.equal(m.donnees.savoir_faire_id, PARCOURS.facturer);
  const f = db.lignes("factures")[0] as { details: Record<string, unknown> };
  assert.equal((f.details.envoi_miya as Record<string, Record<string, unknown>>).relance_auto.mission, "m1");
  assert.equal(f.details.envoi_mutuelle, "a_faire");
  assert.deepEqual(db.lignes("observations").map((x) => x.texte), ["Miya relance l'envoi de la facture n° F-900 sur Plateforme Gamma (panne passagère)."]);
  // Mission en route : « Miya s'en occupe », rien d'autre
  assert.equal((await suivreEnvoisMiya(db.client, "o1")).etats.get("f1")?.cas, "en_route");
  // Elle échoue de nouveau pour une panne : pas de deuxième relance d'office
  Object.assign(m, { statut: "echec", resultat: { erreur: "net::ERR_CONNECTION_RESET" } });
  assert.equal(await passageEnvoisMiya(db.client), 0);
  assert.equal(m.statut, "echec");
  assert.equal(db.lignes("observations").length, 1);
  assert.equal(db.lignes("factures").length, 1);
});

test("pas de relance automatique : arrêtée par l'opticien, CAPTCHA, attend l'opticien, préparée sans envoyer", async () => {
  const { passageEnvoisMiya } = await serveur();
  for (const m of [
    mission({ statut: "annulee" }),
    mission({ resultat: { erreur: "Le site demande un CAPTCHA" } }),
    mission({ statut: "besoin_humain", resultat: { erreur: "Timeout" } }),
    mission({ statut: "en_pause" }),
    mission({ statut: "terminee", donnees: { savoir_faire_id: PARCOURS.facturer, sans_envoi: true }, resultat: { etat_envoi: "prepare" } }),
    mission({ resultat: { erreur: "Timeout" }, donnees: { savoir_faire_id: PARCOURS.facturer, reprise: { attente_verification: true } } }),
  ]) {
    const db = base({ missions: [m] });
    assert.equal(await passageEnvoisMiya(db.client), 0, String(m.statut));
    assert.equal(db.lignes("missions")[0].statut, m.statut);
    assert.equal(db.lignes("observations").length, 0);
  }
});

test("Miya dit l'avoir déposée : une tâche de vérification, « Pas déposée » la rend à Miya sans redépôt", async () => {
  const { suivreEnvoisMiya, noterPasDeposee } = await serveur();
  const db = base({ missions: [mission({ statut: "terminee", resultat: { etat_envoi: "envoye" } })] });
  const r = await suivreEnvoisMiya(db.client, "o1", { relancer: true });
  assert.equal(r.etats.get("f1")?.libelle, "Miya dit l'avoir déposée sur Plateforme Gamma : à vérifier");
  await suivreEnvoisMiya(db.client, "o1", { relancer: true });
  assert.deepEqual(taches(db), ["Vérifier sur Plateforme Gamma que la facture n° F-900 est bien déposée"]);
  assert.equal(db.lignes("missions")[0].statut, "terminee");
  const pas = await noterPasDeposee(db.client, "o1", "f1");
  assert.equal(pas.ok, true);
  const f = db.lignes("factures")[0] as { details: Record<string, unknown> };
  assert.deepEqual((f.details.envoi_miya as Record<string, Record<string, unknown>>).verification.resultat, "pas_deposee");
  assert.ok((f.details.envoi_miya as Record<string, Record<string, unknown>>).pas_deposee.m1);
  assert.equal(f.details.envoi_mutuelle, "a_faire");
  assert.deepEqual(taches(db), []);
  // Rien n'est relancé d'office : la facture est « À envoyer par Miya », avec « Relancer l'envoi »
  const apres = await suivreEnvoisMiya(db.client, "o1", { relancer: true });
  assert.equal(apres.etats.get("f1")?.cas, "a_envoyer");
  assert.equal(apres.relancees.length, 0);
  assert.equal(db.lignes("missions").length, 1);
  // Une seconde fois : plus rien à vérifier
  assert.equal((await noterPasDeposee(db.client, "o1", "f1")).ok, false);
});

test("facture déposée depuis : la tâche de vérification se ferme", async () => {
  const { suivreEnvoisMiya } = await serveur();
  const db = base({ missions: [mission({ statut: "terminee", resultat: { etat_envoi: "envoi_a_verifier" } })] });
  await suivreEnvoisMiya(db.client, "o1");
  assert.equal(taches(db).length, 1);
  (db.lignes("factures")[0].details as Record<string, unknown>).envoi_mutuelle = "envoyee";
  await suivreEnvoisMiya(db.client, "o1");
  assert.deepEqual(taches(db), []);
});

test("« Relancer l'envoi » : la mission arrêtée repart une fois ; en route, « Miya s'en occupe » sans rien lancer", async () => {
  const { relancerEnvoiFacture } = await serveur();
  const db = base({ missions: [mission({ statut: "annulee", resultat: { raison: "Arrêtée par l'opticien" } })] });
  const r = await relancerEnvoiFacture(db.client, "o1", "f1");
  assert.equal(r.ok, true);
  assert.equal(r.missionId, "m1");
  const m = db.lignes("missions")[0] as { statut: string; instructions: string; donnees: Record<string, unknown> };
  assert.equal(m.statut, "en_attente");
  assert.match(m.instructions, /il reste à la déposer sur Plateforme Gamma/);
  assert.equal((m.donnees.relance_envoi as Record<string, unknown>).par, "opticien");
  assert.equal((m.donnees.relance_envoi as Record<string, unknown>).auto, undefined);
  // Deuxième clic : la mission est en route, rien de plus
  const avant = db.ecritures.length;
  const deux = await relancerEnvoiFacture(db.client, "o1", "f1");
  assert.equal(deux.ok, true);
  assert.match(deux.message, /Miya s'en occupe/);
  assert.equal(db.ecritures.length, avant);
  assert.equal(db.lignes("missions").length, 1);
  assert.equal(db.lignes("factures").length, 1);
  // Un autre magasin ne relance rien
  assert.equal((await relancerEnvoiFacture(db.client, "o2", "f1")).ok, false);
});

test("« Relancer l'envoi » refusé : à vérifier, accès manquant, mission qui attend l'opticien", async () => {
  const { relancerEnvoiFacture } = await serveur();
  const cas: [Parameters<typeof base>[0], RegExp][] = [
    [{ missions: [mission({ statut: "terminee", resultat: { etat_envoi: "envoye" } })] }, /vérifiez d'abord/],
    [{ acces: [] }, /Ajoutez d'abord l'accès Plateforme Gamma/],
    [{ missions: [mission({ statut: "besoin_humain" })] }, /Miya attend votre réponse/],
  ];
  for (const [o, message] of cas) {
    const db = base(o);
    const avant = db.lignes("missions").map((m) => m.statut);
    const r = await relancerEnvoiFacture(db.client, "o1", "f1");
    assert.equal(r.ok, false);
    assert.match(r.message, message);
    assert.deepEqual(db.lignes("missions").map((m) => m.statut), avant);
  }
});

test("« Relancer l'envoi » sans mission arrêtée : une nouvelle mission de facturation, pour l'envoi seulement", async () => {
  const { relancerEnvoiFacture } = await serveur();
  const db = base({
    missions: [mission({ statut: "terminee", resultat: { resume: "Facture faite dans le logiciel" } })],
    acces: [
      { id: "a1", owner_id: "o1", nom: "Plateforme Gamma", type: "plateforme", url: null },
      { id: "a2", owner_id: "o1", nom: "Logiciel Optique", type: "logiciel", url: null },
    ],
  });
  db.lignes("savoir_faire").push({ id: PARCOURS.facturer, titre: "Facturation", procedure: "Faire la facture puis l'envoyer", site: null, acces_id: null, publie: true, statut: "valide", declencheur: "parcours" });
  const r = await relancerEnvoiFacture(db.client, "o1", "f1");
  assert.equal(r.ok, true, r.message);
  const nouvelle = db.lignes("missions").find((m) => m.id !== "m1") as { statut: string; instructions: string; donnees: Record<string, unknown> } | undefined;
  assert.ok(nouvelle);
  assert.match(nouvelle.instructions, /La facture n° F-900 de ce dossier est déjà faite dans le logiciel du magasin : ne refais jamais de facture/);
  assert.match(nouvelle.instructions, /il reste à la déposer sur Plateforme Gamma/);
  assert.equal((nouvelle.donnees.relance_envoi as Record<string, unknown>).par, "opticien");
  assert.equal(db.lignes("factures").length, 1);
  // Deuxième clic : la nouvelle mission est en route, aucune autre n'est créée
  const deux = await relancerEnvoiFacture(db.client, "o1", "f1");
  assert.match(deux.message, /Miya s'en occupe/);
  assert.equal(db.lignes("missions").length, 2);
});

test("facture remise à Miya par le classement : « À envoyer par Miya », relancée une fois si sa mission a eu une panne", async () => {
  const { passageClassement } = await import("../lib/classement-portail-passage");
  const { suivreEnvoisMiya } = await serveur();
  const classee = facture({}, { transmission: "portail_opticien", portail: { plateforme: "Plateforme Gamma" }, classement: { raison: "opticien", par: "miya", note: true } });
  const db = base({ factures: [classee] });
  assert.equal((await suivreEnvoisMiya(db.client, "o1")).etats.get("f1"), null);
  const r = await passageClassement(db.client, "o1");
  assert.deepEqual(r.remises.map((x) => x.id), ["f1"]);
  const apres = await suivreEnvoisMiya(db.client, "o1", { relancer: true });
  assert.equal(apres.relancees.length, 1);
  assert.equal(apres.etats.get("f1")?.libelle, "À envoyer par Miya sur Plateforme Gamma");
  assert.equal(db.lignes("missions")[0].statut, "en_attente");
  // Pas de suivi du paiement avant le dépôt : aucune échéance posée
  assert.equal(db.lignes("factures")[0].echeance, null);
});

const AVEC_PARCOURS = (db: FausseBase) => db.lignes("savoir_faire").push({ id: PARCOURS.facturer, titre: "Facturation", procedure: "Faire la facture puis l'envoyer", site: null, acces_id: null, publie: true, statut: "valide", declencheur: "parcours" });
const ACCES_ET_LOGICIEL = [
  { id: "a1", owner_id: "o1", nom: "Plateforme Gamma", type: "plateforme", url: null },
  { id: "a2", owner_id: "o1", nom: "Logiciel Optique", type: "logiciel", url: null },
];

test("« Pas déposée » puis « Relancer l'envoi » : la même mission qui dit de nouveau avoir déposé est de nouveau à vérifier", async () => {
  const { suivreEnvoisMiya, noterPasDeposee, relancerEnvoiFacture } = await serveur();
  const db = base({ missions: [mission({ statut: "echec", resultat: { etat_envoi: "envoi_a_verifier", erreur: "Délai dépassé sur la page de confirmation" } })] });
  assert.equal((await suivreEnvoisMiya(db.client, "o1", { relancer: true })).etats.get("f1")?.cas, "a_verifier");
  assert.equal((await noterPasDeposee(db.client, "o1", "f1", new Date("2026-12-21T10:00:00Z"))).ok, true);
  // Rien d'office, même si le compte rendu ressemble à une panne
  const pas = await suivreEnvoisMiya(db.client, "o1", { relancer: true, quand: new Date("2026-12-21T11:00:00Z") });
  assert.equal(pas.etats.get("f1")?.cas, "a_envoyer");
  assert.equal(pas.relancees.length, 0);
  // L'opticienne relance : la même mission repart, puis dit de nouveau avoir déposé (terminée sans preuve)
  assert.equal((await relancerEnvoiFacture(db.client, "o1", "f1", new Date("2026-12-21T12:00:00Z"))).ok, true);
  const m = db.lignes("missions")[0] as Record<string, unknown>;
  assert.equal(m.statut, "en_attente");
  Object.assign(m, { statut: "terminee", resultat: { etat_envoi: "envoye" }, updated_at: "2026-12-21T12:30:00Z" });
  const apres = await suivreEnvoisMiya(db.client, "o1", { relancer: true, quand: new Date("2026-12-21T13:00:00Z") });
  assert.equal(apres.etats.get("f1")?.cas, "a_verifier");
  assert.equal(apres.etats.get("f1")?.bouton, null);
  assert.deepEqual(taches(db), ["Vérifier sur Plateforme Gamma que la facture n° F-900 est bien déposée"]);
  assert.equal((await relancerEnvoiFacture(db.client, "o1", "f1")).ok, false);
  // En échec avec « envoi à vérifier » : à vérifier aussi, jamais relancée d'office
  Object.assign(m, { statut: "echec", resultat: { etat_envoi: "envoi_a_verifier", erreur: "Délai dépassé sur la page de confirmation" }, updated_at: "2026-12-21T14:00:00Z" });
  const echec = await suivreEnvoisMiya(db.client, "o1", { relancer: true, quand: new Date("2026-12-21T15:00:00Z") });
  assert.equal(echec.etats.get("f1")?.cas, "a_verifier");
  assert.equal(echec.relancees.length, 0);
  assert.equal(db.lignes("missions").length, 1);
});

test("la mission de la facture dit avoir déposé, une facturation relancée depuis échoue : à vérifier, rien n'est relancé", async () => {
  const { suivreEnvoisMiya } = await serveur();
  const db = base({ missions: [
    mission({ statut: "terminee", resultat: { etat_envoi: "envoye" } }),
    mission({ id: "m2", statut: "echec", resultat: { erreur: "Timeout" }, created_at: "2026-12-21T08:00:00Z", updated_at: "2026-12-21T09:00:00Z" }),
  ] });
  await suivreEnvoisMiya(db.client, "o1", { relancer: true });
  const r = await suivreEnvoisMiya(db.client, "o1", { relancer: true });
  assert.equal(r.etats.get("f1")?.cas, "a_verifier");
  assert.equal(r.relancees.length, 0);
  assert.equal(db.lignes("missions")[1].statut, "echec");
  assert.deepEqual(taches(db), ["Vérifier sur Plateforme Gamma que la facture n° F-900 est bien déposée"]);
  assert.equal(db.lignes("observations").length, 0);
});

test("tâche de vérification : le lien mène à l'onglet Facturation ; « Marquer comme fait » ne la fait pas revenir", async () => {
  const { suivreEnvoisMiya } = await serveur();
  const db = base({ missions: [mission({ statut: "terminee", resultat: { etat_envoi: "envoye" } })] });
  await suivreEnvoisMiya(db.client, "o1");
  const t = db.lignes("taches")[0] as Record<string, unknown> & { lien: Record<string, unknown> };
  assert.equal(t.lien.page, "/espace/dossiers/d1#facturation");
  assert.equal(t.lien.envoi_miya, "verification");
  // L'opticien la marque comme faite (comme terminerTache) : elle ne revient pas tant que rien n'a changé
  t.statut = "fait";
  await suivreEnvoisMiya(db.client, "o1");
  await suivreEnvoisMiya(db.client, "o1", { dossierId: "d1" });
  assert.deepEqual(taches(db), []);
  assert.equal(db.lignes("taches").length, 1);
  // La mission a tourné de nouveau et dit encore avoir déposé : une nouvelle vérification est demandée
  Object.assign(db.lignes("missions")[0], { updated_at: "2026-12-22T09:00:00Z" });
  await suivreEnvoisMiya(db.client, "o1");
  assert.deepEqual(taches(db), ["Vérifier sur Plateforme Gamma que la facture n° F-900 est bien déposée"]);
});

test("accès manquant sur plusieurs dossiers : une seule tâche pour le magasin, qui liste les factures", async () => {
  const { suivreEnvoisMiya } = await serveur();
  const db = base({ acces: [], factures: [facture(), facture({ id: "f2", dossier_id: "d3", numero: "F-901" }), facture({ id: "f3", dossier_id: "d4", numero: "F-902" })] });
  db.lignes("dossiers").push({ id: "d3", owner_id: "o1", champs: { mutuelle: "Mutuelle Une" } }, { id: "d4", owner_id: "o1", champs: { mutuelle: "Mutuelle Une" } });
  for (const d of ["d3", "d4"]) db.lignes("prises_en_charge").push({ owner_id: "o1", dossier_id: d, organisme: "Mutuelle Une", plateforme: "Plateforme Gamma", numero_pec: "AC-0002", statut: "accordee", created_at: "2026-12-10" });
  await suivreEnvoisMiya(db.client, "o1");
  await suivreEnvoisMiya(db.client, "o1", { dossierId: "d3" });
  assert.deepEqual(taches(db), ["Ajouter l'accès Plateforme Gamma dans Sites & accès"]);
  const t = db.lignes("taches")[0] as { lien: Record<string, unknown>; detail: string };
  assert.deepEqual([...(t.lien.factures as string[])].sort(), ["f1", "f2", "f3"]);
  assert.match(t.detail, /F-900/);
  assert.match(t.detail, /F-902/);
});

test("« Je ne l'utilise pas » : la tâche dit de remettre l'accès en service, pas de l'ajouter", async () => {
  const { suivreEnvoisMiya } = await serveur();
  const db = base();
  (db.lignes("magasins")[0] as { parametres: Record<string, unknown> }).parametres = { connaissances: { "plateforme-plateforme-gamma.canal": { valeur: "Je ne l'utilise pas" } } };
  const r = await suivreEnvoisMiya(db.client, "o1", { relancer: true });
  assert.equal(r.etats.get("f1")?.cas, "acces_manquant");
  assert.equal(r.etats.get("f1")?.accesMotif, "non_utilise");
  assert.equal(r.relancees.length, 0);
  assert.deepEqual(taches(db), ["Remettre en service l'accès Plateforme Gamma (réponse « Je ne l'utilise pas »)"]);
});

test("mutuelle « Par une plateforme » (réponse du magasin) : la facture va sur sa plateforme, aucun accès réclamé à tort", async () => {
  const { suivreEnvoisMiya, relancerEnvoiFacture } = await serveur();
  const db = base();
  db.tables.prises_en_charge = [];
  (db.lignes("magasins")[0] as { parametres: Record<string, unknown> }).parametres = { connaissances: {
    "plateforme-mutuelle-une.passage": { valeur: "Par une plateforme" },
    "plateforme-mutuelle-une.passage_plateforme": { valeur: "Plateforme Gamma" },
  } };
  const r = await suivreEnvoisMiya(db.client, "o1", { relancer: false });
  assert.equal(r.etats.get("f1")?.libelle, "À envoyer par Miya sur Plateforme Gamma");
  assert.deepEqual(taches(db), []);
  assert.equal((await relancerEnvoiFacture(db.client, "o1", "f1")).ok, true);
  // « Selon la carte du client » : on ne sait pas où, rien n'est réclamé ni relancé d'office
  const db2 = base({ acces: [] });
  db2.tables.prises_en_charge = [];
  (db2.lignes("magasins")[0] as { parametres: Record<string, unknown> }).parametres = { connaissances: { "plateforme-mutuelle-une.passage": { valeur: "Selon la carte du client" } } };
  const r2 = await suivreEnvoisMiya(db2.client, "o1", { relancer: true });
  assert.notEqual(r2.etats.get("f1")?.cas, "acces_manquant");
  assert.equal(r2.relancees.length, 0);
  assert.deepEqual(taches(db2), []);
});

test("facture de ce site envoyée par télétransmission (réponse du magasin) : pas d'état, pas de relance, pas de tâche", async () => {
  const { suivreEnvoisMiya } = await serveur();
  const db = base({ acces: [] });
  (db.lignes("magasins")[0] as { parametres: Record<string, unknown> }).parametres = { connaissances: { "plateforme-plateforme-gamma.reglement": { valeur: "Par télétransmission depuis mon logiciel" } } };
  const r = await suivreEnvoisMiya(db.client, "o1", { relancer: true });
  assert.equal(r.etats.get("f1"), null);
  assert.equal(r.relancees.length, 0);
  assert.deepEqual(taches(db), []);
  assert.equal(db.lignes("missions")[0].statut, "echec");
});

test("« Transmission à la mutuelle : Je m'en occupe » choisi pour cette vente : rien à Miya, rien de relancé", async () => {
  const { suivreEnvoisMiya } = await serveur();
  const db = base({ acces: [], missions: [mission({ donnees: { savoir_faire_id: PARCOURS.facturer, vente: { choix: "facturer", autorisations: [{ operation: "auto.envoi_facture", decision: "jamais" }] } } })] });
  const r = await suivreEnvoisMiya(db.client, "o1", { relancer: true });
  assert.equal(r.etats.get("f1"), null);
  assert.equal(r.relancees.length, 0);
  assert.deepEqual(taches(db), []);
  assert.equal(db.lignes("missions")[0].statut, "echec");
});

test("« Relancer l'envoi » : facture déjà payée en partie par le client, ou magasin qui fait ses factures lui-même", async () => {
  const { relancerEnvoiFacture } = await serveur();
  const { AUTONOMIE } = await import("../lib/inscription");
  for (const [nom, f, parametres] of [
    ["payée en partie", facture({ statut: "payee_partiel", montant_paye: 40 }), {}],
    ["en retard", facture({ statut: "en_retard" }), {}],
    ["« Faire la facture » : Je m'en occupe", facture(), { connaissances: { "auto.facture": { valeur: AUTONOMIE[2].valeur }, "auto.envoi_facture": { valeur: AUTONOMIE[0].valeur } } }],
  ] as const) {
    const db = base({ factures: [f], missions: [mission({ statut: "terminee", resultat: { resume: "Facture faite dans le logiciel" } })], acces: ACCES_ET_LOGICIEL });
    (db.lignes("magasins")[0] as { parametres: Record<string, unknown> }).parametres = parametres as Record<string, unknown>;
    AVEC_PARCOURS(db);
    const r = await relancerEnvoiFacture(db.client, "o1", "f1");
    assert.equal(r.ok, true, `${nom} : ${r.message}`);
    const nouvelle = db.lignes("missions").find((m) => m.id !== "m1") as { statut: string; instructions: string; donnees: Record<string, unknown> } | undefined;
    assert.ok(nouvelle, nom);
    assert.match(nouvelle.instructions, /^ENVOI D'UNE FACTURE DÉJÀ FAITE/, nom);
    assert.match(nouvelle.instructions, /La facture n° F-900 de ce dossier est déjà faite dans le logiciel du magasin : ne refais jamais de facture/, nom);
    assert.equal((nouvelle.donnees.relance_envoi as Record<string, unknown>).par, "opticien");
    assert.deepEqual(taches(db), [], nom);
    assert.equal(db.lignes("factures").length, 1);
  }
});

test("une facture suivie au-delà des plus récentes garde sa tâche de vérification", async () => {
  const { suivreEnvoisMiya } = await serveur();
  const db = base({ missions: [mission({ statut: "terminee", resultat: { etat_envoi: "envoye" } })] });
  await suivreEnvoisMiya(db.client, "o1");
  assert.equal(taches(db).length, 1);
  // La liste des factures « envoi à faire » ne la rend plus (au-delà des plus récentes), sa relecture si
  let lectures = 0;
  db.masquerLecture = (table) => table === "factures" && ++lectures === 1;
  const avant = db.ecritures.length;
  await suivreEnvoisMiya(db.client, "o1");
  assert.equal(lectures, 2);
  assert.equal(taches(db).length, 1);
  assert.equal(db.ecritures.filter((e) => e.table === "taches").length, db.ecritures.slice(0, avant).filter((e) => e.table === "taches").length);
});
