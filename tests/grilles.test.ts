import test from "node:test";
import assert from "node:assert/strict";
import {
  LIGNES_MAX_PAR_PARTIE, brouillonPropre, classer, compter, confirmer, contradiction, corriger, ecrireMontant, extraireLignes, fusionnerGrille,
  identificationDepuis, lireMontant, lireTableau, natureDepuisTitre, partieDepuisTexte, partiesManquantes, prixDeVente, raisonsDe, reperColonnes,
  separateurDe, tableauDepuisLecture, unitesDepuisTexte, validiteDepassee, pagesPropres, remplacerPages, garderSeule,
  garderBrouillonLocal, lireBrouillonLocal, LIGNES_MAX_BROUILLON, type Stockage,
  type Identification, type LigneImport,
} from "../lib/grilles";
import { fusionner, reponsesAdmises, tailleGrille, type Grille } from "../lib/inscription";

const ID: Identification = {
  colonnes: {}, nature: "vente", natureConfirmee: false, unite: "verre", taxe: "TTC", tva: "", panier: null, type: null, validiteDu: "", validiteAu: "",
};
const ligne = (plus: Partial<LigneImport> = {}): LigneImport => ({
  id: "l1", origine: "Ligne 1", section: "Panier A · Unifocaux", libelle: "Unifocal 1.5", reference: "", indice: "1.5", traitements: "", couleurs: "",
  prix: "45,00", extrait: "45", motifs: [], garder: true, ...plus,
});
/** Du fichier aux lignes, avec les réponses données. */
function lignesDe(texte: string, reponses: Partial<Identification> = {}, verrier = "Hephilens") {
  const tableau = lireTableau(texte);
  const r = reperColonnes(tableau);
  return { tableau, r, lignes: extraireLignes(tableau, r, { ...identificationDepuis(r), ...reponses }, { verrier }) };
}

// ---------------------------------------------------------------- Lecture du tableau

test("un CSV français : points-virgules, guillemets, virgule décimale", () => {
  const t = lireTableau('\uFEFFLibellé;Référence;Prix de vente TTC par verre\r\n"Unifocal 1,5 ; durci";UF15;"45,50"\r\n"Verre dit ""Confort""";C1;1 250,00 €\r\n\r\n');
  assert.deepEqual(t, [
    ["Libellé", "Référence", "Prix de vente TTC par verre"],
    ["Unifocal 1,5 ; durci", "UF15", "45,50"],
    ['Verre dit "Confort"', "C1", "1 250,00 €"],
  ]);
});

test("un tableau collé depuis Excel : tabulations, même si des cellules contiennent des points-virgules ou des virgules", () => {
  const colle = "Désignation\tIndice\tPrix TTC\nProgressif Confort; AR\t1,6\t120,00\nUnifocal, stock\t1.5\t45\n";
  assert.equal(separateurDe(colle), "\t");
  assert.deepEqual(lireTableau(colle)[1], ["Progressif Confort; AR", "1,6", "120,00"]);
  assert.equal(separateurDe("a,b,c\n1,2,3"), ",");
  assert.equal(separateurDe("a;b\n1,5;2"), ";");
});

test("une cellule entre guillemets peut contenir un retour à la ligne ; les espaces insécables sont nettoyés", () => {
  const t = lireTableau('Libellé;Prix\n"Progressif\nConfort";"1\u00A0250,00\u00A0€"');
  assert.deepEqual(t[1], ["Progressif Confort", "1 250,00 €"]);
});

// ---------------------------------------------------------------- Montants

test("les montants français sont lus en centimes", () => {
  const cas: [string, number][] = [
    ["45", 4500], ["45,5", 4550], ["45.50", 4550], ["1 250,00 €", 125000], ["1\u202F250,00\u00A0€", 125000], ["1.250,00", 125000], ["1,250.00", 125000],
    ["€ 45", 4500], ["45 € TTC", 4500], ["90,00 € la paire", 9000], ["37,50 HT", 3750], ["1'250.00", 125000], ["1.250.000", 125000000 > 99999999 ? -1 : 0],
  ];
  for (const [brut, attendu] of cas.filter(([, a]) => a > 0)) assert.equal(lireMontant(brut), attendu, brut);
});

test("un montant illisible ou ambigu n'est jamais deviné", () => {
  for (const brut of ["", "4S,00", "45,-", "1.250", "1,250", "12 50", "-45", "environ 45", "45 ou 50", "45,", "1,2,3", "sur devis", "45,123", null, undefined])
    assert.equal(lireMontant(brut), null, String(brut));
  assert.equal(ecrireMontant(4500), "45,00");
  assert.equal(ecrireMontant(125005), "1250,05");
});

// ---------------------------------------------------------------- Titres et colonnes

