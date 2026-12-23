// « À facturer sur les plateformes » : regroupement, adresse du site, PDF. Tests GRATUITS : aucun appel à l'IA,
// aucun site, aucune base.
import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
import {
  adressePlateforme, COLONNES_PDF, dateFr, groupesAFacturer, lignesCellule, montantFr, nombreDossiersAFacturer, pdfAFacturer, propre,
  type DossierLu, type FactureLue,
} from "../lib/liste-facturer-plateformes";

const portail = (plateforme: string, extra: Record<string, unknown> = {}) =>
  ({ envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme, accord: "AC-1", date_delivrance: "2026-12-20", montant: 300, ...extra } });
const dossiers: DossierLu[] = [
  { id: "d1", titre: "CLIENT FICTIF — progressifs", champs: { vente: { fiche: { client: { naissance: "1971-04-02" } } } } },
  { id: "d2", titre: "MARTIN Claire", champs: {} },
  { id: "d3", titre: "PETIT Inès", champs: {} },
];

test("Seules les factures dont l'étape 2 reste à faire par l'opticien, regroupées par plateforme", () => {
  const factures: FactureLue[] = [
    { id: "f1", dossier_id: "d1", numero: "7738", statut: "emise", details: portail("Mercer Pro Santé") },
    { id: "f2", dossier_id: "d2", numero: "7740", statut: "emise", part_mutuelle: "210.5", date_emission: "2026-12-18",
      details: portail("Mercer Pro Santé", { accord: "", date_delivrance: "", montant: null }) },
    { id: "f3", dossier_id: "d3", numero: "7741", statut: "emise", details: portail("Almerys") },
    // Pas concernées : envoi par e-mail, étape 2 déjà faite, annulée, dossier inconnu (autre magasin)
    { id: "f4", dossier_id: "d3", numero: "7742", statut: "emise", details: { envoi_mutuelle: "a_faire" } },
    { id: "f5", dossier_id: "d3", numero: "7743", statut: "emise", details: { ...portail("Almerys"), envoi_mutuelle: "envoyee" } },
    { id: "f6", dossier_id: "d3", numero: "7744", statut: "annulee", details: portail("Almerys") },
    { id: "f7", dossier_id: "dX", numero: "7745", statut: "emise", details: portail("Almerys") },
  ];
  const g = groupesAFacturer(factures, dossiers);
  assert.deepEqual(g.map((x) => [x.plateforme, x.lignes.map((l) => l.numero)]), [["Almerys", ["7741"]], ["Mercer Pro Santé", ["7740", "7738"]]]);
  const ligneFictive = g[1].lignes.find((l) => l.numero === "7738")!;
  assert.deepEqual(ligneFictive, { factureId: "f1", dossierId: "d1", client: "CLIENT FICTIF", naissance: "1971-04-02", accord: "AC-1", delivrance: "2026-12-20", numero: "7738", montant: 300 });
  // Valeurs non relevées : la date de la facture pour la délivrance, la part mutuelle pour le montant, l'accord vide
  const claire = g[1].lignes.find((l) => l.numero === "7740")!;
  assert.equal(claire.accord, "");
  assert.equal(claire.delivrance, "2026-12-18");
  assert.equal(claire.montant, 210.5);
  assert.equal(claire.naissance, "");
  assert.equal(nombreDossiersAFacturer(g), 3);
});

test("Le montant n'est jamais le montant TTC, et jamais inventé", () => {
  const g = groupesAFacturer([{ id: "f", dossier_id: "d1", numero: "1", statut: "emise", montant_ttc: 420,
    details: portail("Mercer", { montant: null }) }], dossiers);
  assert.equal(g[0].lignes[0].montant, null);
});

test("« Ouvrir <Plateforme> » : l'adresse d'un accès du magasin qui la nomme, jamais autre chose", () => {
  const acces = [
    { nom: "MyEasy", url: "https://myeasy.exemple", type: "logiciel" },
    { nom: "Almerys", url: "https://almerys.exemple", type: "plateforme" },
    { nom: "Portail Mercer Pro Santé", url: "https://prosante.mercernet.fr/accueil", type: "plateforme" },
    { nom: "Faux", url: "javascript:alert(1)", type: "plateforme" },
  ];
  assert.equal(adressePlateforme("Mercer Pro Santé", acces), "https://prosante.mercernet.fr/accueil");
  assert.equal(adressePlateforme("Mercer", [{ nom: "Tiers payant", url: "https://prosante.mercernet.fr", type: "plateforme" }]), "https://prosante.mercernet.fr");
  assert.equal(adressePlateforme("Viamedis", acces), null);
  assert.equal(adressePlateforme("Faux", acces), null);
});

