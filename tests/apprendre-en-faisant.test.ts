import test from "node:test";
import assert from "node:assert/strict";
import {
  ajouterEtape, apprentissagesDe, apprentissagesDeMission, etapesAEcrire, masquer, motsDuClient, pourLaPage, resultatValide, type EtapeApprise,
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
