// Finitions de « À envoyer par Miya » (lot « mx ») : la tâche de vérification et ses deux boutons, la tâche supprimée
// qui reste « fait » et n'est pas recréée par le passage horaire, « Reprendre » une mission de facturation (consigne
// d'envoi seul, refus sans rien écrire), et la facture payée en partie ou en retard reconnue sans être refaite ni
// redéposée. Base en mémoire (tests/faux-db-classement.ts) ; les actions serveur sont appelées avec un compte de test
// (tests/faux-serveur-next.ts). Noms et numéros inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FausseBase } from "./faux-db-classement";
import { PARCOURS } from "../lib/departs";
import { decisionDoubleFacture, factureAEnvoyerParMiya } from "../lib/double-facture";
import { factureLaisseeAMiya, PAS_REPRISE, repriseEnvoi, type EtatEnvoi, type FactureReprise } from "../lib/envoi-par-miya";
import { gardeeALaSuppression, lienFermeParVous } from "../lib/taches-suppression";
import { libellePageDeTache, pageDeTache } from "../lib/tache-lien";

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
const serveur = () => import("../lib/envoi-par-miya-serveur");
const actions = () => import("../app/espace/actions");
const faux = () => import("./faux-serveur-next");
const suppression = () => import("../lib/taches-suppression");

// ---------------------------------------------------------------- Base de test

/** La base en mémoire, avec l'effacement de lignes (delete) en plus. */
class Base extends FausseBase {
  from(table: string) {
    const b = super.from(table) as ReturnType<FausseBase["from"]> & { delete?: () => unknown };
    const filtres: [string, unknown][] = [];
    b.delete = () => {
      const d = {
        eq(c: string, v: unknown) { filtres.push([c, v]); return d; },
        then: (ok: (r: { data: null; error: unknown }) => unknown, ko?: (e: unknown) => unknown) => {
          const lignes = this.lignes(table);
          const garder = lignes.filter((l) => !filtres.every(([c, v]) => String(l[c]) === String(v)));
          lignes.splice(0, lignes.length, ...garder);
          return Promise.resolve({ data: null, error: null }).then(ok, ko);
        },
      };
      return d;
    };
    return b;
  }
}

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
function base(o: { plateforme?: string; missions?: Record<string, unknown>[]; factures?: Record<string, unknown>[]; acces?: Record<string, unknown>[]; taches?: Record<string, unknown>[] } = {}) {
  return new Base({
    ...CATALOGUE,
    dossiers: [{ id: "d1", owner_id: "o1", champs: { mutuelle: "Mutuelle Une" } }, { id: "d2", owner_id: "o2", champs: { mutuelle: "Mutuelle Une" } }],
    prises_en_charge: [{ owner_id: "o1", dossier_id: "d1", organisme: "Mutuelle Une", plateforme: o.plateforme ?? "Plateforme Gamma", numero_pec: "AC-0001", statut: "accordee", created_at: "2026-12-10" }],
    missions: o.missions ?? [mission()],
    factures: o.factures ?? [facture()],
    magasins: [{ owner_id: "o1", autonomie: "autonome", parametres: {} }, { owner_id: "o2", autonomie: "autonome", parametres: {} }],
    acces: o.acces ?? [{ id: "a1", owner_id: "o1", nom: "Plateforme Gamma", type: "plateforme", url: "https://gamma.example" }],
    observations: [], taches: o.taches ?? [], commandes_mission: [], documents: [],
  });
}
/** Une redirection de Next vers la conversation du dossier (formulaires refusés : Miya y dit pourquoi). */
const versConversation = (dossier: string) => (e: unknown) =>
  new RegExp(`^NEXT_REDIRECT;\\w+;/espace/dossiers/${dossier}#conversation;`).test(String((e as { digest?: unknown })?.digest ?? ""));
const aFaire = (db: FausseBase) => db.lignes("taches").filter((t) => t.statut === "a_faire").map((t) => t.titre);
type MissionLue = { id: string; statut: string; instructions: string; donnees: Record<string, unknown>; tentatives: number };
const laMission = (db: FausseBase, id = "m1") => db.lignes("missions").find((m) => m.id === id) as MissionLue;

// ---------------------------------------------------------------- 1. La tâche de vérification et ses boutons