test("la nature d'une colonne de montants vient de son titre ; dans le doute, ce n'est pas un prix de vente", () => {
  assert.equal(natureDepuisTitre("Prix de vente TTC"), "vente");
  assert.equal(natureDepuisTitre("PV TTC"), "vente");
  assert.equal(natureDepuisTitre("Prix d'achat HT"), "achat");
  assert.equal(natureDepuisTitre("Tarif net verrier"), "achat");
  assert.equal(natureDepuisTitre("Remboursement mutuelle"), "mutuelle");
  assert.equal(natureDepuisTitre("Forfait verres"), "mutuelle");
  assert.equal(natureDepuisTitre("Barème Santéclair"), "reseau");
  assert.equal(natureDepuisTitre("Prix limite de vente"), "reseau");
  assert.equal(natureDepuisTitre("Prix"), null);
  assert.equal(natureDepuisTitre("Tarif TTC"), null);
});

test("unité, taxe, panier et type écrits en clair", () => {
  assert.deepEqual(unitesDepuisTexte("Prix TTC par verre"), { unite: "verre", taxe: "TTC" });
  assert.deepEqual(unitesDepuisTexte("Tarif HT la paire"), { unite: "paire", taxe: "HT" });
  assert.deepEqual(unitesDepuisTexte("Prix"), { unite: null, taxe: null });
  assert.deepEqual(partieDepuisTexte("PANIER A – UNIFOCAUX"), { panier: "A", type: "Unifocaux" });
  assert.deepEqual(partieDepuisTexte("Classe B progressifs"), { panier: "B", type: "Progressifs" });
  assert.deepEqual(partieDepuisTexte("100 % Santé"), { panier: "A", type: null });
  assert.deepEqual(partieDepuisTexte("Suppléments"), { panier: null, type: "Suppléments" });
  assert.deepEqual(partieDepuisTexte("Verre 1.6"), { panier: null, type: null });
});

test("les colonnes sont repérées par leurs titres, même sous une ligne de titre du document", () => {
  const tableau = lireTableau("Tarifs Hephilens 2027\nRéf.;Désignation;Ind.;Traitements inclus;Panier;Type de verre;Prix de vente TTC par verre\nUF15;Unifocal;1,5;Durci;A;Unifocal;45,00");
  const r = reperColonnes(tableau);
  assert.equal(r.ligneTitres, 1);
  assert.deepEqual(r.colonnes, { reference: 0, libelle: 1, indice: 2, traitements: 3, panier: 4, type: 5, prix: 6 });
  assert.deepEqual(r.aConfirmer, []);
  assert.deepEqual(r.prix, [{ index: 6, titre: "Prix de vente TTC par verre", nature: "vente", unite: "verre", taxe: "TTC" }]);
  const id = identificationDepuis(r);
  assert.equal(id.nature, "vente");
  assert.equal(id.unite, "verre");
  assert.equal(id.taxe, "TTC");
});

test("un titre « Prix » seul : la colonne est proposée, mais le type de prix, l'unité et la taxe restent sans réponse", () => {
  const r = reperColonnes(lireTableau("Libellé;Prix\nUnifocal 1.5;45"));
  assert.equal(r.colonnes.prix, 1);
  const id = identificationDepuis(r);
  assert.equal(id.nature, null);
  assert.equal(id.unite, null);
  assert.equal(id.taxe, null);
});

test("prix d'achat et prix de vente côte à côte : seule la colonne de vente est retenue", () => {
  const { r, lignes } = lignesDe("Libellé;Prix d'achat HT;Prix de vente TTC par verre\nPanier A - Unifocaux\nUnifocal 1.5;12,00;45,00");
  assert.equal(r.colonnes.prix, 2);
  assert.equal(lignes[0].prix, "45,00");
  assert.equal(lignes[0].extrait, "45,00");
});

test("deux colonnes de prix possibles, ou aucune colonne de prix de vente : rien n'est choisi d'office", () => {
  const deux = reperColonnes(lireTableau("Libellé;Prix 2026;Prix 2027\nUnifocal;45;47"));
  assert.equal(deux.colonnes.prix, undefined);
  assert.deepEqual(deux.aConfirmer, ["prix"]);
  const achat = reperColonnes(lireTableau("Libellé;Prix d'achat\nUnifocal;12"));
  assert.equal(achat.colonnes.prix, undefined);
  assert.deepEqual(achat.aConfirmer, ["prix"]);
  assert.equal(identificationDepuis(achat).nature, null);
});

test("sans ligne de titres : colonnes proposées d'après le contenu, toujours à confirmer", () => {
  const tableau = lireTableau("UF15\tUnifocal durci\t1.5\t45,00\nUF16\tUnifocal aminci\t1.6\t60,00\nPR16\tProgressif Confort\t1.6\t120,00");
  const r = reperColonnes(tableau);
  assert.equal(r.ligneTitres, -1);
  assert.equal(r.colonnes.libelle, 1);
  assert.equal(r.colonnes.prix, 3);
  assert.equal(r.colonnes.indice, 2);
  assert.deepEqual(r.aConfirmer, ["libelle", "prix"]);
  assert.deepEqual(r.entetes, ["Colonne 1", "Colonne 2", "Colonne 3", "Colonne 4"]);
});

