import { test } from "node:test";
import assert from "node:assert/strict";
import { champsDeFiche, cleDepuisNom, etatChamp, etatFicheChamps, lignes, type ChampNorme, type FicheNorme } from "../lib/norme";

const champ = (p: Partial<ChampNorme>): ChampNorme => ({
  id: p.cle ?? "x", genre: "plateforme", cle: "x", nom: "X", question: "", type: "texte", options: [], plusieurs: false, qui: "tous", fiches: [], ordre: 0,
  facultatif: false, options_fiche: {}, ...p,
});
const fiche = (p: Partial<FicheNorme>): FicheNorme => ({ id: "p:1", nom: "Almerys", genre: "plateforme", reponses: {}, confirmes: [], acces: "", supprimable: false, ...p });

test("une fiche reçoit les champs de son genre, sauf ceux réservés à d'autres fiches", () => {
  const champs = [champ({ cle: "b", ordre: 20 }), champ({ cle: "a", ordre: 10 }), champ({ cle: "s", fiches: ["p:1"], ordre: 30 }), champ({ cle: "v", genre: "verrier" })];
  assert.deepEqual(champsDeFiche(champs, "plateforme", "p:1").map((c) => c.cle), ["a", "b", "s"]);
  assert.deepEqual(champsDeFiche(champs, "plateforme", "p:2").map((c) => c.cle), ["a", "b"]);
});

test("une réponse écrite mais pas relue reste à confirmer ; un trou reste à compléter", () => {
  const a = champ({ cle: "a" });
  assert.equal(etatChamp(fiche({}), a), "trou");
  assert.equal(etatChamp(fiche({ reponses: { a: "oui" } }), a), "conf");
  assert.equal(etatChamp(fiche({ reponses: { a: "oui" }, confirmes: ["a"] }), a), "pret");
});

test("ni le carnet, ni un champ facultatif, ni la réponse de l'opticien ne bloquent une fiche", () => {
  const champs = [champ({ cle: "a" }), champ({ cle: "b", qui: "opticien" }), champ({ cle: "c", type: "carnet" }), champ({ cle: "d", facultatif: true })];
  assert.equal(etatFicheChamps(fiche({ reponses: { a: "x" }, confirmes: ["a"] }), champs), "pret");
  assert.equal(etatFicheChamps(fiche({ reponses: { a: "x", d: "y" }, confirmes: ["a"] }), champs), "conf");
  assert.equal(etatFicheChamps(fiche({}), champs), "trou");
});

test("des consignes écrites à la main deviennent une liste d'étapes", () => {
  assert.deepEqual(lignes("1. Menu Optique\n2) Nouvelle demande\n\n- Saisir le n°"), ["Menu Optique", "Nouvelle demande", "Saisir le n°"]);
});

test("la clé d'un champ vient de son nom", () => {
  assert.equal(cleDepuisNom("Délai de livraison (jours)"), "delai_de_livraison_jours");
  assert.equal(cleDepuisNom("???"), "champ");
});
