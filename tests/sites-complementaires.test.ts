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

test("l'accès propre à une étape est gardé avec son nom", () => {
  const e = etapesAEnregistrer([{ texte: "Envoyer sur le portail", acces_id: PORTAIL }, { texte: "Inconnu", acces_id: INCONNU }], options);
  assert.equal(e[0].acces_id, PORTAIL);
  assert.deepEqual(e[0].sites, ["Portail Exemple"]);
  assert.equal(e[1].acces_id, undefined);
  assert.equal(e[1].sites, undefined);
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
    information: "N° d'accord", reussite: "Accord trouvé", proposition_surveillee: "plan-1",
  } as Etape;
  const [e] = etapesAEnregistrer([brute], options);
  assert.equal(e.cle, "accord");
  assert.deepEqual(e.dependances, ["pec"]);
  assert.deepEqual(e.condition_information, { champ: "plateforme", valeur: "Portail Exemple" });
  assert.equal(e.exception, "Sans accord : s'arrêter");
  assert.equal(e.information, "N° d'accord");
  assert.equal(e.reussite, "Accord trouvé");
  assert.equal(e.proposition_surveillee, "plan-1");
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
  // La messagerie que la relance apporte n'est pas signalée comme absente
  assert.deepEqual(outilsAbsents("envoie par mail", [{ ...missions[0], a_la_relance: [MAIL] }], acces), []);
  assert.deepEqual(outilsAbsents("envoie par mail", missions, acces), ["la messagerie du magasin"]);
});
