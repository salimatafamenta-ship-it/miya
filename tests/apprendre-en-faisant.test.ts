import test from "node:test";
import assert from "node:assert/strict";
import {
  ajouterEtape, apprentissagesDe, apprentissagesDeMission, etapesAEcrire, etapesApprisesDe, masquer, motsDuClient, nomsDesChamps, pourLaPage,
  resultatValide, siteAFormer, sitesDEnvoi, texteDuClic, type EtapeApprise,
} from "../lib/apprentissage-site";
import type { SiteAApprendre } from "../lib/robot-confirmation";

const SP: SiteAApprendre = { plateforme: "SP Santé", noms: ["SP Santé"], action_id: "a28", action: "Envoyer la facture à la mutuelle", version_id: null, fiche: "p:7" };
const LE = "2026-12-22T11:00:00.000Z";

test("gestes notés : dans l'ordre, sans répéter deux fois de suite le même, au plus 60", () => {
  const l: EtapeApprise[] = [];
  ajouterEtape(l, { plateforme: "SP Santé", texte: "Ouvrir le site SP Santé" });
  ajouterEtape(l, { plateforme: "SP Santé", texte: "Cliquer sur « Facturation »" });
  ajouterEtape(l, { plateforme: "SP Santé", texte: "Cliquer sur  « Facturation » " });
  ajouterEtape(l, { plateforme: "SP Santé", texte: "" });
  assert.deepEqual(l.map((e) => e.texte), ["Ouvrir le site SP Santé", "Cliquer sur « Facturation »"]);
  for (let i = 0; i < 100; i++) ajouterEtape(l, { plateforme: "SP Santé", texte: `Étape ${i}` });
  assert.equal(l.length, 60);
});

test("aucune donnée du client : nom, numéros, dates et montants masqués ; les libellés du site restent", () => {
  const mots = motsDuClient("MARTIN Claire");
  assert.deepEqual(mots, ["martin", "claire"]);
  assert.equal(masquer("Cliquer sur « MARTIN Claire — 1 85 07 75 123 456 »", mots), "Cliquer sur « … — … »");
  assert.equal(masquer("Cliquer sur « Facture 5438 du 22/12/2026, 180,00 € »", mots), "Cliquer sur « Facture … du …, … »");
  assert.equal(masquer("Cliquer sur « Valider la facture »", mots), "Cliquer sur « Valider la facture »");
  // Un mot qui contient le nom du client n'est pas touché (« Martinique » reste)
  assert.equal(masquer("Choisir « Martinique » dans « Région »", mots), "Choisir « Martinique » dans « Région »");
});

test("proposition d'une mission réussie : une par site pas encore appris, étapes masquées ; rien sans geste sur ce site", () => {
  const etapes: EtapeApprise[] = [
    { plateforme: "SP Santé", texte: "Ouvrir le site SP Santé" },
    { plateforme: "SP Santé", texte: "Saisir l'information du dossier dans « N° d'accord »" },
    { plateforme: "SP Santé", texte: "Cliquer sur « Claire MARTIN »" },
    { plateforme: "SP Santé", texte: "Cliquer sur « Facturer »" },
  ];
  const r = apprentissagesDeMission([SP, { ...SP }], etapes, motsDuClient("Claire Martin"), LE);
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].etapes, ["Ouvrir le site SP Santé", "Saisir l'information du dossier dans « N° d'accord »", "Cliquer sur « … »", "Cliquer sur « Facturer »"]);
  assert.equal(r[0].action_id, "a28");
  assert.deepEqual(apprentissagesDeMission([SP], [], [], LE), []);
  // Relue depuis le résultat de la mission
  assert.deepEqual(apprentissagesDe({ resume: "ok", apprentissage_site: r }), r);
  assert.deepEqual(apprentissagesDe({ apprentissage_site: [{ plateforme: "SP Santé", etapes: [] }] }), []);
  assert.deepEqual(etapesAEcrire(r[0])[3], { texte: "Cliquer sur « Facturer »" });
});

