// Un dossier dont la facture reste « à facturer par vous sur X » n'est jamais passé « Clos » par Miya, et « Faire une
// facture » ne crée pas un second dossier à côté d'un dossier clos dont la facture est en cours (lib/dossier-clos-garde.ts,
// lib/dossier-clos-serveur.ts). Noms, numéros et montants inventés ; base fictive en mémoire.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ETAPES_FERMEES, factureAFacturerSurPortail, factureEnCours, facturesEnTexte, phraseClosCaches, refusDossierClos, refusFermeture,
} from "../lib/dossier-clos-garde";
import { dossierDuClient } from "../lib/dossier-clos-serveur";

const portail = (numero: string, plateforme: string, o: Record<string, unknown> = {}) => ({
  numero, statut: "emise", created_at: "2026-12-20T10:00:00Z",
  details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme } }, ...o,
});

test("fermer : « Clos » ou « Sans suite » refusé tant qu'une facture reste à facturer sur une plateforme", () => {
  assert.deepEqual(ETAPES_FERMEES, ["clos", "sans_suite"]);
  const f = [portail("9001", "Mutuelle Exemple")];
  for (const etape of ["clos", "sans_suite"]) {
    assert.equal(refusFermeture(etape, f),
      "La facture n° 9001 est encore à facturer sur Mutuelle Exemple : je laisse le dossier ouvert. Quand ce sera fait, cliquez sur « Facturé sur Mutuelle Exemple » dans « À facturer sur les plateformes ».");
  }
  // Toute autre étape passe comme avant
  for (const etape of ["facture", "paye", "commande", null, undefined]) assert.equal(refusFermeture(etape, f), null, String(etape));
  // Facture faite sur la plateforme, annulée, brouillon, ou envoyée par courriel : rien n'empêche de fermer
  assert.equal(refusFermeture("clos", [portail("9001", "Mutuelle Exemple", { details: { envoi_mutuelle: "envoyee", transmission: "portail_opticien", portail: { plateforme: "Mutuelle Exemple" } } })]), null);
  assert.equal(refusFermeture("clos", [portail("9001", "Mutuelle Exemple", { statut: "annulee" })]), null);
  assert.equal(refusFermeture("clos", [portail("9001", "Mutuelle Exemple", { statut: "brouillon" })]), null);
  assert.equal(refusFermeture("clos", [{ numero: "9002", statut: "emise", details: { envoi_mutuelle: "a_faire" } }]), null);
  assert.equal(refusFermeture("clos", []), null);
  // La plus récente est nommée ; sans numéro, la phrase reste correcte
  assert.deepEqual(factureAFacturerSurPortail([portail("9001", "Plateforme A"), portail("9003", "Plateforme B", { created_at: "2026-12-22T10:00:00Z" })]),
    { numero: "9003", plateforme: "Plateforme B" });
  assert.match(refusFermeture("clos", [portail("", "Plateforme A")]) ?? "", /^Une facture de ce dossier est encore à facturer sur Plateforme A/);
});

test("conversation : la ligne « Factures » dit ce qui reste à facturer, sans les factures annulées", () => {
  assert.equal(facturesEnTexte([]), "aucune");
  assert.equal(facturesEnTexte([portail("9001", "Mutuelle Exemple"), { numero: "9000", statut: "annulee" }, { numero: "8999", statut: "payee" }]),
    "n° 9001 (emise) · encore à facturer sur Mutuelle Exemple par l'opticien ; n° 8999 (payee)");
});

test("facture en cours d'un dossier clos : émise et pas encore payée ; une vente payée n'en a pas", () => {
  assert.deepEqual(factureEnCours([portail("9001", "Mutuelle Exemple")]), { numero: "9001", plateforme: "Mutuelle Exemple" });
  for (const statut of ["emise", "envoyee", "payee_partiel", "en_retard"]) {
    assert.deepEqual(factureEnCours([{ numero: "9004", statut }]), { numero: "9004", plateforme: null }, statut);
  }
  for (const statut of ["payee", "annulee", "brouillon"]) assert.equal(factureEnCours([{ numero: "9004", statut }]), null, statut);
  assert.equal(refusDossierClos(" EXEMPLE Client ", { numero: "9001", plateforme: "Mutuelle Exemple" }),
    "Le dossier EXEMPLE Client est clos et a déjà la facture n° 9001, encore à facturer sur Mutuelle Exemple. Aucune nouvelle facture n'a été préparée. " +
    "Pour une nouvelle vente à ce client, passez par « Nouvelle vente » : Miya ouvre un nouveau dossier. Rouvrez l'ancien dossier seulement pour finir sa facture en cours.");
  // Le chemin qui marche pour une 2e vente est dit ; rouvrir l'ancien dossier n'est proposé que pour finir sa facture
  assert.doesNotMatch(refusDossierClos("EXEMPLE Client", { numero: "9001", plateforme: null }), /si une autre facture est vraiment nécessaire/);
  assert.match(refusDossierClos("EXEMPLE Client", { numero: "", plateforme: null }), /a déjà une facture\. Aucune/);
});

