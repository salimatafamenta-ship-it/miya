// « À facturer sur les plateformes à la chaîne » : ce que Miya décide pour chaque ligne d'après la fiche du portail
// (lib/facturer-chaine.ts). Tests GRATUITS : aucun appel à l'IA, aucun site, aucune base. Noms et numéros inventés.
import test from "node:test";
import assert from "node:assert/strict";
import {
  assureDuDossier, badgesDuPortail, CLES_FACTURER_PORTAIL, comparable, compteurs, controleMontant, dateLimite, echeanceApresDepot,
  equipementsDeLaLigne, estReportee, estSecuriteSociale, etatDeLaLigne, ficheDuPortail, informationsDeLaLigne, joursDuDelai,
  libelleEquipement, montantACopier, phraseEtat, piecesAttendues, piecesDeLaLigne, refusDuPortail, regleDeLaLigne, relierInformation,
  reponsesListe, trierLignes, valeurInformation, verificationsDeLaLigne,
  champDeCetteFacture, construireChaine, dateFactureDuDossier, genreDeLOption, groupesPourPapier, mutuelleDuDossier, titrePiecesPapier, unSeulPdf,
  type ChampConnu, type EntreeEtat, type FichePortail, type InfoLigne, type PieceLigne, type SourcesLigne,
} from "../lib/facturer-chaine";
import type { DocumentLu } from "../lib/liste-facturer-plateformes";

const OPTICIEN = "L'opticien facture lui-même sur le portail";
const fiches: FichePortail[] = [
  { id: "p:1", genre: "plateforme", nom: "Plateforme Exemple Santé", consignes: "1. Ouvrir « Factures »\n2. Saisir le n° d'accord",
    reponses: { facturation_portail: OPTICIEN, infos_portail: "N° PEC ; N° de facture ; Date de facture", donnees_facture: "Saisir le n° d'accord et la facture", delai_paiement_jours: "15 jours" } },
  { id: "p:2", genre: "plateforme", nom: "Autre Plateforme", reponses: { facturation_portail: OPTICIEN } },
  { id: "m:1", genre: "mutuelle", nom: "Mutuelle Portail Propre", reponses: { facturation_portail: OPTICIEN,
    pieces_portail: "Accord de prise en charge signé par le client ; Ordonnance de chaque équipement facturé ; Facture", presentation_pieces: "Toutes les pièces dans un seul PDF" } },
  { id: "m:2", genre: "mutuelle", nom: "Mutuelle Derrière", reponses: { pieces_portail: "Carte ou attestation de mutuelle ; Facture" } },
];
const champs: ChampConnu[] = [
  { cle: "numero_pec", nom: "N° PEC", type: "texte" }, { cle: "numero_facture", nom: "N° de facture", type: "texte" },
  { cle: "date_facture", nom: "Date de facture", type: "date" }, { cle: "part_mutuelle", nom: "Part mutuelle", type: "montant" },
  { cle: "montant_accorde", nom: "Montant accordé", type: "montant" }, { cle: "date_validite", nom: "Date de validité", type: "date" },
];
const doc = (id: string, nom: string, jours = 0): DocumentLu => ({ id, dossier_id: "d1", nom, chemin: `o/d1/${id}`, created_at: `2026-12-${String(10 + jours).padStart(2, "0")}T10:00:00Z` });

test("clés de La norme et réponses à plusieurs choix", () => {
  assert.deepEqual([...CLES_FACTURER_PORTAIL], ["infos_portail", "pieces_portail", "presentation_pieces", "delai_paiement_jours"]);
  assert.deepEqual(reponsesListe("N° PEC ; N° de facture ; n° pec"), ["N° PEC", "N° de facture"]);
  assert.deepEqual(reponsesListe(["Facture", " ", "Devis signé"]), ["Facture", "Devis signé"]);
  assert.deepEqual(reponsesListe("Facture\nOrdonnance"), ["Facture", "Ordonnance"]);
  assert.deepEqual(reponsesListe(undefined), []);
  assert.equal(comparable("N° de facture du logiciel"), "n de facture du logiciel");
});

test("la fiche du portail : par identifiant, par nom, par mot-clé ; inconnue sinon", () => {
  assert.equal(ficheDuPortail({ nom: "Nom changé", ficheId: "m:1" }, fiches)?.id, "m:1");
  assert.equal(ficheDuPortail({ nom: "Plateforme Exemple" }, fiches)?.id, "p:1");
  assert.equal(ficheDuPortail({ nom: "Mutuelle Portail Propre" }, fiches)?.id, "m:1");
  assert.equal(ficheDuPortail({ nom: "Inconnu Total" }, fiches), null);
  assert.equal(ficheDuPortail({ nom: "" }, fiches), null);
});

