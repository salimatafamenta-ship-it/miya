// « À facturer sur les plateformes » : choix de l'accord, de la facture et de l'ordonnance de chaque ligne, liens.
// Tests GRATUITS : aucune base, aucun stockage. Données fictives.
import test from "node:test";
import assert from "node:assert/strict";
import {
  cheminsDesLignes, documentsDeLaLigne, documentsParDossier, genreDuDocument, infoBulleDocument, lienDeTelechargement, porteLeNumero,
  type DocumentLu,
} from "../lib/liste-facturer-plateformes";

const doc = (id: string, nom: string, jour: string, extra: Partial<DocumentLu> = {}): DocumentLu =>
  ({ id, dossier_id: "d1", nom, chemin: `magasin-1/${id}-${nom}`, source: "scan", created_at: `2026-12-${jour}T10:00:00Z`, ...extra });
const choisi = (l: ReturnType<typeof documentsDeLaLigne>, genre: string) => l.find((x) => x.genre === genre)!.document;

test("Chaque ligne : accord PEC, facture, ordonnance, dans cet ordre ; un genre absent reste vide (« pas dans Miya »)", () => {
  const l = documentsDeLaLigne([doc("a", "Accord PEC exemple.pdf", "10"), doc("c", "Carte mutuelle - recto.png", "09"), doc("o", "Ordonnance - scan.jpg", "08")], "5438");
  assert.deepEqual(l.map((x) => [x.genre, x.document?.id ?? null]), [["Accord PEC", "a"], ["Facture", null], ["Ordonnance", "o"]]);
  // Jamais un document d'un autre genre à la place (la carte mutuelle n'est ni l'accord ni l'ordonnance)
  assert.ok(!l.some((x) => x.document?.id === "c"));
  assert.deepEqual(documentsDeLaLigne([]).map((x) => x.document), [null, null, null]);
});

test("Plusieurs documents du même genre : le plus récent, les autres nommés dans l'info-bulle", () => {
  const l = documentsDeLaLigne([doc("o1", "Ordonnance ancienne.pdf", "01"), doc("o2", "ordonnance-renouvellement.pdf", "15"), doc("o3", "Ordo.jpg", "05")]);
  const o = choisi(l, "Ordonnance")!;
  assert.equal(o.id, "o2");
  assert.deepEqual(o.autres, ["Ordo.jpg", "Ordonnance ancienne.pdf"]);
  assert.equal(infoBulleDocument(o), "Télécharger « ordonnance-renouvellement.pdf » (le plus récent). Autres dans le dossier : « Ordo.jpg », « Ordonnance ancienne.pdf ».");
  assert.equal(infoBulleDocument({ ...o, autres: [] }), "Télécharger « ordonnance-renouvellement.pdf »");
});

test("La facture : d'abord celle qui porte le numéro de la ligne, sinon la plus récente", () => {
  const docs = [doc("f1", "facture-5438.pdf", "10"), doc("f2", "Facture_5501.pdf", "12")];
  assert.equal(choisi(documentsDeLaLigne(docs, "5438"), "Facture")!.id, "f1");
  assert.equal(choisi(documentsDeLaLigne(docs, "5438"), "Facture")!.parNumero, true);
  assert.equal(choisi(documentsDeLaLigne(docs, "5501"), "Facture")!.id, "f2");
  assert.equal(choisi(documentsDeLaLigne(docs, "9999"), "Facture")!.id, "f2");
  assert.equal(choisi(documentsDeLaLigne(docs, "9999"), "Facture")!.parNumero, undefined);
  assert.match(infoBulleDocument(choisi(documentsDeLaLigne(docs, "5438"), "Facture")!), /porte le numéro de la facture/);
  // Le numéro entier seulement
  assert.ok(porteLeNumero("facture-5438.pdf", "5438"));
  assert.ok(porteLeNumero("Facture_5438_signee.pdf", "5438"));
  assert.ok(!porteLeNumero("facture-54380.pdf", "5438"));
  assert.ok(!porteLeNumero("facture-5438.pdf", ""));
  assert.ok(porteLeNumero("Facture FA-2026.12 (copie).pdf", "FA-2026.12"));
});

test("Genres reconnus comme dans la fiche du dossier, tiret bas compris", () => {
  assert.equal(genreDuDocument({ nom: "Facture_5409.pdf" }), "Facture");
  assert.equal(genreDuDocument({ nom: "Accord_PEC_exemple.pdf", source: "portail" }), "Accord PEC");
  assert.equal(genreDuDocument({ nom: "prise en charge exemple.pdf" }), "Accord PEC");
  assert.equal(genreDuDocument({ nom: "Ordonnance lunettes.jpg" }), "Ordonnance");
  assert.equal(genreDuDocument({ nom: "Devis signé.pdf" }), "Devis signé");
});

test("Documents rangés par dossier ; chemins à signer en une seule demande, sans doublon", () => {
  const docs = [doc("a", "Accord.pdf", "01"), doc("b", "Facture 1.pdf", "03", { dossier_id: "d2" }), doc("c", "Ordonnance.pdf", "02"), doc("x", "Sans dossier.pdf", "04", { dossier_id: null })];
  const par = documentsParDossier(docs);
  assert.deepEqual([...par.keys()].sort(), ["d1", "d2"]);
  assert.deepEqual(par.get("d1")!.map((d) => d.id), ["c", "a"]);
  // Deux lignes du même dossier (deux factures) : le même accord n'est signé qu'une fois
  const l1 = documentsDeLaLigne(par.get("d1")!, "1"), l2 = documentsDeLaLigne(par.get("d1")!, "2");
  assert.deepEqual(cheminsDesLignes([l1, l2]).sort(), ["magasin-1/a-Accord.pdf", "magasin-1/c-Ordonnance.pdf"]);
  assert.deepEqual(cheminsDesLignes([]), []);
});

test("Le lien fait enregistrer le fichier sous son nom", () => {
  assert.equal(lienDeTelechargement("https://stockage.exemple/sign/documents/x.pdf?token=abc", "Accord PEC é.pdf"),
    "https://stockage.exemple/sign/documents/x.pdf?token=abc&download=Accord%20PEC%20%C3%A9.pdf");
  assert.equal(lienDeTelechargement("/robot/miya.png", " "), "/robot/miya.png?download=document");
});