test("une colonne « Supplément » oui / non marque les suppléments ; avec des libellés, elle est le libellé", () => {
  const drapeau = lignesDe("Libellé;Supplément;Prix de vente TTC par verre\nTransition;oui;60,00\nUnifocal 1.5;non;45,00", { panier: "A", type: "Unifocaux" });
  assert.equal(drapeau.r.colonnes.supplement, 1);
  assert.deepEqual(drapeau.lignes.map((l) => l.section), ["Suppléments", "Panier A · Unifocaux"]);
  const feuille = lignesDe("Supplément;Couleurs;Prix de vente TTC par verre\nTransition;gris, brun;60,00\nDégradé;brun;25,00", { type: "Suppléments" });
  assert.equal(feuille.r.colonnes.libelle, 0);
  assert.deepEqual(feuille.lignes.map((l) => [l.section, l.libelle, l.couleurs, l.prix]), [["Suppléments", "Transition", "gris, brun", "60,00"], ["Suppléments", "Dégradé", "brun", "25,00"]]);
});

// ---------------------------------------------------------------- Prix de vente TTC par verre

test("seul un prix de vente confirmé donne un prix : achat, barème, garanties et « sans réponse » restent vides", () => {
  for (const nature of ["achat", "reseau", "mutuelle", null] as const)
    assert.deepEqual(prixDeVente("45,00", { ...ID, nature }, false), { prix: "", motifs: ["pas_prix_de_vente"] }, String(nature));
  assert.deepEqual(prixDeVente("45,00", ID, false), { prix: "45,00", motifs: [] });
});

test("un fichier de prix d'achat ne donne aucun prix de vente, même si l'opticien choisit sa colonne", () => {
  const tableau = lireTableau("Désignation;Prix d'achat HT\nPanier B - Progressifs\nProgressif Confort 1.6;38,00");
  const r = reperColonnes(tableau);
  const id = { ...identificationDepuis(r), colonnes: { ...r.colonnes, prix: 1 }, nature: "achat" as const, unite: "verre" as const, taxe: "TTC" as const };
  const [l] = extraireLignes(tableau, r, id);
  assert.equal(l.prix, "");
  assert.equal(l.extrait, "38,00");
  assert.deepEqual(l.motifs, ["pas_prix_de_vente"]);
  // « Prix de vente » répondu contre le titre : refusé tant que l'opticien ne le confirme pas expressément
  const contre = { ...id, nature: "vente" as const };
  assert.equal(contradiction(r, contre), "achat");
  assert.equal(extraireLignes(tableau, r, contre)[0].prix, "");
  assert.equal(extraireLignes(tableau, r, { ...contre, natureConfirmee: true })[0].prix, "38,00");
  // La ligne reste hors de la grille tant que l'opticien n'a pas saisi son prix de vente
  assert.equal(fusionnerGrille({}, [l], "mettre_a_jour").bilan.ajoutees, 0);
});

test("unité ou taxe manquante : pas de prix, la ligne est à vérifier", () => {
  assert.deepEqual(prixDeVente("45", { ...ID, unite: null }, false), { prix: "", motifs: ["unite_manquante"] });
  assert.deepEqual(prixDeVente("45", { ...ID, taxe: null }, false), { prix: "", motifs: ["taxe_manquante"] });
  assert.deepEqual(prixDeVente("45", { ...ID, taxe: "HT", tva: "" }, false), { prix: "", motifs: ["taxe_manquante"] });
  assert.deepEqual(prixDeVente("4S,00", ID, false), { prix: "", motifs: ["prix_illisible"] });
  assert.deepEqual(prixDeVente("", ID, false), { prix: "", motifs: [] });
});

test("par paire et hors taxes : conversion en prix TTC par verre, arrondi signalé", () => {
  assert.deepEqual(prixDeVente("90,00", { ...ID, unite: "paire" }, false), { prix: "45,00", motifs: [] });
  assert.deepEqual(prixDeVente("99,99", { ...ID, unite: "paire" }, false), { prix: "50,00", motifs: ["arrondi"] });
  assert.deepEqual(prixDeVente("37,50", { ...ID, taxe: "HT", tva: "20" }, false), { prix: "45,00", motifs: [] });
  assert.deepEqual(prixDeVente("100", { ...ID, taxe: "HT", tva: "5,5" }, false), { prix: "105,50", motifs: [] });
  assert.deepEqual(prixDeVente("37,49", { ...ID, taxe: "HT", tva: "20" }, false), { prix: "44,99", motifs: ["arrondi"] });
  assert.deepEqual(prixDeVente("75 € HT la paire", { ...ID, unite: null, taxe: null, tva: "20" }, false), { prix: "45,00", motifs: [] });
  // L'unité écrite dans la cellule contredit la réponse : rien n'est calculé
  assert.deepEqual(prixDeVente("45 € HT", ID, false), { prix: "", motifs: ["unite_contredite"] });
  assert.deepEqual(prixDeVente("90 € la paire", ID, false), { prix: "", motifs: ["unite_contredite"] });
});

// ---------------------------------------------------------------- Lignes

const CSV = `Référence;Désignation;Indice;Traitements inclus;Panier;Type;Prix de vente TTC par verre
UF15;Unifocal durci;1,5;Durci;A;Unifocal;45,00
UF16;Unifocal aminci;1,6;Antireflet;A;Unifocal;60,00
PR15;Progressif Essentiel;1,5;Durci;A;Progressif;90,00
PR16;Progressif Confort;1,6;Antireflet;B;Progressif;1 250,00 €
UF17;Unifocal très aminci;1,67;Antireflet;B;Unifocal;4S,00
;Transition;;;;Supplément;60,00`;

