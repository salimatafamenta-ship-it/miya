// « À facturer sur les plateformes » : choix de l'accord, de la facture et de l'ordonnance de chaque ligne, liens.
// Tests GRATUITS : aucune base, aucun stockage. Données fictives.
import test from "node:test";
import assert from "node:assert/strict";
import {
  cheminsDesLignes, documentsDeLaLigne, documentsParDossier, genreDuDocument, groupesAFacturer, infoBulleDocument, lienDeTelechargement, porteLeNumero,
  porteUnAutreNumero, reperesDesLignes, type DocumentLu, type LigneAFacturer, type RepereLigne,
} from "../lib/liste-facturer-plateformes";

const doc = (id: string, nom: string, jour: string, extra: Partial<DocumentLu> = {}): DocumentLu =>
  ({ id, dossier_id: "d1", nom, chemin: `magasin-1/${id}-${nom}`, source: "scan", created_at: `2026-12-${jour}T10:00:00Z`, ...extra });
const ligne = (numero: string, accord = "", extra: Partial<RepereLigne> = {}): RepereLigne => ({ numeros: [numero], accord, ...extra });
const choix = (l: ReturnType<typeof documentsDeLaLigne>, genre: string) => l.find((x) => x.genre === genre)!;
const choisi = (l: ReturnType<typeof documentsDeLaLigne>, genre: string) => choix(l, genre).document;

test("Chaque ligne : accord PEC, facture, ordonnance, dans cet ordre ; un genre absent reste vide (« pas dans Miya »)", () => {
  const l = documentsDeLaLigne([doc("a", "Accord PEC exemple.pdf", "10"), doc("c", "Carte mutuelle - recto.png", "09"), doc("o", "Ordonnance - scan.jpg", "08")], ligne("5438"));
  assert.deepEqual(l.map((x) => [x.genre, x.document?.id ?? null]), [["Accord PEC", "a"], ["Facture", null], ["Ordonnance", "o"]]);
  assert.equal(choix(l, "Facture").manque?.etat, "absent");
  assert.equal(choix(l, "Facture").manque?.raison, "Pas de facture dans les documents du dossier.");
  // Jamais un document d'un autre genre à la place (la carte mutuelle n'est ni l'accord ni l'ordonnance)
  assert.ok(!l.some((x) => x.document?.id === "c"));
  assert.deepEqual(documentsDeLaLigne([]).map((x) => [x.document, x.manque?.etat]), [[null, "absent"], [null, "absent"], [null, "absent"]]);
});

test("Plusieurs documents du même genre : le plus récent, les autres nommés dans l'info-bulle", () => {
  const l = documentsDeLaLigne([doc("o1", "Ordonnance ancienne.pdf", "01"), doc("o2", "ordonnance-renouvellement.pdf", "15"), doc("o3", "Ordo.jpg", "05")]);
  const o = choisi(l, "Ordonnance")!;
  assert.equal(o.id, "o2");
  assert.deepEqual(o.autres, ["Ordo.jpg", "Ordonnance ancienne.pdf"]);
  assert.equal(infoBulleDocument(o), "Télécharger « ordonnance-renouvellement.pdf » (le plus récent). Autres dans le dossier : « Ordo.jpg », « Ordonnance ancienne.pdf ».");
  assert.equal(infoBulleDocument({ ...o, autres: [] }), "Télécharger « ordonnance-renouvellement.pdf ».");
});

test("La facture : celle qui porte le n° de la ligne ; jamais une facture qui porte un autre numéro", () => {
  const docs = [doc("f1", "facture-5438.pdf", "10"), doc("f2", "Facture_5501.pdf", "12")];
  assert.equal(choisi(documentsDeLaLigne(docs, ligne("5438")), "Facture")!.id, "f1");
  assert.equal(choisi(documentsDeLaLigne(docs, ligne("5438")), "Facture")!.parNumero, "5438");
  assert.equal(choisi(documentsDeLaLigne(docs, ligne("5501")), "Facture")!.id, "f2");
  assert.match(infoBulleDocument(choisi(documentsDeLaLigne(docs, ligne("5438")), "Facture")!), /son nom porte le n° 5438/);
  // Aucune ne porte le n° 9999 : aucune n'est proposée (elles portent d'autres numéros), « pas dans Miya »
  const l = choix(documentsDeLaLigne(docs, ligne("9999")), "Facture");
  assert.equal(l.document, null);
  assert.equal(l.manque?.etat, "absent");
  assert.equal(l.manque?.raison, "Aucune facture du dossier ne porte le n° 9999 : « Facture_5501.pdf », « facture-5438.pdf » portent un autre numéro.");
});