test("règle : la plateforme décide, la mutuelle derrière ajoute seulement des pièces ; portail propre ; inconnu", () => {
  const r = regleDeLaLigne({ nom: "Plateforme Exemple Santé" }, "Mutuelle Derrière", fiches);
  assert.equal(r.fiche?.id, "p:1");
  assert.deepEqual(r.infos, ["N° PEC", "N° de facture", "Date de facture"]);
  // Pièces de la plateforme : aucune ; la mutuelle ajoute les siennes, nommées « en plus »
  assert.deepEqual(r.pieces, [{ libelle: "Carte ou attestation de mutuelle", enPlus: "Mutuelle Derrière" }, { libelle: "Facture", enPlus: "Mutuelle Derrière" }]);
  assert.equal(r.delaiJours, 15);
  assert.deepEqual(r.commentFaire, { texte: "Saisir le n° d'accord et la facture", etapes: ["Ouvrir « Factures »", "Saisir le n° d'accord"] });
  assert.equal(r.unSeulPdf, false);
  // Mutuelle inconnue : la règle de la plateforme seule
  assert.deepEqual(regleDeLaLigne({ nom: "Plateforme Exemple Santé" }, "Mutuelle Inconnue", fiches).pieces, []);
  // Mutuelle qui a son propre portail : sa fiche décide
  const m = regleDeLaLigne({ nom: "Mutuelle Portail Propre" }, null, fiches);
  assert.equal(m.fiche?.id, "m:1");
  assert.deepEqual(m.pieces.map((p) => p.libelle), ["Accord de prise en charge signé par le client", "Ordonnance de chaque équipement facturé", "Facture"]);
  assert.equal(m.unSeulPdf, true);
  assert.deepEqual(m.infos, []);
  assert.equal(m.delaiJours, null);
  // Fiche pas encore réglée : les informations habituelles de la liste d'avant
  const nr = regleDeLaLigne({ nom: "Autre Plateforme" }, null, fiches);
  assert.equal(nr.nonReglee, true);
  assert.deepEqual(nr.infos, ["N° PEC", "Date de naissance", "Date de délivrance", "N° de facture", "Part mutuelle"]);
  // … et les pièces habituelles (accord, ordonnance, facture), comme la garde des ordonnances
  assert.deepEqual(nr.pieces.map((p) => p.libelle), ["Accord de prise en charge", "Ordonnance de chaque équipement facturé", "Facture"]);
  // Portail inconnu : pas de fiche, les informations et pièces habituelles à titre indicatif
  const inc = regleDeLaLigne({ nom: "Inconnu Total" }, null, fiches);
  assert.equal(inc.fiche, null);
  assert.equal(inc.nonReglee, true);
  assert.equal(inc.pieces.length, 3);
});

test("badges Saisie / Dépôt : selon ce que la fiche règle, pas un réglage", () => {
  assert.deepEqual(badgesDuPortail(fiches[0]), { saisie: true, depot: false });
  assert.deepEqual(badgesDuPortail(fiches[2]), { saisie: false, depot: true });
  assert.deepEqual(badgesDuPortail({ ...fiches[0], reponses: { ...fiches[0].reponses, pieces_portail: "Facture" } }), { saisie: true, depot: true });
  assert.deepEqual(badgesDuPortail(null), { saisie: false, depot: false });
});

test("délai de paiement lu dans le choix, échéance = dépôt + délai, 30 jours sinon", () => {
  assert.equal(joursDuDelai("7 jours"), 7);
  assert.equal(joursDuDelai("60 jours"), 60);
  assert.equal(joursDuDelai("20 jours"), 20);
  assert.equal(joursDuDelai("2 semaines"), 14);
  assert.equal(joursDuDelai(["45 jours"]), 45);
  assert.equal(joursDuDelai("rapide"), null);
  assert.equal(joursDuDelai("0 jour"), null);
  assert.equal(echeanceApresDepot("2026-12-23", 15), "2027-01-07");
  assert.equal(echeanceApresDepot("2026-12-23", null), "2027-01-22");
});

test("informations reliées aux champs de la fiche du dossier, calculées, ou à trouver par vous", () => {
  assert.deepEqual(relierInformation("N° PEC", champs), { libelle: "N° PEC", source: "champ", cle: "numero_pec", type: "texte" });
  assert.deepEqual(relierInformation("montant_accorde", champs), { libelle: "montant_accorde", source: "champ", cle: "montant_accorde", type: "montant" });
  assert.deepEqual(relierInformation("Date de naissance", champs), { libelle: "Date de naissance", source: "calcul", cle: "naissance" });
  assert.deepEqual(relierInformation("N° de facture du logiciel", champs), { libelle: "N° de facture du logiciel", source: "calcul", cle: "numero_logiciel" });
  assert.deepEqual(relierInformation("Code secret du portail", champs), { libelle: "Code secret du portail", source: "inconnu" });
  assert.equal(estSecuriteSociale("N° de sécurité sociale"), true);
  assert.equal(estSecuriteSociale("NIR"), true);
  assert.equal(estSecuriteSociale("N° PEC"), false);
});

const sources = (o: Partial<SourcesLigne> = {}): SourcesLigne => ({
  champs: { montant_accorde: "210,50", date_validite: "2027-01-15" },
  facture: { numero: "F-100", numeroLogiciel: "L-200", dateEmission: "2026-12-18", partMutuelle: 210.5, montantTtc: 400,
    portail: { accord: "AC-TEST-1", date_delivrance: "2026-12-20", montant: 210.5 } },
  pec: null, naissance: "1980-03-04", ...o,
});

test("valeurs des informations : replis connus, formats à coller, et jamais le n° de sécurité sociale", () => {
  const s = sources();
  const v = (libelle: string) => valeurInformation(relierInformation(libelle, champs), s);
  assert.deepEqual(v("N° PEC"), { libelle: "N° PEC", cle: "numero_pec", affichee: "AC-TEST-1", copie: "AC-TEST-1", manque: false, inconnue: false });
  assert.equal(v("N° de facture").copie, "L-200");
  assert.equal(v("Date de facture").copie, "18/12/2026");
  assert.equal(v("Part mutuelle").affichee, "210,50 €");
  assert.equal(v("Part mutuelle").copie, "210,50");
  assert.equal(v("Date de naissance").copie, "04/03/1980");
  assert.equal(v("Date de délivrance").copie, "20/12/2026");
  assert.equal(v("Date de validité").copie, "15/01/2027");
  assert.deepEqual(v("Code secret du portail"), { libelle: "Code secret du portail", cle: null, affichee: "à trouver par vous", copie: "", manque: true, inconnue: true });
  // Le champ du dossier passe avant le n° relevé ; la prise en charge enregistrée en dernier
  assert.equal(valeurInformation(relierInformation("N° PEC", champs), sources({ champs: { numero_pec: "AC-CHAMP" } })).copie, "AC-CHAMP");
  assert.equal(valeurInformation(relierInformation("N° PEC", champs), sources({ facture: { numero: "F-1" }, pec: { numero: "AC-PEC" } })).copie, "AC-PEC");
  assert.equal(valeurInformation(relierInformation("N° PEC", champs), sources({ facture: { numero: "F-1" } })).affichee, "manque");
  // Ordre : le n° d'accord en premier ; le n° de sécurité sociale n'est jamais montré
  const infos = informationsDeLaLigne(["N° de facture", "N° de sécurité sociale", "N° PEC"], champs, s);
  assert.deepEqual(infos.map((i) => i.libelle), ["N° PEC", "N° de facture"]);
  assert.equal(montantACopier(1234.5), "1 234,50");
});