test("un CSV complet : chaque ligne trouve sa partie, le montant illisible est à vérifier sans valeur inventée", () => {
  const { lignes, r, tableau } = lignesDe(CSV);
  assert.deepEqual(partiesManquantes(tableau, r, r.colonnes), { panier: false, type: false });
  assert.deepEqual(lignes.map((l) => l.section), ["Panier A · Unifocaux", "Panier A · Unifocaux", "Panier A · Progressifs", "Panier B · Progressifs", "Panier B · Unifocaux", "Suppléments"]);
  assert.deepEqual(lignes.map((l) => l.prix), ["45,00", "60,00", "90,00", "1250,00", "", "60,00"]);
  assert.deepEqual(lignes.map((l) => l.origine), ["Ligne 2", "Ligne 3", "Ligne 4", "Ligne 5", "Ligne 6", "Ligne 7"]);
  assert.equal(lignes[4].extrait, "4S,00");
  assert.deepEqual(raisonsDe(lignes[4]), ["Montant illisible"]);
  assert.deepEqual(compter(classer(lignes, {})), { nouvelle: 5, modifiee: 0, presente: 0, a_verifier: 1 });
});

test("les titres de partie dans la feuille servent de contexte ; sans eux, la question est à poser", () => {
  const avec = lignesDe("Libellé;Prix de vente TTC par verre\nPANIER A - UNIFOCAUX\nVerre 1.5;45\nVerre 1.6;60\nPanier B progressifs\nConfort 1.6;120\nSuppléments\nTransition;60");
  assert.deepEqual(avec.lignes.map((l) => l.section), ["Panier A · Unifocaux", "Panier A · Unifocaux", "Panier B · Progressifs", "Suppléments"]);
  const sans = lignesDe("Libellé;Prix de vente TTC par verre\nVerre 1.5;45\nProgressif Confort 1.6;120");
  assert.deepEqual(partiesManquantes(sans.tableau, sans.r, sans.r.colonnes), { panier: true, type: true });
  assert.deepEqual(sans.lignes.map((l) => l.section), [null, null]);
  assert.deepEqual(raisonsDe(sans.lignes[0]), ["Partie de la grille à choisir"]);
  // La réponse commune ne remplace pas ce que la ligne dit elle-même (« Progressif »)
  const repondu = lignesDe("Libellé;Prix de vente TTC par verre\nVerre 1.5;45\nProgressif Confort 1.6;120", { panier: "B", type: "Unifocaux" });
  assert.deepEqual(repondu.lignes.map((l) => l.section), ["Panier B · Unifocaux", "Panier B · Progressifs"]);
});

test("une ligne d'un autre verrier ou aux colonnes décalées est à vérifier", () => {
  const { lignes } = lignesDe("Verrier;Libellé;Panier;Type;Prix de vente TTC par verre\nHephilens SAS;Unifocal 1.5;A;Unifocal;45\nAutre Verrier;Unifocal 1.5;A;Unifocal;40\nHephilens;Unifocal 1.6;A;Unifocal;60;12");
  assert.deepEqual(lignes.map((l) => l.motifs), [[], ["autre_verrier"], ["colonnes_decalees"]]);
});

test("corriger un prix lève les doutes sur le montant ; « C'est vérifié » ne valide jamais une ligne incomplète", () => {
  const douteuse = ligne({ prix: "", extrait: "4S,00", motifs: ["prix_illisible", "lecture_auto"] });
  assert.equal(confirmer(douteuse), douteuse);
  const corrigee = corriger(douteuse, "prix", "45,00 €");
  assert.equal(corrigee.prix, "45,00");
  assert.deepEqual(corrigee.motifs, ["lecture_auto"]);
  assert.deepEqual(raisonsDe(corrigee), ["Lu automatiquement : à relire"]);
  assert.deepEqual(raisonsDe(confirmer(corrigee)), []);
  assert.equal(corriger(ligne(), "section", "Partie inconnue").section, null);
  assert.equal(corriger(ligne({ section: null }), "section", "Suppléments").section, "Suppléments");
  assert.deepEqual(raisonsDe(ligne({ libelle: " ", prix: "0" })), ["Libellé manquant", "Prix illisible"]);
});

// ---------------------------------------------------------------- Comparaison et fusion

const GRILLE: Grille = {
  "Panier A · Unifocaux": [
    { libelle: "Unifocal durci", reference: "UF15", indice: "1.5", traitements: "Durci", prix_ttc_par_verre: "45" },
    { libelle: "Unifocal aminci", reference: "UF16", indice: "1.6", prix_ttc_par_verre: "55" },
    { libelle: "", prix_ttc_par_verre: "" },
  ],
  "Suppléments": [{ libelle: "Transition", couleurs: "gris, brun", prix_ttc_par_verre: "60,00" }],
};