test("Constat de relecture : la facture 5410 ne reçoit jamais « Facture 5409.pdf »", () => {
  const docs = [doc("f1", "Facture 5409.pdf", "10")];
  // Le dossier a encore ses deux lignes sur la page
  const deux = choix(documentsDeLaLigne(docs, ligne("5410", "", { autresNumeros: ["5409"] })), "Facture");
  assert.equal(deux.document, null);
  assert.equal(deux.manque?.etat, "absent");
  assert.equal(deux.manque?.raison, "Aucune facture du dossier ne porte le n° 5410 : « Facture 5409.pdf » porte un autre numéro.");
  // La ligne 5409 est déjà faite (seule 5410 reste) : le numéro du nom suffit à l'écarter
  const seule = choix(documentsDeLaLigne(docs, ligne("5410")), "Facture");
  assert.equal(seule.document, null);
  assert.equal(seule.manque?.etat, "absent");
  // Et la ligne 5409 la reçoit bien
  assert.equal(choisi(documentsDeLaLigne(docs, ligne("5409", "", { autresNumeros: ["5410"] })), "Facture")!.id, "f1");
});

test("Une facture sans numéro dans son nom : proposée « à vérifier », avec la raison quand le dossier a plusieurs lignes", () => {
  const docs = [doc("f1", "Facture client.pdf", "10"), doc("f0", "Facture 2026-11-02.pdf", "02")];
  const seule = choisi(documentsDeLaLigne(docs, ligne("5410")), "Facture")!;
  assert.equal(seule.id, "f1");
  assert.equal(seule.parNumero, undefined);
  assert.equal(seule.aVerifier, "son nom ne porte pas le n° 5410 : ouvrez-la avant de la déposer.");
  assert.equal(infoBulleDocument(seule), "Télécharger « Facture client.pdf » (le plus récent). À vérifier : son nom ne porte pas le n° 5410 : ouvrez-la avant de la déposer. " +
    "Autre dans le dossier : « Facture 2026-11-02.pdf ».");
  // Une date dans le nom n'est pas un numéro
  assert.equal(choisi(documentsDeLaLigne([docs[1]], ligne("5410")), "Facture")!.id, "f0");
  // Plusieurs factures à facturer dans ce dossier : la plus récente se télécharge d'un clic, « à vérifier » avec la raison
  const plusieurs = choisi(documentsDeLaLigne(docs, ligne("5410", "", { autresNumeros: ["5409"] })), "Facture")!;
  assert.equal(plusieurs.id, "f1");
  assert.equal(plusieurs.aVerifier, "son nom ne porte pas le n° 5410 et ce dossier a plusieurs factures à facturer : ouvrez-la avant de la déposer.");
});

test("Le n° du logiciel du magasin compte comme le n° de la facture", () => {
  const docs = [doc("m", "facture-F-2026-0012.pdf", "10", { source: "genere" }), doc("l", "Facture_5409.pdf", "12", { source: "portail" })];
  const l = choisi(documentsDeLaLigne(docs, { numeros: ["F-2026-0012", "5409"] }), "Facture")!;
  assert.equal(l.id, "m");
  assert.equal(l.parNumero, "F-2026-0012");
  assert.equal(choisi(documentsDeLaLigne([docs[1]], { numeros: ["F-2026-0012", "5409"] }), "Facture")!.parNumero, "5409");
  // Les chiffres du n° de Miya sans son préfixe ne sont pas « un autre numéro »
  assert.ok(!porteUnAutreNumero("facture-2026-0012.pdf", ["F-2026-0012"]));
  assert.ok(porteUnAutreNumero("facture-F-2026-0013.pdf", ["F-2026-0012"]));
});

test("Numéros : entiers seulement, dates écartées", () => {
  assert.ok(porteLeNumero("facture-5438.pdf", "5438"));
  assert.ok(porteLeNumero("Facture_5438_signee.pdf", "5438"));
  assert.ok(!porteLeNumero("facture-54380.pdf", "5438"));
  assert.ok(!porteLeNumero("facture-5438.pdf", ""));
  assert.ok(porteLeNumero("Facture FA-2026.12 (copie).pdf", "FA-2026.12"));
  assert.ok(porteUnAutreNumero("Facture 5409.pdf", ["5410"]));
  assert.ok(porteUnAutreNumero("facture-54380.pdf", ["5438"]));
  assert.ok(!porteUnAutreNumero("Facture 5410 (2).pdf", ["5410"]));
  assert.ok(!porteUnAutreNumero("Facture client.pdf", ["5410"]));
  assert.ok(!porteUnAutreNumero("Facture 20-12-2026.pdf", ["5410"]));
  assert.ok(!porteUnAutreNumero("Facture_20261220.pdf", ["5410"]));
  assert.ok(!porteUnAutreNumero("document-2026-12-20-3.pdf", []));
});