test("Formats : dates et montants lisibles par les polices du PDF", () => {
  assert.equal(dateFr("2026-12-22"), "22/12/2026");
  assert.equal(dateFr(""), "");
  assert.equal(montantFr(1234.5), "1 234,50 €");
  assert.equal(montantFr(null), "");
  assert.ok(!/[\u202f\u00a0]/.test(montantFr(1234567)));
  assert.equal(Math.round(COLONNES_PDF.reduce((s, c) => s + c.largeur, 0)), Math.round(595.28 - 72));
});

test("PDF A4 : un bloc par plateforme, plusieurs pages si besoin, sans erreur sur les caractères spéciaux", async () => {
  const lignes = Array.from({ length: 70 }, (_, i) => ({ factureId: `f${i}`, dossierId: `d${i}`, client: `CLIENT ${i} Prénom-très-long’ « test » avec un nom qui dépasse la colonne`,
    naissance: "1980-01-01", accord: `AC-${i}`, delivrance: "2026-12-20", numero: `${7700 + i}`, montant: i % 3 ? 300 + i : null }));
  const bytes = await pdfAFacturer({ magasin: "Optique des Lilas", date: "2026-12-22", groupes: [
    { plateforme: "Mercer Pro Santé", lignes: lignes.slice(0, 50) }, { plateforme: "Almerys", lignes: lignes.slice(50) },
  ] });
  const doc = await PDFDocument.load(bytes);
  assert.ok(doc.getPageCount() >= 3);
  const { width, height } = doc.getPage(0).getSize();
  assert.equal(Math.round(width), 595);
  assert.equal(Math.round(height), 842);
  // Liste vide : un PDF d'une page qui le dit
  assert.equal((await PDFDocument.load(await pdfAFacturer({ magasin: "", date: "2026-12-22", groupes: [] }))).getPageCount(), 1);
});

test("PDF : aucun nom mutilé, aucun n° d'accord ou de facture coupé", async () => {
  // Œ œ Š Ÿ Ž sont écrits ; une lettre que la police n'a pas perd seulement son accent
  assert.equal(propre("LECŒUR Łukasz"), "LECŒUR Lukasz");
  assert.equal(propre("Šimon Žižek, Ÿvette, Dvořák, Nguyễn"), "Šimon Žižek, Ÿvette, Dvorák, Nguyen");
  assert.equal(propre("Éloïse Müller-Façade 12 €"), "Éloïse Müller-Façade 12 €");
  const doc = await PDFDocument.create();
  const police = await doc.embedFont(StandardFonts.Helvetica);
  const largeur = COLONNES_PDF[2].largeur - 8;
  // Court : une ligne à la taille normale
  assert.deepEqual(lignesCellule("AC-778", police, 9, largeur), { taille: 9, lignes: ["AC-778"] });
  // Long : plus petit, puis sur plusieurs lignes, mais jamais tronqué
  for (const accord of ["2026-12-000123456789012", "2026-12-000123456789012-PEC-MERCER-PRO-SANTE-0001"]) {
    const c = lignesCellule(accord, police, 9, largeur);
    assert.equal(c.lignes.join(""), accord);
    assert.ok(c.lignes.every((l) => police.widthOfTextAtSize(l, c.taille) <= largeur), accord);
  }
  const nom = lignesCellule("LECŒUR-DUPONT DE LA VILLARDIÈRE Marie-Ségolène", police, 9, COLONNES_PDF[0].largeur - 8);
  assert.equal(nom.lignes.join(" "), "LECŒUR-DUPONT DE LA VILLARDIÈRE Marie-Ségolène");
  // Le PDF se fabrique avec ces valeurs
  const bytes = await pdfAFacturer({ magasin: "Optique Œillet", date: "2026-12-22", groupes: [{ plateforme: "Mercer Pro Santé", lignes: [
    { factureId: "f1", dossierId: "d1", client: "LECŒUR Łukasz", naissance: "", accord: "2026-12-000123456789012", delivrance: "2026-12-22", numero: "FA-2026-000077389999", montant: 300 },
  ] }] });
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);
});