test("liste « Dossiers » : la phrase qui signale les dossiers clos cachés par une recherche", () => {
  assert.equal(phraseClosCaches(0, true), "");
  assert.equal(phraseClosCaches(Number.NaN, true), "");
  assert.equal(phraseClosCaches(1, true), "1 dossier clos ou sans suite correspond à votre recherche. Il est caché dans la liste des dossiers en cours.");
  assert.equal(phraseClosCaches(3, false), "3 dossiers clos ou sans suite correspondent aussi à votre recherche. Ils sont cachés dans la liste des dossiers en cours.");
});

type Ligne = Record<string, unknown>;
/** Base fictive : select, eq / in / ilike (sans joker, sans casse) / is null, order, limit ; journal des lectures. */
function base(tables: Record<string, Ligne[]>, o: { erreur?: string } = {}) {
  const lectures: { table: string; filtres: [string, unknown][] }[] = [];
  return {
    lectures,
    db: {
      from(table: string) {
        const filtres: [string, unknown][] = [];
        const tests: ((l: Ligne) => boolean)[] = [];
        lectures.push({ table, filtres });
        const q = {
          select: () => q,
          eq: (c: string, v: unknown) => { filtres.push([c, v]); tests.push((l) => l[c] === v); return q; },
          in: (c: string, v: unknown[]) => { filtres.push([c, v]); tests.push((l) => v.includes(l[c])); return q; },
          ilike: (c: string, v: string) => { filtres.push([c, v]); const m = v.replace(/\\(.)/g, "$1").toLowerCase(); tests.push((l) => String(l[c]).toLowerCase() === m); return q; },
          is: (c: string, v: unknown) => { filtres.push([c, v]); tests.push((l) => (l[c] ?? null) === v); return q; },
          order: () => q, limit: () => q,
          then: (ok: (r: unknown) => unknown) => Promise.resolve(o.erreur === table ? { data: null, error: { message: "panne" } }
            : { data: (tables[table] ?? []).filter((l) => tests.every((t) => t(l))), error: null }).then(ok),
        };
        return q;
      },
    } as unknown as SupabaseClient,
  };
}

const M = "magasin-1";
const dossier = (id: string, etape: string, o: Ligne = {}) => ({ id, owner_id: M, titre: "EXEMPLE Client", etape, parent_id: null, supprime_le: null, ...o });

test("« Faire une facture » par nom : un dossier ouvert est pris comme avant (les clos sont ignorés)", async () => {
  const { db } = base({ dossiers: [dossier("d-clos", "clos"), dossier("d-ouvert", "facture"), dossier("d-sans", "sans_suite")] });
  // Le premier dossier non clos, dans l'ordre lu (le plus récent d'abord) ; « Sans suite » compte comme avant
  assert.deepEqual(await dossierDuClient(db, M, "exemple client"), { id: "d-ouvert", refus: null, erreur: false });
  const { db: db2 } = base({ dossiers: [dossier("d-sans", "sans_suite")] });
  assert.deepEqual(await dossierDuClient(db2, M, "EXEMPLE Client"), { id: "d-sans", refus: null, erreur: false });
});

test("« Faire une facture » par nom : le seul dossier est clos avec une facture en cours → refus qui le nomme", async () => {
  const { db, lectures } = base({
    dossiers: [dossier("d-clos", "clos")],
    factures: [{ owner_id: M, dossier_id: "d-clos", ...portail("9001", "Mutuelle Exemple") }],
  });
  const r = await dossierDuClient(db, M, "EXEMPLE Client");
  assert.equal(r.id, null);
  assert.equal(r.erreur, false);
  assert.match(r.refus ?? "", /^Le dossier EXEMPLE Client est clos et a déjà la facture n° 9001, encore à facturer sur Mutuelle Exemple\./);
  // Toutes les lectures sont limitées au magasin
  for (const l of lectures) assert.ok(l.filtres.some(([c, v]) => c === "owner_id" && v === M), l.table);
});