test("L'accord : celui qui porte le n° d'accord de la ligne ; une demande, un accusé, un refus ne sont pas des accords", () => {
  const docs = [doc("a1", "Accord PEC AC-778.pdf", "05"), doc("a2", "Accord PEC AC-901.pdf", "12")];
  assert.equal(choisi(documentsDeLaLigne(docs, ligne("1", "AC-778")), "Accord PEC")!.id, "a1");
  assert.equal(choisi(documentsDeLaLigne(docs, ligne("1", "AC-778")), "Accord PEC")!.parNumero, "AC-778");
  // N° d'accord inconnu : le plus récent, sans réserve
  const recent = choisi(documentsDeLaLigne(docs, ligne("1")), "Accord PEC")!;
  assert.equal(recent.id, "a2");
  assert.equal(recent.aVerifier, undefined);
  // N° connu mais porté par aucun : le plus récent, « à vérifier » car son nom porte un autre numéro
  assert.match(choisi(documentsDeLaLigne(docs, ligne("1", "AC-555")), "Accord PEC")!.aVerifier!, /autre numéro que l’accord AC-555/);
  // L'accord d'une autre ligne du même dossier n'est jamais pris
  assert.equal(choisi(documentsDeLaLigne(docs, ligne("1", "", { autresAccords: ["AC-901"] })), "Accord PEC")!.id, "a1");
  for (const nom of ["Demande de prise en charge.pdf", "Refus PEC.pdf", "Annulation PEC.pdf", "Accusé demande PEC.pdf", "Rejet_PEC.pdf"]) {
    // Classés « Accord PEC » ou, depuis le rangement des documents (23/12), « Demande PEC » / « Refus PEC » : jamais l'accord
    assert.ok(["Accord PEC", "Demande PEC", "Refus PEC"].includes(String(genreDuDocument({ nom }))), nom);
    const l = choix(documentsDeLaLigne([doc("x", nom, "10")], ligne("1")), "Accord PEC");
    assert.equal(l.document, null, nom);
    assert.equal(l.manque?.etat, "absent", nom);
    assert.match(l.manque!.raison, /n’est pas un accord/, nom);
  }
  // Un accusé plus récent ne passe pas devant l'accord
  assert.equal(choisi(documentsDeLaLigne([doc("a", "Accord PEC.pdf", "01"), doc("x", "Accusé demande PEC.pdf", "10")], ligne("1")), "Accord PEC")!.id, "a");
});

test("Constat de relecture : un PDF au nom non reconnu (ouvert dans un onglet par une plateforme) n'est jamais déclaré absent", () => {
  const docs = [doc("p", "document-2026-12-20-3.pdf", "20", { source: "portail" }), doc("o", "Ordonnance.jpg", "01")];
  const l = documentsDeLaLigne(docs, ligne("5410"));
  assert.equal(genreDuDocument(docs[0]), null);
  // Accord et facture : peut-être ce PDF → il se télécharge d'un clic, « à vérifier » (jamais un renvoi vers le dossier)
  for (const genre of ["Accord PEC", "Facture"]) {
    assert.equal(choisi(l, genre)!.id, "p");
    assert.match(choisi(l, genre)!.aVerifier ?? "", /son nom n’est pas reconnu/);
  }
  assert.equal(choisi(l, "Accord PEC")!.aVerifier,
    "aucun document n’est reconnu comme un accord et son nom n’est pas reconnu : c’est peut-être l’accord, ouvrez-le avant de le déposer.");
  // Le robot ne range jamais d'ordonnance : ce PDF ne fait pas douter de l'ordonnance
  assert.equal(choisi(l, "Ordonnance")!.id, "o");
  assert.equal(choix(documentsDeLaLigne([docs[0]], ligne("5410")), "Ordonnance").manque?.etat, "absent");
  // Un scan au nom non reconnu peut être l'ordonnance ; un PDF créé par Miya est toujours nommé
  assert.equal(choisi(documentsDeLaLigne([doc("s", "IMG_0042.jpg", "02")], ligne("5410")), "Ordonnance")!.id, "s");
  assert.equal(choix(documentsDeLaLigne([doc("g", "Bon de livraison.pdf", "02", { source: "genere" })], ligne("5410")), "Facture").manque?.etat, "absent");
});

