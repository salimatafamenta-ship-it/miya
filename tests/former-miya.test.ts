import assert from "node:assert/strict";
import { test } from "node:test";
import { construirePuzzle, scorePuzzle, titrePourLogiciel, type DonneesFormer } from "../lib/former-miya";

const donnees: DonneesFormer = {
  taches: [
    { id: "t1", titre: "Connexion interface MyEasy", site: "myeasy", publie: true, nbEtapes: 7 },
    { id: "t2", titre: "Saisir l'ordonnance dans MyEasy", site: "myeasy", publie: false, nbEtapes: 10 },
    { id: "t3", titre: "Demande de prise en charge sur Almerys", site: null, publie: true, nbEtapes: 4 },
  ],
  acces: [
    { id: "a1", nom: "login.myeasyoptic.com", type: "logiciel", plateforme: null, mutuelle: null },
    { id: "a2", nom: "www.almerys.com", type: "portail_mutuelle", plateforme: "Almerys", mutuelle: null },
    { id: "a3", nom: "megaconnect.mega-optic.fr", type: "verrier", plateforme: null, mutuelle: null },
  ],
  plateformes: ["Almerys", "Viamedis"],
  mutuelles: ["AXA"],
  nbRegles: 0,
};
const piece = (etapes: ReturnType<typeof construirePuzzle>, nom: string) => etapes.flatMap((e) => e.pieces).find((p) => p.nom === nom)!;

test("les pièces sont reliées aux vraies tâches, quel que soit le style d'apostrophe", () => {
  const etapes = construirePuzzle(donnees, { vente: "lunettes", tiersPayant: true, logiciel: "MyEasy", canal: "plateforme", organisme: "Almerys", fournisseur: "Mega Optic" });
  assert.equal(piece(etapes, "Se connecter").etat, "posee");
  const ordonnance = piece(etapes, "Saisir l’ordonnance");
  assert.equal(ordonnance.etat, "a_valider");
  assert.equal(ordonnance.action.href, "/espace/admin/taches/t2");
  assert.equal(piece(etapes, "Faire la demande sur Almerys").etat, "posee");
  assert.equal(piece(etapes, "Garanties de Almerys").etat, "a_trouver");
});

test("une tâche absente propose de la montrer à Miya avec le bon accès", () => {
  const etapes = construirePuzzle(donnees, { vente: "lunettes", tiersPayant: true, logiciel: "MyEasy", canal: "plateforme", organisme: "Almerys", fournisseur: "Mega Optic" });
  const commande = piece(etapes, "Commander les verres");
  assert.equal(commande.etat, "a_trouver");
  assert.match(commande.action.href, /action=montrer/);
  assert.match(commande.action.href, /acces=a3/);
});

test("un organisme sans accès demande d'abord l'accès", () => {
  const etapes = construirePuzzle(donnees, { vente: "lunettes", tiersPayant: true, logiciel: "MyEasy", canal: "plateforme", organisme: "Viamedis", fournisseur: "Mega Optic" });
  assert.equal(piece(etapes, "Faire la demande sur Viamedis").action.libelle, "Ajouter l’accès");
});

test("un autre logiciel transforme les pièces logiciel en trous, sans prise en charge sans tiers payant", () => {
  const etapes = construirePuzzle(donnees, { vente: "lunettes", tiersPayant: false, logiciel: "Cosium", fournisseur: "Mega Optic" });
  assert.equal(etapes.some((e) => e.nom === "Prise en charge"), false);
  assert.equal(piece(etapes, "Se connecter").etat, "a_trouver");
  assert.equal(titrePourLogiciel("Vente À facturer", "Cosium"), "Vente À facturer dans Cosium");
  assert.equal(titrePourLogiciel("Facturer la visite dans MyEasy", "Cosium"), "Facturer la visite dans Cosium");
  const score = scorePuzzle(etapes);
  assert.equal(score.total, score.posees + score.aValider + score.aTrouver);
});
