import { test } from "node:test";
import assert from "node:assert/strict";
import { champsARemplir, champsDeFiche, cleDepuisNom, type ChampNorme } from "../lib/norme";

const champ = (p: Partial<ChampNorme>): ChampNorme => ({
  id: p.cle ?? "x", genre: "plateforme", cle: "x", nom: "X", question: "", type: "texte", options: [], plusieurs: false, qui: "defaut", fiches: [], ordre: 0, ...p,
});

test("une fiche reçoit les champs de son genre, sauf ceux réservés à d'autres fiches", () => {
  const champs = [
    champ({ cle: "b", ordre: 20 }), champ({ cle: "a", ordre: 10 }),
    champ({ cle: "santeclair", fiches: ["p:1"], ordre: 30 }), champ({ cle: "verrier", genre: "verrier" }),
  ];
  assert.deepEqual(champsDeFiche(champs, "plateforme", "p:1").map((c) => c.cle), ["a", "b", "santeclair"]);
  assert.deepEqual(champsDeFiche(champs, "plateforme", "p:2").map((c) => c.cle), ["a", "b"]);
});

test("ni le carnet ni les réponses de l'opticien ne bloquent une fiche", () => {
  const champs = [champ({ cle: "a" }), champ({ cle: "b", qui: "opticien" }), champ({ cle: "c", type: "carnet" }), champ({ cle: "d", qui: "tous" })];
  assert.deepEqual(champsARemplir(champs, { d: "oui" }).map((c) => c.cle), ["a"]);
});

test("la clé d'un champ vient de son nom", () => {
  assert.equal(cleDepuisNom("Délai de livraison (jours)"), "delai_de_livraison_jours");
  assert.equal(cleDepuisNom("???"), "champ");
});