test("« Faire une facture » par nom : dossier clos payé, d'un autre magasin, ou absent → nouveau dossier comme avant", async () => {
  const paye = base({ dossiers: [dossier("d-clos", "clos")], factures: [{ owner_id: M, dossier_id: "d-clos", numero: "9001", statut: "payee" }] });
  assert.deepEqual(await dossierDuClient(paye.db, M, "EXEMPLE Client"), { id: null, refus: null, erreur: false });
  const autre = base({ dossiers: [dossier("d-x", "clos", { owner_id: "autre" })], factures: [{ owner_id: "autre", dossier_id: "d-x", ...portail("9001", "Mutuelle Exemple") }] });
  assert.deepEqual(await dossierDuClient(autre.db, M, "EXEMPLE Client"), { id: null, refus: null, erreur: false });
  // Facture d'un autre magasin rattachée au même identifiant : jamais lue
  const croise = base({ dossiers: [dossier("d-clos", "clos")], factures: [{ owner_id: "autre", dossier_id: "d-clos", ...portail("9001", "Mutuelle Exemple") }] });
  assert.deepEqual(await dossierDuClient(croise.db, M, "EXEMPLE Client"), { id: null, refus: null, erreur: false });
  assert.deepEqual(await dossierDuClient(base({}).db, M, "  "), { id: null, refus: null, erreur: false });
  // Corbeille et sous-dossiers ne comptent pas
  const corbeille = base({ dossiers: [dossier("d-c", "facture", { supprime_le: "2026-12-01" }), dossier("d-s", "facture", { parent_id: "d-p" })] });
  assert.deepEqual(await dossierDuClient(corbeille.db, M, "EXEMPLE Client"), { id: null, refus: null, erreur: false });
});

test("« Faire une facture » par nom : lecture impossible → erreur (jamais de facture à l'aveugle)", async () => {
  assert.equal((await dossierDuClient(base({ dossiers: [dossier("d", "clos")] }, { erreur: "dossiers" }).db, M, "EXEMPLE Client")).erreur, true);
  assert.equal((await dossierDuClient(base({ dossiers: [dossier("d", "clos")] }, { erreur: "factures" }).db, M, "EXEMPLE Client")).erreur, true);
});

test("branchements : la conversation, l'assistant « Faire une facture » et la liste des dossiers", () => {
  const lire = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  const com = lire("lib/agents/commentaire.ts");
  // L'étape demandée passe par le refus avant l'écriture ; les factures sont relues dans ce magasin
  assert.match(com, /const refusEtape = etapeDemandee && ETAPES_FERMEES\.includes\(etapeDemandee\) \? await refusDeFermer\(etapeDemandee\) : null;/);
  assert.match(com, /const nouvelleEtape = refusEtape \? null : etapeDemandee;/);
  assert.ok(com.indexOf("const nouvelleEtape = refusEtape") < com.indexOf("ecrireSurChampsRelus(db, ownerId, dossierId"));
  assert.match(com, /from\("factures"\)\.select\("numero, statut, details, created_at"\)\.eq\("dossier_id", dossierId\)\.eq\("owner_id", ownerId\)/);
  // La consigne de Miya : arrêter une mission ne change jamais l'étape, et jamais « Clos » avec une facture à facturer
  assert.match(com, /Arrêter une mission ne change JAMAIS l'étape du dossier/);
  assert.match(com, /Jamais « Clos » ni « Sans suite » pour un dossier dont une facture est encore « à facturer sur » une plateforme/);
  assert.match(com, /"pause_mission"\]\)/);
  const run = lire("lib/agents/run.ts");
  assert.match(run, /const trouve = await dossierDuClient\(db, ownerId, input\.client\);/);
  assert.match(run, /else if \(operationSensible === "facturation" && trouve\.refus\) return \{ ok: false, agentId, error: trouve\.refus \};/);
  assert.ok(run.indexOf("dossierDuClient(db, ownerId, String(output.client_dossier))") < run.indexOf("const dossierId = await dossierPour("));
  const page = lire("app/espace/dossiers/page.tsx");
  assert.match(page, /compterClosCaches\(supabase, user\.id, filtres\)/);
  assert.match(page, /href=\{lien\(\{ clos: "1" \}\)\}/);
});