test("équipement : noms de l'accord et de la facture, champs mixtes, vente, type du dossier", () => {
  assert.deepEqual(equipementsDeLaLigne({ docs: [doc("a", "TEST CLIENT ACCORD PEC LENTILLES 2026.pdf")], typeDossier: "Lunettes" }), ["LENTILLES"]);
  assert.deepEqual(equipementsDeLaLigne({ docs: [doc("a", "TEST CLIENT ACCORD PEC LENTILLES 2026.pdf"), doc("f", "TEST CLIENT FACTURE LUNETTES 2026.pdf")] }), ["LENTILLES", "LUNETTES"]);
  assert.deepEqual(equipementsDeLaLigne({ docs: [], champs: { lentilles_produit: "Mensuelles", monture: "Acétate" } }), ["LENTILLES", "LUNETTES"]);
  assert.deepEqual(equipementsDeLaLigne({ docs: [], venteEquipement: "Lunettes" }), ["LUNETTES"]);
  assert.deepEqual(equipementsDeLaLigne({ docs: [], typeDossier: "Lentilles" }), ["LENTILLES"]);
  assert.deepEqual(equipementsDeLaLigne({ docs: [], typeDossier: "Autre" }), []);
  // Lunettes et lentilles : « Mixte » (type court de la ligne fine)
  assert.equal(libelleEquipement(["LENTILLES", "LUNETTES"]), "Mixte");
  assert.equal(libelleEquipement(["LENTILLES"]), "Lentilles");
  assert.equal(libelleEquipement([]), "");
});

test("pièces attendues : chaque option reliée à un genre ; l'ordonnance de chaque équipement ; option incomprise", () => {
  const p = piecesAttendues([
    { libelle: "Accord de prise en charge signé par le client" }, { libelle: "Ordonnance de chaque équipement facturé" },
    { libelle: "Facture" }, { libelle: "Devis signé" }, { libelle: "Carte ou attestation de mutuelle", enPlus: "Mutuelle Derrière" },
    { libelle: "Photo de la monture" },
  ], ["LENTILLES", "LUNETTES"]);
  assert.deepEqual(p.map((x) => [x.libelle, x.genre, x.signee ?? false, x.equipement ?? null, x.enPlus ?? null]), [
    ["Accord de prise en charge signé par le client", "Accord PEC", true, null, null],
    ["Ordonnance lentilles", "Ordonnance", false, "LENTILLES", null],
    ["Ordonnance lunettes", "Ordonnance", false, "LUNETTES", null],
    ["Facture", "Facture", false, null, null],
    ["Devis signé", "Devis signé", false, null, null],
    ["Carte ou attestation de mutuelle", "Carte mutuelle", false, null, "Mutuelle Derrière"],
    ["Photo de la monture", null, false, null, null],
  ]);
  // Équipement inconnu : une seule ordonnance
  assert.deepEqual(piecesAttendues([{ libelle: "Ordonnance de chaque équipement facturé" }], []).map((x) => x.libelle), ["Ordonnance"]);
});

test("documents de chaque pièce : signé, par équipement, à vérifier, absent, inconnu", () => {
  const attendues = piecesAttendues([
    { libelle: "Accord de prise en charge signé par le client" }, { libelle: "Ordonnance de chaque équipement facturé" },
    { libelle: "Facture" }, { libelle: "Devis signé" }, { libelle: "Photo de la monture" },
  ], ["LENTILLES", "LUNETTES"]);
  const docs = [
    doc("acc", "TEST CLIENT ACCORD PEC AC-TEST-1 2026.pdf", 1), doc("accs", "TEST CLIENT ACCORD PEC AC-TEST-1 SIGNE 2026.pdf", 2),
    doc("olen", "TEST CLIENT ORDOS LENTILLES 2026.jpg", 1), doc("fac", "TEST CLIENT FACTURE F-100 2026.pdf", 3),
  ];
  const r = piecesDeLaLigne(attendues, docs, { numeros: ["F-100"], accord: "AC-TEST-1" });
  const vu = (p: PieceLigne) => [p.piece.libelle, p.document?.id ?? null, !!p.aVerifier, !!p.manque, !!p.inconnue];
  assert.deepEqual(r.map(vu), [
    ["Accord de prise en charge signé par le client", "accs", false, false, false],
    ["Ordonnance lentilles", "olen", false, false, false],
    ["Ordonnance lunettes", null, false, true, false],
    ["Facture", "fac", false, false, false],
    ["Devis signé", null, false, true, false],
    ["Photo de la monture", null, true, false, true],
  ]);
  // Accord présent mais pas dit « signé » : proposé, à vérifier (signature)
  const nonSigne = piecesDeLaLigne(attendues.slice(0, 1), [docs[0]], { numeros: [], accord: "AC-TEST-1" })[0];
  assert.equal(nonSigne.document?.id, "acc");
  assert.match(nonSigne.aVerifier ?? "", /signé par le client/);
  // Ordonnance sans indice d'équipement, dossier mixte : à vérifier ; dossier d'un seul équipement : prise telle quelle
  const sans = doc("o", "TEST CLIENT ORDOS 2026.jpg");
  assert.equal(piecesDeLaLigne(attendues.slice(1, 3), [sans])[0].aVerifier !== undefined, true);
  const seul = piecesDeLaLigne(piecesAttendues([{ libelle: "Ordonnance de chaque équipement facturé" }], ["LUNETTES"]), [sans])[0];
  assert.equal(seul.document?.id, "o");
  assert.equal(seul.aVerifier, undefined);
});

