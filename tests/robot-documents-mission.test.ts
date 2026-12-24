// Les documents qu'une mission du robot lit, nomme et joint (lib/robot-documents-mission.ts, worker/robot.ts) :
// demande de l'opticienne du 24/12. (1) Le devis normalisé exporté du logiciel se nomme « devis » : rangé dans le dossier
// sous « NOM PRENOM DEVIS LUNETTES 2026.pdf », il passe dans « À faire signer » et se joint sous ce nom (choisir_pieces).
// (2) Un document de la mission (fourni ou téléchargé) se lit par son nom, PDF ou image, taille limitée, jamais lu dans
// la base. Noms et numéros inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  GENRES_DEPUIS_LOGICIEL, TAILLE_MAX_LECTURE, blocsLecture, documentFourniNommable, lecturePossible, rangeDepuisLeLogiciel,
  sansFactureDuLogiciel, texteDevisRange, typeLisible,
} from "../lib/robot-documents-mission";
import { idsDuLogiciel } from "../lib/facture-pdf";
import { GENRES_NOMMABLES, sujetNomme } from "../lib/documents-rangement";
import { nomPourDocument, type ContexteNom } from "../lib/nom-document";
import { classerDocument } from "../lib/fiche-dossier";
import { trouverPieces, fichiersAJoindre } from "../lib/robot-onglets";
import { elaguerParLots, SEUIL_OCTETS } from "../lib/ia/elagage";
import type Anthropic from "@anthropic-ai/sdk";

const robot = readFileSync(new URL("../worker/robot.ts", import.meta.url), "utf8");
/** Le texte du cas d'un outil dans worker/robot.ts (jusqu'au cas suivant). */
const cas = (nom: string) => {
  const debut = robot.indexOf(`case "${nom}": {`);
  assert.ok(debut > 0, nom);
  return robot.slice(debut, robot.indexOf("\n          case \"", debut + 10));
};

const CTX: ContexteNom = { client: "DURAND CAMILLE", equipement: "LUNETTES", annees: { accord: 2026, facture: null, ordonnance: null }, numeroFacture: null };

test("devis : nommable par le robot, nommé comme les autres pièces, et dans « À faire signer » s'il n'est pas signé", () => {
  assert.ok((GENRES_NOMMABLES as readonly string[]).includes("devis"));
  assert.ok((GENRES_NOMMABLES as readonly string[]).includes("devis_signe"));
  // Les genres d'avant restent tous
  for (const g of ["accord_pec", "refus_pec", "demande_pec", "facture", "ordonnance", "bon_commande", "autre"]) assert.ok((GENRES_NOMMABLES as readonly string[]).includes(g), g);
  const nom = nomPourDocument(CTX, sujetNomme("devis")!, { nomOrigine: "Devis_normalise_000123.pdf", maintenant: new Date("2026-12-24T10:00:00Z") });
  assert.equal(nom, "DURAND CAMILLE DEVIS LUNETTES 2026.pdf");
  assert.deepEqual(classerDocument({ nom, genre: "devis" }), { genre: "Devis", aImprimer: true, aFaireSigner: true });
  const signe = nomPourDocument(CTX, sujetNomme("devis_signe")!, { nomOrigine: "scan.pdf", maintenant: new Date("2026-12-24T10:00:00Z") });
  assert.equal(signe, "DURAND CAMILLE DEVIS SIGNE LUNETTES 2026.pdf");
  assert.equal(classerDocument({ nom: signe, genre: "devis_signe" }).aFaireSigner, false);
  // Un second devis du même dossier ne remplace pas le premier
  assert.equal(nomPourDocument(CTX, { genre: "devis" }, { nomOrigine: "x.pdf", existants: [nom], maintenant: new Date("2026-12-24T10:00:00Z") }), "DURAND CAMILLE DEVIS LUNETTES 2026 (2).pdf");
});

