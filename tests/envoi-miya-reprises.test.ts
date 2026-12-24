// Jamais deux factures, jamais deux dépôts (relecture du lot « mx ») : chaque façon de lancer ou de reprendre une mission
// de facturation sur un dossier dont la facture est déjà faite passe par la même garde (lib/envoi-par-miya-serveur.ts).
// Nouvelle mission (missionDepuisSavoir, creerMissionTache), départ d'une mission prévue, « Reprendre », « Reprendre la
// mission en attente » (Nouvelle vente), « J'ai vérifié, reprendre », « Valider » une ancienne demande « Je valide ? »,
// conversation du dossier, étape relancée depuis la fiche. Base en mémoire (tests/faux-db-classement.ts) ; les actions
// serveur sont appelées avec un compte de test (tests/faux-serveur-next.ts). Noms et numéros inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FausseBase } from "./faux-db-classement";
import { PARCOURS } from "../lib/departs";
import { consigneEnvoiSeul, FIN_DOUBLE_FACTURE } from "../lib/double-facture";
import {
  consigneDepot, consigneFactureFaite, ENTETE_ENVOI_SEUL, instructionsALaReprise, instructionsAvecDepot, instructionsAvecEnvoiSeul,
  PAS_DE_DEPART, PAS_REPRISE, phraseDepot, repriseEnvoi, type EtatEnvoi,
} from "../lib/envoi-par-miya";
import { BLOC_REPRISE } from "../lib/reprise-mission";

// Modules réservés au serveur ou à Next : « server-only » vide, requireUser et revalidatePath de test
const M = Module as unknown as { _resolveFilename: (demande: string, ...reste: unknown[]) => string };
const resoudre = M._resolveFilename;
const FAUX_SERVEUR = path.join(process.cwd(), "tests/faux-serveur-next.ts");
M._resolveFilename = function (this: unknown, demande: string, ...reste: unknown[]) {
  if (demande === "server-only") return path.join(process.cwd(), "node_modules/server-only/empty.js");
  if (demande === "@/lib/supabase/server" || demande === "next/cache") return FAUX_SERVEUR;
  return resoudre.call(this, demande, ...reste);
};

const lire = (fichier: string) => readFileSync(path.join(process.cwd(), fichier), "utf8");
const faux = () => import("./faux-serveur-next");
const serveur = () => import("../lib/envoi-par-miya-serveur");

// ---------------------------------------------------------------- Base de test

const MID = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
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
const ACCES_GAMMA = { id: "a1", owner_id: "o1", nom: "Plateforme Gamma", type: "plateforme", url: "https://gamma.example" };
const facture = (p: Record<string, unknown> = {}, details: Record<string, unknown> = {}) => ({
  id: "f1", owner_id: "o1", dossier_id: "d1", numero: "F-900", statut: "emise", date_emission: "2026-12-20", echeance: null,
  part_mutuelle: 120, created_at: "2026-12-20T10:00:00Z",
  details: { source: "logiciel", envoi_mutuelle: "a_faire", mission_id: MID, ...details }, ...p,
});
const mission = (p: Record<string, unknown> = {}) => ({
  id: MID, owner_id: "o1", dossier_id: "d1", statut: "echec", type: "executer_savoir_faire", titre: "Facturation",
  instructions: "Procédure de facturation", journal: [{ t: "x", texte: "début" }], tentatives: 2,
  donnees: { savoir_faire_id: PARCOURS.facturer }, resultat: { erreur: "page.goto: Timeout 30000ms exceeded" },
  created_at: "2026-12-20T08:00:00Z", updated_at: "2026-12-20T09:00:00Z", ...p,
});
function base(o: { plateforme?: string; missions?: Record<string, unknown>[]; factures?: Record<string, unknown>[]; acces?: Record<string, unknown>[] } = {}) {
  return new FausseBase({
    ...CATALOGUE,
    dossiers: [{ id: "d1", owner_id: "o1", champs: { mutuelle: "Mutuelle Une" } }],
    prises_en_charge: [{ owner_id: "o1", dossier_id: "d1", organisme: "Mutuelle Une", plateforme: o.plateforme ?? "Plateforme Gamma", numero_pec: "AC-0001", statut: "accordee", created_at: "2026-12-10" }],
    missions: o.missions ?? [mission()],
    factures: o.factures ?? [facture()],
    magasins: [{ owner_id: "o1", autonomie: "autonome", parametres: {} }],
    acces: o.acces ?? [ACCES_GAMMA],
    observations: [], taches: [], commandes_mission: [], documents: [],
  });
}
/** Une mission terminée qui dit avoir déposé la facture, sans preuve : la facture est « à vérifier ». */
const deposeeSansPreuve = (id = "m0") => mission({ id, statut: "terminee", resultat: { etat_envoi: "envoi_a_verifier" }, updated_at: "2026-12-21T09:00:00Z" });
/** Ce que la base contient, pour vérifier qu'un refus n'écrit rien. */
const photo = (db: FausseBase) => JSON.stringify(["missions", "factures", "observations", "taches", "commandes_mission"].map((t) => db.lignes(t)));
type MissionLue = { id: string; statut: string; instructions: string; donnees: Record<string, unknown>; resultat: Record<string, unknown> | null };
const laMission = (db: FausseBase, id = MID) => db.lignes("missions").find((m) => m.id === id) as MissionLue;
const combien = (texte: string, motif: string) => texte.split(motif).length - 1;
const versConversation = (e: unknown) => /^NEXT_REDIRECT;\w+;\/espace\/dossiers\/d1#conversation;/.test(String((e as { digest?: unknown })?.digest ?? ""));
const SAVOIR = { id: PARCOURS.facturer, titre: "Facturation · Vente prête à facturer", procedure: "Faire la facture puis la déposer", acces_id: "a1" };