test("montant : égal à l'accord au centime, sinon l'écart dit dans quel sens ; inconnu à vérifier", () => {
  assert.deepEqual(controleMontant(210.5, 210.5), { ok: true });
  assert.deepEqual(controleMontant(210.5, 210.499999), { ok: true });
  assert.deepEqual(controleMontant(200, 212.09), { ok: false, ecart: 12.09, raison: "Écart de 12,09 € : la facture dépasse l’accord" });
  assert.deepEqual(controleMontant(212.09, 200), { ok: false, ecart: -12.09, raison: "Écart de 12,09 € : la facture est en dessous de l’accord" });
  assert.deepEqual(controleMontant(200, 200.01), { ok: false, ecart: 0.01, raison: "Écart de 0,01 € : la facture dépasse l’accord" });
  assert.deepEqual(controleMontant(null, 200), { ok: false, raison: "montant de l’accord inconnu" });
  assert.deepEqual(controleMontant(200, null), { ok: false, raison: "part mutuelle de la facture inconnue" });
});

test("date limite : fin de validité de l'accord, urgente à 7 jours ou moins, expirée la veille passée", () => {
  assert.deepEqual(dateLimite("2027-01-15", "2026-12-23"), { date: "2027-01-15", jours: 23, urgent: false, expire: false });
  assert.deepEqual(dateLimite("30/12/2026", "2026-12-23"), { date: "2026-12-30", jours: 7, urgent: true, expire: false });
  assert.deepEqual(dateLimite("2026-12-23", "2026-12-23"), { date: "2026-12-23", jours: 0, urgent: true, expire: false });
  assert.deepEqual(dateLimite("2026-12-22", "2026-12-23"), { date: "2026-12-22", jours: -1, urgent: true, expire: true });
  assert.equal(dateLimite("", "2026-12-23"), null);
});

const info = (libelle: string, o: Partial<InfoLigne> = {}): InfoLigne => ({ libelle, affichee: "x", copie: "x", manque: false, inconnue: false, cle: null, ...o });
const piece = (libelle: string, genre: PieceLigne["piece"]["genre"], o: Partial<PieceLigne> = {}): PieceLigne =>
  ({ piece: { libelle, option: libelle, genre }, document: { id: libelle, nom: `${libelle}.pdf`, chemin: "c", autres: [] }, ...o });
const entree = (o: Partial<EntreeEtat> = {}): EntreeEtat => ({
  portail: "Plateforme Exemple Santé", ficheConnue: true,
  infos: [info("N° PEC", { cle: "numero_pec" }), info("N° de facture", { cle: "numero_facture" })],
  pieces: [piece("Facture", "Facture")], montant: { ok: true }, limite: dateLimite("2027-01-15", "2026-12-23"),
  accord: { document: true, numero: true, validite: true, montant: true }, refus: null, ...o,
});

test("état de la ligne : Prêt, Incomplet (ce qui manque est nommé), À vérifier (avec la raison)", () => {
  assert.deepEqual(etatDeLaLigne(entree()), { etat: "pret", raisons: [] });
  // Il manque une pièce : incomplet, la pièce est nommée
  const inc = etatDeLaLigne(entree({ pieces: [piece("Ordonnance lentilles", "Ordonnance", { document: null, manque: "Pas d’ordonnance" })] }));
  assert.equal(inc.etat, "incomplet");
  assert.equal(phraseEtat(inc.etat, inc.raisons), "Incomplet : il manque l’ordonnance lentilles");
  // Information à trouver par vous : incomplet
  assert.equal(etatDeLaLigne(entree({ infos: [info("Code", { inconnue: true, manque: true })] })).etat, "incomplet");
  // Écart de montant : à vérifier, même s'il manque une pièce ; la phrase dit les deux (la raison forte d'abord)
  const ecart = etatDeLaLigne(entree({ montant: controleMontant(200, 212.09), pieces: [piece("Facture", "Facture", { document: null, manque: "x" })] }));
  assert.equal(ecart.etat, "a_verifier");
  assert.equal(phraseEtat(ecart.etat, ecart.raisons), "À vérifier : Écart de 12,09 € : la facture dépasse l’accord ; il manque la facture");
  // Montant de l'accord inconnu : incomplet (à noter dans le dossier), jamais Prêt ; « À vérifier » reste pour l'écart
  const inconnu = etatDeLaLigne(entree({ montant: controleMontant(null, 200) }));
  assert.equal(phraseEtat(inconnu.etat, inconnu.raisons), "Incomplet : Montant de l’accord inconnu");
  // Accord expiré : jamais Prêt
  const exp = etatDeLaLigne(entree({ limite: dateLimite("2026-12-20", "2026-12-23") }));
  assert.equal(phraseEtat(exp.etat, exp.raisons), "À vérifier : Accord expiré le 20/12/2026 : refaire la demande");
  // Portail inconnu : jamais Prêt
  assert.equal(etatDeLaLigne(entree({ ficheConnue: false })).etat, "a_verifier");
  // Le portail refuse : à vérifier, avec le motif
  const refus = etatDeLaLigne(entree({ refus: { motif: "accord introuvable" } }));
  assert.equal(phraseEtat(refus.etat, refus.raisons), "À vérifier : Le portail refuse : accord introuvable");
  // Une pièce n'est JAMAIS « à vérifier » (24/12) : document douteux, Miya le lit ; option incomprise, à trouver par vous
  const douteux = etatDeLaLigne(entree({ pieces: [piece("Facture", "Facture", { aVerifier: "son nom…" })] }));
  assert.equal(phraseEtat(douteux.etat, douteux.raisons), "Incomplet : Miya lit « Facture.pdf »");
  const inconnue = etatDeLaLigne(entree({ pieces: [piece("Photo", null, { document: null, inconnue: true, aVerifier: "?" })] }));
  assert.equal(phraseEtat(inconnue.etat, inconnue.raisons), "Incomplet : « Photo » : à trouver par vous");
});

