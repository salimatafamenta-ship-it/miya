// Le passage qui classe les factures dans « À facturer sur les plateformes » (lib/classement-portail-passage.ts) :
// jamais de facture créée, une seule note, idempotent, rien pour un arrêt de mission, échéance retirée avant le dépôt,
// vérification dans la liste (même condition que la page), tâche sans doublon si la facture n'y est pas.
// Base en mémoire (tests/faux-db-classement.ts), noms et numéros inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CONDITION_LISTE, dansLaListe, infosLignes, passageClassement } from "../lib/classement-portail-passage";
import { FausseBase } from "./faux-db-classement";

const OPTICIEN = "L'opticien facture lui-même sur le portail";
const CATALOGUE = {
  plateformes_tp: [
    { id: "pa", nom: "Plateforme Alpha", owner_id: null },
    { id: "pc", nom: "Plateforme Gamma", owner_id: null },
  ],
  mutuelles: [{ id: "ma", nom: "Mutuelle Une", owner_id: null, url: null, domaines: null }],
  cartes_catalogue: [
    { id: "c1", plateforme_id: "pa", mutuelle_id: null, reponses: { facturation_portail: OPTICIEN } },
    { id: "c2", plateforme_id: "pc", mutuelle_id: null, reponses: { reglement: "En déposant la facture sur le portail" } },
    { id: "c3", plateforme_id: null, mutuelle_id: "ma", reponses: { via: "Plateforme Alpha" } },
  ],
};
const facture = (id: string, p: Record<string, unknown> = {}, details: Record<string, unknown> = {}) => ({
  id, owner_id: "o1", dossier_id: "d1", numero: `77${id.slice(-2)}`, statut: "emise", date_emission: "2026-12-20", echeance: "2027-01-19",
  part_mutuelle: 120, montant_ttc: 300, montant_paye: 0, created_at: "2026-12-20T10:00:00Z",
  details: { source: "logiciel", numero_logiciel: `77${id.slice(-2)}`, envoi_mutuelle: "a_faire", mission_id: "m1", ...details }, ...p,
});
function base(o: { plateforme?: string; mission?: Record<string, unknown>; factures?: Record<string, unknown>[]; pecs?: Record<string, unknown>[] } = {}) {
  return new FausseBase({
    ...CATALOGUE,
    dossiers: [{ id: "d1", owner_id: "o1", champs: { mutuelle: "Mutuelle Une" } }, { id: "d2", owner_id: "o2", champs: { mutuelle: "Mutuelle Une" } }],
    prises_en_charge: o.pecs ?? [{ owner_id: "o1", dossier_id: "d1", organisme: "Mutuelle Une", plateforme: o.plateforme ?? "Plateforme Alpha", numero_pec: "AC-0001", statut: "accordee", montant_accorde: 120, created_at: "2026-12-10" }],
    missions: [{ id: "m1", owner_id: "o1", dossier_id: "d1", statut: "terminee", type: "executer_savoir_faire", titre: "Facturation", donnees: {}, resultat: { ok: true }, updated_at: "2026-12-20", ...o.mission }],
    factures: o.factures ?? [facture("f01")],
    observations: [], taches: [],
  });
}

test("règle de la fiche « l'opticien facture lui-même » : classée, échéance retirée, une note, dans la liste", async () => {
  const db = base();
  const r = await passageClassement(db.client, "o1");
  assert.deepEqual(r.classees.map((x) => [x.numero, x.plateforme, x.raison]), [["7701", "Plateforme Alpha", "opticien"]]);
  assert.deepEqual(r.absentes, []);
  const f = db.lignes("factures")[0] as { echeance: unknown; details: Record<string, unknown> };
  assert.equal(f.echeance, null);
  assert.equal(f.details.transmission, "portail_opticien");
  assert.equal((f.details.portail as Record<string, unknown>).plateforme, "Plateforme Alpha");
  assert.equal((f.details.portail as Record<string, unknown>).fiche, "p:pa");
  assert.equal((f.details.portail as Record<string, unknown>).accord, "AC-0001");
  assert.equal(f.details.envoi_mutuelle, "a_faire");
  assert.deepEqual([...(await dansLaListe(db.client, "o1", ["f01"]) ?? [])], ["f01"]);
  const notes = db.lignes("observations").map((x) => x.texte);
  assert.deepEqual(notes, ["Facture n° 7701 : à déposer par vous sur Plateforme Alpha (la fiche de ce portail dit que c'est vous qui facturez). Elle est dans « À facturer sur les plateformes »."]);
  assert.equal(db.lignes("factures").length, 1);
  assert.equal(db.lignes("taches").length, 0);
  // Idempotent : un second passage n'écrit rien
  const avant = db.ecritures.length;
  const r2 = await passageClassement(db.client, "o1");
  assert.equal(r2.classees.length, 0);
  assert.equal(db.ecritures.length, avant);
});

