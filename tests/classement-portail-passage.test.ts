// Le passage qui classe les factures dans « À facturer sur les plateformes » (lib/classement-portail-passage.ts) :
// jamais de facture créée, une seule note, idempotent, rien pour un arrêt de mission, échéance retirée avant le dépôt,
// vérification dans la liste (même condition que la page), tâche sans doublon si la facture n'y est pas.
// Base en mémoire (tests/faux-db-classement.ts), noms et numéros inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CONDITION_LISTE, dansLaListe, infosLignes, passageClassement } from "../lib/classement-portail-passage";
import { blocageMission, missionReglee, prochaineAction } from "../lib/fiche-dossier";
import { marquerMissionReglee } from "../lib/missions-reglees";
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
    mutuelle_plateformes: [], observations: [], taches: [],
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

test("préparée sans envoyer sur un portail où Miya dépose : jamais dans la liste ; une ancienne classée « préparée » revient à Miya", async () => {
  const db = base({ plateforme: "Plateforme Gamma", mission: { sans_envoi: true, donnees: { sans_envoi: true } } });
  const r = await passageClassement(db.client, "o1");
  assert.equal(r.classees.length, 0);
  assert.match(r.laissees[0].motif, /préparée sans envoyer/);
  // Une facture classée « préparée » par la version précédente de ce lot : remise à Miya, une note, plus dans la liste
  const ancienne = facture("f02", {}, { transmission: "portail_opticien", portail: { plateforme: "Plateforme Gamma" }, classement: { raison: "preparee", par: "miya", note: true } });
  const db2 = base({ plateforme: "Plateforme Gamma", mission: { sans_envoi: true, donnees: { sans_envoi: true } }, factures: [ancienne] });
  const r2 = await passageClassement(db2.client, "o1");
  assert.deepEqual(r2.remises.map((x) => x.numero), ["7702"]);
  const f = db2.lignes("factures")[0] as { details: Record<string, unknown> };
  assert.equal(f.details.transmission, undefined);
  assert.equal(f.details.envoi_mutuelle, "a_faire");
  assert.deepEqual([...(await dansLaListe(db2.client, "o1", ["f02"]) ?? [])], []);
  assert.deepEqual(db2.lignes("observations").map((x) => x.texte), ["Facture n° 7702 : retirée de « À facturer sur les plateformes ». Plateforme Gamma est facturée par Miya : c'est Miya qui l'envoie, pas vous. "
    + "Son état est dans le dossier (« Relancer l'envoi » pour que Miya la dépose) ; si vous l'avez déjà déposée vous-même, notez-le avec « Envoyée à la mutuelle »."]);
  // Pas reclassée, pas de seconde note
  const r3 = await passageClassement(db2.client, "o1");
  assert.equal(r3.classees.length, 0);
  assert.equal(r3.remises.length, 0);
  assert.equal(db2.lignes("observations").length, 1);
});

test("portail repassé « Miya facture » : la facture classée par Miya lui revient ; lecture incomplète : rien n'est retiré", async () => {
  const classee = facture("f01", {}, { transmission: "portail_opticien", portail: { plateforme: "Plateforme Alpha" }, classement: { raison: "opticien", par: "miya", note: true } });
  const db = base({ factures: [classee] });
  (db.lignes("cartes_catalogue")[0] as { reponses: unknown }).reponses = { facturation_portail: "Miya facture sur le portail" };
  // Liens du catalogue illisibles : la règle n'est pas sûre, la facture reste
  db.enPanne.add("mutuelle_plateformes");
  assert.equal((await passageClassement(db.client, "o1")).remises.length, 0);
  assert.equal((db.lignes("factures")[0] as { details: Record<string, unknown> }).details.transmission, "portail_opticien");
  db.enPanne.delete("mutuelle_plateformes");
  const r = await passageClassement(db.client, "o1");
  assert.deepEqual(r.remises.map((x) => x.id), ["f01"]);
  assert.equal((db.lignes("factures")[0] as { details: Record<string, unknown> }).details.transmission, undefined);
  // Une facture classée par l'opticien lui-même (bouton) ne lui est jamais retirée
  const parOpticien = facture("f03", {}, { transmission: "portail_opticien", portail: { plateforme: "Plateforme Alpha" } });
  const db2 = base({ factures: [parOpticien] });
  (db2.lignes("cartes_catalogue")[0] as { reponses: unknown }).reponses = {};
  assert.equal((await passageClassement(db2.client, "o1")).remises.length, 0);
});