test("Repères de chaque ligne : ses numéros, et ceux des autres lignes du même dossier", () => {
  const l = (factureId: string, dossierId: string, numero: string, accord: string, numeroLogiciel?: string): LigneAFacturer =>
    ({ factureId, dossierId, client: "Client fictif", naissance: "", accord, delivrance: "", numero, montant: null, ...(numeroLogiciel ? { numeroLogiciel } : {}) });
  const r = reperesDesLignes([l("f1", "d1", "5409", "AC-1"), l("f2", "d1", "F-2026-0013", "AC-2", "5410"), l("f3", "d2", "5411", "AC-1")]);
  assert.deepEqual(r.get("f1"), { numeros: ["5409"], accord: "AC-1", autresNumeros: ["F-2026-0013", "5410"], autresAccords: ["AC-2"] });
  assert.deepEqual(r.get("f2"), { numeros: ["F-2026-0013", "5410"], accord: "AC-2", autresNumeros: ["5409"], autresAccords: ["AC-1"] });
  assert.deepEqual(r.get("f3"), { numeros: ["5411"], accord: "AC-1", autresNumeros: [], autresAccords: [] });
});

test("La ligne garde le n° du logiciel du magasin quand il diffère de celui de Miya", () => {
  const details = (extra: Record<string, unknown>) => ({ envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Mercer Pro Santé" }, ...extra });
  const g = groupesAFacturer([
    { id: "f1", dossier_id: "d1", numero: "F-2026-0012", statut: "emise", details: details({ numero_logiciel: "5409" }) },
    { id: "f2", dossier_id: "d1", numero: "5410", statut: "emise", details: details({ numero_logiciel: "5410" }) },
  ], [{ id: "d1", titre: "Client fictif" }]);
  const parId = new Map(g[0].lignes.map((l) => [l.factureId, l]));
  assert.equal(parId.get("f1")!.numeroLogiciel, "5409");
  assert.ok(!("numeroLogiciel" in parId.get("f2")!));
  assert.deepEqual(reperesDesLignes(g[0].lignes).get("f2")!.autresNumeros, ["F-2026-0012", "5409"]);
});

test("Documents rangés par dossier ; chemins à signer en une seule demande, sans doublon", () => {
  const docs = [doc("a", "Accord.pdf", "01"), doc("b", "Facture 1.pdf", "03", { dossier_id: "d2" }), doc("c", "Ordonnance.pdf", "02"), doc("x", "Sans dossier.pdf", "04", { dossier_id: null })];
  const par = documentsParDossier(docs);
  assert.deepEqual([...par.keys()].sort(), ["d1", "d2"]);
  assert.deepEqual(par.get("d1")!.map((d) => d.id), ["c", "a"]);
  // Deux lignes du même dossier (deux factures) : le même accord n'est signé qu'une fois
  const l1 = documentsDeLaLigne(par.get("d1")!, ligne("1")), l2 = documentsDeLaLigne(par.get("d1")!, ligne("2"));
  assert.deepEqual(cheminsDesLignes([l1, l2]).sort(), ["magasin-1/a-Accord.pdf", "magasin-1/c-Ordonnance.pdf"]);
  assert.deepEqual(cheminsDesLignes([]), []);
});

test("Le lien fait enregistrer le fichier sous son nom", () => {
  assert.equal(lienDeTelechargement("https://stockage.exemple/sign/documents/x.pdf?token=abc", "Accord PEC é.pdf"),
    "https://stockage.exemple/sign/documents/x.pdf?token=abc&download=Accord%20PEC%20%C3%A9.pdf");
  assert.equal(lienDeTelechargement("/robot/miya.png", " "), "/robot/miya.png?download=document");
});

test("Genres reconnus comme dans la fiche du dossier, tiret bas compris", () => {
  assert.equal(genreDuDocument({ nom: "Facture_5409.pdf" }), "Facture");
  assert.equal(genreDuDocument({ nom: "Accord_PEC_exemple.pdf", source: "portail" }), "Accord PEC");
  assert.equal(genreDuDocument({ nom: "prise en charge exemple.pdf" }), "Accord PEC");
  assert.equal(genreDuDocument({ nom: "Ordonnance lunettes.jpg" }), "Ordonnance");
  assert.equal(genreDuDocument({ nom: "Devis signé.pdf" }), "Devis signé");
});