test("comparaison avec la grille : nouvelles lignes, prix modifiés, déjà présentes, à vérifier", () => {
  const { lignes } = lignesDe(CSV);
  const classees = classer(lignes, GRILLE);
  assert.deepEqual(classees.map((c) => c.statut), ["presente", "modifiee", "nouvelle", "nouvelle", "a_verifier", "presente"]);
  assert.equal(classees[1].ancienPrix, "55");
  assert.equal(classees[1].rangExistant, 1);
  assert.deepEqual(compter(classees), { nouvelle: 2, modifiee: 1, presente: 2, a_verifier: 1 });
});

test("même verre : par la référence quand les deux en ont une, sinon par le libellé, l'indice et les traitements", () => {
  const g: Grille = { "Panier A · Unifocaux": [{ libelle: "Unifocal 1.5", indice: "1,50", prix_ttc_par_verre: "45,00" }, { libelle: "Autre nom", reference: "REF-9", prix_ttc_par_verre: "70" }] };
  const st = (plus: Partial<LigneImport>) => classer([ligne(plus)], g)[0].statut;
  assert.equal(st({}), "presente");
  assert.equal(st({ libelle: "UNIFOCAL  1.5", indice: "1.5", reference: "X1" }), "presente");
  assert.equal(st({ indice: "1.6" }), "nouvelle");
  assert.equal(st({ libelle: "Nom changé", reference: "ref 9", prix: "70,00" }), "presente");
  assert.equal(st({ libelle: "Autre nom", reference: "REF-10", prix: "70,00" }), "nouvelle");
  assert.equal(st({ prix: "46" }), "modifiee");
});

test("même référence à deux prix dans le fichier : le choix est présenté, puis levé quand une seule ligne est gardée", () => {
  const a = ligne({ id: "l1", reference: "UF15" }), b = ligne({ id: "l2", reference: "UF15", prix: "48,00" }), c = ligne({ id: "l3", reference: "UF15" });
  const classees = classer([a, b, c], {});
  assert.deepEqual(classees.map((x) => [x.statut, x.conflit ?? false]), [["a_verifier", true], ["a_verifier", true], ["a_verifier", true]]);
  assert.equal(fusionnerGrille({}, [a, b, c], "mettre_a_jour").bilan.ajoutees, 0);
  // L'opticien ne garde que le prix à 48 €
  const choix = [{ ...a, garder: false }, b, { ...c, garder: false }];
  assert.deepEqual(classer(choix, {}).map((x) => x.statut), ["nouvelle", "nouvelle", "nouvelle"]);
  const { grille, bilan } = fusionnerGrille({}, choix, "ajouter");
  assert.deepEqual(grille, { "Panier A · Unifocaux": [{ libelle: "Unifocal 1.5", reference: "UF15", indice: "1.5", prix_ttc_par_verre: "48,00" }] });
  assert.equal(bilan.ecartees, 2);
  // Deux fois la même ligne au même prix : une seule entre
  assert.deepEqual(classer([a, c], {}).map((x) => x.statut), ["nouvelle", "presente"]);
  assert.equal(tailleGrille(fusionnerGrille({}, [a, c], "ajouter").grille), 1);
});

test("« Ajouter les lignes validées » : seules les nouvelles lignes entrent, les prix existants ne bougent pas", () => {
  const { lignes } = lignesDe(CSV);
  const avant = structuredClone(GRILLE);
  const { grille, bilan, restantes } = fusionnerGrille(GRILLE, lignes, "ajouter");
  assert.deepEqual(GRILLE, avant, "la grille d'origine n'est pas modifiée en place");
  assert.deepEqual(bilan, { ajoutees: 2, modifiees: 0, dejaPresentes: 2, enAttente: 1, prixNonModifies: 1, ecartees: 0, refuseesPleine: 0 });
  assert.equal(grille["Panier A · Unifocaux"], GRILLE["Panier A · Unifocaux"], "partie non concernée : rendue telle quelle");
  assert.equal(grille["Suppléments"], GRILLE["Suppléments"]);
  assert.deepEqual(grille["Panier A · Progressifs"], [{ libelle: "Progressif Essentiel", reference: "PR15", indice: "1,5", traitements: "Durci", prix_ttc_par_verre: "90,00" }]);
  assert.deepEqual(grille["Panier B · Progressifs"], [{ libelle: "Progressif Confort", reference: "PR16", indice: "1,6", traitements: "Antireflet", prix_ttc_par_verre: "1250,00" }]);
  assert.equal(grille["Panier B · Unifocaux"], undefined, "la ligne à vérifier reste hors de la grille");
  assert.deepEqual(restantes.map((l) => l.reference), ["UF16", "UF17"]);
});

test("« Mettre à jour la grille » : le prix modifié remplace l'ancien, le reste de la ligne existante est gardé", () => {
  const { lignes } = lignesDe(CSV);
  const { grille, bilan, restantes } = fusionnerGrille(GRILLE, lignes, "mettre_a_jour");
  assert.equal(bilan.modifiees, 1);
  assert.equal(bilan.prixNonModifies, 0);
  assert.deepEqual(grille["Panier A · Unifocaux"], [
    GRILLE["Panier A · Unifocaux"]![0],
    { libelle: "Unifocal aminci", reference: "UF16", indice: "1.6", prix_ttc_par_verre: "60,00" },
    { libelle: "", prix_ttc_par_verre: "" },
  ]);
  assert.equal(grille["Panier A · Unifocaux"]![0], GRILLE["Panier A · Unifocaux"]![0]);
  assert.deepEqual(restantes.map((l) => l.reference), ["UF17"]);
});