test("tâche « verification » : [C’est déposé] avec la date et [Pas déposée], appelés avec lien.facture_id", () => {
  const tache = lire("components/Tache.tsx");
  assert.match(tache, /import \{ verifierDepot \} from "@\/app\/espace\/factures\/envoi-miya-actions";/);
  assert.match(tache, /t\.lien\?\.envoi_miya === "verification" && typeof t\.lien\.facture_id === "string" \? t\.lien\.facture_id : null/);
  // Les deux boutons, avec la même action que la fiche du dossier, sur la facture de la tâche
  assert.equal(tache.match(/action=\{verifierDepot\.bind\(null, verification\)\}/g)?.length, 2);
  assert.match(tache, /libelle="C’est déposé"[\s\S]{0,200}name="choix" value="deposee"[\s\S]{0,200}name="deposee_le" type="date" required/);
  assert.match(tache, /libelle="Pas déposée"[\s\S]{0,200}name="choix" value="pas_deposee"/);
  // Même style que les autres boutons des tâches : bouton plein, puis « secondary » comme « Marquer comme fait »
  assert.match(tache, /bouton="">/);
  assert.match(tache, /bouton="secondary">/);
  // « Accès » : le lien vers Sites & accès ; sinon le lien générique de la tâche
  assert.match(tache, /t\.lien\?\.envoi_miya === "acces" \? pageDeTache\(t\.lien\.page\) \?\? "\/espace\/acces" : pageDeTache\(t\.lien\?\.page\)/);
  assert.match(tache, /\{page && <Link href=\{page\}>\{libellePageDeTache\(page\)\}<\/Link>\}/);
  // L'action vérifie la date (aujourd'hui ou avant) et que la facture est toujours « à vérifier »
  const action = lire("app/espace/factures/envoi-miya-actions.ts");
  assert.match(action, /if \(lu\.etat\?\.cas !== "a_verifier"\)/);
  assert.match(action, /date > aujourdhui/);
});

test("lien générique d'une tâche : seulement une page de l'espace, avec un libellé en clair", () => {
  assert.equal(pageDeTache("/espace/dossiers/d1#facturation"), "/espace/dossiers/d1#facturation");
  assert.equal(pageDeTache("/espace/acces"), "/espace/acces");
  assert.equal(pageDeTache(" /espace/facturer-plateformes "), "/espace/facturer-plateformes");
  for (const x of ["https://exemple.test", "//exemple.test", "javascript:alert(1)", "/espacex", "/login", "/espace//exemple.test", "", null, 3]) {
    assert.equal(pageDeTache(x), null, String(x));
  }
  assert.equal(libellePageDeTache("/espace/acces"), "Ouvrir Sites & accès");
  assert.equal(libellePageDeTache("/espace/dossiers/d1#facturation"), "Ouvrir le dossier (onglet Facturation)");
  assert.equal(libellePageDeTache("/espace/dossiers/d1"), "Ouvrir le dossier");
  assert.equal(libellePageDeTache("/espace/facturer-plateformes"), "Ouvrir « À facturer sur les plateformes »");
  assert.equal(libellePageDeTache("/espace/factures"), "Ouvrir la page");
});

test("[Pas déposée] depuis la tâche : la même action que la fiche, la tâche se ferme et ne revient pas, rien n'est redéposé", async () => {
  const { suivreEnvoisMiya, passageEnvoisMiya } = await serveur();
  // L'action vérifie que l'identifiant de la facture est bien un identifiant de la base
  const F = "0b6f3c1e-5d2a-4c8e-9f7a-1a2b3c4d5e6f";
  const db = base({ factures: [facture({ id: F })], missions: [mission({ statut: "terminee", resultat: { etat_envoi: "envoye" } })] });
  await suivreEnvoisMiya(db.client, "o1");
  const t = db.lignes("taches")[0] as { lien: Record<string, unknown> };
  assert.equal(t.lien.envoi_miya, "verification");
  assert.equal(t.lien.facture_id, F);
  (await faux()).connecter(db.client as SupabaseClient, "o1");
  const { verifierDepot } = await import("../app/espace/factures/envoi-miya-actions");
  // Un autre choix que les deux boutons : rien
  const rien = new FormData();
  rien.set("choix", "autre");
  assert.equal((await verifierDepot(F, rien)).ok, false);
  const form = new FormData();
  form.set("choix", "pas_deposee");
  const r = await verifierDepot(String(t.lien.facture_id), form);
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(aFaire(db), []);
  await passageEnvoisMiya(db.client);
  assert.deepEqual(aFaire(db), []);
  // Rien n'est redéposé d'office : la mission reste terminée, la facture reste « à faire », de nouveau à Miya
  assert.equal(laMission(db).statut, "terminee");
  assert.equal((db.lignes("factures")[0] as { details: Record<string, unknown> }).details.envoi_mutuelle, "a_faire");
  // Une date dans le futur pour « C’est déposé » est refusée
  const demain = new FormData();
  demain.set("choix", "deposee");
  demain.set("deposee_le", "2999-01-01");
  assert.equal((await verifierDepot(F, demain)).ok, false);
});