// ---------------------------------------------------------------- 1. Nouvelle mission de facturation (constat bloquant)

test("nouvelle mission « Facturation » : facture en retard ou payée en partie que Miya dit avoir déposée → aucune mission, jamais un second dépôt", async () => {
  const { missionDepuisSavoir } = await import("../lib/savoirs");
  for (const statut of ["en_retard", "payee_partiel", "emise"]) {
    const db = base({ factures: [facture({ statut }, { mission_id: "m0" })], missions: [deposeeSansPreuve()] });
    const id = await missionDepuisSavoir(db.client as SupabaseClient, "o1", SAVOIR as never, "manuel", "d1", "", []);
    assert.equal(id, null, statut);
    assert.equal(db.lignes("missions").length, 1, `${statut} : aucune nouvelle mission`);
    const [note] = db.lignes("observations").map((x) => String(x.texte));
    assert.match(note, /^Miya dit avoir déjà déposé la facture n° F-900 sur Plateforme Gamma : elle ne la redépose jamais\./, statut);
    assert.ok(note.endsWith(FIN_DOUBLE_FACTURE), statut);
  }
});

test("nouvelle mission « Facturation » : accès au portail manquant → aucune mission ; « à envoyer » → la consigne avec le dépôt, une seule fois", async () => {
  const { missionDepuisSavoir } = await import("../lib/savoirs");
  const sans = base({ factures: [facture({ statut: "en_retard" }, { mission_id: "m0" })], missions: [], acces: [] });
  assert.equal(await missionDepuisSavoir(sans.client as SupabaseClient, "o1", { ...SAVOIR, acces_id: null } as never, "manuel", "d1", "", []), null);
  assert.equal(sans.lignes("missions").length, 0);
  assert.match(String(sans.lignes("observations")[0]?.texte), /^Ajoutez d'abord l'accès Plateforme Gamma/);

  // Rien de déposé, accès enregistré : la mission part, « ne refais jamais de facture » et « vérifie d'abord qu'elle n'y
  // est pas déjà » en tête, une seule fois
  const db = base({ factures: [facture({ statut: "payee_partiel" }, { mission_id: "m0" })], missions: [] });
  const id = await missionDepuisSavoir(db.client as SupabaseClient, "o1", SAVOIR as never, "manuel", "d1", "", []);
  assert.ok(id);
  const m = laMission(db, String(id));
  assert.ok(m.instructions.startsWith(consigneDepot("F-900", "Plateforme Gamma")), m.instructions.slice(0, 200));
  assert.equal(combien(m.instructions, "ne refais jamais de facture"), 1);
  assert.equal(combien(m.instructions, "vérifie sur le portail qu'elle n'y est pas déjà"), 1);
});