test("seul un devis entre dans Miya depuis le logiciel quand la mission ne l'héberge pas", () => {
  assert.deepEqual([...GENRES_DEPUIS_LOGICIEL], ["devis", "devis_signe"]);
  assert.equal(rangeDepuisLeLogiciel("devis"), true);
  assert.equal(rangeDepuisLeLogiciel("devis_signe"), true);
  // Jamais une ordonnance (utilisée, pas hébergée), ni le reste
  for (const g of ["ordonnance", "accord_pec", "facture", "autre", ""]) assert.equal(rangeDepuisLeLogiciel(g), false, g);
  assert.equal(texteDevisRange("DURAND CAMILLE DEVIS LUNETTES 2026.pdf", "devis", false),
    "Devis rangé dans le dossier : « DURAND CAMILLE DEVIS LUNETTES 2026.pdf ». Il est dans « À faire signer » de l'onglet Documents du dossier. " +
    "Pour le joindre (visite du logiciel, plateforme, e-mail), appelle choisir_pieces avec ce nom, puis clique sur le bouton de fichier.");
  assert.match(texteDevisRange("X DEVIS SIGNE 2026.pdf", "devis_signe", true), /^Ce devis était déjà dans le dossier/);
  assert.doesNotMatch(texteDevisRange("X DEVIS SIGNE 2026.pdf", "devis_signe", true), /À faire signer/);
});