test("[C’est déposé] depuis la tâche, avec la date : l'envoi est noté à cette date, la tâche se ferme", async () => {
  const { suivreEnvoisMiya, passageEnvoisMiya } = await serveur();
  const F = "0b6f3c1e-5d2a-4c8e-9f7a-1a2b3c4d5e6f";
  const db = base({ factures: [facture({ id: F })], missions: [mission({ statut: "terminee", resultat: { etat_envoi: "envoye" } })] });
  await suivreEnvoisMiya(db.client, "o1");
  assert.equal(aFaire(db).length, 1);
  (await faux()).connecter(db.client as SupabaseClient, "o1");
  const { verifierDepot } = await import("../app/espace/factures/envoi-miya-actions");
  const form = new FormData();
  form.set("choix", "deposee");
  form.set("deposee_le", "2026-12-21");
  const r = await verifierDepot(F, form);
  assert.equal(r.ok, true, r.message);
  const f = db.lignes("factures")[0] as { details: Record<string, unknown> };
  assert.equal(f.details.envoi_mutuelle, "envoyee");
  assert.match(JSON.stringify(f.details), /2026-12-21/);
  assert.deepEqual(aFaire(db), []);
  await passageEnvoisMiya(db.client);
  assert.deepEqual(aFaire(db), []);
});

// ---------------------------------------------------------------- 2. Tâche supprimée : « fait », pas recréée

test("tâche du suivi supprimée : elle passe « fait » (fermée par vous), le passage horaire ne la recrée pas", async () => {
  const { suivreEnvoisMiya, passageEnvoisMiya } = await serveur();
  const { supprimerTacheDuMagasin } = await suppression();
  // Vérification d'un dépôt
  const db = base({ missions: [mission({ statut: "terminee", resultat: { etat_envoi: "envoye" } })] });
  await suivreEnvoisMiya(db.client, "o1");
  assert.deepEqual(aFaire(db), ["Vérifier sur Plateforme Gamma que la facture n° F-900 est bien déposée"]);
  const t = db.lignes("taches")[0] as { id: string; statut: string; lien: Record<string, unknown> };
  assert.equal(await supprimerTacheDuMagasin(db.client as SupabaseClient, "o1", t.id), "faite");
  assert.equal(t.statut, "fait");
  assert.equal(t.lien.ferme_auto, undefined);
  assert.equal(t.lien.cle, "m1@2026-12-20T09:00:00Z");
  await passageEnvoisMiya(db.client);
  await passageEnvoisMiya(db.client);
  await suivreEnvoisMiya(db.client, "o1", { dossierId: "d1" });
  assert.deepEqual(aFaire(db), []);
  assert.equal(db.lignes("taches").length, 1);
  // La mission a tourné de nouveau et dit encore avoir déposé : c'est un nouveau dépôt annoncé, une nouvelle vérification
  Object.assign(db.lignes("missions")[0], { updated_at: "2026-12-22T09:00:00Z" });
  await passageEnvoisMiya(db.client);
  assert.equal(aFaire(db).length, 1);

  // Accès à ajouter
  const db2 = base({ acces: [] });
  await passageEnvoisMiya(db2.client);
  assert.deepEqual(aFaire(db2), ["Ajouter l'accès Plateforme Gamma dans Sites & accès"]);
  const t2 = db2.lignes("taches")[0] as { id: string; statut: string };
  assert.equal(await supprimerTacheDuMagasin(db2.client as SupabaseClient, "o1", t2.id), "faite");
  await passageEnvoisMiya(db2.client);
  await passageEnvoisMiya(db2.client);
  assert.deepEqual(aFaire(db2), []);
  assert.equal(db2.lignes("taches").length, 1);
  // Une nouvelle facture attend l'accès : une nouvelle tâche (rien n'est perdu)
  db2.lignes("factures").push(facture({ id: "f2", numero: "F-901", created_at: "2026-12-21T10:00:00Z" }, { mission_id: null }));
  await passageEnvoisMiya(db2.client);
  assert.deepEqual(aFaire(db2), ["Ajouter l'accès Plateforme Gamma dans Sites & accès"]);
});

