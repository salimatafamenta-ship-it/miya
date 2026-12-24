// Protections du lot 3 : annulation sans numéro sur la bonne prise en charge, dossier supprimé avant ses documents,
// confirmation avant « Marquer payée », montant accordé gardé, compte exact à l'import. Noms et montants inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pecAAnnulerSansNumero } from "../lib/pec-annulation";
import { bilanImportAcces } from "../lib/import-acces-bilan";
import { nombreSaisi } from "../lib/saisie-nombre";

const lire = (chemin: string) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");
const fonction = (source: string, nom: string) => {
  const debut = source.indexOf(`export async function ${nom}(`);
  assert.ok(debut >= 0, nom);
  const fin = source.indexOf("\nexport async function ", debut + 10);
  return source.slice(debut, fin < 0 ? undefined : fin);
};

test("annulation sans numéro : seule la prise en charge au même nom, prénom et montant est choisie", () => {
  const pec = (id: string, client_nom: string, montant_demande: number | string | null, statut = "envoyee") => ({ id, client_nom, montant_demande, statut });
  const annulation = { nom: "Durand", prenom: "Élise", montant: 180 };
  // Une seule correspond (majuscules, accents et ordre du nom ne comptent pas ; le montant peut venir en texte)
  assert.equal(pecAAnnulerSansNumero([pec("a", "DURAND Elise", "180.00"), pec("b", "Martin Paul", 180)], annulation), "a");
  assert.equal(pecAAnnulerSansNumero([pec("a", "Élise Durand", 180)], annulation), "a");
  // Aucune : autre prénom, autre montant, autre client
  assert.equal(pecAAnnulerSansNumero([pec("a", "Durand Paul", 180)], annulation), null);
  assert.equal(pecAAnnulerSansNumero([pec("a", "Durand Élise", 200)], annulation), null);
  assert.equal(pecAAnnulerSansNumero([pec("a", "Durand Élise", null)], annulation), null);
  assert.equal(pecAAnnulerSansNumero([], annulation), null);
  assert.equal(pecAAnnulerSansNumero(null, annulation), null);
  // Plusieurs correspondent : aucune n'est choisie, jamais « la plus récente »
  assert.equal(pecAAnnulerSansNumero([pec("a", "Durand Élise", 180), pec("b", "Durand Élise", 180)], annulation), null);
  // Une prise en charge déjà annulée n'est plus à choisir
  assert.equal(pecAAnnulerSansNumero([pec("a", "Durand Élise", 180, "annulee"), pec("b", "Durand Élise", 180)], annulation), "b");
  // Nom, prénom ou montant manquant dans l'annulation : rien n'est choisi
  assert.equal(pecAAnnulerSansNumero([pec("a", "Durand Élise", 180)], { nom: "Durand", prenom: null, montant: 180 }), null);
  assert.equal(pecAAnnulerSansNumero([pec("a", "Durand Élise", 180)], { nom: "", prenom: "Élise", montant: 180 }), null);
  assert.equal(pecAAnnulerSansNumero([pec("a", "Durand Élise", 0)], { nom: "Durand", prenom: "Élise", montant: 0 }), null);
  // Le code ne cherche plus « une prise en charge sans numéro »
  const f = fonction(lire("app/espace/actions.ts"), "enregistrerPec");
  assert.doesNotMatch(f, /\.eq\("numero_pec", o\.numero_pec \?\? ""\)/);
  assert.match(f, /if \(numero\) \{[\s\S]{0,200}\.eq\("numero_pec", numero\)/);
  assert.match(f, /pecAAnnulerSansNumero\(memeMontant/);
  assert.match(f, /Prise en charge à choisir par vous/);
});

test("suppression définitive : le dossier part avant ses documents, un échec n'efface rien", () => {
  const f = fonction(lire("app/espace/dossiers/corbeille-actions.ts"), "supprimerDefinitivement");
  const dossier = f.indexOf('from("dossiers").delete()'), fichiers = f.indexOf("storage.from(\"documents\").remove"), lignes = f.indexOf('from("documents").delete()');
  assert.ok(dossier > 0 && fichiers > dossier && lignes > dossier);
  const arret = f.indexOf("throw new Error(\"Le dossier n'a pas pu être supprimé");
  assert.ok(arret > dossier && arret < fichiers && arret < lignes);
});

test("fiche client : « Marquer payée » demande confirmation", () => {
  const page = lire("app/espace/admin/clients/[id]/page.tsx");
  assert.match(page, /<BoutonConfirmer action=\{statuerFacture\.bind\(null, f\.id, "payee", undefined\)\}/);
  assert.doesNotMatch(page, /<form action=\{statuerFacture\.bind\(null, f\.id, "payee"\)\}/);
  assert.match(page, /payée aujourd’hui, par virement/);
});

test("montant accordé : lu avec une espace ou une virgule, gardé s'il est illisible", () => {
  assert.equal(nombreSaisi("1 200,50"), 1200.5);
  assert.equal(nombreSaisi("120 €"), null);
  const f = fonction(lire("app/espace/actions.ts"), "majPec");
  assert.match(f, /montantLu !== null \? \{ montant_accorde: montantLu \} : \{\}/);
  assert.doesNotMatch(f, /montant_accorde: Number\(montant\)/);
});

test("import depuis Chrome : seuls les enregistrements réussis sont comptés", () => {
  assert.deepEqual(bilanImportAcces({ crees: 12, mis: 3, echecs: 0 }), { ok: true, message: "12 site(s) ajouté(s), 3 mis à jour. Pensez à supprimer le fichier CSV de l'ordinateur." });
  const mixte = bilanImportAcces({ crees: 12, mis: 0, echecs: 2 });
  assert.equal(mixte.ok, true);
  assert.match(mixte.message, /12 site\(s\) ajouté\(s\), 0 mis à jour\. 2 site\(s\) n'ont pas pu être enregistrés/);
  assert.equal(bilanImportAcces({ crees: 0, mis: 0, echecs: 4 }).ok, false);
  const f = fonction(lire("app/espace/actions.ts"), "importerAccesChrome");
  assert.equal((f.match(/if \(error\) \{ echecs\+\+; continue; \}/g) ?? []).length, 3);
  assert.match(f, /return bilanImportAcces\(\{ crees, mis, echecs \}\)/);
});