test("un nouvel import identique ne crée aucune seconde ligne", () => {
  const { lignes } = lignesDe(CSV);
  const une = fusionnerGrille(GRILLE, lignes, "mettre_a_jour");
  const deux = fusionnerGrille(une.grille, lignesDe(CSV).lignes, "mettre_a_jour");
  assert.deepEqual(deux.grille, une.grille);
  assert.deepEqual(deux.bilan, { ajoutees: 0, modifiees: 0, dejaPresentes: 5, enAttente: 1, prixNonModifies: 0, ecartees: 0, refuseesPleine: 0 });
  assert.equal(tailleGrille(deux.grille), tailleGrille(une.grille));
});

test("une ligne décochée est laissée de côté ; une ligne à vérifier corrigée entre à son tour", () => {
  const { lignes } = lignesDe(CSV);
  const choix = lignes.map((l) => (l.reference === "PR16" ? { ...l, garder: false } : l.reference === "UF17" ? corriger(l, "prix", "45,00") : l));
  const { grille, bilan } = fusionnerGrille(GRILLE, choix, "ajouter");
  assert.equal(bilan.ecartees, 1);
  assert.equal(bilan.enAttente, 0);
  assert.equal(grille["Panier B · Progressifs"], undefined);
  assert.deepEqual(grille["Panier B · Unifocaux"], [{ libelle: "Unifocal très aminci", reference: "UF17", indice: "1,67", traitements: "Antireflet", prix_ttc_par_verre: "45,00" }]);
});

test("la grille produite passe telle quelle par l'enregistrement de l'inscription", () => {
  const { grille } = fusionnerGrille(GRILLE, lignesDe(CSV).lignes, "mettre_a_jour");
  const admis = reponsesAdmises({ "grille:Hephilens": grille });
  const p = fusionner({ logiciel: "MyEasy", grilles: { Zeiss: { "Suppléments": [{ libelle: "Teinte", prix_ttc_par_verre: "20" }] } } }, admis, "2026-12-20T10:00:00.000Z");
  const enregistrees = p.grilles as Record<string, Grille>;
  assert.equal(tailleGrille(enregistrees.Hephilens), tailleGrille(grille));
  assert.deepEqual(enregistrees.Hephilens["Panier B · Progressifs"], grille["Panier B · Progressifs"]);
  assert.deepEqual(enregistrees.Zeiss, { "Suppléments": [{ libelle: "Teinte", prix_ttc_par_verre: "20" }] }, "la grille d'un autre verrier n'est pas touchée");
  assert.equal(p.logiciel, "MyEasy");
});

test("une partie pleine refuse les lignes en trop au lieu de les perdre à l'enregistrement", () => {
  const pleine: Grille = { "Panier A · Unifocaux": Array.from({ length: LIGNES_MAX_PAR_PARTIE }, (_, i) => ({ libelle: `Verre ${i}`, prix_ttc_par_verre: "10" })) };
  const { grille, bilan, restantes } = fusionnerGrille(pleine, [ligne({ libelle: "Verre en trop" })], "ajouter");
  assert.equal(grille["Panier A · Unifocaux"]!.length, LIGNES_MAX_PAR_PARTIE);
  assert.equal(bilan.refuseesPleine, 1);
  assert.equal(restantes.length, 1);
});

// ---------------------------------------------------------------- Brouillon, validité, lecture automatique

test("un brouillon relu est nettoyé, et refusé s'il vient d'un autre verrier", () => {
  const b = { version: 1, verrier: "Hephilens", date: "2026-12-20", validiteDu: "", validiteAu: "2027-12-31", lignes: [ligne({ motifs: ["lecture_auto", "inconnu" as never] }), { libelle: 3, section: "Ailleurs", prix: "45 €" }, null] };
  const propre = brouillonPropre(JSON.parse(JSON.stringify(b)), "Hephilens")!;
  assert.equal(propre.lignes.length, 2);
  assert.deepEqual(propre.lignes[0].motifs, ["lecture_auto"]);
  assert.deepEqual([propre.lignes[1].libelle, propre.lignes[1].section, propre.lignes[1].prix, propre.lignes[1].garder], ["", null, "45", true]);
  assert.equal(brouillonPropre(b, "Zeiss"), null);
  assert.equal(brouillonPropre({ version: 2, verrier: "Hephilens", lignes: [] }, "Hephilens"), null);
  assert.equal(brouillonPropre("texte", "Hephilens"), null);
});

test("validité dépassée", () => {
  assert.equal(validiteDepassee("2026-06-30", "2026-12-20"), true);
  assert.equal(validiteDepassee("2026-12-20", "2026-12-20T09:00:00Z"), false);
  assert.equal(validiteDepassee("", "2026-12-20"), false);
});