test("accord fait par l'opticien : Miya le lit toute seule (jamais « à vérifier ») ; illisible : petite note et « relire »", () => {
  const manque = { affichee: "manque", copie: "", manque: true };
  const accordSansValeurs = { document: true, numero: false, validite: false, montant: false };
  const base = { montant: controleMontant(null, 200), infos: [info("N° PEC", { cle: "numero_pec", ...manque })], limite: null };
  // Aucun accord, pas de logiciel où chercher : Incomplet « accord à scanner par vous », sans répéter le n° d'accord manquant
  const sans = etatDeLaLigne(entree({ ...base, accord: { document: false, numero: false, validite: false, montant: false } }));
  assert.equal(phraseEtat(sans.etat, sans.raisons), "Incomplet : Accord à scanner par vous");
  // Aucun accord, logiciel du magasin : Miya le cherche (en gris), puis « pas dans MyEasy » avec « chercher à nouveau »
  const cherche = etatDeLaLigne(entree({ ...base, logiciel: "MyEasy", accord: { document: false, numero: false, validite: false, montant: false, recherche: "en_cours" } }));
  assert.equal(phraseEtat(cherche.etat, cherche.raisons), "Incomplet : Miya cherche l’accord dans MyEasy");
  assert.equal(cherche.raisons[0].poids, "miya");
  const introuvable = etatDeLaLigne(entree({ ...base, logiciel: "MyEasy", accord: { document: false, numero: false, validite: false, montant: false, recherche: "introuvable" } }));
  assert.equal(phraseEtat(introuvable.etat, introuvable.raisons), "Incomplet : Accord : pas dans MyEasy");
  assert.equal(introuvable.raisons[0].action, "chercher");
  // Accord présent, pas encore lu : « Miya lit l'accord » en gris, la ligne est Incomplet (pas de bouton à cliquer)
  const nonLu = etatDeLaLigne(entree({ ...base, accord: accordSansValeurs, lecture: true }));
  assert.equal(nonLu.etat, "incomplet");
  assert.equal(phraseEtat(nonLu.etat, nonLu.raisons), "Incomplet : Miya lit l’accord");
  assert.deepEqual(nonLu.raisons.map((r) => [r.poids, r.action ?? null]), [["miya", null]]);
  // Lecture en échec : « Accord illisible : notez le n° dans le dossier », petit lien « relire »
  const illisible = etatDeLaLigne(entree({ ...base, accord: { ...accordSansValeurs, lu: true, illisible: true }, lecture: true }));
  assert.equal(phraseEtat(illisible.etat, illisible.raisons), "Incomplet : Accord illisible : notez le n° dans le dossier");
  assert.equal(illisible.raisons[0].action, "relire_accord");
  // Lu sans échec mais sans n° : le n° est à noter (rien n'est « illisible »), « relire » reste
  const luSansNumero = etatDeLaLigne(entree({ ...base, accord: { ...accordSansValeurs, lu: true }, lecture: true }));
  assert.equal(phraseEtat(luSansNumero.etat, luSansNumero.raisons), "Incomplet : N° de l’accord à noter dans le dossier");
  assert.equal(luSansNumero.raisons[0].action, "relire_accord");
  // Lu, n° connu, date de fin et montant absents : à noter dans le dossier
  const sansFin = etatDeLaLigne(entree({ ...base, accord: { document: true, numero: true, validite: false, montant: false, lu: true }, lecture: true }));
  assert.equal(phraseEtat(sansFin.etat, sansFin.raisons), "Incomplet : Accord : notez la date de fin et le montant dans le dossier");
  // Jamais « à vérifier » ni « Miya va le chercher » pour l'accord d'une ligne connue
  for (const e of [sans, cherche, introuvable, nonLu, illisible, sansFin]) assert.notEqual(e.etat, "a_verifier");
  assert.doesNotMatch(JSON.stringify([sans, nonLu]), /va le chercher|vérifier/);
});

test("ce que Miya a vérifié, tri par date limite (reportées en bas), compteurs", () => {
  assert.deepEqual(verificationsDeLaLigne({ limite: dateLimite("2027-01-15", "2026-12-23"), montant: { ok: true }, pieces: [piece("Facture", "Facture")] }), [
    "Accord valable jusqu’au 15/01/2027", "Part mutuelle de la facture égale au montant accordé, au centime près", "Toutes les pièces réglées sont dans le dossier",
  ]);
  const l = (client: string, validite: string | null, reportee = false, etat: "pret" | "incomplet" | "a_verifier" = "pret") =>
    ({ client, limite: validite ? dateLimite(validite, "2026-12-23") : null, reportee, etat });
  const lignes = [l("D", null), l("C", "2027-01-10"), l("B", "2026-12-28", true), l("A", "2026-12-26", false, "incomplet"), l("E", "2026-12-29", false, "a_verifier")];
  assert.deepEqual(trierLignes(lignes).map((x) => x.client), ["A", "E", "C", "D", "B"]);
  // « À faire avant le 26/12 » : seulement les lignes de cette date (pas celles du 28 et du 29/12, urgentes elles aussi)
  assert.deepEqual(compteurs(lignes), { tous: 5, pret: 3, incomplet: 1, a_verifier: 1, avant: { date: "2026-12-26", nombre: 1 } });
  assert.equal(compteurs([...lignes, l("F", "2026-12-26")]).avant?.nombre, 2);
  assert.equal(compteurs([l("A", null)]).avant, null);
});