test("la garde d'une nouvelle mission (gardeEnvoiSeul) : chaque état de l'envoi, lu en base", async () => {
  const { gardeEnvoiSeul } = await serveur();
  const lit = (db: FausseBase, o?: { depart?: string }) => gardeEnvoiSeul(db.client as SupabaseClient, "o1", "d1", "F-900", o);
  const refus = async (db: FausseBase, motif: RegExp, o?: { depart?: string }) => {
    const r = await lit(db, o);
    assert.equal(r.genre, "refus", JSON.stringify(r));
    assert.match((r as { message: string }).message, motif);
    return (r as { message: string }).message;
  };
  // « À vérifier », accès manquant, une mission en route : refus, avec la fin d'une nouvelle mission
  assert.ok((await refus(base({ factures: [facture({}, { mission_id: "m0" })], missions: [deposeeSansPreuve()] }), /Miya dit avoir déjà déposé/)).endsWith(FIN_DOUBLE_FACTURE));
  await refus(base({ acces: [] }), /^Ajoutez d'abord l'accès Plateforme Gamma/);
  const enRoute = await refus(base({ missions: [mission({ statut: "en_cours" })] }), /une de ses missions est en route/);
  assert.doesNotMatch(enRoute, /autre/);
  // Lecture impossible : refus, jamais à l'aveugle
  const panne = base();
  panne.enPanne.add("factures");
  await refus(panne, /éessayez/);
  // Rien de déposé, accès enregistré : le dépôt ; portail où l'opticien facture lui-même : l'envoi seul, sans dépôt
  assert.deepEqual(await lit(base()), { genre: "depot", factureId: "f1", numero: "F-900", portail: "Plateforme Gamma" });
  assert.deepEqual(await lit(base({ plateforme: "Plateforme Alpha", acces: [] })), { genre: "envoi_seul", numero: "F-900" });
  // Le départ d'une mission prévue : elle ne compte pas comme une autre mission en route ; un refus dit qu'elle ne part pas
  const prevue = () => base({ missions: [mission({ statut: "a_valider", journal: [] })] });
  await refus(prevue(), /une de ses missions/);
  assert.deepEqual(await lit(prevue(), { depart: MID }), { genre: "depot", factureId: "f1", numero: "F-900", portail: "Plateforme Gamma" });
  assert.ok((await refus(base({ acces: [], missions: [mission({ statut: "a_valider", journal: [] })] }), /^Ajoutez d'abord/, { depart: MID })).endsWith(PAS_DE_DEPART));
});

test("code : « Confier une tâche » (creerMissionTache) et le parcours (missionDepuisSavoir) passent par la garde avant d'écrire", () => {
  const tache = lire("lib/tache-serveur.ts");
  const creer = tache.slice(tache.indexOf("export async function creerMissionTache"), tache.indexOf("\nexport async function ", tache.indexOf("export async function creerMissionTache") + 10));
  const garde = creer.indexOf("const envoi = await gardeFactureFaite(db, ownerId, dossierId, decision.numero);");
  assert.ok(garde > 0);
  assert.ok(garde < creer.indexOf('.from("missions").insert('));
  assert.match(creer, /if \(envoi\.genre === "refus"\) return \{ genre: "refus", message: envoi\.message \};/);
  assert.match(creer, /consigneFactureFaite = envoi\.consigne \|\| decision\.consigne;/);
  const savoirs = lire("lib/savoirs.ts");
  const depuis = savoirs.slice(savoirs.indexOf("export async function missionDepuisSavoir"), savoirs.indexOf("\nexport function missionQuiFacture"));
  assert.match(depuis, /const envoi = await gardeEnvoiSeul\(db, ownerId, dossierId, decision\.numero\);/);
  assert.ok(depuis.indexOf("await gardeEnvoiSeul(") < depuis.indexOf('.from("missions").insert('));
});

// ---------------------------------------------------------------- 2. « Reprendre » : facture pas laissée à Miya

test("« Reprendre » : portail où l'opticien facture lui-même, facture pas encore classée → « ne refais jamais de facture » en tête, sans dépôt", async () => {
  const f = await faux();
  const { reprendreMission } = await import("../app/espace/actions");
  const db = base({ plateforme: "Plateforme Alpha", acces: [] });
  f.connecter(db.client as SupabaseClient, "o1");
  assert.equal(await reprendreMission(MID), undefined);
  const m = laMission(db);
  assert.equal(m.statut, "en_attente");
  // Mission déjà commencée : le bloc de reprise prudente reste en tête, la consigne juste après
  assert.ok(m.instructions.startsWith(`${BLOC_REPRISE}\n\n${consigneEnvoiSeul("F-900")}\n\n`), m.instructions.slice(0, 300));
  assert.equal(combien(m.instructions, "ne refais jamais de facture"), 1);
  // Miya ne dépose pas cette facture : ni dépôt, ni trace de relance
  assert.doesNotMatch(m.instructions, /il reste à la déposer/);
  assert.equal(m.donnees.relance_envoi, undefined);
});

test("« Reprendre » : facture classée pour l'opticien sur son portail → refus, rien n'est écrit", async () => {
  const f = await faux();
  const { reprendreMission } = await import("../app/espace/actions");
  const db = base({ plateforme: "Plateforme Alpha", acces: [], factures: [facture({}, { transmission: "portail_opticien", portail: { plateforme: "Plateforme Alpha" } })] });
  f.connecter(db.client as SupabaseClient, "o1");
  const avant = photo(db);
  const r = await reprendreMission(MID);
  assert.equal(r?.ok, false);
  assert.match(String(r?.message), /Il reste à la facturer vous-même sur/);
  assert.ok(String(r?.message).endsWith(PAS_REPRISE));
  assert.doesNotMatch(String(r?.message), new RegExp(FIN_DOUBLE_FACTURE));
  assert.equal(photo(db), avant);
});

// ---------------------------------------------------------------- 3. Les autres façons de reprendre

test("« Reprendre la mission en attente » (Nouvelle vente) : refus sans rien écrire ; dépôt avec la consigne et sa trace", async () => {
  const f = await faux();
  const { reprendreMissionVente } = await import("../app/espace/vente/conversation-actions");
  const refus: [string, Parameters<typeof base>[0], RegExp][] = [
    ["accès manquant", { acces: [] }, /^Ajoutez d'abord l'accès Plateforme Gamma/],
    ["Miya dit l'avoir peut-être déposée", { missions: [mission({ statut: "besoin_humain", resultat: { etat_envoi: "attente_verification" } })] }, /^Miya dit avoir déjà déposé/],
  ];
  for (const [nom, o, motif] of refus) {
    const db = base(o);
    f.connecter(db.client as SupabaseClient, "o1");
    const avant = photo(db);
    const r = await reprendreMissionVente(MID);
    assert.equal(r.ok, false, nom);
    const message = String((r as { message?: string }).message);
    assert.match(message, motif, nom);
    assert.ok(message.endsWith(PAS_REPRISE), nom);
    assert.equal(photo(db), avant, nom);
  }
  const db = base();
  f.connecter(db.client as SupabaseClient, "o1");
  const r = await reprendreMissionVente(MID);
  assert.equal(r.ok, true, JSON.stringify(r));
  const m = laMission(db);
  assert.equal(m.statut, "en_attente");
  assert.ok(m.instructions.startsWith(`${BLOC_REPRISE}\n\n${consigneDepot("F-900", "Plateforme Gamma")}\n\n`), m.instructions.slice(0, 300));
  assert.deepEqual({ ...(m.donnees.relance_envoi as Record<string, unknown>), le: "x" }, { le: "x", par: "opticien", facture: "f1", portail: "Plateforme Gamma" });
  assert.equal(m.donnees.savoir_faire_id, PARCOURS.facturer);
});

test("« J'ai vérifié, reprendre » : le clic répond au dernier geste de CETTE mission → le dépôt, « vérifie d'abord » en tête, une seule fois", async () => {
  const f = await faux();
  const { verifierEtReprendreMission } = await import("../app/espace/actions");
  const aVerifier = (p: Record<string, unknown> = {}) => mission({ statut: "besoin_humain", resultat: { etat_envoi: "attente_verification" },
    donnees: { savoir_faire_id: PARCOURS.facturer, reprise: { attente_verification: true } }, ...p });
  const db = base({ missions: [aVerifier()] });
  f.connecter(db.client as SupabaseClient, "o1");
  await verifierEtReprendreMission(MID);
  const m = laMission(db);
  assert.equal(m.statut, "en_attente");
  assert.ok(m.instructions.startsWith(`${BLOC_REPRISE}\n\n${consigneDepot("F-900", "Plateforme Gamma")}\n\n`), m.instructions.slice(0, 300));
  assert.equal(combien(m.instructions, ENTETE_ENVOI_SEUL), 1);
  assert.equal(combien(m.instructions, "vérifie sur le portail qu'elle n'y est pas déjà"), 1);
  assert.equal((m.donnees.reprise as Record<string, unknown>).verifiee, true);
  assert.equal((m.donnees.relance_envoi as Record<string, unknown>).facture, "f1");
  assert.ok(db.lignes("observations").some((x) => /Vous avez demandé à Miya de relancer l'envoi de la facture n° F-900/.test(String(x.texte))));
});

test("« J'ai vérifié, reprendre » refusé (une AUTRE mission dit l'avoir déposée, accès manquant) : la mission reste telle quelle, Miya dit pourquoi", async () => {
  const f = await faux();
  const { verifierEtReprendreMission } = await import("../app/espace/actions");
  const aVerifier = mission({ statut: "besoin_humain", created_at: "2026-12-22T08:00:00Z", resultat: { etat_envoi: "attente_verification" },
    donnees: { savoir_faire_id: PARCOURS.facturer, reprise: { attente_verification: true } } });
  for (const [nom, o, motif] of [
    ["une autre mission dit l'avoir déposée", { factures: [facture({}, { mission_id: "m0" })], missions: [deposeeSansPreuve(), aVerifier] }, /^Miya dit avoir déjà déposé la facture n° F-900/],
    ["accès manquant", { acces: [], missions: [aVerifier] }, /^Ajoutez d'abord l'accès Plateforme Gamma/],
  ] as [string, Parameters<typeof base>[0], RegExp][]) {
    const db = base(o);
    f.connecter(db.client as SupabaseClient, "o1");
    const avant = JSON.stringify(["missions", "factures", "taches", "commandes_mission"].map((t) => db.lignes(t)));
    await assert.rejects(verifierEtReprendreMission(MID), versConversation, nom);
    assert.equal(JSON.stringify(["missions", "factures", "taches", "commandes_mission"].map((t) => db.lignes(t))), avant, nom);
    const notes = db.lignes("observations").map((x) => String(x.texte));
    assert.equal(notes.length, 1, nom);
    assert.match(notes[0], motif, nom);
  }
});

test("« Valider » une ancienne demande « Je valide ? » : la reprise refusée n'écrit rien, la question reste ; l'accès ajouté, elle repart", async () => {
  const f = await faux();
  const { repondreConfirmation } = await import("../app/espace/missions/confirmation-actions");
  const demandee = "2026-12-20T09:00:00Z";
  const db = base({ acces: [], missions: [mission({ statut: "besoin_humain",
    donnees: { savoir_faire_id: PARCOURS.facturer, confirmation: { etat: "attente", envoi: "Déposer la facture F-900", site: "Plateforme Gamma", demandee_le: demandee } } })] });
  f.connecter(db.client as SupabaseClient, "o1");
  const avant = photo(db);
  const r = await repondreConfirmation(MID, true, "", demandee);
  assert.equal(r.ok, false);
  assert.match(r.message, /^Ajoutez d'abord l'accès Plateforme Gamma/);
  assert.equal(photo(db), avant, "ni réponse, ni note");
  // L'accès ajouté : la même question reçoit sa réponse, la mission repart avec la consigne de dépôt
  db.lignes("acces").push({ ...ACCES_GAMMA });
  const ok = await repondreConfirmation(MID, true, "", demandee);
  assert.equal(ok.ok, true, ok.message);
  const m = laMission(db);
  assert.equal(m.statut, "en_attente");
  assert.equal((m.donnees.confirmation as Record<string, unknown>).etat, "validee");
  assert.equal(combien(m.instructions, phraseDepot("F-900", "Plateforme Gamma")), 1);
});

test("code : la conversation du dossier et l'étape relancée depuis la fiche passent par la même garde avant d'écrire", () => {
  const com = lire("lib/agents/commentaire.ts");
  const reprendre = com.slice(com.indexOf("async function reprendre(id: string, depuis: string[])"));
  const garde = reprendre.indexOf("const envoi = await repriseEnvoiFacture(db, ownerId,");
  assert.ok(garde > 0);
  assert.ok(garde < reprendre.indexOf(".update("));
  assert.match(reprendre, /if \(envoi\.genre === "refus"\) return envoi\.message;/);
  assert.match(reprendre, /const instructions = instructionsALaReprise\(envoi, instructionsSites\);/);
  assert.match(reprendre, /if \(repartie\?\.length && envoi\.genre === "depot"\) await noterRepriseEnvoi\(/);
  // Refus : Miya le dit dans le fil, la mission reste telle quelle
  assert.equal(com.match(/if \(refusReprise\) \{ await dire\(refusReprise\); retenue = true; return \{\}; \}/g)?.length, 2);

  const processus = lire("app/espace/dossiers/[id]/processus-actions.ts");
  const etape = processus.slice(processus.indexOf("async function lancerEtapeOrdinaire"), processus.indexOf("export async function demarrerPoints"));
  const g = etape.indexOf("await repriseEnvoiFacture(supabase, ownerId,");
  assert.ok(g > 0);
  assert.ok(g < etape.indexOf(".update("));
  assert.match(etape, /if \(envoi\.genre === "refus"\) return \{ ok: false, message: envoi\.message \};/);
});

// ---------------------------------------------------------------- 4. Le départ d'une mission prévue

test("départ d'une mission « Facturation » prévue : facture faite depuis → envoi seul avec le dépôt ; « à vérifier » → elle ne part pas ; illisible → elle attend", async () => {
  const { demarrerPrevue } = await import("../lib/tache-serveur");
  const prevue = (p: Record<string, unknown> = {}) => mission({ statut: "a_valider", journal: [], resultat: null,
    donnees: { savoir_faire_id: PARCOURS.facturer, lancement: { le: "2026-12-30", apres: "en_attente" }, tache: { demande: {} } }, ...p });
  const quand = new Date("2026-12-30T08:00:00Z");

  const db = base({ missions: [prevue()] });
  assert.equal(await demarrerPrevue(db.client as SupabaseClient, laMission(db) as never, quand), true);
  const partie = laMission(db);
  assert.equal(partie.statut, "en_attente");
  assert.ok(partie.instructions.startsWith(consigneDepot("F-900", "Plateforme Gamma")), partie.instructions.slice(0, 200));
  assert.equal(combien(partie.instructions, "ne refais jamais de facture"), 1);

  // Miya dit l'avoir déjà déposée : la mission prévue ne part pas, l'opticien sait pourquoi
  const verif = base({ factures: [facture({}, { mission_id: "m0" })], missions: [prevue(), deposeeSansPreuve()] });
  await demarrerPrevue(verif.client as SupabaseClient, laMission(verif) as never, quand);
  const arretee = laMission(verif);
  assert.equal(arretee.statut, "annulee");
  assert.match(String(arretee.resultat?.raison), /^Miya dit avoir déjà déposé la facture n° F-900/);
  assert.ok(String(arretee.resultat?.raison).endsWith(PAS_DE_DEPART));

  // Factures illisibles : rien n'est écrit, elle reste prévue (le passage suivant réessaie)
  const panne = base({ missions: [prevue()] });
  panne.enPanne.add("factures");
  const avant = photo(panne);
  assert.equal(await demarrerPrevue(panne.client as SupabaseClient, laMission(panne) as never, quand), false);
  panne.enPanne.delete("factures");
  assert.equal(photo(panne), avant);
});

// ---------------------------------------------------------------- 5. Les consignes, une seule fois

test("consignes : envoi seul puis dépôt, ou consigne écrite à la création puis reprise : une seule, le bloc de reprise en tête", () => {
  const procedure = "1. Fais la facture dans le logiciel du magasin comme d'habitude.\n2. Dépose-la.";
  // Écrite à la création (missionDepuisSavoir : la consigne seule, puis une ligne vide)
  const creee = `${consigneEnvoiSeul("F-900")}\n\n${procedure}`;
  const deposer = instructionsAvecDepot(creee, "F-900", "Plateforme Gamma");
  assert.equal(deposer, `${consigneDepot("F-900", "Plateforme Gamma")}\n\n${procedure}`);
  // Reprise prudente puis envoi seul, puis dépôt : le bloc de reprise reste en tête, une seule consigne
  const reprise = `${BLOC_REPRISE}\n\n${procedure}`;
  const seul = instructionsAvecEnvoiSeul(reprise, "F-900");
  assert.equal(seul, `${BLOC_REPRISE}\n\n${consigneEnvoiSeul("F-900")}\n\n${procedure}`);
  const depot = instructionsAvecDepot(seul, "F-900", "Plateforme Gamma");
  assert.equal(depot, `${BLOC_REPRISE}\n\n${consigneDepot("F-900", "Plateforme Gamma")}\n\n${procedure}`);
  // Et dans l'autre sens : le dépôt remplacé par l'envoi seul (la facture n'est plus à Miya)
  assert.equal(instructionsAvecEnvoiSeul(depot, "F-900"), seul);
  assert.equal(instructionsAvecEnvoiSeul(instructionsAvecEnvoiSeul(seul, "F-900"), "F-900"), seul);
  // La décision choisit la consigne
  assert.equal(instructionsALaReprise({ genre: "libre" }, procedure), procedure);
  assert.equal(instructionsALaReprise({ genre: "envoi_seul", numero: "F-900" }, procedure), `${consigneEnvoiSeul("F-900")}\n\n${procedure}`);
  assert.equal(consigneFactureFaite({ genre: "depot", factureId: "f1", numero: "F-900", portail: null }), consigneDepot("F-900", null));
  assert.equal(consigneFactureFaite({ genre: "envoi_seul", numero: "F-900" }), consigneEnvoiSeul("F-900"));
  assert.equal(consigneFactureFaite({ genre: "libre" }), "");
});

test("repriseEnvoi : une nouvelle mission (sans mission à reprendre) et une reprise ne disent pas la même fin", () => {
  const etat = (cas: EtatEnvoi["cas"], p: Partial<EtatEnvoi> = {}) => ({ cas, portail: "Plateforme Gamma", mission: { id: "m9", statut: "en_cours" }, ...p }) as EtatEnvoi;
  const enRoute = [{ factureId: "f1", numero: "F-900", etat: etat("en_route") }];
  const nouvelle = repriseEnvoi(enRoute, null) as { genre: string; message: string };
  assert.equal(nouvelle.genre, "refus");
  assert.match(nouvelle.message, /une de ses missions est en route/);
  assert.ok(nouvelle.message.endsWith(FIN_DOUBLE_FACTURE));
  const reprise = repriseEnvoi(enRoute, MID) as { genre: string; message: string };
  assert.match(reprise.message, /une autre de ses missions est en route/);
  assert.ok(reprise.message.endsWith(PAS_REPRISE));
  assert.ok((repriseEnvoi(enRoute, MID, { fin: PAS_DE_DEPART }) as { message: string }).message.endsWith(PAS_DE_DEPART));
  // Illisible : le refus le dit (un départ prévu attend, il n'est pas arrêté)
  const illisible = repriseEnvoi([{ factureId: "f1", numero: "F-900", etat: undefined }], null);
  assert.equal(illisible.genre === "refus" && illisible.illisible, true);
});

// ---------------------------------------------------------------- 6. La tâche « Vérifier … »

test("tâche « Vérifier que la facture est bien déposée » : les boutons sont juste en dessous, le dossier en second", async () => {
  const { suivreEnvoisMiya } = await serveur();
  const db = base({ factures: [facture({}, { mission_id: "m0" })], missions: [deposeeSansPreuve()] });
  await suivreEnvoisMiya(db.client as SupabaseClient, "o1", { dossierId: "d1" });
  const [t] = db.lignes("taches").filter((x) => String(x.titre).startsWith("Vérifier"));
  assert.ok(t, "la tâche de vérification est créée");
  assert.match(String(t.detail), /Vérifiez sur le portail, puis cliquez ci-dessous \(ou dans le dossier, onglet Facturation\) sur « C'est déposé » ou « Pas déposée »\./);
  assert.doesNotMatch(String(t.detail), /puis dans le dossier \(onglet Facturation\) cliquez/);
});