test("robot : un fichier du logiciel vu pendant la mission est proposable par choisir_pieces et se range comme devis", () => {
  // Téléchargement ou PDF affiché du logiciel, mission qui ne l'héberge pas : gardé dans le dossier temporaire du robot
  assert.match(robot, /joignable\(tmp\); fichiersDuLogiciel\.set\(tmp, \{ nom, type: pdf \? "application\/pdf" : "application\/octet-stream" \}\);/);
  assert.match(robot, /if \(await writeFile\(tmp, corps\)\.then\(\(\) => true, \(\) => false\)\) \{ vu\.fichier = tmp; fichiersDuLogiciel\.set\(tmp, \{ nom, type: "application\/pdf" \}\); \}/);
  // choisir_pieces : les pièces joignables d'abord, puis les fichiers du logiciel (joints seulement s'ils sont choisis)
  const choisir = cas("choisir_pieces");
  assert.match(choisir, /trouverPieces\(duLogicielVus, parmiPieces\.inconnus\)/);
  assert.match(choisir, /for \(const f of parmiLogiciel\.trouves\) joignable\(f\);/);
  // nommer_document : rangé seulement comme devis, et seulement dans le dossier de la mission
  const nommer = cas("nommer_document");
  assert.match(nommer, /if \(!rangeDepuisLeLogiciel\(sujet\.genre\)\) \{/);
  assert.match(nommer, /if \(!m\.dossier_id\) \{ texte = "Cette mission n'a pas de dossier/);
  assert.match(nommer, /await garder\(vu\.nom, contenu, type\?\.ok \? type\.type : vu\.type, true, sujet\)/);
  // Un devis rangé depuis le logiciel est compté comme document du logiciel : jamais renvoyé au logiciel ni pris pour preuve
  assert.match(robot, /if \(!telecharges\.includes\(doc\.id\) && !m\.document_ids\.includes\(doc\.id\)\) \{ telecharges\.push\(doc\.id\); if \(logiciel\) duLogiciel\.push\(doc\.id\); \}/);
  // Les règles d'avant restent : document de la mission seulement, ordonnance seulement dans une recherche de pièces
  assert.match(nommer, /Ce document n'a pas été récupéré par cette mission : il garde son nom/);
  assert.match(nommer, /if \(sujet\.genre === "ordonnance" && !recherchePieces\)/);
  // Le robot le sait (outil et consignes)
  assert.match(robot, /Devis normalisé exporté du logiciel du magasin \(PDF\) : genre devis/);
  assert.match(robot, /- Devis normalisé exporté du logiciel du magasin : lis-le, puis nommer_document \(genre devis\)/);
});

test("le devis rangé est trouvé sous son nouveau nom, et seul ce choix part au sélecteur", () => {
  const f = "/tmp/robot/7b0e/DURAND CAMILLE DEVIS LUNETTES 2026.pdf";
  const autres = ["/tmp/robot/a1/ordonnance-temp.pdf"];
  assert.deepEqual(trouverPieces([...autres, f], ["DURAND CAMILLE DEVIS LUNETTES 2026.pdf"]).trouves, [f]);
  assert.deepEqual(trouverPieces([...autres, f], ["devis"]).trouves, [f]);
  assert.deepEqual(fichiersAJoindre([...autres, f], false, [f]).fichiers, [f]);
});

test("lecture d'un document de la mission : PDF ou image d'après son contenu, taille limitée", () => {
  const pdf = Buffer.from("%PDF-1.7\n%fictif\n");
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const gif = Buffer.from("GIF89a....");
  const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.from([1, 2, 3, 4]), Buffer.from("WEBPVP8 ")]);
  const heic = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypheic")]);
  assert.equal(typeLisible(pdf), "application/pdf");
  assert.equal(typeLisible(jpeg), "image/jpeg");
  assert.equal(typeLisible(png), "image/png");
  assert.equal(typeLisible(gif), "image/gif");
  assert.equal(typeLisible(webp), "image/webp");
  assert.equal(typeLisible(heic), null);
  assert.equal(typeLisible(Buffer.from("bonjour")), null);
  assert.equal(typeLisible(Buffer.alloc(0)), null);
  // Le nom ne compte pas : un « .pdf » qui n'en est pas un n'est pas lu
  assert.deepEqual(lecturePossible("accord.pdf", Buffer.from("<html>")), { ok: false, texte: "Le document « accord.pdf » n'est ni un PDF ni une image lisible. Ouvre-le à l'écran et lis-le sur une capture d'écran avec zoom." });
  assert.deepEqual(lecturePossible("accord.pdf", pdf), { ok: true, type: "application/pdf" });
  assert.deepEqual(lecturePossible("photo.jpg", jpeg), { ok: true, type: "image/jpeg" });
  assert.equal(lecturePossible("vide.pdf", null).ok, false);
  // 2 Mo au plus : une fois encodé (≈ 2,8 Mo), le document laisse de la place sous la limite du relais du site (~4,5 Mo)
  assert.equal(TAILLE_MAX_LECTURE, 2 * 1024 * 1024);
  assert.ok(Math.ceil(TAILLE_MAX_LECTURE / 3) * 4 + SEUIL_OCTETS / 2 < 4_500_000);
  const lourd = Buffer.concat([pdf, Buffer.alloc(TAILLE_MAX_LECTURE)]);
  const r = lecturePossible("gros.pdf", lourd);
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.texte : "", /trop lourd pour être lu en entier \(2,0 Mo, au plus 2,0 Mo\)/);
  // Une photo de téléphone de 2,5 Mo n'est plus envoyée en entier : elle se lit sur une capture d'écran
  assert.equal(lecturePossible("photo.jpg", Buffer.concat([jpeg, Buffer.alloc(2.5 * 1024 * 1024)])).ok, false);
  assert.equal(lecturePossible("juste.pdf", Buffer.concat([pdf, Buffer.alloc(TAILLE_MAX_LECTURE - pdf.length)])).ok, true);
});

test("blocs joints pour l'IA : un PDF en document, une image précédée de son nom", () => {
  const blocs = blocsLecture([
    { nom: "accord.pdf", contenu: Buffer.from("%PDF-1.7"), type: "application/pdf" },
    { nom: "photo.png", contenu: Buffer.from([0x89, 0x50, 0x4e, 0x47]), type: "image/png" },
    // Le dernier PDF du site (sans type) : un document, comme avant
    { nom: "document-2026-12-24-1.pdf", contenu: Buffer.from("%PDF-1.4") },
  ]);
  assert.deepEqual(blocs.map((b) => b.type), ["document", "text", "image", "document"]);
  assert.deepEqual(blocs[0], { type: "document", title: "accord.pdf", source: { type: "base64", media_type: "application/pdf", data: Buffer.from("%PDF-1.7").toString("base64") } });
  assert.deepEqual(blocs[1], { type: "text", text: "Image « photo.png » :" });
  assert.deepEqual(blocs[2], { type: "image", source: { type: "base64", media_type: "image/png", data: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64") } });
});

test("robot : lire_document lit un document de la mission par son nom, seulement parmi les fichiers de la mission", () => {
  assert.match(robot, /properties: \{ document: \{ type: "string", description: "Nom d'un document de la mission/);
  const lire = cas("lire_document");
  // Seulement les fichiers de la mission (fournis, joignables, téléchargés) : jamais une lecture dans la base
  assert.match(lire, /const lisibles = \[\.\.\.new Set\(\[\.\.\.fichiers, \.\.\.fichiersDuLogiciel\.keys\(\)\]\)\];/);
  assert.match(lire, /const contenu = await readFile\(f\)\.catch\(\(\) => null\);/);
  assert.doesNotMatch(lire, /db\.(from|storage)/);
  assert.match(lire, /const possible = lecturePossible\(nomLu, contenu\);/);
  assert.match(lire, /aLire\.push\(\{ nom: nomLu, contenu, type: possible\.type \}\);/);
  // Inscrit « Lu par Miya » comme avant ; le chemin sans nom ne change pas
  assert.match(lire, /if \(idLu\) \{ lusParNom\.add\(idLu\); await inscrire\(idLu, "lu"\); \}/);
  assert.match(lire, /if \(doc\.id\) await inscrire\(doc\.id, "lu"\)/);
  assert.match(robot, /\.\.\.blocsLecture\(aLire\),/);
  // Les pièces fournies sont retenues (nom, genre) pour la lecture et le nommage
  assert.match(robot, /if \(!data\) return;\n    fournis\.set\(d\.id, d\);/);
});

test("document fourni encore sans type : nommable après lecture ; jamais un document dont le type est choisi", () => {
  assert.equal(documentFourniNommable({ nom: "DURAND CAMILLE DOCUMENT LUNETTES 2026.pdf", genre: "autre" }), true);
  assert.equal(documentFourniNommable({ nom: "DURAND CAMILLE DOCUMENT 2026 (2).pdf", genre: null }), true);
  assert.equal(documentFourniNommable({ nom: "scan_0001.pdf" }), true);
  assert.equal(documentFourniNommable({ nom: "IMG_0042.jpg", genre: "autre" }), true);
  // Type déjà choisi : par le genre, par le nom clair, ou par l'ancien nom
  assert.equal(documentFourniNommable({ nom: "scan_0001.pdf", genre: "accord_pec" }), false);
  assert.equal(documentFourniNommable({ nom: "DURAND CAMILLE ACCORD PEC LUNETTES 2026.pdf", genre: null }), false);
  assert.equal(documentFourniNommable({ nom: "DURAND CAMILLE ATTESTATION C2S LUNETTES 2026.pdf", genre: "autre" }), false);
  assert.equal(documentFourniNommable({ nom: "ordonnance du 12-12.pdf" }), false);
  assert.equal(documentFourniNommable({ nom: "Devis signé.pdf" }), false);
  // Robot : seulement un document fourni lu par son nom dans cette mission
  const nommer = cas("nommer_document");
  assert.match(nommer, /if \(fourni && lusParNom\.has\(fourni\.id\) && documentFourniNommable\(fourni\)\) \{/);
  assert.match(nommer, /await renommerDocument\(db, \{ ownerId: m\.owner_id, documentId: fourni\.id,/);
  // Jamais rendu temporaire : c'est un document de l'opticienne
  const fourniBloc = nommer.slice(nommer.indexOf("if (fourni && lusParNom"), nommer.indexOf("const noms = [...rangesIci.values()]"));
  assert.doesNotMatch(fourniBloc, /temporaire/);
});

test("conversation trop lourde : une image de document déjà lue est retirée comme un PDF déjà lu, jamais la dernière", () => {
  const gros = "A".repeat(Math.ceil(SEUIL_OCTETS / 2));
  const lu = (nom: string): Anthropic.MessageParam => ({ role: "user", content: [
    ...blocsLecture([{ nom, contenu: Buffer.from(gros), type: "image/jpeg" }]),
    { type: "text", text: "Voici le document demandé. Lis-le attentivement et continue la mission." },
  ] });
  const messages: Anthropic.MessageParam[] = [lu("photo-1.jpg"), { role: "assistant", content: "ok" }, lu("photo-2.jpg")];
  assert.equal(elaguerParLots(messages), true);
  const premier = messages[0].content as Anthropic.ContentBlockParam[];
  assert.deepEqual(premier.map((b) => b.type), ["text", "text", "text"]);
  assert.deepEqual(premier[1], { type: "text", text: "[image d'un document déjà lue, retirée]" });
  assert.deepEqual((messages[2].content as Anthropic.ContentBlockParam[]).map((b) => b.type), ["text", "image", "text"]);
});

test("nommer_document sans nom vise le dernier PDF du site : un document lu par son nom se nomme toujours par son nom", () => {
  const nommer = cas("nommer_document");
  // Plus de cible par défaut tirée de la dernière lecture par nom (une photo de l'opticienne n'est jamais renommée
  // à la place de l'accord téléchargé)
  assert.doesNotMatch(robot, /luParNom|luAvant/);
  assert.match(nommer, /: \(dernierPdf as \{ id\?: string \} \| null\)\?\.id;/);
  assert.match(nommer, /const fourni: PieceLue \| undefined = demande \? \[\.\.\.fournis\.values\(\)\]\.find\(\(d\) => pareil\(d\.nom\)\) : undefined;/);
  assert.match(nommer, /Un document de la mission lu par son nom se nomme avec son nom dans « document »/);
  assert.match(robot, /Sans « document », c'est le dernier PDF ouvert ou téléchargé sur le site ; un document lu par son nom \(lire_document avec « document »\) se nomme toujours avec son nom\./);
  // La lecture par nom dit le nom à donner
  assert.match(cas("lire_document"), /nommer_document \(document : « \$\{nomLu\} » ; accord, refus/);
});

test("facturation : un PDF du logiciel rangé comme FACTURE puis nommé devis n'est plus compté comme la facture", () => {
  const donnees = { factures_logiciel: ["doc-1", "doc-2"], reprise: { du_logiciel: ["doc-1", "doc-3"], tours: 4 }, vente: { choix: "facturer" } };
  const sans = sansFactureDuLogiciel(donnees, "doc-1");
  assert.deepEqual(idsDuLogiciel(sans).sort(), ["doc-2", "doc-3"]);
  // Les autres clés restent ; l'objet d'origine n'est pas touché
  assert.deepEqual(sans.vente, { choix: "facturer" });
  assert.equal((sans.reprise as { tours: number }).tours, 4);
  assert.deepEqual(donnees.factures_logiciel, ["doc-1", "doc-2"]);
  // Rien à retirer : rien ne change
  assert.deepEqual(sansFactureDuLogiciel({ autre: 1 }, "doc-1"), { autre: 1 });
  // Robot : seulement en facturation, seulement pour un genre autre que facture, et noté dans la mission
  const nommer = cas("nommer_document");
  assert.match(nommer, /if \(facturation && sujet\.genre !== "facture" && \(idsFactures\.has\(cibleId\)/);
  assert.match(nommer, /if \(cible\.fichier\) facturesFichiers\.delete\(cible\.fichier\);/);
  assert.match(nommer, /Object\.assign\(donnees, sansFactureDuLogiciel\(donnees, cibleId\)\);/);
  assert.match(nommer, /await db\.from\("missions"\)\.update\(\{ donnees \}\)\.eq\("id", m\.id\)\.eq\("owner_id", m\.owner_id\)/);
});