test("réglages par ligne : reportée à demain, refus du portail, assuré différent du bénéficiaire", () => {
  assert.equal(estReportee({ reporte_au: "2026-12-24" }, "2026-12-23"), true);
  assert.equal(estReportee({ reporte_au: "2026-12-23" }, "2026-12-23"), false);
  assert.equal(estReportee({}, "2026-12-23"), false);
  assert.deepEqual(refusDuPortail({ portail_refus: { motif: "accord introuvable", le: "2026-12-22" } }), { motif: "accord introuvable", le: "2026-12-22" });
  assert.equal(refusDuPortail({}), null);
  assert.equal(assureDuDossier({ vente: { fiche: { client: { assure: "TEST Parent" } } } }, "TEST Enfant"), "Assuré : TEST Parent · Bénéficiaire : TEST Enfant");
  assert.equal(assureDuDossier({ vente: { fiche: { client: { assure: "TEST Enfant" } } } }, "TEST Enfant"), null);
  assert.equal(assureDuDossier({}, "TEST Enfant"), null);
});

// ---------------------------------------------------------------- Corrections après relecture (23/12)

test("pièce « signée » : jamais l'accord d'une autre ligne ou d'un ancien accord sans réserve ; « signé » lu aussi dans le nom d'origine", () => {
  const [accordSigne] = piecesAttendues([{ libelle: "Accord de prise en charge signé par le client" }], []);
  // Accord refait : l'ancien (signé, autre n°) et le nouveau (bon n°, pas dit signé) → le nouveau, signature à vérifier
  const ancien = doc("old", "ACCORD PEC SIGNE AC-TEST-111 TEST CLIENT.pdf", 1), nouveau = doc("new", "ACCORD PEC AC-TEST-222 TEST CLIENT.pdf", 5);
  const refait = piecesDeLaLigne([accordSigne], [ancien, nouveau], { numeros: ["F-100"], accord: "AC-TEST-222" })[0];
  assert.equal(refait.document?.id, "new");
  assert.match(refait.aVerifier ?? "", /signé par le client/);
  // Seul l'ancien accord signé est là : proposé, mais à vérifier (son nom porte un autre numéro)
  const seulAncien = piecesDeLaLigne([accordSigne], [ancien], { numeros: ["F-100"], accord: "AC-TEST-222" })[0];
  assert.equal(seulAncien.document?.id, "old");
  assert.match(seulAncien.aVerifier ?? "", /autre numéro que l’accord AC-TEST-222/);
  // Le n° d'une autre ligne du même dossier : jamais retenu
  const autreLigne = piecesDeLaLigne([accordSigne], [ancien], { numeros: ["F-100"], accord: "AC-TEST-222", autresAccords: ["AC-TEST-111"] })[0];
  assert.equal(autreLigne.document, null);
  // Renommé par Miya (le nom ne dit plus « signé ») : le nom d'origine le dit → retenu sans réserve
  const range: DocumentLu = { ...doc("r", "TEST CLIENT ACCORD PEC 2026.pdf"), nom_origine: "accord pec signé client.pdf" };
  const parOrigine = piecesDeLaLigne([accordSigne], [range], { numeros: ["F-100"], accord: "AC-TEST-222" })[0];
  assert.equal(parOrigine.document?.id, "r");
  assert.equal(parOrigine.aVerifier, undefined);
  // Facture signée : jamais celle d'un autre n°
  const [factureSignee] = piecesDeLaLigne(piecesAttendues([{ libelle: "Facture signée par le client" }], []),
    [doc("f9", "TEST CLIENT FACTURE 5409 SIGNEE 2026.pdf"), doc("f0", "TEST CLIENT FACTURE 5410 2026.pdf")], { numeros: ["5410"] });
  assert.equal(factureSignee.document?.id, "f0");
  assert.match(factureSignee.aVerifier ?? "", /signée par le client/);
});

test("pièces reliées aux genres de documents de Miya (« sans code ») : Devis n'est pas Devis signé", () => {
  assert.deepEqual(["Attestation Vitale", "Bon de commande", "Mandat signé par le client", "Devis", "Devis signé", "Carte ou attestation de mutuelle",
    "Fiche atelier", "Photo de la monture"].map(genreDeLOption),
  ["Attestation Vitale", "Bon de commande", "Mandat", "Devis", "Devis signé", "Carte mutuelle", "Fiche atelier", null]);
  const attendues = piecesAttendues([{ libelle: "Devis" }, { libelle: "Devis signé" }, { libelle: "Attestation Vitale" }, { libelle: "Bon de commande" }], []);
  const docs = [doc("dv", "TEST CLIENT DEVIS 2026.pdf", 2), { ...doc("av", "scan-001.pdf", 1), genre: "attestation_vitale" }];
  const r = piecesDeLaLigne(attendues, docs);
  assert.deepEqual(r.map((p) => [p.piece.libelle, p.document?.id ?? null, p.manque ?? null]), [
    ["Devis", "dv", null],
    ["Devis signé", null, "Pas de devis signé dans les documents du dossier."],
    ["Attestation Vitale", "av", null],
    ["Bon de commande", null, "Pas de bon de commande dans les documents du dossier."],
  ]);
  // Un devis signé convient aussi pour « Devis »
  assert.equal(piecesDeLaLigne(attendues.slice(0, 1), [doc("ds", "TEST CLIENT DEVIS SIGNE 2026.pdf")])[0].document?.id, "ds");
  // Libellé de l'état : « il manque l'attestation Vitale », « le bon de commande »
  const etat = etatDeLaLigne(entree({ pieces: piecesDeLaLigne(attendues.slice(2), []) }));
  assert.equal(phraseEtat(etat.etat, etat.raisons), "Incomplet : il manque l’attestation Vitale ; il manque le bon de commande");
});

