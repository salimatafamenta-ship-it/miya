import { test } from "node:test";
import assert from "node:assert/strict";
import { estPdfDocumentation, lireDocumentation, rechercherDocumentation, TAILLE_MAX_PDF } from "../lib/documentation-miya";

function formulaire() {
  const f = new FormData();
  f.set("titre", "Guide des règlements");
  f.set("source", "Éditeur fictif");
  f.set("nature", "guide");
  return f;
}

test("un dépôt documentaire exige un lien HTTPS ou un PDF, exclusivement", async () => {
  const f = formulaire();
  assert.equal(lireDocumentation(f), null);
  f.set("url", "http://exemple.test");
  assert.equal(lireDocumentation(f), null);
  f.set("url", "https://exemple.test/guide");
  assert.equal(lireDocumentation(f)?.donnees.portee, "magasin");
  f.set("fichier", new Blob(["%PDF-1.6"], { type: "application/pdf" }), "guide.pdf");
  assert.equal(lireDocumentation(f), null);
  f.delete("url");
  assert.equal(await estPdfDocumentation(lireDocumentation(f)!.fichier!), true);
  assert.equal(await estPdfDocumentation(new Blob(["<html>"], { type: "application/pdf" })), false);
  assert.equal(await estPdfDocumentation(new Blob(["%PDF-"], { type: "application/pdf" })), false);
  assert.equal(await estPdfDocumentation(new Blob(["%PDF-1.6"], { type: "text/plain" })), false);
  assert.equal(await estPdfDocumentation(new Blob(["%PDF-", new Uint8Array(TAILLE_MAX_PDF)], { type: "application/pdf" })), false);
});

test("la recherche documentaire combine familles, visibilité et contenu sans tenir compte des accents", () => {
  const a = { titre: "Règlement optique", source: "Verrier fictif", edition: "1.0", plateforme: "Miya Démo", nature: "guide" as const,
    famille_metier: "paiements", portee: "magasin" as const };
  const b = { ...a, titre: "Règlement général", portee: "generale" as const };
  assert.deepEqual(rechercherDocumentation([a, b], { q: "reglement", portee: "generale", famille: "paiements", plateforme: "Miya Démo" }), [b]);
  assert.deepEqual(rechercherDocumentation([a, b], { q: "editeur" }), []);
});