test("où la proposition s'affiche : sa version ; sinon la page de l'action (version à créer) ; plus jamais une fois validée", () => {
  const [a] = apprentissagesDeMission([SP], [{ plateforme: "SP Santé", texte: "Cliquer sur « Facturer »" }], [], LE);
  // Version pas encore créée : la page de l'action, ou une version de la même fiche créée depuis
  assert.equal(pourLaPage(a, { id: "a28", version: null }), true);
  assert.equal(pourLaPage(a, { id: "autre", version: null }), false);
  assert.equal(pourLaPage(a, { id: "v-sp", version: { actionId: "a28", nom: "SP Santé", fiche: "p:7" } }), true);
  assert.equal(pourLaPage(a, { id: "v-alm", version: { actionId: "a28", nom: "Almerys", fiche: "p:8" } }), false);
  // Version connue : sa page seulement
  const b = { ...a, version_id: "v-sp" };
  assert.equal(pourLaPage(b, { id: "v-sp", version: { actionId: "a28", nom: "SP Santé" } }), true);
  assert.equal(pourLaPage(b, { id: "a28", version: null }), false);
  // Validée : ne s'affiche plus nulle part ; le reste du résultat est gardé
  const valide = resultatValide({ resume: "ok", apprentissage_site: [b] }, "SP Santé", LE);
  assert.equal(valide.resume, "ok");
  assert.equal(pourLaPage(apprentissagesDe(valide)[0], { id: "v-sp", version: { actionId: "a28", nom: "SP Santé" } }), false);
});

test("relecture : un clic sur une ligne ou sur un nom de personne ne garde pas son libellé", () => {
  assert.equal(texteDuClic("Envoyer la facture"), "Cliquer sur « Envoyer la facture »");
  assert.equal(texteDuClic("Facturation", { ligne: false }), "Cliquer sur « Facturation »");
  assert.equal(texteDuClic("Lucas Bernard 12/03/2015", { ligne: true }), "Cliquer sur la ligne qui correspond au dossier (dans la liste)");
  for (const l of ["BERNARD Lucas (ayant droit)", "Dr Lefebvre Paul", "Mme Durand", "Léa MARTIN"]) {
    assert.equal(texteDuClic(l), "Cliquer sur le nom qui correspond au dossier", l);
  }
  // Le nom du site lui-même n'est pas pris pour un nom de personne
  assert.equal(texteDuClic("Accueil SP Santé", { noms: ["SP Santé"] }), "Cliquer sur « Accueil SP Santé »");
  // Les noms écrits dans les champs du dossier sont masqués aussi
  const mots = motsDuClient("Mme Sophie MARTIN - lunettes", ...nomsDesChamps({ beneficiaire: "Léa Martin", vente: { prescripteur: "Paul Lefebvre" }, monture: "Ray-Ban" }));
  assert.equal(masquer("Saisir « Léa » puis « Lefebvre »", mots), "Saisir « … » puis « … »");
  assert.ok(!mots.includes("ray-ban"));
});

test("relecture : plusieurs actions sans étapes sur le même site : aucune proposition (les gestes ne disent pas à quelle action ils vont)", () => {
  const a15: SiteAApprendre = { plateforme: "SP Santé", noms: ["SP Santé"], action_id: "a15", action: "Demander la prise en charge", version_id: null, fiche: "p:7" };
  const a16: SiteAApprendre = { ...a15, action_id: "a16", action: "Suivre la demande" };
  const etapes: EtapeApprise[] = [{ plateforme: "SP Santé", texte: "Cliquer sur « Envoyer la demande »" }, { plateforme: "SP Santé", texte: "Cliquer sur « Suivi des demandes »" }];
  assert.deepEqual(apprentissagesDeMission([a15, a16], etapes, [], LE), []);
  // Une seule action : la proposition, avec « envoi fait » seulement si Miya a fait un envoi sur ce site
  const [p] = apprentissagesDeMission([a15], etapes, [], LE);
  assert.equal(p.envoi_fait, undefined);
  assert.equal(apprentissagesDeMission([a15], etapes, [], LE, { envoisSur: ["MyEasy"] })[0].envoi_fait, undefined);
  const [q] = apprentissagesDeMission([a15], etapes, [], LE, { envoisSur: [a15.plateforme] });
  assert.equal(q.envoi_fait, true);
  assert.equal(apprentissagesDe({ apprentissage_site: [q] })[0].envoi_fait, true);
});