test("mission arrêtée (échec, aide demandée, annulée) sur un portail où Miya dépose : jamais classée, seule l'échéance part", async () => {
  for (const statut of ["echec", "besoin_humain", "annulee"]) {
    const db = base({ plateforme: "Plateforme Gamma", mission: { statut } });
    const r = await passageClassement(db.client, "o1");
    assert.equal(r.classees.length, 0, statut);
    assert.match(r.laissees[0].motif, /Miya/);
    const f = db.lignes("factures")[0] as { echeance: unknown; details: Record<string, unknown> };
    assert.equal(f.details.transmission, undefined);
    assert.equal(f.echeance, null);
    assert.equal(db.lignes("observations").length, 0);
  }
});

test("préparée par Miya sans envoyer : classée « préparée » ; envoi confié à Miya ensuite : sort de la liste", async () => {
  const db = base({ plateforme: "Plateforme Gamma", mission: { sans_envoi: true, donnees: { sans_envoi: true } } });
  const r = await passageClassement(db.client, "o1");
  assert.deepEqual(r.classees.map((x) => x.raison), ["preparee"]);
  const infos = await infosLignes(db.client, "o1", ["f01"]);
  assert.equal(infos.get("f01")?.preparee, "Préparée par Miya, pas encore déposée");
  assert.equal(infos.get("f01")?.accord, null);
  // L'opticien clique « Envoyer » : la même mission repart, sans « Préparer sans envoyer »
  const m = db.lignes("missions")[0];
  Object.assign(m, { statut: "en_attente", sans_envoi: null, donnees: {} });
  await passageClassement(db.client, "o1");
  const f = db.lignes("factures")[0] as { details: Record<string, unknown> };
  assert.equal(f.details.transmission, undefined);
  assert.deepEqual([...(await dansLaListe(db.client, "o1", ["f01"]) ?? [])], []);
  // Pendant que la mission est en route, elle n'est pas reclassée
  const r3 = await passageClassement(db.client, "o1");
  assert.equal(r3.classees.length, 0);
  assert.equal(db.lignes("observations").length, 1);
});

test("rattrapage en lecture seule : la liste de ce qui serait classé et laissé, rien d'écrit", async () => {
  const db = base({ factures: [facture("f01"), facture("f02", { statut: "brouillon" }), facture("f03", {}, { envoi_mutuelle: "envoyee" })] });
  const r = await passageClassement(db.client, "o1", null, { ecrire: false });
  assert.deepEqual(r.classees.map((x) => x.id), ["f01"]);
  assert.equal(r.echeancesRetirees, 1);
  assert.equal(db.ecritures.length, 0);
});

test("chaque magasin chez soi : la facture d'un autre magasin n'est pas touchée", async () => {
  const db = base({ factures: [facture("f01"), facture("f09", { owner_id: "o2", dossier_id: "d2" })] });
  await passageClassement(db.client, "o1");
  const autre = db.lignes("factures").find((x) => x.id === "f09") as { echeance: unknown; details: Record<string, unknown> };
  assert.equal(autre.details.transmission, undefined);
  assert.equal(autre.echeance, "2027-01-19");
});

test("classée mais absente de la liste : reclassée, puis note, tâche sans doublon et résultat de la mission", async () => {
  const db = base();
  db.perdreUpdate = (t, maj) => t === "factures" && !!(maj.details as Record<string, unknown> | undefined)?.transmission;
  const r = await passageClassement(db.client, "o1");
  assert.deepEqual(r.absentes, ["f01"]);
  const taches = db.lignes("taches");
  assert.equal(taches.length, 1);
  assert.equal(taches[0].titre, "Facture n° 7701 à déposer sur Plateforme Alpha : elle n'apparaît pas dans À facturer sur les plateformes");
  const m = db.lignes("missions")[0] as { resultat: Record<string, unknown> };
  assert.equal((m.resultat.liste_a_facturer as Record<string, unknown>).present, false);
  assert.equal(m.resultat.ok, true);
  const notes = db.lignes("observations").length;
  await passageClassement(db.client, "o1");
  assert.equal(db.lignes("taches").length, 1);
  assert.deepEqual(db.lignes("observations").map((x) => x.texte).slice(notes), []);
  assert.equal(db.lignes("observations").length, notes);
});

test("accord connu, part mutuelle différente au centime : « Écart de … avec l'accord » dans la note et la liste", async () => {
  const db = base({ factures: [facture("f01", { part_mutuelle: 118.5 })] });
  await passageClassement(db.client, "o1");
  assert.match(String(db.lignes("observations")[0].texte), /Écart de 1,50\s€ avec l'accord\.$/);
  const infos = await infosLignes(db.client, "o1", ["f01"]);
  assert.match(infos.get("f01")?.accord?.texte ?? "", /^Écart de 1,50\s€ avec l'accord$/);
});

test("la vérification relit la liste avec la même condition que la page (lireAFacturer)", () => {
  const source = readFileSync(new URL("../lib/liste-facturer-plateformes-serveur.ts", import.meta.url), "utf8");
  assert.match(source, /\.eq\("details->>transmission", TRANSMISSION_PORTAIL_OPTICIEN\)\.eq\("details->>envoi_mutuelle", "a_faire"\)/);
  assert.ok(source.includes(`.not("statut", "in", "${CONDITION_LISTE.statutsExclus}")`));
  assert.equal(CONDITION_LISTE.transmission, "portail_opticien");
  assert.equal(CONDITION_LISTE.envoi, "a_faire");
});