test("supprimer une autre tâche l'efface comme avant ; jamais la tâche d'un autre magasin", async () => {
  const { supprimerTacheDuMagasin } = await suppression();
  const db = base({ taches: [
    { id: "t1", owner_id: "o1", titre: "Rappeler le client", statut: "a_faire", source: "opticien", lien: {} },
    { id: "t2", owner_id: "o2", titre: "Vérifier sur Plateforme Gamma que la facture n° F-950 est bien déposée", statut: "a_faire", source: "agent", lien: { envoi_miya: "verification" } },
    { id: "t3", owner_id: "o2", titre: "Autre magasin", statut: "a_faire", source: "opticien", lien: {} },
  ] });
  assert.equal(await supprimerTacheDuMagasin(db.client as SupabaseClient, "o1", "t1"), "effacee");
  assert.equal(await supprimerTacheDuMagasin(db.client as SupabaseClient, "o1", "t2"), null);
  assert.equal(await supprimerTacheDuMagasin(db.client as SupabaseClient, "o1", "t3"), null);
  assert.deepEqual(db.lignes("taches").map((t) => [t.id, t.statut]), [["t2", "a_faire"], ["t3", "a_faire"]]);
  // Lecture impossible : rien n'est effacé
  const db2 = base({ taches: [{ id: "t1", owner_id: "o1", titre: "Rappeler le client", statut: "a_faire", source: "opticien", lien: {} }] });
  db2.enPanne.add("taches");
  assert.equal(await supprimerTacheDuMagasin(db2.client as SupabaseClient, "o1", "t1"), null);
  assert.equal(db2.lignes("taches").length, 1);
});

test("règle pure : seules les tâches « verification » et « acces » sont gardées ; la marque automatique est retirée", () => {
  assert.equal(gardeeALaSuppression({ envoi_miya: "verification" }), true);
  assert.equal(gardeeALaSuppression({ envoi_miya: "acces" }), true);
  for (const lien of [{}, null, { envoi_miya: "autre" }, { mission_id: "m1" }, "verification"]) assert.equal(gardeeALaSuppression(lien), false);
  assert.deepEqual(lienFermeParVous({ envoi_miya: "acces", portail: "Plateforme Gamma", factures: ["f1"], ferme_auto: true, raison: "x", ferme_le: "2026-12-20" }),
    { envoi_miya: "acces", portail: "Plateforme Gamma", factures: ["f1"] });
});

test("supprimerTache (la corbeille) passe par la règle ; le bouton reste le même", async () => {
  const code = lire("app/espace/actions.ts");
  const corps = code.slice(code.indexOf("export async function supprimerTache("), code.indexOf("export async function supprimerDoublons"));
  assert.match(corps, /await supprimerTacheDuMagasin\(supabase, user\.id, id\);/);
  assert.doesNotMatch(corps, /\.delete\(\)/);
  // L'action elle-même, avec un compte de test
  const { suivreEnvoisMiya } = await serveur();
  const db = base({ missions: [mission({ statut: "terminee", resultat: { etat_envoi: "envoye" } })] });
  await suivreEnvoisMiya(db.client, "o1");
  const f = await faux();
  f.connecter(db.client as SupabaseClient, "o1");
  const { supprimerTache } = await actions();
  await supprimerTache(String(db.lignes("taches")[0].id));
  assert.equal(db.lignes("taches")[0].statut, "fait");
  assert.ok(f.pagesRevalidees().includes("/espace"));
});

// ---------------------------------------------------------------- 3. « Reprendre » une mission de facturation