test("une lecture de photo ou de PDF suit le même chemin : titres écrits, page d'origine, tout est à relire", () => {
  const { tableau, origines, prixForces } = tableauDepuisLecture([
    { page: 2, illisible: false, lignes: [{ libelle: "Progressif Confort", reference: "PR16", indice: "1.6", traitements: "", couleurs: "", panier: "B", type: "Progressif", montants: [{ titre: "Prix d'achat HT", valeur: "38,00" }, { titre: "Prix public TTC / verre", valeur: "12O,00" }] }] },
    { page: 1, illisible: false, lignes: [{ libelle: "Unifocal durci", reference: "UF15", indice: "1.5", traitements: "Durci", couleurs: "", panier: "A", type: "Unifocal", montants: [{ titre: "Prix public TTC / verre", valeur: "45,00 €" }, { titre: "Prix d'achat HT", valeur: "12,00" }] }] },
    { page: 3, illisible: true, lignes: [] },
  ]);
  assert.deepEqual(origines, ["", "Page 1", "Page 2"]);
  const r = reperColonnes(tableau, { prixForces });
  assert.equal(r.aConfirmer.length, 0);
  assert.equal(r.entetes[r.colonnes.prix!], "Prix public TTC / verre");
  const lignes = extraireLignes(tableau, r, identificationDepuis(r), { origines, lectureAuto: true, prefixe: "p" });
  assert.deepEqual(lignes.map((l) => [l.origine, l.section, l.prix, l.motifs]), [
    ["Page 1", "Panier A · Unifocaux", "45,00", ["lecture_auto"]],
    ["Page 2", "Panier B · Progressifs", "", ["prix_illisible", "lecture_auto"]],
  ]);
  // Rien n'entre dans la grille sans relecture, ligne par ligne
  assert.equal(fusionnerGrille({}, lignes, "mettre_a_jour").bilan.ajoutees, 0);
  assert.equal(fusionnerGrille({}, lignes.map(confirmer), "mettre_a_jour").bilan.ajoutees, 1);
});

test("une lecture sans titre de colonne ne décide pas du type de prix à la place de l'opticien", () => {
  const { tableau, origines, prixForces } = tableauDepuisLecture([
    { page: 1, illisible: false, lignes: [{ libelle: "Unifocal durci", reference: "", indice: "1.5", traitements: "", couleurs: "", panier: "", type: "", montants: [{ titre: "", valeur: "45,00" }] }] },
  ]);
  const r = reperColonnes(tableau, { prixForces });
  const id = identificationDepuis(r);
  assert.equal(id.nature, null);
  const [l] = extraireLignes(tableau, r, id, { origines, lectureAuto: true });
  assert.equal(l.prix, "");
  assert.deepEqual(l.motifs, ["pas_prix_de_vente", "lecture_auto"]);
});

test("la lecture automatique est nettoyée : pages hors plage écartées, page manquante rendue illisible", () => {
  const brut = { pages: [
    { page: 3, illisible: false, lignes: [{ libelle: "  Unifocal\u00A0durci ", reference: 15, indice: "1.5", montants: [{ titre: "Prix", valeur: "45,00" }, { titre: "Vide", valeur: "" }], autre: "x" }, { libelle: "" , montants: [] }] },
    { page: 9, illisible: false, lignes: [{ libelle: "Hors plage", montants: [] }] },
    { page: 3, illisible: false, lignes: [{ libelle: "Doublon", montants: [] }] },
    { page: "4", lignes: [] },
  ] };
  const pages = pagesPropres(brut, 3, 4);
  assert.deepEqual(pages, [
    { page: 3, illisible: false, lignes: [{ libelle: "Unifocal durci", reference: "15", indice: "1.5", traitements: "", couleurs: "", panier: "", type: "", montants: [{ titre: "Prix", valeur: "45,00" }] }] },
    { page: 4, illisible: true, lignes: [] },
  ]);
  assert.deepEqual(pagesPropres(null, 1, 1), [{ page: 1, illisible: true, lignes: [] }]);
  // Reprise de la page 4 en photo : elle remplace l'ancienne, l'ordre des pages est gardé
  const relue = { page: 4, illisible: false, lignes: [{ ...pages[0].lignes[0], libelle: "Progressif" }] };
  assert.deepEqual(remplacerPages([pages[1], pages[0]], [relue]).map((p) => [p.page, p.illisible]), [[3, false], [4, false]]);
  // L'origine affichée peut nommer le fichier
  assert.deepEqual(tableauDepuisLecture(pages, { 3: "grille.pdf, page 1" }).origines, ["", "grille.pdf, page 1"]);
});

test("« Garder ce prix » laisse de côté les autres lignes du même verre, et seulement elles", () => {
  const a = ligne({ id: "l1", reference: "UF15" }), b = ligne({ id: "l2", reference: "UF15", prix: "48,00" });
  const autre = ligne({ id: "l3", reference: "PR16", libelle: "Progressif" }), ailleurs = ligne({ id: "l4", reference: "UF15", section: "Panier B · Unifocaux" });
  const suite = garderSeule([{ ...a, garder: false }, b, autre, ailleurs], "l1");
  assert.deepEqual(suite.map((l) => l.garder), [true, false, true, true]);
  assert.deepEqual(classer(suite, {}).map((x) => x.statut), ["nouvelle", "nouvelle", "nouvelle", "nouvelle"]);
  assert.equal(garderSeule(suite, "inconnu"), suite);
});

