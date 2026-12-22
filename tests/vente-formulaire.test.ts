import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  CHAMPS_VENTE, IDS_CHAMPS, RUBRIQUES_VENTE, existantDuChoix, numeroDePage, pagesVisibles, rubriqueDePage, typePieceDevine,
} from "../lib/vente-formulaire";
import { TYPES_PIECE_VENTE } from "../lib/vente";
import { CHOIX_DEPART } from "../lib/departs";

const racine = process.cwd();
const contrat = readFileSync(join(racine, "docs/nouvelle-vente-processus.md"), "utf8");
const ecran = readdirSync(join(racine, "app/espace/vente")).filter((f) => f.endsWith(".tsx"))
  .map((f) => readFileSync(join(racine, "app/espace/vente", f), "utf8")).join("\n");

test("registre : identifiants lisibles et uniques, chaque champ dans une sous-page d’une rubrique", () => {
  assert.equal(new Set(IDS_CHAMPS).size, IDS_CHAMPS.length);
  for (const id of IDS_CHAMPS) {
    assert.match(id, /^[a-z0-9_]+\.[a-z0-9_]+$/, id);
    assert.ok(rubriqueDePage(CHAMPS_VENTE[id].page), id);
    assert.ok(CHAMPS_VENTE[id].libelle.trim(), id);
  }
  const pages = RUBRIQUES_VENTE.flatMap((r) => r.pages.map((p) => p.id));
  assert.equal(new Set(pages).size, pages.length);
  // Les six rubriques dans l'ordre du cahier, après « Où en est le dossier ? »
  assert.deepEqual(RUBRIQUES_VENTE.filter((r) => r.ecran === "un").map((r) => r.numero), [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(numeroDePage("documents.pieces"), "1");
  assert.equal(numeroDePage("mutuelle.exceptions"), "3.3");
});

test("contrat : chaque identifiant et chaque nom envoyé figurent dans docs/nouvelle-vente-processus.md", () => {
  for (const id of IDS_CHAMPS) assert.ok(contrat.includes(`\`${id}\``), `identifiant absent du contrat : ${id}`);
  for (const r of RUBRIQUES_VENTE) for (const p of r.pages) assert.ok(contrat.includes(`\`${p.id}\``), `sous-page absente du contrat : ${p.id}`);
  const noms = new Set(IDS_CHAMPS.flatMap((id) => CHAMPS_VENTE[id].noms as readonly string[]).filter((n) => !n.includes("*")));
  for (const n of noms) assert.ok(contrat.includes(`\`${n}\``), `nom absent du contrat : ${n}`);
});

test("écran : chaque champ nommé passe par le registre, et chaque identifiant du registre est affiché", () => {
  const noms = new Set(IDS_CHAMPS.flatMap((id) => CHAMPS_VENTE[id].noms as readonly string[]));
  for (const m of ecran.matchAll(/\bname="([^"]+)"/g)) {
    // Champs techniques, sans libellé (dossier_id : « Changer de tâche » ; choix_miya, tache_confirmee : tâche choisie par Miya à confirmer)
    if (["vente_id", "dossier_id", "choix_miya", "tache_confirmee"].includes(m[1])) continue;
    assert.ok(noms.has(m[1]), `champ hors registre : ${m[1]}`);
  }
  for (const id of IDS_CHAMPS) {
    // Les suites après l'accord sont affichées par une boucle (`suite.${…}`)
    if (id.startsWith("suite.")) { assert.ok(ecran.includes("id={`suite."), id); continue; }
    assert.ok(ecran.includes(`id="${id}"`), `identifiant non affiché : ${id}`);
  }
});

test("rubriques utiles selon le point de départ", () => {
  for (const c of CHOIX_DEPART) {
    const pages = pagesVisibles({ choix: c.id });
    assert.equal(pages[0], "depart.choix");
    assert.equal(pages.at(-1), "recapitulatif.lancement");
    assert.ok(pages.includes("documents.pieces") && pages.includes("client.identite") && pages.includes("equipement.type"));
  }
  assert.ok(!pagesVisibles({ choix: "devis" }).some((p) => p.startsWith("apres_accord")));
  assert.ok(!pagesVisibles({ choix: "pec" }).includes("mutuelle.existant"));
  assert.ok(pagesVisibles({ choix: "pec_envoyee" }).includes("mutuelle.existant"));
  assert.ok(!pagesVisibles({ choix: "facture" }).includes("apres_accord.commande"));
  assert.ok(pagesVisibles({ choix: "facture" }).includes("apres_accord.suite"));
  // Avant tout choix, toutes les rubriques restent ouvertes (pièces déposées avant le nom)
  assert.ok(pagesVisibles({ choix: "" }).includes("documents.pieces"));
  assert.deepEqual(existantDuChoix("pec_envoyee"), { demande: true, accord: false, facture: false, commande: false });
  assert.deepEqual(existantDuChoix("commande", "oui"), { demande: false, accord: true, facture: false, commande: true });
  assert.deepEqual(existantDuChoix("facture"), { demande: false, accord: false, facture: true, commande: false });
});

test("type de pièce proposé d’après le nom du fichier, toujours dans la liste de la vente", () => {
  const cas: [string, boolean, string][] = [
    ["ordonnance.pdf", false, "Ordonnance lunettes"], ["Ordonnance lentilles DUPONT.jpg", false, "Ordonnance lentilles"],
    ["carte-mutuelle.jpg", true, "Carte mutuelle"], ["attestation_c2s.pdf", true, "Attestation C2S"], ["Vitale.png", true, "Attestation Vitale"],
    ["devis signé.pdf", true, "Devis signé"], ["devis.pdf", true, "Devis"], ["accord PEC.pdf", true, "Accord PEC"],
    ["Décompte.pdf", true, "Décompte"], ["IMG_0001.jpg", false, "Ordonnance lunettes"], ["IMG_0002.jpg", true, "Autre"],
  ];
  for (const [nom, ordo, attendu] of cas) {
    const t = typePieceDevine(nom, ordo);
    assert.equal(t, attendu, nom);
    assert.ok((TYPES_PIECE_VENTE as readonly string[]).includes(t));
  }
});