test("montant ou fin de validité inconnus : jamais « Prêt », même sans accord attendu ni document", () => {
  // Fiche sans accord (ni pièce ni n° PEC) : le montant inconnu reste écrit
  const sansAccord = etatDeLaLigne(entree({ infos: [info("N° de facture", { cle: "numero_facture" })], pieces: [piece("Facture", "Facture")],
    accord: { document: false, numero: false, validite: false, montant: false }, montant: controleMontant(null, 200), limite: null }));
  assert.equal(sansAccord.etat, "incomplet");
  assert.match(phraseEtat(sansAccord.etat, sansAccord.raisons), /Montant de l’accord inconnu/);
  // Accord connu (n° et montant), sans document ni date de fin : incomplet, la date est à noter dans le dossier
  const sansFin = etatDeLaLigne(entree({ accord: { document: false, numero: true, validite: false, montant: true }, limite: null }));
  assert.equal(sansFin.etat, "incomplet");
  assert.equal(phraseEtat(sansFin.etat, sansFin.raisons), "Incomplet : Date de fin de l’accord inconnue : notez-la dans le dossier");
  // Le même accord avec sa date : Prêt
  assert.equal(etatDeLaLigne(entree({ accord: { document: false, numero: true, validite: true, montant: true } })).etat, "pret");
  // Incomplet : tout ce qui manque est dit, ce que Miya fait ensuite (en gris)
  const inc = etatDeLaLigne(entree({ accord: { document: true, numero: true, validite: false, montant: true }, limite: null,
    pieces: [piece("Facture", "Facture"), piece("Devis signé", "Devis signé", { document: null, manque: "x" })] }));
  assert.equal(phraseEtat(inc.etat, inc.raisons), "Incomplet : Accord : notez la date de fin dans le dossier ; il manque le devis signé");
  const incLu = etatDeLaLigne(entree({ accord: { document: true, numero: true, validite: false, montant: true }, limite: null, lecture: true,
    pieces: [piece("Facture", "Facture"), piece("Devis signé", "Devis signé", { document: null, manque: "x" })] }));
  assert.equal(phraseEtat(incLu.etat, incLu.raisons), "Incomplet : il manque le devis signé ; Miya lit l’accord");
});

test("informations : sécurité sociale sous tous ses noms (pas la « Part Sécu »), synonymes, vente, date de facture du logiciel", () => {
  for (const x of ["N° de sécu", "N° Sécu du client", "Numéro d'immatriculation", "N° SS", "numero_secu"]) assert.equal(estSecuriteSociale(x), true, x);
  for (const x of ["Part Sécu", "part_secu", "Montant sécurité sociale", "Assuré"]) assert.equal(estSecuriteSociale(x), false, x);
  // Le champ relié par sa clé est aussi filtré
  const secu: ChampConnu[] = [...champs, { cle: "numero_secu", nom: "Identifiant santé", type: "texte" }];
  assert.deepEqual(informationsDeLaLigne(["numero_secu", "N° PEC"], secu, sources({ champs: { numero_secu: "1 23" } })).map((i) => i.libelle), ["N° PEC"]);
  // Noms courants reliés sans code ; n° d'adhérent et assuré de la Nouvelle vente
  for (const [lib, cle] of [["Numéro de PEC", "numero_pec"], ["Montant pris en charge", "montant_accorde"], ["N° adhérent", "adherent"], ["Assuré", "assure"]]) {
    assert.equal(relierInformation(lib, []).source, "champ", lib);
    assert.equal(relierInformation(lib, []).source === "champ" && (relierInformation(lib, []) as { cle: string }).cle, cle, lib);
  }
  const vente = sources({ champs: { vente: { fiche: { client: { adherent: "ADH-TEST-7", assure: "TEST Parent" } } } } });
  assert.equal(valeurInformation(relierInformation("N° adhérent", []), vente).copie, "ADH-TEST-7");
  assert.equal(valeurInformation(relierInformation("Assuré", []), vente).copie, "TEST Parent");
  // Date de facture : celle lue dans le logiciel d'abord (date_emission = jour de la confirmation)
  assert.equal(valeurInformation(relierInformation("Date de facture", champs), sources({ champs: { date_facture: "2026-12-18" }, facture: { numero: "F-1", dateEmission: "2026-12-22" } })).copie, "18/12/2026");
  assert.equal(valeurInformation(relierInformation("Date de facture", champs), sources({ champs: {}, facture: { numero: "F-1", dateEmission: "2026-12-22" } })).copie, "22/12/2026");
});

test("présentation : « un seul PDF » seulement s'il est dit sans négation", () => {
  assert.equal(unSeulPdf("Toutes les pièces dans un seul PDF"), true);
  assert.equal(unSeulPdf(["Un PDF unique"]), true);
  assert.equal(unSeulPdf("Un seul fichier ZIP"), false);
  assert.equal(unSeulPdf("Pas un seul PDF : un fichier par pièce"), false);
  assert.equal(unSeulPdf("Un fichier par pièce"), false);
  assert.equal(unSeulPdf(undefined), false);
});