test("pas de double dépôt : une facturation en route sans la règle bloque ; avec la règle, classée", async () => {
  // S6 : la mission a été reprise avant le réglage de la fiche (données vides, consigne sans règle)
  const db = base({ mission: { statut: "en_attente", donnees: {}, instructions: "Facturer la vente." } });
  const r = await passageClassement(db.client, "o1");
  assert.equal(r.classees.length, 0);
  assert.match(r.laissees[0].motif, /pas de double dépôt/);
  assert.equal((db.lignes("factures")[0] as { details: Record<string, unknown> }).details.transmission, undefined);
  // La mission reçoit la règle (reprise) : la facture est classée
  const regle = { par: "opticien", plateforme: "Plateforme Alpha", noms: ["Plateforme Alpha"] };
  Object.assign(db.lignes("missions")[0], { donnees: { facturation_portail: regle } });
  assert.equal((await passageClassement(db.client, "o1")).classees.length, 1);
});

test("« via » jamais répondue, liens du catalogue présents : la facture d'un dossier qui ne nomme que la mutuelle est classée", async () => {
  const db = base({ pecs: [] });
  (db.lignes("cartes_catalogue")[2] as { reponses: unknown }).reponses = {};
  db.lignes("mutuelle_plateformes").push({ mutuelle_id: "ma", plateforme_id: "pa" });
  const r = await passageClassement(db.client, "o1");
  assert.deepEqual(r.classees.map((x) => [x.numero, x.plateforme]), [["7701", "Plateforme Alpha"]]);
  // S1 : une facturation en cours, sans la règle, bloque toujours
  const db2 = base({ pecs: [], mission: { statut: "en_cours", type: "facturer_logiciel", titre: "Facturer", donnees: {} } });
  (db2.lignes("cartes_catalogue")[2] as { reponses: unknown }).reponses = {};
  db2.lignes("mutuelle_plateformes").push({ mutuelle_id: "ma", plateforme_id: "pa" });
  assert.equal((await passageClassement(db2.client, "o1")).classees.length, 0);
  // « via » perdue (confirmée puis effacée) : les liens ne la remplacent pas avant validation, la facture reste à Miya
  const db3 = base({ pecs: [] });
  Object.assign(db3.lignes("cartes_catalogue")[2], { reponses: {}, confirmes: ["via"] });
  db3.lignes("mutuelle_plateformes").push({ mutuelle_id: "ma", plateforme_id: "pa" });
  const r3 = await passageClassement(db3.client, "o1");
  assert.equal(r3.classees.length, 0);
  assert.match(r3.laissees[0].motif, /aucune règle ne laisse ce portail à l'opticien/);
});

test("mission arrêtée sans la règle (aide, document, budget, pause) : bloque ; « C'est réglé » débloque au passage suivant", async () => {
  for (const statut of ["besoin_humain", "attente_document", "pause_budget", "en_pause"]) {
    const db = base({ mission: { statut, type: "facturer_logiciel", titre: "Facturer", donnees: {}, instructions: "Facturer la vente.",
      created_at: "2026-12-19T10:00:00Z", updated_at: "2026-12-20T11:00:00Z" } });
    db.lignes("taches").push({ id: "t1", owner_id: "o1", dossier_id: "d1", statut: "a_faire", type: "mission", source: "agent", titre: "Facturer : Miya a besoin de vous", lien: { mission_id: "m1" } });
    const r = await passageClassement(db.client, "o1");
    assert.equal(r.classees.length, 0, statut);
    assert.match(r.laissees[0].motif, /pas de double dépôt/);
    // L'opticien clique « C'est réglé » : statut inchangé, la mission ne repart plus seule
    const ok = await marquerMissionReglee(db.client, "o1", "d1", "m1", new Date("2026-12-21T09:00:00Z"));
    assert.equal(ok.ok, true, statut);
    assert.equal((db.lignes("missions")[0] as { statut: string }).statut, statut);
    const r2 = await passageClassement(db.client, "o1");
    assert.equal(r2.ecrites, 1, statut);
    const f = db.lignes("factures")[0] as { echeance: unknown; details: Record<string, unknown> };
    assert.equal(f.details.transmission, "portail_opticien");
    assert.equal(f.echeance, null);
    assert.deepEqual([...(await dansLaListe(db.client, "o1", ["f01"]) ?? [])], ["f01"]);
    assert.equal(prochaineAction({ blocage: null, etape: "facture", factures: [f as never] }).texte, "Facturer la facture n° 7701 sur Plateforme Alpha.");
  }
});

test("la mission de Miya dit avoir déposé la facture sans la règle : jamais dans la liste de l'opticien (pas de double dépôt)", async () => {
  for (const [statut, etat] of [["terminee", "envoye"], ["echec", "envoi_a_verifier"], ["terminee", "attente_verification"]]) {
    const db = base({ mission: { statut, resultat: { succes: statut === "terminee", etat_envoi: etat } } });
    const r = await passageClassement(db.client, "o1");
    assert.equal(r.ecrites, 0, etat);
    assert.match(r.laissees[0].motif, /Miya dit l'avoir déposée sur Plateforme Alpha/);
    assert.equal((db.lignes("factures")[0] as { details: Record<string, unknown> }).details.transmission, undefined);
    assert.equal(db.lignes("observations").length, 0);
  }
});

test("classée « préparée » sur un portail toujours réglé « l'opticien facture lui-même » : elle reste dans la liste, sans note", async () => {
  const ancienne = facture("f02", {}, { transmission: "portail_opticien", portail: { plateforme: "Plateforme Alpha" }, classement: { raison: "preparee", par: "miya", note: true } });
  const db = base({ factures: [ancienne] });
  const r = await passageClassement(db.client, "o1");
  assert.equal(r.remises.length, 0);
  assert.equal((db.lignes("factures")[0] as { details: Record<string, unknown> }).details.transmission, "portail_opticien");
  assert.deepEqual([...(await dansLaListe(db.client, "o1", ["f02"]) ?? [])], ["f02"]);
  assert.equal(db.lignes("observations").length, 0);
});

test("classée : la mission de facturation arrêtée est réglée, la prochaine action est le dépôt", async () => {
  const regle = { par: "opticien", plateforme: "Plateforme Alpha", noms: ["Plateforme Alpha"] };
  for (const statut of ["besoin_humain", "echec"]) {
    const db = base({ mission: { statut, donnees: { facturation_portail: regle }, resultat: { raison: "Bloqué sur l'écran de facturation" } } });
    db.lignes("taches").push({ id: "t1", owner_id: "o1", dossier_id: "d1", statut: "a_faire", type: "mission", source: "agent", titre: "Facturation : Miya a besoin de vous", lien: { mission_id: "m1" } });
    const r = await passageClassement(db.client, "o1");
    assert.equal(r.ecrites, 1, statut);
    const m = db.lignes("missions")[0] as { statut: string; donnees: Record<string, unknown>; updated_at?: string };
    const reglee = m.donnees.reglee as Record<string, unknown>;
    assert.equal(reglee?.par, "facture", statut);
    assert.equal(reglee?.plateforme, "Plateforme Alpha");
    const f = db.lignes("factures")[0] as { numero: string; statut: string; details: unknown };
    const dite = missionReglee({ ...m, id: "m1", type: "executer_savoir_faire", titre: "Facturation" }, { etape: "facture", factures: [f] });
    assert.equal(dite?.raison, "À facturer par vous sur Plateforme Alpha");
    assert.equal(blocageMission({ id: "m1", titre: "Facturation", statut: m.statut, journal: [], resultat: {} } as Parameters<typeof blocageMission>[0], { reglee: !!dite, derniere: true }), null);
    assert.equal(prochaineAction({ blocage: null, etape: "facture", factures: [f] }).texte, "Facturer la facture n° 7701 sur Plateforme Alpha.");
    assert.equal(db.lignes("taches").filter((t) => t.statut === "a_faire").length, 0, statut);
  }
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

test("déjà classée (fin de mission avec la règle) mais absente de la liste : note, tâche et résultat de la mission", async () => {
  const classee = facture("f01", { echeance: null }, { transmission: "portail_opticien", portail: { plateforme: "Plateforme Alpha" } });
  const db = base({ factures: [classee] });
  // La liste ne la rend pas (autre condition de lecture) alors que la facture dit qu'elle y est
  db.masquerLecture = (t, _l, sel) => t === "factures" && sel === "id";
  const r = await passageClassement(db.client, "o1", "d1");
  assert.deepEqual(r.absentes, ["f01"]);
  assert.equal(db.lignes("taches").length, 1);
  assert.match(String(db.lignes("taches")[0].detail), /« Facturé sur le logiciel, pas sur la plateforme », puis, une fois déposée, sur « Facturé sur Plateforme Alpha »/);
  const m = db.lignes("missions")[0] as { resultat: Record<string, unknown> };
  assert.equal((m.resultat.liste_a_facturer as Record<string, unknown>).present, false);
  // Dans la liste : rien n'est écrit
  const db2 = base({ factures: [classee] });
  const avant = db2.ecritures.length;
  assert.deepEqual((await passageClassement(db2.client, "o1", "d1")).absentes, []);
  assert.equal(db2.ecritures.length, avant);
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
  // Le tableau de bord compte « À déposer sur les plateformes » avec la même lecture (même nombre que la liste)
  const tableau = readFileSync(new URL("../app/espace/tableau/page.tsx", import.meta.url), "utf8");
  assert.ok(tableau.includes(`.eq("details->>transmission", CONDITION_LISTE.transmission).eq("details->>envoi_mutuelle", CONDITION_LISTE.envoi)`));
  assert.ok(tableau.includes(`.not("statut", "in", CONDITION_LISTE.statutsExclus)`));
});