test("ancienne mission : « envoi validé » d'une proposition déjà écrite reste lu", () => {
  const ancienne = { plateforme: "SP Santé", action_id: "a15", action: null, version_id: null, fiche: null, etapes: ["Cliquer sur « Envoyer »"], le: LE, envoi_valide: true };
  assert.equal(apprentissagesDe({ apprentissage_site: [ancienne] })[0].envoi_valide, true);
});

test("tâche « à former » : son site principal (plateforme ou mutuelle) est appris en faisant, pour cette tâche", () => {
  const sp = { nom: "SP Santé", url: "https://www.spsante.fr/opticiens", type: "portail_mutuelle" };
  const tache = { id: "t1", titre: "Envoyer la facture" };
  assert.deepEqual(siteAFormer({ aFormer: true, connus: [], site: sp, tache }),
    { plateforme: "SP Santé", noms: ["SP Santé"], action_id: "t1", action: "Envoyer la facture" });
  // Pas une tâche à former, ou déjà à apprendre (règle écrite par le site) : rien de plus
  assert.equal(siteAFormer({ aFormer: false, connus: [], site: sp, tache }), null);
  assert.equal(siteAFormer({ aFormer: true, connus: [{ plateforme: "SP Santé", noms: ["SP Santé"] }], site: sp, tache }), null);
  // Logiciel ou messagerie du magasin : aucune fiche où écrire la proposition
  assert.equal(siteAFormer({ aFormer: true, connus: [], site: { nom: "MyEasy", url: "https://login.myeasyoptic.com", type: "logiciel" }, tache }), null);
  assert.equal(siteAFormer({ aFormer: true, connus: [], site: { nom: "Messagerie", url: "https://mail.example", type: "email" }, tache }), null);
  // Les gestes faits sur ce site deviennent la proposition de la tâche, envoi compris
  const etapes: EtapeApprise[] = [{ plateforme: "SP Santé", texte: "Cliquer sur « Facturation »" }, { plateforme: "SP Santé", texte: "Cliquer sur « Transmettre »" }];
  const [p] = apprentissagesDeMission([siteAFormer({ aFormer: true, connus: [], site: sp, tache })!], etapes, [], LE, { envoisSur: ["SP Santé"] });
  assert.equal(p.action_id, "t1");
  assert.equal(p.envoi_fait, true);
  assert.deepEqual(p.etapes, ["Cliquer sur « Facturation »", "Cliquer sur « Transmettre »"]);
});

test("relecture : les gestes d'avant une pause de la mission sont repris", () => {
  assert.deepEqual(etapesApprisesDe([{ plateforme: "SP Santé", texte: "Ouvrir le site SP Santé" }, { plateforme: "", texte: "x" }, "n'importe quoi"]),
    [{ plateforme: "SP Santé", texte: "Ouvrir le site SP Santé" }]);
  assert.deepEqual(etapesApprisesDe(undefined), []);
});

test("relecture : « envoi fait » avec un bouton général (« Valider », « Envoyer »…) seulement si le dépôt est prouvé", () => {
  const gestes = [
    { site: "SP Santé", sur: false, libelle: "Valider" },
    { site: "Almerys", sur: true, libelle: "Envoyer la demande" },
    { site: "Almerys", sur: true, libelle: "Envoyer la demande" },
  ];
  // Sans preuve de dépôt : seul le bouton qui nomme l'opération compte ; « Valider » n'affirme rien
  assert.deepEqual(sitesDEnvoi(gestes, false), ["Almerys"]);
  // Dépôt prouvé (numéro, document ou écran de confirmation) : le « Valider » final compte aussi
  assert.deepEqual(sitesDEnvoi(gestes, true), ["SP Santé", "Almerys"]);
  assert.deepEqual(sitesDEnvoi([], true), []);
  const [p] = apprentissagesDeMission([SP], [{ plateforme: "SP Santé", texte: "Cliquer sur « Valider »" }], [], LE, { envoisSur: sitesDEnvoi(gestes, true) });
  assert.equal(p.envoi_fait, true);
  const [q] = apprentissagesDeMission([SP], [{ plateforme: "SP Santé", texte: "Cliquer sur « Valider »" }], [], LE, { envoisSur: sitesDEnvoi(gestes, false) });
  assert.equal(q.envoi_fait, undefined);
});