test("Ociane (accord, ordonnance, facture) avec les noms que Miya donne : la ligne est Prête ; mutuelle du dossier ; papier Saisie + Dépôt", () => {
  const ociane: FichePortail = { id: "m:9", genre: "mutuelle", nom: "Mutuelle Portail Test", reponses: { facturation_portail: OPTICIEN,
    pieces_portail: "Accord de prise en charge ; Ordonnance de chaque équipement facturé ; Facture" } };
  const facture = { id: "f1", dossier_id: "d1", numero: "5410", statut: "emise", date_emission: "2026-12-20", montant_ttc: 400, part_mutuelle: 259.91, client_nom: "TEST Client",
    details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Mutuelle Portail Test" } } };
  const docs: DocumentLu[] = [doc("a", "TEST CLIENT ACCORD PEC LUNETTES 2026.pdf", 1), doc("o", "TEST CLIENT ORDOS LUNETTES 2026.jpg", 2), doc("f", "TEST CLIENT FACTURE 5410 LUNETTES 2026.pdf", 3)];
  const [bloc] = construireChaine({
    factures: [facture], dossiers: [{ id: "d1", titre: "TEST Client", champs: { numero_pec: "AC-TEST-9", montant_accorde: "259,91", date_validite: "2027-02-01" } }],
    documents: docs, pecs: [], champs, fiches: [ociane], aujourdhui: "2026-12-23",
  });
  assert.equal(bloc.lignes[0].etat, "pret", bloc.lignes[0].phrase);
  assert.deepEqual(bloc.lignes[0].pieces.map((p) => p.document?.id ?? null), ["a", "o", "f"]);
  // Mutuelle du dossier : son champ, sinon l'organisme de sa prise en charge (accordée d'abord)
  assert.equal(mutuelleDuDossier({ mutuelle: "Mutuelle M" }, []), "Mutuelle M");
  assert.equal(mutuelleDuDossier({}, [{ statut: "refusee", organisme: "X", created_at: "2026-12-20" }, { statut: "accordee", organisme: "Mutuelle M", created_at: "2026-12-01" }]), "Mutuelle M");
  // Bloc « Saisie » et « Dépôt » à la fois : deux tableaux sur papier, le second avec les pièces
  const groupes = groupesPourPapier([{ ...bloc, badges: { saisie: true, depot: true } }]);
  assert.deepEqual(groupes.map((g) => [g.plateforme, !!g.depot]), [["Mutuelle Portail Test", false], [titrePiecesPapier("Mutuelle Portail Test"), true]]);
  assert.deepEqual(groupesPourPapier([{ ...bloc, badges: { saisie: false, depot: true } }]).map((g) => !!g.depot), [true]);
  // Sur papier, une pièce que Miya ne sait pas relier est « à trouver par vous » (jamais « à vérifier »), une pièce
  // absente porte la note de sa recherche ; la date de la facture est imprimée avec son n°
  const inconnue = { ...bloc.lignes[0].pieces[0], libelle: "Bon de livraison", document: null, inconnue: true };
  const manquante = { ...bloc.lignes[0].pieces[1], document: null, note: "pas dans MyEasy" };
  const [papier] = groupesPourPapier([{ ...bloc, badges: { saisie: false, depot: true }, lignes: [{ ...bloc.lignes[0], pieces: [inconnue, manquante] }] }]);
  assert.deepEqual(papier.lignes[0].depot?.pieces, [{ libelle: "Bon de livraison", ok: false, aTrouver: true }, { libelle: "Ordonnance lunettes", ok: false, note: "pas dans MyEasy" }]);
  assert.equal(papier.lignes[0].dateFacture, "2026-12-20");
  assert.equal(bloc.lignes[0].dateFacture, "2026-12-20");
});

test("dossier à deux factures : chaque ligne a SA date de facture (le champ du dossier ne vaut que pour son n°)", () => {
  const facture = (id: string, numero: string, date: string) => ({ id, dossier_id: "d1", numero, statut: "emise", date_emission: date, montant_ttc: 300, part_mutuelle: 100,
    client_nom: "TEST Client", details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Plateforme Exemple Santé" } } });
  const chaine = (champsDossier: Record<string, unknown>) => construireChaine({
    factures: [facture("fa1", "9001", "2026-12-21"), facture("fa2", "9002", "2026-12-24")],
    dossiers: [{ id: "d1", titre: "TEST Client", champs: champsDossier, type: "Lunettes" }], documents: [], pecs: [], champs, fiches, aujourdhui: "2026-12-24",
  }).flatMap((b) => b.lignes).map((l) => [l.numero, l.dateFacture]);
  // Le dossier a lu la date de la facture 9002 dans le logiciel : la 9001 garde la sienne
  assert.deepEqual(chaine({ numero_facture: "9002", date_facture: "2026-12-23" }).sort(), [["9001", "2026-12-21"], ["9002", "2026-12-23"]]);
  // N° écrit autrement (espaces, tirets, zéros) : c'est le même
  assert.equal(champDeCetteFacture(" 0-9002 ", { numero: "9002" }), true);
  assert.equal(champDeCetteFacture("FA 9002", { numero: "FA-9002" }), true);
  assert.equal(champDeCetteFacture("9002", { numero: "M-1", numeroLogiciel: "9002" }), true);
  assert.equal(champDeCetteFacture("9002", { numero: "9001" }), false);
  // Sans n° dans le dossier : rien ne dit le contraire, la date lue vaut pour la facture
  assert.equal(champDeCetteFacture("", { numero: "9001" }), true);
  assert.equal(dateFactureDuDossier({ date_facture: "2026-12-23" }, { numero: "9001", dateEmission: "2026-12-24" }), "2026-12-23");
  assert.equal(dateFactureDuDossier({ numero_facture: "9002", date_facture: "2026-12-23" }, { numero: "9001", dateEmission: "2026-12-21" }), "2026-12-21");
  assert.equal(dateFactureDuDossier(null, { numero: "9001", dateEmission: null }), "");
});
