import test from "node:test";
import assert from "node:assert/strict";
import {
  ETATS_TRAITEMENT, etatDuDossier, fileDuDossier, lignesDossiers, missionDeReference, plateformeDuDossier,
  positionsDansLaFile, preuveDeDepot, clePlateforme, dateDuJour, type MissionDossier,
} from "../lib/etat-dossier";
import { BROUILLONS, PARCOURS } from "../lib/departs";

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
  assert.deepEqual(attend, { genre: "opticien", missionId: "q", motif: "Captcha à passer", statut: "besoin_humain" });
  const main = fileDuDossier([mission("prise_en_main", { id: "p" })], positions, { motifs: new Map([["p", "Quel est le numéro d'adhérent ?"]]) });
  assert.deepEqual(main, { genre: "opticien", missionId: "p", motif: "Quel est le numéro d'adhérent ?", statut: "prise_en_main" });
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

// ---------------------------------------------------------------- Corrections après relecture

test("date de validité illisible dans le compte rendu de Miya : accord sans échéance, aucune erreur", () => {
  const compteRendu = (date_validite: string) => etatDuDossier({ etape: "pec_a_faire",
    missions: [mission("terminee", { resultat: { statut_pec: "accordee", numero: "ACC-1", date_validite } })] });
  for (const illisible of ["31/12/2026", "fin décembre 2026", "2026-02-31", ""]) {
    const e = compteRendu(illisible);
    assert.equal(e.etat, "accord_recu", illisible);
    assert.equal(e.echeance, null, illisible);
  }
  assert.deepEqual(compteRendu("2026-12-31").echeance, { date: "2026-12-31", motif: "Fin de validité de l'accord" });
  assert.equal(dateDuJour("2027-03-01T00:00:00Z"), "2027-03-01");
  assert.equal(dateDuJour(null), "");
});

test("demande notée « envoyée » : le statut passe avant un état d'envoi plus ancien (préparé, en attente de vérification)", () => {
  const prepare = etatDuDossier({ etape: "devis", pec: pec("envoyee", { numero_pec: "PEC-55", etat_envoi: "prepare" }) });
  assert.equal(prepare.etat, "envoye_attente");
  assert.match(prepare.raison, /PEC-55/);
  assert.equal(etatDuDossier({ etape: "devis", pec: pec("envoyee", { etat_envoi: "prepare" }) }).etat, "a_reprendre");
  assert.equal(etatDuDossier({ etape: "devis", pec: pec("envoyee", { numero_pec: "PEC-56", etat_envoi: "attente_verification" }) }).etat, "envoye_attente");
  const sansNumero = etatDuDossier({ etape: "devis", pec: pec("envoyee", { etat_envoi: "attente_verification" }) });
  assert.equal(sansNumero.etat, "a_reprendre");
  assert.match(sansNumero.raison, /Envoi à vérifier/);
});

test("dossier déjà à facturer, facturé, payé ou clos : un ancien envoi sans preuve n'est plus « À reprendre »", () => {
  for (const etape of ["a_facturer", "facture", "paye", "clos"]) {
    const e = etatDuDossier({ etape, pec: pec("envoyee") });
    assert.equal(e.etat, null, etape);
    assert.match(e.raison, /sans preuve de dépôt/);
    assert.notEqual(e.etat, "envoye_attente");
  }
  // Même règle d'après le compte rendu de Miya
  assert.equal(etatDuDossier({ etape: "paye", missions: [mission("terminee", { resultat: { statut_pec: "envoyee" } })] }).etat, null);
  // « Commandé » : la commande peut partir avant la réponse, l'envoi reste à vérifier
  assert.equal(etatDuDossier({ etape: "commande", pec: pec("envoyee") }).etat, "a_reprendre");
  // Avec une preuve, l'envoi reste « Envoyé en attente » à toutes les étapes
  assert.equal(etatDuDossier({ etape: "paye", pec: pec("envoyee", { numero_pec: "N-1" }) }).etat, "envoye_attente");
});

test("mission terminée qui n'envoie rien (étape de processus, devis, commande) : pas d'alerte « À reprendre »", () => {
  const fini = (o: Partial<MissionDossier>) => [mission("terminee", { resultat: { resume: "Étape faite." }, ...o })];
  assert.equal(etatDuDossier({ etape: "processus", missions: fini({ titre: "Rejeu surveillé : retrouver le client" }) }).etat, "preparation");
  assert.equal(etatDuDossier({ etape: "pec_a_faire", missions: fini({ savoir_faire_id: PARCOURS.devis }) }).etat, "preparation");
  assert.equal(etatDuDossier({ etape: "pec_a_faire", missions: fini({ type: "commander_verres" }) }).etat, "preparation");
  // Le parcours de vente avec PEC, ou un parcours inconnu, a pu déposer la demande : à vérifier
  assert.equal(etatDuDossier({ etape: "pec_a_faire", missions: fini({ savoir_faire_id: PARCOURS.vente_pec }) }).etat, "a_reprendre");
  assert.equal(etatDuDossier({ etape: "pec_a_faire", missions: fini({ savoir_faire_id: "parcours-du-magasin" }) }).etat, "a_reprendre");
});

test("file de Miya : le statut de la mission bloquée est rendu (lien vers la validation ou la reprise)", () => {
  const f = fileDuDossier([mission("a_valider", { id: "v" })], new Map());
  assert.equal(f?.genre === "opticien" ? f.statut : null, "a_valider");
});

test("mission réglée : la liste lit l'étape du dossier, plus « a échoué » ni « Miya a besoin de vous »", () => {
  for (const statut of ["echec", "besoin_humain", "pause_budget", "attente_document"]) {
    const bloquee = etatDuDossier({ etape: "commande", missions: [mission(statut, { resultat: { raison: "Code SMS", resume: "Site indisponible" } })] });
    assert.equal(bloquee.etat, statut === "attente_document" ? "a_completer" : "a_reprendre", statut);
    const reglee = etatDuDossier({ etape: "commande", missions: [mission(statut, { reglee: true, resultat: { raison: "Code SMS", resume: "Site indisponible" } })] });
    assert.equal(reglee.etat, null, statut);
    assert.equal(reglee.prochainGeste, "Suivre le dossier par son étape.", statut);
  }
  // Le dossier lui-même en attente d'un document reste « À compléter », réglée ou non
  assert.equal(etatDuDossier({ etape: "attente_document", missions: [mission("echec", { reglee: true })] }).etat, "a_completer");
  // La file : une mission réglée n'attend plus l'opticien, la suivante compte
  assert.equal(fileDuDossier([mission("besoin_humain", { id: "r", reglee: true })], new Map()), null);
  const f = fileDuDossier([mission("besoin_humain", { id: "r", reglee: true, created_at: "2026-12-19T09:00:00Z" }), mission("en_cours", { id: "c" })], new Map());
  assert.deepEqual(f, { genre: "en_cours", missionId: "c" });
});
