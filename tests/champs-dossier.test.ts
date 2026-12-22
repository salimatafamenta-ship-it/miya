// La liste des champs de la fiche du dossier (lib/champs-dossier.ts) et sa migration : mêmes clés que les 12 champs
// d'origine, liste de départ identique dans le code et dans la base. Données 100 % fictives.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CHAMPS } from "../lib/dossiers";
import {
  CHAMPS_AJOUTES, CHAMPS_DEPART, CHAMPS_ORIGINE, CLE_CHAMP, champDepuisLigne, champPourDossier, cleDepuisNomChamp, cleReservee, genreDuDossier, trierChamps,
} from "../lib/champs-dossier";

test("champs d'origine : les 12 mêmes clés, dans le même ordre, mêmes choix", () => {
  assert.deepEqual(CHAMPS_ORIGINE.map((c) => c.cle), CHAMPS.map((c) => c.id));
  for (const c of CHAMPS) {
    const o = CHAMPS_ORIGINE.find((x) => x.cle === c.id)!;
    assert.deepEqual(o.options, c.options ?? [], c.id);
    assert.ok(o.nom && c.label.startsWith(o.nom), c.id);
  }
  // Les anciens montants deviennent des montants ; « Transition » garde sa liste « Oui / Non »
  assert.equal(CHAMPS_ORIGINE.find((c) => c.cle === "montant_total")?.type, "montant");
  assert.deepEqual(CHAMPS_ORIGINE.find((c) => c.cle === "transition")?.options, ["Oui", "Non"]);
});

test("liste de départ : clés valables, uniques, jamais réservées, chaque champ a sa consigne", () => {
  const cles = CHAMPS_DEPART.map((c) => c.cle);
  assert.equal(new Set(cles).size, cles.length);
  for (const c of CHAMPS_DEPART) {
    assert.ok(CLE_CHAMP.test(c.cle), c.cle);
    assert.ok(!cleReservee(c.cle), c.cle);
    assert.ok(c.consigne.length > 10, c.cle);
    if (c.type === "choix") assert.ok(c.options.length >= 2, c.cle);
  }
  for (const cle of ["numero_vente", "numero_facture", "date_facture", "numero_commande", "fournisseur", "date_commande", "date_livraison", "statut_commande",
    "date_accord", "montant_accorde", "date_validite", "plateforme", "lentilles", "quantite_boites", "prix_unitaire", "verre_droit", "verre_gauche", "prix_verres"]) {
    assert.ok(CHAMPS_AJOUTES.some((c) => c.cle === cle), cle);
  }
});

test("migration : la table est préremplie avec exactement la liste de départ du code", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20270118_champs_dossier.sql", import.meta.url), "utf8");
  const lignes = [...sql.matchAll(/^\s*\('([a-z0-9_]+)', '((?:[^']|'')*)', '([a-z_]+)', (?:'\{\}'::text\[\]|array\[[^\]]*\]), '([a-z_]+)', array\[([^\]]*)\], (\d+), /gm)];
  assert.equal(lignes.length, CHAMPS_DEPART.length);
  for (const [, cle, nom, type, section, types, ordre] of lignes) {
    const c = CHAMPS_DEPART.find((x) => x.cle === cle);
    assert.ok(c, cle);
    assert.deepEqual([nom.replace(/''/g, "'"), type, section, types.replace(/'/g, "").split(", "), Number(ordre)], [c!.nom, c!.type, c!.section, c!.types, c!.ordre], cle);
  }
  assert.match(sql, /on conflict \(cle\) do nothing/);
  assert.doesNotMatch(sql, /\b(update|delete)\b/i);
});

test("une ligne de la table relue prudemment", () => {
  assert.equal(champDepuisLigne({ cle: "Mauvaise-Cle", nom: "X" }), null);
  assert.equal(champDepuisLigne({ cle: "x", nom: "  " }), null);
  const c = champDepuisLigne({ id: "u1", cle: "numero_vente", nom: "N° de vente", type: "inconnu", section: "ailleurs", types_dossier: ["lentilles", "bidon"], ordre: "40", actif: false });
  assert.deepEqual(c, { id: "u1", cle: "numero_vente", nom: "N° de vente", type: "texte", options: [], section: "autre", types: ["lentilles"], ordre: 40, consigne: "", actif: false });
  assert.deepEqual(champDepuisLigne({ cle: "a", nom: "A", types_dossier: [] })?.types, ["tous"]);
  assert.deepEqual(trierChamps([{ ...c!, ordre: 20 }, { ...c!, cle: "b", ordre: 10 }]).map((x) => x.cle), ["b", "numero_vente"]);
});

test("dossiers concernés : lentilles, lunettes, et « Autre » voit tout", () => {
  assert.equal(genreDuDossier("Lentilles"), "lentilles");
  for (const t of ["Lunettes", "Deuxième paire", "Solaire", "Renouvellement adapté (RA)", null]) assert.equal(genreDuDossier(t), "lunettes", String(t));
  assert.equal(genreDuDossier("Autre"), null);
  const lentilles = CHAMPS_DEPART.find((c) => c.cle === "lentilles")!;
  const monture = CHAMPS_DEPART.find((c) => c.cle === "monture")!;
  const mutuelle = CHAMPS_DEPART.find((c) => c.cle === "mutuelle")!;
  assert.ok(champPourDossier(lentilles, "Lentilles") && !champPourDossier(lentilles, "Lunettes"));
  assert.ok(champPourDossier(monture, "Lunettes") && !champPourDossier(monture, "Lentilles"));
  assert.ok(champPourDossier(mutuelle, "Lentilles") && champPourDossier(monture, "Autre"));
});

test("clé d'un nouveau champ : depuis son nom, jamais déjà prise ni réservée", () => {
  assert.equal(cleDepuisNomChamp("N° de bon de livraison"), "n_de_bon_de_livraison");
  assert.equal(cleDepuisNomChamp("Fournisseur", ["fournisseur"]), "fournisseur_2");
  assert.equal(cleDepuisNomChamp("Vente"), "champ_vente");
  assert.equal(cleDepuisNomChamp("Questions ajoutées"), "champ_questions_ajoutees");
  assert.ok(!cleReservee(cleDepuisNomChamp("Questions ajoutées")));
  assert.ok(CLE_CHAMP.test(cleDepuisNomChamp("é".repeat(80))));
});
