// L'opticien change l'étape à la main : les faits du moment sont comptés comme vus (lib/etape-manuelle.ts), le suivi de
// l'étape ne revient pas sur son choix avec eux ; un fait nouveau le peut encore. Données 100 % fictives.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { champsAvecFaitsDuMoment, facturesAvecPaiements } from "../lib/etape-manuelle";
import { CLE_ETAPE_SUIVIE, etapeSelonFaits, faitsVus } from "../lib/etape-suivie";

const MAINTENANT = new Date("2027-01-10T09:00:00.000Z");

test("étape à la main : les faits du moment rejoignent etape_suivie.vus, par fusion", () => {
  const avant = { mutuelle: "MUTUELLE FICTIVE", numero_commande: "CMD-1", [CLE_ETAPE_SUIVIE]: { vus: ["pec:p0:accordee"], le: "2027-01-01T00:00:00Z" }, vente: { choix: "pec" } };
  const c = champsAvecFaitsDuMoment(avant, {
    pecs: [{ id: "p0", statut: "accordee" }, { id: "p1", statut: "envoyee", details: { etat_envoi: "envoye" } }],
    factures: [{ id: "f1", numero: "F-9", statut: "emise", details: { numero_logiciel: "F-9" }, created_at: "2027-01-08T10:00:00Z" }],
  }, MAINTENANT);
  assert.deepEqual(faitsVus(c), ["pec:p0:accordee", "pec:p1:envoyee", "commande:n:CMD-1", "facture:f1"]);
  assert.equal((c[CLE_ETAPE_SUIVIE] as { le: string }).le, MAINTENANT.toISOString());
  // Le reste du dossier ne bouge pas
  assert.equal(c.mutuelle, "MUTUELLE FICTIVE");
  assert.deepEqual(c.vente, { choix: "pec" });
  // Remis à « Devis » à la main : la commande et la facture déjà là ne le font plus avancer
  assert.equal(etapeSelonFaits({ etape: "devis", champs: c, pecs: [{ id: "p1", statut: "envoyee" }], factures: [{ id: "f1", numero: "F-9", statut: "emise", details: { numero_logiciel: "F-9" } }] }), null);
  // Un fait nouveau (commande reçue) le peut encore
  const r = etapeSelonFaits({ etape: "devis", champs: { ...c, statut_commande: "Reçue" } });
  assert.equal(r?.etape, "a_facturer");
});

test("étape à la main : dossier sans champs, rien de connu", () => {
  const c = champsAvecFaitsDuMoment(null, {}, MAINTENANT);
  assert.deepEqual(c, { [CLE_ETAPE_SUIVIE]: { vus: [], le: MAINTENANT.toISOString() } });
});

test("étape à la main : une facture payée prend la date de son dernier paiement", () => {
  const f = facturesAvecPaiements([{ id: "f1", statut: "payee" }, { id: "f2", statut: "emise" }], [
    { facture_id: "f1", date_paiement: "2027-01-03", created_at: "2027-01-03T10:00:00Z" },
    { facture_id: "f1", date_paiement: "2027-01-06", created_at: "2027-01-06T10:00:00Z" },
    { facture_id: 3 },
  ]);
  assert.deepEqual(f, [{ id: "f1", statut: "payee", payee_le: "2027-01-06", paiement_le: "2027-01-06T10:00:00Z" }, { id: "f2", statut: "emise" }]);
  assert.deepEqual(faitsVus(champsAvecFaitsDuMoment({}, { factures: f }, MAINTENANT)), ["facture:f1", "paiement:f1"]);
});

test("code : changerEtape compte les faits dans la même mise à jour que l'étape, lectures limitées au magasin", () => {
  const actions = readFileSync(new URL("../app/espace/actions.ts", import.meta.url), "utf8");
  const changer = actions.slice(actions.indexOf("export async function changerEtape"), actions.indexOf("/** Glisser-déposer sur le tableau"));
  assert.match(changer, /faitsPourEtapeManuelle\(supabase, user\.id, id\)/);
  // Les faits sont lus avant les champs : la lecture des champs précède immédiatement leur écriture
  assert.ok(changer.indexOf("faitsPourEtapeManuelle(") < changer.indexOf('select("etape, champs")'));
  assert.match(changer, /champsAvecFaitsDuMoment\(venteNotee \?\? d\.champs, faits, new Date\(\)\)/);
  assert.match(changer, /update\(\{ etape, \.\.\.\(champs \? \{ champs \} : \{\}\)/);
  // Le texte de correction reste le même
  assert.match(changer, /corrigerMiya\(supabase, user\.id, id, "Étape"/);
  const serveur = readFileSync(new URL("../lib/etape-manuelle-serveur.ts", import.meta.url), "utf8");
  assert.match(serveur, /from\("prises_en_charge"\)\.select\("id, statut, numero_pec, details, updated_at"\)\.eq\("dossier_id", dossierId\)\.eq\("owner_id", ownerId\)/);
  assert.match(serveur, /from\("factures"\)\.select\("id, numero, statut, details, created_at"\)\.eq\("dossier_id", dossierId\)\.eq\("owner_id", ownerId\)/);
  assert.match(serveur, /from\("paiements"\)\.select\("facture_id, date_paiement, created_at"\)\.eq\("owner_id", ownerId\)/);
});
