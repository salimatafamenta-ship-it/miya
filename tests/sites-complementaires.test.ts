// Sites complémentaires d'Actions & Parcours (22/12) : l'enregistrement de l'éditeur les gardait pas, la conversation
// répétait « la mission n'a accès qu'à MyEasy ». Fonctions pures seulement, aucun appel réel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { etapesAEnregistrer, nomsDesSites, sitesComplementairesDe, type Etape } from "../lib/taches-miya";
import { blocMoyensMissions, outilsAbsents } from "../lib/conversation-moyens";

const MYEASY = "11111111-1111-4111-8111-111111111111";
const PORTAIL = "22222222-2222-4222-8222-222222222222";
const MAIL = "33333333-3333-4333-8333-333333333333";
const INCONNU = "44444444-4444-4444-8444-444444444444";
const noms = new Map([[MYEASY, "MyEasy"], [PORTAIL, "Portail Exemple"], [MAIL, "Messagerie du magasin"]]);
const options = { id: "tache-1", principal: MYEASY, nomsAcces: noms, conditionValide: (c: string) => c === "lentilles" };

test("les sites complémentaires de la première étape sont gardés, avec leurs noms", () => {
  const brutes: Etape[] = [
    { texte: "Se connecter au logiciel", autres_acces_ids: [PORTAIL, MAIL] },
    { texte: "Facturer" },
  ];
  const e = etapesAEnregistrer(brutes, options);
  assert.deepEqual(e[0].autres_acces_ids, [PORTAIL, MAIL]);
  assert.deepEqual(e[0].sites, ["Portail Exemple", "Messagerie du magasin"]);
  assert.deepEqual(sitesComplementairesDe(e, MYEASY), [PORTAIL, MAIL]);
  assert.deepEqual(nomsDesSites(e), ["Portail Exemple", "Messagerie du magasin"]);
});

test("un accès inconnu ou le site principal ne sont pas gardés en site complémentaire", () => {
  const e = etapesAEnregistrer([{ texte: "Étape", autres_acces_ids: [MYEASY, INCONNU, PORTAIL, PORTAIL] }], options);
  assert.deepEqual(e[0].autres_acces_ids, [PORTAIL]);
  assert.deepEqual(e[0].sites, ["Portail Exemple"]);
});

test("l'accès propre à une étape est gardé avec son nom, à part des sites complémentaires", () => {
  const e = etapesAEnregistrer([{ texte: "Envoyer sur le portail", acces_id: PORTAIL }, { texte: "Inconnu", acces_id: INCONNU }], options);
  assert.equal(e[0].acces_id, PORTAIL);
  assert.equal(e[0].nom_acces, "Portail Exemple");
  assert.equal(e[0].sites, undefined);
  assert.equal(e[1].acces_id, undefined);
  assert.deepEqual(nomsDesSites(e), ["Portail Exemple"]);
  assert.deepEqual(nomsDesSites(e, false), []);
});

test("un site complémentaire resté sur une étape déplacée revient sur la première étape (et peut être retiré)", () => {
  const e = etapesAEnregistrer([{ texte: "Facturer" }, { texte: "Se connecter", autres_acces_ids: [PORTAIL] }], options);
  assert.deepEqual(e[0].autres_acces_ids, [PORTAIL]);
  assert.equal(e[1].autres_acces_ids, undefined);
});

test("une dépendance vers une étape supprimée ou placée après est retirée", () => {
  const e = etapesAEnregistrer([
    { texte: "B", cle: "2", dependances: ["1", "3"] },
    { texte: "C", cle: "3", dependances: ["2"] },
  ], options);
  assert.equal(e[0].dependances, undefined);
  assert.deepEqual(e[1].dependances, ["2"]);
});

test("le plan appris vient de la base, jamais de l'éditeur", () => {
  const brute = { texte: "Étape", proposition_surveillee: "ancien-plan" } as Etape;
  assert.equal(etapesAEnregistrer([brute], options)[0].proposition_surveillee, undefined);
  assert.equal(etapesAEnregistrer([brute], { ...options, proposition: "plan-du-jour" })[0].proposition_surveillee, "plan-du-jour");
});

