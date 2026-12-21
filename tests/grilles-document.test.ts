import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { PAGES_MAX, preparerDocument } from "../lib/grilles-document";
import { classer, extraireLignes, fusionnerGrille, identificationDepuis, pagesPropres, reperColonnes, tableauDepuisLecture } from "../lib/grilles";

/** PDF de n pages, chaque page de largeur différente pour les reconnaître après découpe. */
async function pdf(n: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= n; i++) doc.addPage([100 + i, 200]);
  return doc.save();
}
const largeurs = async (base64: string) => (await PDFDocument.load(Buffer.from(base64, "base64"))).getPages().map((p) => p.getWidth());

test("un PDF est lu trois pages à la fois, dans l'ordre, chaque page numérotée dans l'import", async () => {
  const octets = await pdf(5);
  const a = await preparerDocument({ nom: "grille.pdf", type: "application/pdf", octets }, 1, 1);
  assert.ok(!("erreur" in a));
  assert.deepEqual([a.premiere, a.derniere, a.totalPages, a.suivante, a.type], [1, 3, 5, 4, "application/pdf"]);
  assert.deepEqual(await largeurs(a.base64), [101, 102, 103]);
  // Suite du même fichier, après une photo déjà lue comme page 1 de l'import
  const b = await preparerDocument({ nom: "grille.pdf", type: "", octets }, 4, 5);
  assert.ok(!("erreur" in b));
  assert.deepEqual([b.premiere, b.derniere, b.suivante], [5, 6, null]);
  assert.deepEqual(await largeurs(b.base64), [104, 105]);
  // Un PDF court part en entier
  const c = await preparerDocument({ nom: "court.PDF", type: "application/pdf", octets: await pdf(2) }, 1, 1);
  assert.ok(!("erreur" in c));
  assert.deepEqual([c.derniere, c.suivante], [2, null]);
});

test("photo et fichiers refusés : messages clairs, aucun envoi", async () => {
  const photo = await preparerDocument({ nom: "grille.jpg", type: "image/jpeg", octets: new Uint8Array([1, 2, 3]) }, 1, 3);
  assert.ok(!("erreur" in photo));
  assert.deepEqual([photo.premiere, photo.derniere, photo.totalPages, photo.suivante, photo.base64], [3, 3, 1, null, "AQID"]);
  const erreur = async (f: { nom: string; type: string; octets: Uint8Array }, debut = 1) => {
    const r = await preparerDocument(f, debut, 1);
    return "erreur" in r ? r.erreur : "";
  };
  assert.match(await erreur({ nom: "IMG_1.HEIC", type: "image/heic", octets: new Uint8Array([1]) }), /HEIC/);
  assert.match(await erreur({ nom: "grille.docx", type: "application/msword", octets: new Uint8Array([1]) }), /ni une photo/);
  assert.match(await erreur({ nom: "grille.jpg", type: "image/jpeg", octets: new Uint8Array([1]) }, 2), /qu’une page/);
  assert.match(await erreur({ nom: "faux.pdf", type: "application/pdf", octets: new Uint8Array([1, 2, 3]) }), /ne s’ouvre pas/);
  assert.match(await erreur({ nom: "long.pdf", type: "application/pdf", octets: await pdf(PAGES_MAX + 1) }), /41 pages/);
  assert.match(await erreur({ nom: "grille.pdf", type: "application/pdf", octets: await pdf(2) }, 3), /n’existe pas/);
  assert.match(await erreur({ nom: "vide.jpg", type: "image/jpeg", octets: new Uint8Array() }), /Choisissez/);
  // Au-delà de 4 Mo, Vercel refuserait l'envoi : le message le dit avant tout appel
  assert.match(await erreur({ nom: "lourde.jpg", type: "image/jpeg", octets: new Uint8Array(4 * 1024 * 1024 + 1) }), /dépasse 4 Mo/);
});

test("réponse simulée de la lecture : nettoyée, page d'origine gardée, rien n'entre sans relecture", async () => {
  const prepare = await preparerDocument({ nom: "grille.pdf", type: "application/pdf", octets: await pdf(5) }, 4, 4);
  assert.ok(!("erreur" in prepare));
  // Ce que l'IA pourrait rendre : une page en trop, une page oubliée, un montant douteux, une colonne d'achat
  const reponse = { pages: [
    { page: 4, illisible: false, lignes: [
      { libelle: "Unifocal 1.5 durci", reference: "UF15", indice: "1.5", traitements: "Durci", couleurs: "", panier: "Panier A", type: "Unifocaux",
        montants: [{ titre: "Prix de vente TTC par verre", valeur: "45,00 €" }, { titre: "Prix d'achat HT", valeur: "12,00" }] },
      { libelle: "Progressif confort", reference: "PC16", indice: "1.6", traitements: "", couleurs: "", panier: "Panier B", type: "Progressifs",
        montants: [{ titre: "Prix de vente TTC par verre", valeur: "1?0,00" }] },
    ] },
    { page: 7, illisible: false, lignes: [{ libelle: "Hors plage", montants: [{ titre: "Prix", valeur: "1" }] }] },
  ] };
  const pages = pagesPropres(reponse, prepare.premiere, prepare.derniere);
  assert.deepEqual(pages.map((p) => [p.page, p.illisible, p.lignes.length]), [[4, false, 2], [5, true, 0]]);
  const { tableau, origines, prixForces } = tableauDepuisLecture(pages, { 4: "grille.pdf, page 4", 5: "grille.pdf, page 5" });
  const r = reperColonnes(tableau, { prixForces });
  const id = identificationDepuis(r);
  assert.equal(r.entetes[id.colonnes.prix!], "Prix de vente TTC par verre");
  const lignes = extraireLignes(tableau, r, id, { origines, lectureAuto: true, prefixe: "p" });
  assert.deepEqual(lignes.map((l) => [l.origine, l.section, l.prix]), [
    ["grille.pdf, page 4", "Panier A · Unifocaux", "45,00"],
    ["grille.pdf, page 4", "Panier B · Progressifs", ""],
  ]);
  assert.deepEqual(classer(lignes, {}).map((c) => c.statut), ["a_verifier", "a_verifier"]);
  assert.equal(fusionnerGrille({}, lignes, "mettre_a_jour").bilan.ajoutees, 0);
});