test("un brouillon reste dans le navigateur, par compte et par verrier, jamais dans les réglages du magasin", () => {
  const memoire = new Map<string, string>();
  const stockage: Stockage = { getItem: (k) => memoire.get(k) ?? null, setItem: (k, v) => void memoire.set(k, v), removeItem: (k) => void memoire.delete(k) };
  const b = { version: 1 as const, verrier: "Hephilens", date: "2026-12-20", validiteDu: "", validiteAu: "", lignes: [ligne()] };
  assert.deepEqual(garderBrouillonLocal(stockage, "compteA", "Hephilens", b), { ok: true });
  assert.deepEqual(garderBrouillonLocal(stockage, "compteA", "Zeiss", { ...b, verrier: "Zeiss" }), { ok: true });
  assert.equal(lireBrouillonLocal(stockage, "compteA", "Hephilens")?.lignes[0].prix, "45,00");
  // Un autre compte du même ordinateur ne voit rien ; un brouillon rangé sous un autre verrier est écarté
  assert.equal(lireBrouillonLocal(stockage, "compteB", "Hephilens"), null);
  memoire.set("miya-grille-brouillon:compteA:Essilor", JSON.stringify(b));
  assert.equal(lireBrouillonLocal(stockage, "compteA", "Essilor"), null);
  // Retirer le brouillon d'un verrier garde celui de l'autre
  garderBrouillonLocal(stockage, "compteA", "Hephilens", null);
  assert.equal(lireBrouillonLocal(stockage, "compteA", "Hephilens"), null);
  assert.equal(lireBrouillonLocal(stockage, "compteA", "Zeiss")?.verrier, "Zeiss");
  // Taille bornée ; mémoire pleine : message clair, rien n'est perdu en silence ; texte illisible : aucun brouillon
  // Trop de lignes : refusé avec un message, jamais coupé en silence ; l'ancien brouillon reste
  garderBrouillonLocal(stockage, "compteA", "Hephilens", b);
  const gros = { ...b, lignes: Array.from({ length: LIGNES_MAX_BROUILLON + 5 }, (_, i) => ligne({ id: `l${i}` })) };
  const refus = garderBrouillonLocal(stockage, "compteA", "Hephilens", gros);
  assert.equal(refus.ok, false);
  assert.match(refus.erreur!, /trop long/);
  assert.equal(lireBrouillonLocal(stockage, "compteA", "Hephilens")?.lignes.length, 1);
  const juste = { ...b, lignes: gros.lignes.slice(0, LIGNES_MAX_BROUILLON) };
  assert.deepEqual(garderBrouillonLocal(stockage, "compteA", "Hephilens", juste), { ok: true });
  assert.equal(lireBrouillonLocal(stockage, "compteA", "Hephilens")?.lignes.length, LIGNES_MAX_BROUILLON);
  const plein: Stockage = { ...stockage, setItem: () => { throw new Error("QuotaExceededError"); } };
  assert.equal(garderBrouillonLocal(plein, "compteA", "Hephilens", b).ok, false);
  memoire.set("miya-grille-brouillon:compteA:Hephilens", "{pas du json");
  assert.equal(lireBrouillonLocal(stockage, "compteA", "Hephilens"), null);
  assert.equal(garderBrouillonLocal(stockage, "", "Hephilens", b).ok, false);
});

test("deux verres de l'import pour une seule ligne de la grille (saisie sans indice) : aucun n'écrase l'autre", () => {
  const grille: Grille = { "Panier A · Unifocaux": [{ libelle: "Verre X", prix_ttc_par_verre: "50,00" }] };
  const a = ligne({ id: "l1", libelle: "Verre X", indice: "1.5", prix: "60,00" }), b = ligne({ id: "l2", libelle: "Verre X", indice: "1.6", prix: "80,00" });
  const classees = classer([a, b], grille);
  assert.deepEqual(classees.map((c) => c.statut), ["a_verifier", "a_verifier"]);
  assert.match(classees[0].raisons[0], /une seule ligne de votre grille/);
  const { grille: suite, bilan, restantes } = fusionnerGrille(grille, [a, b], "mettre_a_jour");
  assert.deepEqual(suite, grille);
  assert.equal(bilan.modifiees, 0);
  assert.equal(restantes.length, 2);
  // L'opticien laisse de côté le 1.6 : le 1.5 met à jour la ligne, une seule modification annoncée
  const choisi = fusionnerGrille(grille, [a, { ...b, garder: false }], "mettre_a_jour");
  assert.deepEqual(choisi.grille["Panier A · Unifocaux"], [{ libelle: "Verre X", prix_ttc_par_verre: "60,00" }]);
  assert.equal(choisi.bilan.modifiees, 1);
  // Une ligne de la grille avec indice : chaque verre trouve la sienne, comme avant
  const precise: Grille = { "Panier A · Unifocaux": [{ libelle: "Verre X", indice: "1.5", prix_ttc_par_verre: "50,00" }, { libelle: "Verre X", indice: "1.6", prix_ttc_par_verre: "70,00" }] };
  assert.deepEqual(classer([a, b], precise).map((c) => [c.statut, c.rangExistant]), [["modifiee", 0], ["modifiee", 1]]);
});
