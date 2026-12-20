import test from "node:test";
import assert from "node:assert/strict";
import {
  ETATS_TRAITEMENT, etatDuDossier, fileDuDossier, lignesDossiers, missionDeReference, plateformeDuDossier,
  positionsDansLaFile, preuveDeDepot, clePlateforme, type MissionDossier,
} from "../lib/etat-dossier";
import { BROUILLONS } from "../lib/departs";

// Dossiers 100 % fictifs
const mission = (statut: string, o: Partial<MissionDossier> = {}): MissionDossier =>
  ({ id: o.id ?? `m-${statut}`, type: "executer_savoir_faire", statut, created_at: "2026-12-18T09:00:00Z", updated_at: "2026-12-18T09:30:00Z", ...o });
const pec = (statut: string, o: Record<string, unknown> = {}) => ({ statut, plateforme: "Almerys", numero_pec: "", updated_at: "2026-12-18T10:00:00Z", ...o });

test("état : les sept libellés du cahier, dans l'ordre", () => {
  assert.deepEqual(ETATS_TRAITEMENT.map((e) => e.libelle),
    ["Préparation", "À compléter", "Prêt à envoyer", "Envoyé en attente", "Accord reçu", "Refus", "À reprendre"]);
});

test("état « Préparation » : dossier créé, mission en file ou en cours", () => {
  const cree = etatDuDossier({ etape: "pec_a_faire", champs: {} });
  assert.equal(cree.etat, "preparation");
  assert.match(cree.raison, /rien n'a encore été confié/);
  assert.equal(etatDuDossier({ etape: "pec_a_faire", missions: [mission("en_attente")] }).etat, "preparation");
  const enCours = etatDuDossier({ etape: "pec_a_faire", pec: pec("a_envoyer"), missions: [mission("en_cours")] });
  assert.equal(enCours.etat, "preparation");
  assert.match(enCours.raison, /Miya travaille/);
  // Un devis sans demande lancée reste en préparation, même mission terminée
  assert.equal(etatDuDossier({ etape: "devis", missions: [mission("terminee", { resultat: { resume: "Devis créé." } })] }).etat, "preparation");
});

test("état « À compléter » : document manquant, avec l'échéance du classement sans suite", () => {
  const e = etatDuDossier({
    etape: "attente_document", attente: { documents: ["Ordonnance de moins de 3 ans"], depuis: "2026-12-10T08:00:00Z" },
    pec: pec("a_envoyer"), missions: [mission("attente_document")],
  });
  assert.equal(e.etat, "a_completer");
  assert.equal(e.raison, "Document manquant : Ordonnance de moins de 3 ans.");
  assert.deepEqual(e.echeance, { date: "2026-12-25", motif: "Classé « Sans suite » sans le document" });
  // La mission seule l'attend : même état, sans échéance inventée
  const m = etatDuDossier({ etape: "pec_a_faire", missions: [mission("attente_document", { resultat: { documents: ["Carte mutuelle"] } })] });
  assert.equal(m.etat, "a_completer");
  assert.match(m.raison, /Carte mutuelle/);
  assert.equal(m.echeance, null);
});

test("état « Prêt à envoyer » : demande préparée, mission à valider, ou préparation sans envoi demandée", () => {
  assert.equal(etatDuDossier({ etape: "devis", pec: pec("a_envoyer") }).etat, "pret_a_envoyer");
  assert.equal(etatDuDossier({ etape: "devis", pec: pec("a_envoyer", { etat_envoi: "prepare" }) }).etat, "pret_a_envoyer");
  assert.equal(etatDuDossier({ etape: "pec_a_faire", missions: [mission("a_valider")] }).etat, "pret_a_envoyer");
  const sansEnvoi = etatDuDossier({ etape: "pec_a_faire", champs: { vente: { mode: "preparer_sans_envoyer" } }, missions: [mission("terminee", { resultat: { resume: "Dossier préparé." } })] });
  assert.equal(sansEnvoi.etat, "pret_a_envoyer");
  // Mission terminée sur une demande toujours « à envoyer » (envoi par e-mail ou à la main) : prêt, pas envoyé
  assert.equal(etatDuDossier({ etape: "devis", pec: pec("a_envoyer"), missions: [mission("terminee", { resultat: { resume: "Devis prêt." } })] }).etat, "pret_a_envoyer");
});

test("état « Envoyé en attente » : seulement avec une preuve de dépôt", () => {
  const numero = etatDuDossier({ etape: "devis", pec: pec("envoyee", { numero_pec: "PEC-4411" }) });
  assert.equal(numero.etat, "envoye_attente");
  assert.match(numero.raison, /n° PEC-4411/);
  assert.match(numero.prochainGeste, /dossier suivant/);
  const capture = etatDuDossier({ etape: "devis", pec: pec("a_envoyer", { etat_envoi: "envoye", preuve: { type: "capture", valeur: "captures/depot.png", date: "2026-12-19T15:00:00Z" } }) });
  assert.equal(capture.etat, "envoye_attente");
  assert.match(capture.dernierResultat ?? "", /19\/12\/2026/);
  // Sans ligne de demande : le compte rendu de Miya avec un numéro vaut preuve
  const parMission = etatDuDossier({ etape: "pec_a_faire", missions: [mission("terminee", { resultat: { succes: true, resume: "Demande déposée.", statut_pec: "envoyee", numero: "A-778" } })] });
  assert.equal(parMission.etat, "envoye_attente");
  assert.match(parMission.raison, /pas encore enregistrée/);
});

test("sans preuve de dépôt, jamais « Envoyé en attente » : « À reprendre » avec la raison", () => {
  for (const e of [
    etatDuDossier({ etape: "devis", pec: pec("envoyee") }),
    etatDuDossier({ etape: "devis", pec: pec("envoyee", { etat_envoi: "envoye", preuve: { type: "capture", valeur: "" } }) }),
    etatDuDossier({ etape: "devis", pec: pec("envoyee", { etat_envoi: "envoi_a_verifier", numero_pec: "X-1" }) }),
    etatDuDossier({ etape: "pec_a_faire", missions: [mission("terminee", { resultat: { succes: true, resume: "Fait.", statut_pec: "envoyee", numero: null } })] }),
  ]) {
    assert.equal(e.etat, "a_reprendre");
    assert.match(e.raison, /Envoi à vérifier/);
  }
  // Mission terminée sans aucune trace d'envoi sur un dossier « PEC à faire »
  const muet = etatDuDossier({ etape: "pec_a_faire", missions: [mission("terminee", { resultat: { succes: true, resume: "Terminé." } })] });
  assert.equal(muet.etat, "a_reprendre");
  assert.match(muet.raison, /sans enregistrer d'envoi/);
});

test("état « Accord reçu » : accord enregistré, avec la validité comme échéance", () => {
  const e = etatDuDossier({ etape: "commande", pec: pec("accordee", { numero_pec: "ACC-9", montant_accorde: 180, date_validite: "2027-03-01" }), missions: [mission("besoin_humain")] });
  assert.equal(e.etat, "accord_recu");
  assert.match(e.dernierResultat ?? "", /n° ACC-9/);
  assert.match(e.dernierResultat ?? "", /180/);
  assert.deepEqual(e.echeance, { date: "2027-03-01", motif: "Fin de validité de l'accord" });
  assert.match(e.prochainGeste, /ni commande ni facture/);
  // Accord indiqué par l'opticien à la création : affiché comme tel, non vérifié
  const declare = etatDuDossier({ etape: "devis", champs: { vente: { point: { id: BROUILLONS.accord_recu } } }, missions: [mission("en_cours")] });
  assert.equal(declare.etat, "accord_recu");
  assert.match(declare.raison, /pas encore vérifié/);
});

test("état « Refus » : motif repris, y compris d'après le compte rendu de Miya", () => {
  const e = etatDuDossier({ etape: "devis", pec: pec("refusee", { motif: "Droits fermés" }) });
  assert.equal(e.etat, "refus");
  assert.match(e.raison, /Droits fermés/);
  assert.equal(etatDuDossier({ etape: "pec_a_faire", missions: [mission("terminee", { resultat: { statut_pec: "refusee", motif: "Plafond atteint" } })] }).etat, "refus");
});

test("état « À reprendre » : Miya attend l'opticien, échec, arrêt, annulation, vérification", () => {
  const question = etatDuDossier({ etape: "pec_a_faire", pec: pec("a_envoyer"), missions: [mission("besoin_humain", { resultat: { raison: "Code reçu par SMS nécessaire" } })] });
  assert.equal(question.etat, "a_reprendre");
  assert.match(question.raison, /Code reçu par SMS/);
  assert.match(question.prochainGeste, /conversation/);
  const main = etatDuDossier({ etape: "pec_a_faire", missions: [mission("prise_en_main", { resultat: { raison: "ancien blocage" } })] });
  assert.equal(main.etat, "a_reprendre");
  assert.equal(main.dernierResultat, "Miya s'est arrêtée et attend votre réponse");
  assert.equal(etatDuDossier({ etape: "pec_a_faire", missions: [mission("echec", { resultat: { resume: "Site indisponible" } })] }).etat, "a_reprendre");
  assert.equal(etatDuDossier({ etape: "pec_a_faire", missions: [mission("annulee")] }).etat, "a_reprendre");
  assert.equal(etatDuDossier({ etape: "pec_a_faire", missions: [mission("pause_budget")] }).etat, "a_reprendre");
  assert.equal(etatDuDossier({ etape: "devis", pec: pec("annulee") }).etat, "a_reprendre");
  assert.equal(etatDuDossier({ etape: "devis", pec: pec("annulation_demandee") }).etat, "a_reprendre");
  assert.equal(etatDuDossier({ etape: "devis", pec: pec("a_envoyer", { etat_envoi: "attente_verification" }) }).etat, "a_reprendre");
  // « PEC envoyée » indiquée à la création : sans référence, à reprendre ; avec référence, envoyée
  const point = { vente: { point: { id: BROUILLONS.pec_envoyee } } };
  assert.equal(etatDuDossier({ etape: "devis", champs: point }).etat, "a_reprendre");
  assert.equal(etatDuDossier({ etape: "devis", champs: { ...point, numero_pec: "REF-12" } }).etat, "envoye_attente");
});

test("la mission de rangement ou d'essai ne change pas l'état", () => {
  const missions = [
    mission("a_valider", { id: "rangement", type: "archiver_document", created_at: "2026-12-19T09:00:00Z" }),
    mission("terminee", { id: "demande", created_at: "2026-12-18T09:00:00Z", resultat: { statut_pec: "envoyee", numero: "N-5" } }),
  ];
  assert.equal(missionDeReference(missions)?.id, "demande");
  assert.equal(etatDuDossier({ etape: "pec_a_faire", missions }).etat, "envoye_attente");
});

test("sans demande à suivre : dossier déjà plus loin, ou vente sans tiers payant", () => {
  const loin = etatDuDossier({ etape: "paye", champs: {} });
  assert.equal(loin.etat, null);
  assert.equal(loin.libelle, "Sans demande");
  assert.equal(etatDuDossier({ etape: "pec_a_faire", champs: { vente: { couverture: "Mutuelle sans tiers payant" } } }).etat, null);
  // Une demande enregistrée garde son état même sur un dossier clos
  assert.equal(etatDuDossier({ etape: "clos", pec: pec("accordee") }).etat, "accord_recu");
});

test("preuve de dépôt : details.preuve, sinon le numéro de la demande", () => {
  assert.deepEqual(preuveDeDepot({ preuve: { type: "document", valeur: "accuse.pdf", date: "2026-12-19" }, numero_pec: "" }), { type: "document", valeur: "accuse.pdf", date: "2026-12-19" });
  assert.deepEqual(preuveDeDepot({ preuve: null, numero_pec: " 123 " }), { type: "numero", valeur: "123" });
  assert.equal(preuveDeDepot({ preuve: { type: "parole", valeur: "oui" }, numero_pec: "" }), null);
  assert.equal(preuveDeDepot(null), null);
});

test("plateforme : dernière demande, sinon choix de la vente, sinon non renseignée", () => {
  assert.equal(plateformeDuDossier({ vente: { plateforme: "Viamedis" } }, { plateforme: "Almerys" }), "Almerys");
  assert.equal(plateformeDuDossier({ vente: { plateforme: "Viamedis" } }, { plateforme: "tiers payant" }), "Viamedis");
  assert.equal(plateformeDuDossier({ vente: { plateforme: "Je ne sais pas" } }, null), null);
  assert.equal(plateformeDuDossier({}, null), null);
  assert.equal(clePlateforme("  SP  Santé "), clePlateforme("sp sante"));
});

test("file de Miya : position par ancienneté dans le magasin, motif quand elle attend l'opticien", () => {
  const positions = positionsDansLaFile([
    { id: "c", created_at: "2026-12-19T10:00:00Z" }, { id: "a", created_at: "2026-12-19T08:00:00Z" }, { id: "b", created_at: "2026-12-19T09:00:00Z" },
  ]);
  assert.deepEqual([...positions], [["a", 1], ["b", 2], ["c", 3]]);
  assert.deepEqual(fileDuDossier([mission("en_attente", { id: "c" })], positions), { genre: "file", missionId: "c", position: 3 });
  assert.deepEqual(fileDuDossier([mission("en_cours", { id: "x" }), mission("en_attente", { id: "b" })], positions), { genre: "en_cours", missionId: "x" });
  const attend = fileDuDossier([mission("en_attente", { id: "a" }), mission("besoin_humain", { id: "q", resultat: { raison: "Captcha à passer" } })], positions);
  assert.deepEqual(attend, { genre: "opticien", missionId: "q", motif: "Captcha à passer" });
  const main = fileDuDossier([mission("prise_en_main", { id: "p" })], positions, { motifs: new Map([["p", "Quel est le numéro d'adhérent ?"]]) });
  assert.deepEqual(main, { genre: "opticien", missionId: "p", motif: "Quel est le numéro d'adhérent ?" });
  // File du magasin non chargée : « en attente », sans position inventée
  assert.deepEqual(fileDuDossier([mission("en_attente", { id: "z" })], new Map()), { genre: "file", missionId: "z", position: null });
  // Les motifs d'attente reprennent les mots de la raison de l'état : la liste ne les répète pas
  for (const statut of ["a_valider", "pause_budget", "prise_en_main"]) {
    const m = [mission(statut)];
    const f = fileDuDossier(m, positions);
    assert.ok(f?.genre === "opticien" && etatDuDossier({ etape: "pec_a_faire", missions: m }).raison.includes(f.motif), statut);
  }
  assert.equal(fileDuDossier([mission("terminee")], positions), null);
  assert.equal(fileDuDossier([], positions), null);
});

test("compteur : chaque dossier a une seule ligne, sous-dossiers compris", () => {
  const dossiers = [
    { id: "p1", parent_id: null }, { id: "s1", parent_id: "p1" }, { id: "s2", parent_id: "s1" },
    { id: "orphelin", parent_id: "absent" }, { id: "p2", parent_id: null }, { id: "s1", parent_id: "p1" },
    { id: "boucle-a", parent_id: "boucle-b" }, { id: "boucle-b", parent_id: "boucle-a" },
  ];
  const lignes = lignesDossiers(dossiers);
  assert.deepEqual(lignes.map((l) => `${l.d.id}:${l.niveau}`), ["p1:0", "s1:1", "s2:2", "orphelin:0", "p2:0", "boucle-a:0", "boucle-b:1"]);
  assert.equal(lignes.length, new Set(dossiers.map((d) => d.id)).size);
});