test("« Reprendre » une mission de facturation arrêtée : la consigne d'envoi seul, la trace, une note ; jamais de nouvelle facture", async () => {
  const f = await faux();
  const { reprendreMission } = await actions();
  for (const statut of ["echec", "annulee", "besoin_humain", "attente_document"]) {
    const db = base({ missions: [mission({ statut })] });
    f.connecter(db.client as SupabaseClient, "o1");
    assert.equal(await reprendreMission("m1"), undefined, statut);
    const m = laMission(db);
    assert.equal(m.statut, "en_attente", statut);
    assert.equal(m.tentatives, 0);
    assert.match(m.instructions, /ENVOI D'UNE FACTURE DÉJÀ FAITE/, statut);
    assert.match(m.instructions, /La facture n° F-900 de ce dossier est déjà faite dans le logiciel du magasin : ne refais jamais de facture/);
    assert.match(m.instructions, /La facture n° F-900 existe déjà : il reste à la déposer sur Plateforme Gamma/);
    assert.equal(m.instructions.split("ENVOI D'UNE FACTURE DÉJÀ FAITE").length, 2, "une seule fois");
    const trace = m.donnees.relance_envoi as Record<string, unknown>;
    assert.equal(trace.par, "opticien");
    assert.equal(trace.facture, "f1");
    assert.equal(trace.portail, "Plateforme Gamma");
    assert.equal(trace.auto, undefined);
    assert.equal(m.donnees.savoir_faire_id, PARCOURS.facturer);
    assert.equal(db.lignes("factures").length, 1);
    assert.deepEqual(db.lignes("observations").map((x) => x.texte),
      ["Vous avez demandé à Miya de relancer l'envoi de la facture n° F-900 sur Plateforme Gamma. Elle ne refait pas la facture : elle la dépose."]);
  }
  // Reprise d'une reprise : la consigne n'est pas écrite deux fois
  const db = base({ missions: [mission()] });
  f.connecter(db.client as SupabaseClient, "o1");
  await reprendreMission("m1");
  Object.assign(laMission(db), { statut: "echec" });
  await reprendreMission("m1");
  assert.equal(laMission(db).instructions.split("ENVOI D'UNE FACTURE DÉJÀ FAITE").length, 2);
  assert.equal(db.lignes("observations").length, 1);
});

test("« Reprendre » refusé, rien d'écrit sur la mission : Miya dit l'avoir déposée, accès manquant ou indiqué non utilisé", async () => {
  const f = await faux();
  const { reprendreMission, relancerMission } = await actions();
  const cas: [string, Parameters<typeof base>[0], string, RegExp][] = [
    ["une autre facturation dit l'avoir déposée", { missions: [mission({ statut: "terminee", resultat: { etat_envoi: "envoye" } }), mission({ id: "m2", created_at: "2026-12-21T08:00:00Z", updated_at: "2026-12-21T09:00:00Z" })] }, "m2",
      /^Miya dit avoir déjà déposé la facture n° F-900 sur Plateforme Gamma : elle ne la redépose jamais\. Vérifiez sur Plateforme Gamma, puis dans le dossier \(onglet Facturation\) cliquez sur « C’est déposé » ou « Pas déposée »\. La mission n'est pas reprise\.$/],
    ["elle-même dit avoir peut-être déposé", { missions: [mission({ statut: "besoin_humain", resultat: { etat_envoi: "attente_verification" } })] }, "m1", /^Miya dit avoir déjà déposé la facture n° F-900/],
    // Son dernier geste attend la vérification de l'opticien : le bon bouton est « J'ai vérifié, reprendre » (l'onglet
    // Facturation montre « Miya attend votre réponse » tant qu'elle attend)
    ["son dernier geste est à vérifier", { missions: [mission({ statut: "besoin_humain", resultat: { etat_envoi: "attente_verification" },
      donnees: { savoir_faire_id: PARCOURS.facturer, reprise: { attente_verification: true } } })] }, "m1",
      /^Miya a peut-être déjà déposé la facture n° F-900 sur Plateforme Gamma à son dernier essai : elle ne la redépose jamais sans vérification\. Vérifiez sur Plateforme Gamma, puis cliquez sur « J’ai vérifié, reprendre » sur la mission \(dans le dossier ou dans Missions\)\. La mission n'est pas reprise\.$/],
    ["accès absent", { acces: [] }, "m1", /^Ajoutez d'abord l'accès Plateforme Gamma dans « Sites & accès » : Miya enverra ensuite la facture n° F-900 elle-même\. La mission n'est pas reprise\.$/],
  ];
  const photo = (db: FausseBase) => JSON.stringify(["missions", "factures", "taches", "observations", "commandes_mission"].map((t) => db.lignes(t)));
  const sansNotes = (db: FausseBase) => JSON.stringify(["missions", "factures", "taches", "commandes_mission"].map((t) => db.lignes(t)));
  for (const [nom, o, id, message] of cas) {
    const db = base(o);
    f.connecter(db.client as SupabaseClient, "o1");
    const avant = photo(db);
    const r = await reprendreMission(id);
    assert.equal(r?.ok, false, nom);
    assert.match(r?.message ?? "", message, nom);
    assert.equal(photo(db), avant, `${nom} : rien n'est écrit`);
    assert.equal(db.ecritures.length, 0, nom);
    // Les formulaires (« Reprendre » des listes) : la même règle ; aucun message ne revient à l'écran, donc Miya dit
    // pourquoi dans la conversation du dossier (une seule fois, même après deux clics) et l'opticien y est mené
    const mission0 = sansNotes(db);
    await assert.rejects(relancerMission(id), versConversation("d1"));
    await assert.rejects(relancerMission(id), versConversation("d1"));
    assert.equal(sansNotes(db), mission0, `${nom} : la mission reste telle quelle`);
    assert.deepEqual(db.lignes("observations").map((x) => [x.auteur, x.texte]), [["ia", r?.message]], nom);
  }
});

test("« Reprendre » : la décision lue en base, mission par mission", async () => {
  const { repriseEnvoiFacture } = await serveur();
  const m1 = mission();
  const lit = (db: FausseBase, m: Record<string, unknown> = m1) => repriseEnvoiFacture(db.client, "o1", m as never);
  // Facture laissée à Miya : consigne d'envoi seul, sur le portail du dossier
  assert.deepEqual(await lit(base()), { genre: "depot", factureId: "f1", numero: "F-900", portail: "Plateforme Gamma" });
  // Payée en partie par le client, ou en retard : toujours à déposer, jamais refaite
  for (const statut of ["payee_partiel", "en_retard"]) {
    assert.deepEqual(await lit(base({ factures: [facture({ statut })] })), { genre: "depot", factureId: "f1", numero: "F-900", portail: "Plateforme Gamma" }, statut);
  }
  // Déjà envoyée (ou payée) : la même garde qu'une nouvelle mission de facturation, jamais une seconde facture (relecture)
  const dejaFaite = /^Une facture a déjà été émise pour ce dossier \(n° F-900\)\. Vérifiez son état dans Miya Finance\. La mission n'est pas reprise\.$/;
  for (const f of [facture({ statut: "payee_partiel" }, { envoi_mutuelle: "envoyee" }), facture({ statut: "payee" })]) {
    const r = await lit(base({ factures: [f] }));
    assert.equal(r.genre, "refus", JSON.stringify(f));
    assert.match((r as { message: string }).message, dejaFaite);
  }
  // Portail où l'opticien facture lui-même, facture pas encore classée : jamais relancée par Miya, mais « ne refais jamais
  // de facture » en tête (envoi seul, sans dépôt)
  assert.deepEqual(await lit(base({ plateforme: "Plateforme Alpha", acces: [] })), { genre: "envoi_seul", numero: "F-900" });
  // Une autre mission de facturation en route : jamais deux missions
  const enRoute = await lit(base({ missions: [m1, mission({ id: "m2", statut: "en_attente", created_at: "2026-12-21T08:00:00Z" })] }));
  assert.equal(enRoute.genre, "refus");
  assert.match((enRoute as { message: string }).message, /^Miya s'en occupe déjà : une autre de ses missions est en route pour la facture n° F-900\./);
  // Une autre mission attend l'opticien
  const attend = await lit(base({ missions: [m1, mission({ id: "m2", statut: "besoin_humain", created_at: "2026-12-21T08:00:00Z" })] }));
  assert.match((attend as { message: string }).message, /^Miya attend votre réponse sur une autre mission pour la facture n° F-900/);
  // Préparée sans envoyer : « C'est bon, envoyer », pas une reprise
  const preparee = await lit(base({ missions: [m1, mission({ id: "m2", statut: "terminee", donnees: { savoir_faire_id: PARCOURS.facturer, sans_envoi: true }, created_at: "2026-12-21T08:00:00Z", updated_at: "2026-12-21T09:00:00Z" })] }));
  assert.match((preparee as { message: string }).message, /« C’est bon, envoyer »/);
  // Accès indiqué « Je ne l'utilise pas » (réponse du magasin)
  const db = base();
  (db.lignes("magasins")[0] as { parametres: Record<string, unknown> }).parametres = { connaissances: { "plateforme-plateforme-gamma.canal": { valeur: "Je ne l'utilise pas" } } };
  const nonUtilise = await lit(db);
  assert.equal(nonUtilise.genre, "refus");
  assert.match((nonUtilise as { message: string }).message, /^Votre accès Plateforme Gamma est indiqué « Je ne l'utilise pas » : changez cette réponse dans « Mes outils »/);
  // Une mission qui n'est pas de facturation (prise en charge) : rien ne change, même si les factures sont illisibles
  const pec = { ...m1, id: "m9", titre: "Demande de prise en charge", donnees: { savoir_faire_id: PARCOURS.vente_pec } };
  assert.deepEqual(await lit(base({ missions: [m1, pec] }), pec), { genre: "libre" });
  const panne = base();
  panne.enPanne.add("factures");
  assert.deepEqual(await lit(panne, pec), { genre: "libre" });
  // Facturation, factures ou missions illisibles : refus (jamais à l'aveugle)
  const r = await lit(panne);
  assert.equal(r.genre, "refus");
  assert.match((r as { message: string }).message, new RegExp(`${PAS_REPRISE.replace(/[.]/g, "\\.")}$`));
  const sansMissions = base();
  sansMissions.enPanne.add("missions");
  assert.equal((await lit(sansMissions)).genre, "refus");
  // Sans dossier : rien de plus
  assert.deepEqual(await lit(base(), { ...m1, dossier_id: null }), { genre: "libre" });
});

test("« Reprendre » (décision pure) : la facture de la mission d'abord ; refus avant tout dépôt", () => {
  const etat = (cas: EtatEnvoi["cas"], missionId: string | null, portail: string | null = "Plateforme Gamma"): EtatEnvoi => ({
    cas, portail, mission: missionId ? { id: missionId, dossier_id: "d1", statut: "echec", type: "executer_savoir_faire" } : null,
    libelle: "", detail: "", action: "", bouton: null,
  });
  const f = (factureId: string, numero: string, e: FactureReprise["etat"]): FactureReprise => ({ factureId, numero, etat: e });
  assert.deepEqual(repriseEnvoi([], "m1"), { genre: "libre" });
  assert.deepEqual(repriseEnvoi([f("f1", "F-1", null)], "m1"), { genre: "libre" });
  assert.deepEqual(repriseEnvoi([f("f1", "F-1", etat("a_envoyer", "m0")), f("f2", "F-2", etat("a_envoyer", "m1"))], "m1"),
    { genre: "depot", factureId: "f2", numero: "F-2", portail: "Plateforme Gamma" });
  assert.deepEqual(repriseEnvoi([f("f1", "F-1", etat("a_envoyer", null, null))], "m1"), { genre: "depot", factureId: "f1", numero: "F-1", portail: null });
  // Un refus sur une facture du dossier l'emporte
  assert.equal(repriseEnvoi([f("f1", "F-1", etat("a_envoyer", "m1")), f("f2", "F-2", etat("a_verifier", "m0"))], "m1").genre, "refus");
  assert.equal(repriseEnvoi([f("f1", "F-1", undefined)], "m1").genre, "refus");
  // En route ou en attente : la mission reprise elle-même ne se bloque pas
  assert.deepEqual(repriseEnvoi([f("f1", "F-1", etat("attend_opticien", "m1"))], "m1"), { genre: "libre" });
  assert.equal(repriseEnvoi([f("f1", "F-1", etat("attend_opticien", "m2"))], "m1").genre, "refus");
  const nonUtilise = repriseEnvoi([f("f1", "F-1", { ...etat("acces_manquant", "m1"), accesMotif: "non_utilise" })], "m1");
  assert.match((nonUtilise as { message: string }).message, /^Votre accès Plateforme Gamma est indiqué « Je ne l'utilise pas »/);
  const verifier = repriseEnvoi([f("f1", "F-1", etat("a_verifier", "m1", null))], "m1");
  assert.match((verifier as { message: string }).message, /^Miya dit avoir déjà déposé la facture n° F-1 : elle ne la redépose jamais\. Vérifiez sur le portail/);
});

test("« Reprendre » sur l'écran de la mission : le refus s'affiche ; le chemin de la reprise est celui de « Relancer l'envoi »", () => {
  const code = lire("app/espace/actions.ts");
  const corps = code.slice(code.indexOf("export async function reprendreMission("), code.indexOf("export async function relancerMission("));
  // Le refus avant toute écriture
  const refus = corps.indexOf('if (envoi.genre === "refus") return { ok: false, message: envoi.message, dossierId: (m.dossier_id as string | null) ?? null };');
  assert.ok(refus > 0);
  assert.ok(refus < corps.indexOf(".update("));
  assert.ok(corps.indexOf("await repriseEnvoiFacture(supabase, m.owner_id as string, m)") < refus);
  // La consigne après les sites du dossier et la règle du portail, la trace dans les données
  assert.ok(corps.indexOf("instructionsALaReprise(envoi, instructionsPortail)") > corps.indexOf("await instructionsSitesALaReprise("));
  assert.match(corps, /donneesALaReprise\(envoi, donneesReprise \?\? donneesLues, new Date\(\)\.toISOString\(\)\)/);
  // Les formulaires gardent relancerMission, qui passe par la même reprise (un refus : la note de Miya, puis le dossier)
  assert.match(code, /export async function relancerMission\(id: string\): Promise<void> \{\n  const refus = await reprendreMission\(id\);\n  if \(refus\?\.dossierId\) await direLeRefus\(refus\.dossierId, refus\.message\);\n\}/);
  const ecran = lire("components/MissionDirect.tsx");
  assert.match(ecran, /const refus = await reprendreMission\(id\);\n\s+if \(refus\) setErreurCommande\(refus\.message\);/);
});

// ---------------------------------------------------------------- 4. Payée en partie, en retard : envoi seul

test("double facture : émise, en retard ou payée en partie, envoi à faire → envoi seul ; déjà envoyée → refus", () => {
  const d = (statut: string, details: Record<string, unknown> = { envoi_mutuelle: "a_faire" }) => ({ numero: "F-TEST-5", statut, details });
  for (const statut of ["emise", "en_retard", "payee_partiel"]) {
    const r = decisionDoubleFacture([d(statut)]);
    assert.equal(r.genre, "envoi_seul", statut);
    assert.match((r as { consigne: string }).consigne, /ne refais jamais de facture/);
    assert.equal(factureAEnvoyerParMiya(d(statut)), true);
  }
  // Payée en partie mais déjà envoyée (ou déposée) : jamais refaite, jamais redéposée
  for (const f of [d("payee_partiel", { envoi_mutuelle: "envoyee" }), d("en_retard", { envoi_mutuelle: "envoyee" }), d("payee", { envoi_mutuelle: "a_faire" }), d("envoyee"), d("payee_partiel", {})]) {
    assert.equal(decisionDoubleFacture([f]).genre, "refus", JSON.stringify(f));
    assert.equal(factureAEnvoyerParMiya(f), false);
  }
  // Deux factures, l'une déjà envoyée : refus (jamais de facture à l'aveugle)
  assert.equal(decisionDoubleFacture([d("payee_partiel"), d("emise", { envoi_mutuelle: "envoyee" })]).genre, "refus");
  // Portail où l'opticien facture lui-même : son étape, même payée en partie
  const portail = decisionDoubleFacture([d("payee_partiel", { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Plateforme Exemple" } })]);
  assert.match((portail as { message: string }).message, /Il reste à la facturer vous-même sur Plateforme Exemple/);
  // « À envoyer par Miya » suit la même règle
  assert.equal(factureLaisseeAMiya({ dossier_id: "d1", ...d("payee_partiel") }), true);
  assert.equal(factureLaisseeAMiya({ dossier_id: "d1", ...d("payee_partiel", { envoi_mutuelle: "envoyee" }) }), false);
  assert.equal(factureLaisseeAMiya({ dossier_id: null, ...d("emise") }), false);
});

test("« C’est bon, envoyer » d'une facture payée en partie : envoi seul reconnu sans contournement local", async () => {
  const code = lire("lib/envoi-apres-preparation.ts");
  assert.match(code, /decisionDoubleFacture\(lues\)/);
  assert.doesNotMatch(code, /statut: "emise" \}/);
  const { lireContexteEnvoi } = await import("../lib/envoi-apres-preparation");
  const m = { id: "m1", statut: "terminee", type: "executer_savoir_faire", titre: "Facturation", instructions: "", donnees: { savoir_faire_id: PARCOURS.facturer, sans_envoi: true }, resultat: {}, dossier_id: "d1" };
  for (const [statut, envoi, attendu] of [["payee_partiel", "a_faire", "F-900"], ["en_retard", "a_faire", "F-900"], ["payee_partiel", "envoyee", undefined]] as const) {
    const db = base({ factures: [facture({ statut }, { envoi_mutuelle: envoi })] });
    const c = await lireContexteEnvoi(db.client, "o1", m as never);
    assert.equal(c.envoiSeul, attendu, `${statut} ${envoi}`);
  }
});