test("une valeur de condition longue n'est pas coupée à 200 caractères", () => {
  const valeur = "v".repeat(800);
  const [e] = etapesAEnregistrer([{ texte: "X", condition_information: { champ: "c", valeur } } as Etape], options);
  assert.equal(e.condition_information?.valeur.length, 800);
});

test("les sites d'une première étape vide passent à la première étape gardée", () => {
  const e = etapesAEnregistrer([{ texte: "  ", autres_acces_ids: [PORTAIL] }, { texte: "Facturer" }], options);
  assert.equal(e.length, 1);
  assert.equal(e[0].texte, "Facturer");
  assert.deepEqual(e[0].autres_acces_ids, [PORTAIL]);
  assert.deepEqual(e[0].sites, ["Portail Exemple"]);
});

test("les autres champs d'une étape ne disparaissent plus à l'enregistrement", () => {
  const brute = {
    texte: "Vérifier l'accord", attention: "Montant exact", cle: "accord", dependances: ["pec"],
    condition_information: { champ: "plateforme", valeur: "Portail Exemple" }, exception: "Sans accord : s'arrêter",
    information: "N° d'accord", reussite: "Accord trouvé",
  } as Etape;
  const [e] = etapesAEnregistrer([{ texte: "Avant", cle: "pec" }, brute], options).slice(1);
  assert.equal(e.cle, "accord");
  assert.deepEqual(e.dependances, ["pec"]);
  assert.deepEqual(e.condition_information, { champ: "plateforme", valeur: "Portail Exemple" });
  assert.equal(e.exception, "Sans accord : s'arrêter");
  assert.equal(e.information, "N° d'accord");
  assert.equal(e.reussite, "Accord trouvé");
  assert.equal(e.attention, "Montant exact");
});

test("le comportement d'avant reste : brique, condition, mode, étapes vides retirées, texte borné", () => {
  const e = etapesAEnregistrer([
    { texte: "", brique: "action-1" },
    { texte: "", brique: "tache-1" },
    { texte: "Seulement lentilles", mode: "si", condition: "lentilles" as Etape["condition"] },
    { texte: "Plus tard", mode: "attente" },
    { texte: "x".repeat(2500) },
  ], options);
  assert.equal(e.length, 4);
  assert.equal(e[0].brique, "action-1");
  assert.equal(e[1].mode, "si");
  assert.equal(e[1].condition, "lentilles");
  assert.equal(e[2].mode, "attente");
  assert.equal(e[3].texte.length, 2000);
});

test("la conversation voit les sites qu'une mission arrêtée recevra en repartant", () => {
  const acces = [
    { id: MYEASY, nom: "MyEasy", type: "logiciel" },
    { id: PORTAIL, nom: "Portail Exemple", type: "portail_mutuelle" },
    { id: MAIL, nom: "Gmail du magasin", type: "email" },
  ];
  const missions = [{ id: "m1", titre: "Facturation", statut: "echec", acces_id: MYEASY, autres_acces_ids: [], a_la_relance: [PORTAIL] }];
  const bloc = blocMoyensMissions(missions, acces, []);
  assert.match(bloc, /sites MyEasy \(logiciel\) ; à la relance, en plus : Portail Exemple \(plateforme\)/);
  // Sans site en plus, la ligne ne change pas
  assert.doesNotMatch(blocMoyensMissions([{ ...missions[0], a_la_relance: null }], acces, []), /à la relance/);
  // La messagerie du magasin n'est jamais signalée comme absente : le robot l'ouvre lui-même en route
  assert.deepEqual(outilsAbsents("envoie par mail", missions, acces), []);
  assert.deepEqual(outilsAbsents("envoie par mail", missions, acces.filter((a) => a.id !== MAIL)), ["la messagerie du magasin"]);
});
