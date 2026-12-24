// « À facturer sur les plateformes » : Miya prépare les pièces (demande de l'opticienne du 24/12). Une pièce n'est
// JAMAIS « à vérifier » : Miya lit l'accord et les documents douteux, cherche les pièces absentes dans le logiciel du
// magasin (lecture seule, une seule recherche par manque) et note ce qu'elle n'a pas trouvé (« pas dans MyEasy »).
// Tests GRATUITS : aucun appel à l'IA, aucun site, aucune base. Noms et numéros inventés.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  construireChaine, etatDeLaLigne, groupesPourPapier, phraseEtat,
  type ChampConnu, type FichePortail, type LigneChaine, type PreparationMagasin,
} from "../lib/facturer-chaine";
import type { DocumentLu } from "../lib/liste-facturer-plateformes";
import {
  accordDejaLu, aLireMaintenant, avecLecture, avecRecherche, cleDeLaPiece, etatRecherche, instructionsRecherche, lireLectures, lireRecherche,
  MESSAGE_PAS_DE_DOCUMENT_MANQUANT, messageLectureSeule, nomAvecSigne, nomDuLogiciel, pieceReconnue, piecesAChercher, preparationDuMagasin,
  RESERVATION_LECTURE_MS, rechercheFinie, statutDeRecherche, TITRE_LECTURE_PIECES, titreRecherche, type LecturePiece, type PieceAChercher,
} from "../lib/pieces-preparation";
import { utilisation } from "../lib/utilisations-document";
import { GENRES_NOMMABLES, sujetNomme } from "../lib/documents-rangement";

const lire = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const OPTICIEN = "L'opticien facture lui-même sur le portail";
const fiche: FichePortail = { id: "m:9", genre: "mutuelle", nom: "Mutuelle Portail Test", reponses: { facturation_portail: OPTICIEN,
  pieces_portail: "Accord de prise en charge ; Ordonnance de chaque équipement facturé ; Facture" } };
const champs: ChampConnu[] = [
  { cle: "numero_pec", nom: "N° PEC", type: "texte" }, { cle: "numero_facture", nom: "N° de facture", type: "texte" },
  { cle: "date_facture", nom: "Date de facture", type: "date" }, { cle: "montant_accorde", nom: "Montant accordé", type: "montant" },
  { cle: "date_validite", nom: "Date de validité", type: "date" },
];
const doc = (id: string, nom: string, jours = 0, o: Partial<DocumentLu> = {}): DocumentLu =>
  ({ id, dossier_id: "d1", nom, chemin: `o/d1/${id}`, created_at: `2026-12-${String(10 + jours).padStart(2, "0")}T10:00:00Z`, type: "application/pdf", ...o });
const ACCORD = doc("a", "TEST CLIENT ACCORD PEC LUNETTES 2026.pdf", 1);
const ORDO = doc("o", "TEST CLIENT ORDOS LUNETTES 2026.jpg", 2, { type: "image/jpeg" });
/** La facture téléchargée avant la règle des noms : la page ne sait pas que c'est la facture 9419. */
const DOUTEUX = doc("f", "document-2026-12-23-1.pdf", 3);
const VALEURS = { numero_pec: "AC-TEST-9", montant_accorde: "259,91", date_validite: "2027-02-01" };
const MYEASY: PreparationMagasin = { lecture: true, logiciel: "MyEasy", missions: {} };

/** Une ligne de la liste (facture 9419 du 23/12/2026, Mutuelle Portail Test, lunettes). */
function ligne(o: { docs?: DocumentLu[]; details?: Record<string, unknown>; champs?: Record<string, unknown>; preparation?: PreparationMagasin } = {}): LigneChaine {
  const facture = { id: "fa1", dossier_id: "d1", numero: "9419", statut: "emise", date_emission: "2026-12-23", montant_ttc: 400, part_mutuelle: 259.91, client_nom: "TEST Client",
    details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Mutuelle Portail Test" }, ...(o.details ?? {}) } };
  const [bloc] = construireChaine({
    factures: [facture], dossiers: [{ id: "d1", titre: "TEST Client", champs: o.champs ?? VALEURS, type: "Lunettes" }],
    documents: o.docs ?? [ACCORD, ORDO, DOUTEUX], pecs: [], champs, fiches: [fiche], aujourdhui: "2026-12-24", preparation: o.preparation,
  });
  return bloc.lignes[0];
}
const lu = (genre: LecturePiece["genre"], o: Partial<LecturePiece> = {}): LecturePiece =>
  ({ genre, numero_facture: null, numero_accord: null, equipement: "inconnu", signe_par_le_client: null, meme_client: true, ...o });
/** Aucune pièce ni aucune ligne « à vérifier » : seulement Prêt ou Incomplet (avec ce qui manque, ce que Miya fait). */
const jamaisAVerifier = (l: LigneChaine) => {
  assert.notEqual(l.etat, "a_verifier", l.phrase);
  assert.doesNotMatch(l.phrase, /vérifier/i, l.phrase);
  assert.ok(l.raisons.every((r) => r.poids !== "forte"), l.phrase);
};

// ---------------------------------------------------------------- Règle 1 : une pièce n'est jamais « à vérifier »

test("pièce douteuse (« document-2026-12-23-1.pdf ») : Miya la lit, jamais « à vérifier » ; reconnue, la ligne est Prête", () => {
  // Avant toute lecture : « Miya lit « document-… » » en gris, la ligne est Incomplet, le document est à lire en arrière-plan
  const avant = ligne({ preparation: MYEASY });
  jamaisAVerifier(avant);
  assert.equal(avant.etat, "incomplet");
  assert.equal(avant.phrase, "Incomplet : Miya lit « document-2026-12-23-1.pdf »");
  assert.deepEqual(avant.raisons.map((r) => r.poids), ["miya"]);
  assert.deepEqual(avant.preparation.aLire.map((x) => [x.documentId, x.libelle, x.attendu.genre, [...(x.attendu.numeros ?? [])]]), [["f", "Facture", "Facture", ["9419"]]]);
  assert.deepEqual(avant.preparation.manques, []);
  // La pièce lue n'est pas téléchargeable comme « la facture » tant qu'elle n'est pas sûre
  assert.equal(avant.pieces[2].douteux, "document-2026-12-23-1.pdf");
  assert.equal(avant.pieces[2].note, "Miya lit le document");
  // Lue : c'est bien la facture 9419 → la pièce compte, la ligne est Prête
  const reconnue = ligne({ preparation: MYEASY, details: avecLecture({}, "f", { le: "2026-12-24T09:00:00Z", ok: true, quoi: "piece", lu: lu("facture", { numero_facture: "9419" }) }) });
  assert.equal(reconnue.etat, "pret", reconnue.phrase);
  assert.equal(reconnue.pieces[2].document?.id, "f");
  // Lue : ce n'est pas la facture (un devis) → pas comptée, la facture est cherchée dans le logiciel
  const autre = ligne({ preparation: MYEASY, details: avecLecture({}, "f", { le: "2026-12-24T09:00:00Z", ok: true, quoi: "piece", lu: lu("devis") }) });
  jamaisAVerifier(autre);
  assert.equal(autre.phrase, "Incomplet : Miya cherche la facture dans MyEasy");
  assert.deepEqual(autre.preparation.manques.map((m) => [m.cle, m.etat]), [["facture", "a_lancer"]]);
  // Illisible (lecture en échec) : pas comptée non plus
  const illisible = ligne({ preparation: MYEASY, details: avecLecture({}, "f", { le: "2026-12-24T09:00:00Z", ok: false, quoi: "piece" }) });
  assert.equal(illisible.pieces[2].document, null);
  // Déjà lue pour une autre facture du dossier (« Lu par Miya », Pièces à déposer) : jamais relue
  const dejaLu = ligne({ preparation: MYEASY, docs: [ACCORD, ORDO, { ...DOUTEUX, utilisations: [utilisation("lu", { missionTitre: TITRE_LECTURE_PIECES, le: "2026-12-24T08:00:00Z" })] }] });
  assert.deepEqual(dejaLu.preparation.aLire, []);
  // Essai (sans intelligence artificielle) ou magasin sans préparation : ni lecture ni « à vérifier », la pièce manque
  for (const l of [ligne(), ligne({ preparation: { lecture: false, logiciel: null, missions: {} } })]) {
    jamaisAVerifier(l);
    assert.equal(l.phrase, "Incomplet : il manque la facture");
  }
});

test("aucune ligne « à vérifier » pour une pièce, quelle que soit la préparation ; « À vérifier » reste pour l'accord expiré, l'écart, le refus, le portail inconnu", () => {
  const cas = [
    ligne(), ligne({ preparation: MYEASY }), ligne({ docs: [DOUTEUX] , preparation: MYEASY }), ligne({ docs: [], preparation: MYEASY }),
    ligne({ docs: [], preparation: { lecture: true, logiciel: null, missions: {} } }), ligne({ champs: {}, preparation: MYEASY }),
  ];
  for (const l of cas) jamaisAVerifier(l);
  // Les raisons fortes, elles, restent « À vérifier »
  const expire = ligne({ champs: { ...VALEURS, date_validite: "2026-12-20" }, preparation: MYEASY, details: avecLecture({}, "f", { le: "x", ok: true, quoi: "piece", lu: lu("facture", { numero_facture: "9419" }) }) });
  assert.equal(expire.etat, "a_verifier");
  assert.match(expire.phrase, /Accord expiré le 20\/12\/2026/);
  const ecart = ligne({ champs: { ...VALEURS, montant_accorde: "250" }, preparation: MYEASY });
  assert.equal(ecart.etat, "a_verifier");
  assert.match(ecart.phrase, /^À vérifier : Écart de 9,91 €/);
  const refus = ligne({ details: { portail_refus: { motif: "accord introuvable", le: "2026-12-24" } } });
  assert.equal(refus.etat, "a_verifier");
});

test("accord pas encore lu : Miya le lit toute seule (une fois), « Accord illisible » si la lecture échoue ; plus de bouton « Miya lit l'accord »", () => {
  const sansValeurs = { date_facture: "2026-12-23" };
  const docs = [ACCORD, ORDO, doc("f2", "TEST CLIENT FACTURE 9419 LUNETTES 2026.pdf", 3)];
  const nonLu = ligne({ docs, champs: sansValeurs, preparation: MYEASY });
  jamaisAVerifier(nonLu);
  assert.equal(nonLu.phrase, "Incomplet : Miya lit l’accord");
  assert.equal(nonLu.preparation.accordALire, "a");
  assert.equal(nonLu.accordARelire, null);
  // Lecture réservée par un passage en cours : toujours « Miya lit l'accord », pas encore « illisible »
  const reserve = ligne({ docs, champs: sansValeurs, preparation: MYEASY, details: avecLecture({}, "a", { le: "2026-12-24T09:00:00Z", ok: false, quoi: "accord", en_cours: true }) });
  assert.equal(reserve.phrase, "Incomplet : Miya lit l’accord");
  // Lecture échouée : la petite note, et le lien « relire » ; Miya ne relit pas toute seule
  const echec = ligne({ docs, champs: sansValeurs, preparation: MYEASY, details: avecLecture({}, "a", { le: "2026-12-24T09:00:00Z", ok: false, quoi: "accord" }) });
  assert.equal(echec.phrase, "Incomplet : Accord illisible : notez le n° dans le dossier");
  assert.equal(echec.raisons[0].action, "relire_accord");
  assert.equal(echec.accordARelire, "a");
  assert.equal(echec.preparation.accordALire, null);
  // Déjà lu par l'assistant (« Lu par Miya », relire ou lecture d'un e-mail) sans n° : même note, sans nouvelle lecture
  const luAvant = { ...ACCORD, utilisations: [utilisation("lu", { missionTitre: "Traiter un email ou un courrier", le: "2026-12-24T08:00:00Z" })] };
  const illisible = ligne({ docs: [luAvant, ...docs.slice(1)], champs: sansValeurs, preparation: MYEASY });
  assert.equal(illisible.phrase, "Incomplet : Accord illisible : notez le n° dans le dossier");
  assert.equal(illisible.preparation.accordALire, null);
  // Lu avec ses valeurs : la ligne est Prête
  assert.equal(ligne({ docs, preparation: MYEASY }).etat, "pret");
  // Une seule lecture par document : réservation prise, reprise seulement si elle est trop vieille
  const maintenant = new Date("2026-12-24T10:00:00Z");
  assert.equal(aLireMaintenant(undefined, maintenant), true);
  assert.equal(aLireMaintenant({ le: "2026-12-24T09:59:00Z", ok: false, quoi: "accord", en_cours: true }, maintenant), false);
  assert.equal(aLireMaintenant({ le: new Date(maintenant.getTime() - RESERVATION_LECTURE_MS - 1000).toISOString(), ok: false, quoi: "accord", en_cours: true }, maintenant), true);
  assert.equal(aLireMaintenant({ le: "2026-12-20T00:00:00Z", ok: false, quoi: "accord" }, maintenant), false);
  assert.equal(accordDejaLu({ id: "a" }, lireLectures(avecLecture({}, "a", { le: "x", ok: true, quoi: "accord" }))), true);
  // La page ne propose plus « Miya lit l'accord » : au plus le petit lien « relire »
  const page = lire("app/espace/facturer-plateformes/ListeChaine.tsx");
  assert.doesNotMatch(page, /Miya lit l’accord<|accordALire/);
  assert.match(page, />\{pending \? "lecture…" : "relire"\}</);
});

// ---------------------------------------------------------------- Règle 2 : une seule recherche par manque

test("pièce manquante : une seule recherche par manque, une à la fois par dossier ; un autre manque ou « chercher à nouveau » relance", () => {
  const ordo: PieceAChercher = { cle: "ordonnance:lunettes", libelle: "Ordonnance lunettes", genre: "Ordonnance", equipement: "LUNETTES" };
  const facture: PieceAChercher = { cle: "facture", libelle: "Facture", genre: "Facture" };
  const accord: PieceAChercher = { cle: "accord", libelle: "Accord de prise en charge", genre: "Accord PEC" };
  const o = { recherche: null, missionEnCours: false, logiciel: "MyEasy" };
  // Première fois : les deux manques, sans doublon
  assert.deepEqual(piecesAChercher([ordo, facture, ordo], o).map((p) => p.cle), ["ordonnance:lunettes", "facture"]);
  // Recherche notée sur la facture : plus rien pour ces manques (même mission finie, même introuvables)
  const details = avecRecherche({}, { pieces: [ordo, facture], missionId: "m1", logiciel: "MyEasy", le: "2026-12-24T09:00:00Z" });
  const recherche = lireRecherche(details);
  assert.deepEqual(piecesAChercher([ordo, facture], { ...o, recherche }), []);
  const finie = lireRecherche(rechercheFinie(details, { missions: { m1: "terminee" }, absentes: new Set(["ordonnance:lunettes", "facture"]), le: "2026-12-24T10:00:00Z" }));
  assert.deepEqual(piecesAChercher([ordo, facture], { ...o, recherche: finie }), []);
  // Un AUTRE manque apparaît : seulement lui
  assert.deepEqual(piecesAChercher([ordo, facture, accord], { ...o, recherche: finie }).map((p) => p.cle), ["accord"]);
  // « chercher à nouveau » : tous les manques encore là
  assert.deepEqual(piecesAChercher([ordo, facture], { ...o, recherche: finie, relancer: true }).map((p) => p.cle), ["ordonnance:lunettes", "facture"]);
  // Une recherche tourne déjà sur le dossier : rien (jamais deux à la fois), même avec « chercher à nouveau »
  assert.deepEqual(piecesAChercher([accord], { ...o, recherche: finie, missionEnCours: true, relancer: true }), []);
  // Pas de logiciel où chercher : rien
  assert.deepEqual(piecesAChercher([ordo], { ...o, logiciel: null }), []);
  // Les clés : une par pièce cherchée
  assert.deepEqual([{ genre: "Ordonnance", equipement: "LENTILLES" as const }, { genre: "Ordonnance", equipement: "LUNETTES" as const }, { genre: "Ordonnance" },
    { genre: "Accord PEC" }, { genre: "Facture" }, { genre: "Devis signé" }].map(cleDeLaPiece),
  ["ordonnance:lentilles", "ordonnance:lunettes", "ordonnance", "accord", "facture", null]);
  // Côté serveur : la recherche passe par piecesAChercher, avec la mission en cours du dossier
  const serveur = lire("lib/pieces-preparation-serveur.ts");
  assert.match(serveur, /piecesAChercher\(manques, \{ recherche: lireRecherche\(f\.details\), missionEnCours: enCours\.has\(l\.dossierId\)/);
  assert.match(serveur, /autonomie: "totale"/);
  assert.match(serveur, /acces: "logiciel"/);
});

test("pendant la recherche : « Miya cherche l'ordonnance lunettes dans MyEasy » en gris, comptée dans Incomplets", () => {
  const sansOrdo = [ACCORD, doc("f2", "TEST CLIENT FACTURE 9419 LUNETTES 2026.pdf", 3)];
  const aLancer = ligne({ docs: sansOrdo, preparation: MYEASY });
  jamaisAVerifier(aLancer);
  assert.equal(aLancer.etat, "incomplet");
  assert.equal(aLancer.phrase, "Incomplet : Miya cherche l’ordonnance lunettes dans MyEasy");
  assert.deepEqual(aLancer.raisons.map((r) => r.poids), ["miya"]);
  assert.deepEqual(aLancer.preparation.manques.map((m) => [m.cle, m.etat]), [["ordonnance:lunettes", "a_lancer"]]);
  assert.equal(aLancer.pieces[1].note, "Miya cherche dans MyEasy");
  const details = avecRecherche({}, { pieces: aLancer.preparation.manques, missionId: "m1", logiciel: "MyEasy", le: "2026-12-24T09:00:00Z" });
  const enCours = ligne({ docs: sansOrdo, details, preparation: { ...MYEASY, missions: { m1: "en_cours" } } });
  assert.equal(enCours.phrase, "Incomplet : Miya cherche l’ordonnance lunettes dans MyEasy");
  assert.equal(enCours.pieces[1].recherche, "en_cours");
  // Plusieurs pièces : une seule phrase
  const deux = ligne({ docs: [ACCORD], preparation: MYEASY });
  assert.equal(deux.phrase, "Incomplet : Miya cherche l’ordonnance lunettes et la facture dans MyEasy");
});

// ---------------------------------------------------------------- Règle 3 : note « pas dans <logiciel> »

test("pièce introuvable : note « Ordonnance lunettes : pas dans MyEasy », ligne Incomplet, « chercher à nouveau » ; la note part quand la pièce arrive", () => {
  const sansOrdo = [ACCORD, doc("f2", "TEST CLIENT FACTURE 9419 LUNETTES 2026.pdf", 3)];
  const ordo: PieceAChercher = { cle: "ordonnance:lunettes", libelle: "Ordonnance lunettes", genre: "Ordonnance", equipement: "LUNETTES" };
  const details = avecRecherche({}, { pieces: [ordo], missionId: "m1", logiciel: "MyEasy", le: "2026-12-24T09:00:00Z" });
  // Mission finie par le robot à jour (marque recherche_robot) : introuvable
  const fini = statutDeRecherche({ statut: "terminee", donnees: { recherche_robot: { fin: "2026-12-24T09:20:00Z", rangees: [] } } });
  assert.equal(fini, "terminee");
  const pasDedans = ligne({ docs: sansOrdo, details, preparation: { ...MYEASY, missions: { m1: fini } } });
  jamaisAVerifier(pasDedans);
  assert.equal(pasDedans.phrase, "Incomplet : Ordonnance lunettes : pas dans MyEasy");
  assert.deepEqual(pasDedans.raisons.map((r) => [r.poids, r.action]), [["manque", "chercher"]]);
  assert.equal(pasDedans.pieces[1].note, "pas dans MyEasy");
  // Sur papier aussi
  const [papier] = groupesPourPapier([{ portail: "Mutuelle Portail Test", badges: { saisie: false, depot: true }, lignes: [pasDedans] }]);
  assert.deepEqual(papier.lignes[0].depot?.pieces[1], { libelle: "Ordonnance lunettes", ok: false, note: "pas dans MyEasy" });
  // Le résultat est noté sur la facture (date, mission, où Miya a cherché) : il reste même si la mission disparaît
  const note = rechercheFinie(details, { missions: { m1: fini }, absentes: new Set(["ordonnance:lunettes"]), le: "2026-12-24T09:30:00Z" });
  const r = lireRecherche(note)!;
  assert.deepEqual([r.logiciel, r.cherchees["ordonnance:lunettes"].mission_id, r.cherchees["ordonnance:lunettes"].resultat, r.cherchees["ordonnance:lunettes"].fin],
    ["MyEasy", "m1", "introuvable", "2026-12-24T09:30:00Z"]);
  assert.match(r.ou ?? "", /fiche du client .* « Facture Client »/);
  assert.equal(ligne({ docs: sansOrdo, details: note!, preparation: { ...MYEASY, missions: {} } }).phrase, "Incomplet : Ordonnance lunettes : pas dans MyEasy");
  // Ancien robot (fin sans la marque) ou mission en échec : « Miya n'a pas pu chercher dans MyEasy », « chercher à nouveau »
  assert.equal(statutDeRecherche({ statut: "terminee", donnees: {} }), "echec");
  const echec = ligne({ docs: sansOrdo, details, preparation: { ...MYEASY, missions: { m1: "echec" } } });
  assert.equal(echec.phrase, "Incomplet : Ordonnance lunettes : Miya n’a pas pu chercher dans MyEasy");
  assert.equal(echec.raisons[0].action, "chercher");
  // Mission dite « en attente de document » (ancien robot) : la pièce n'est pas dans le logiciel
  assert.equal(statutDeRecherche({ statut: "attente_document" }), "terminee");
  // La pièce arrive dans le dossier (scannée par l'opticien ou rangée par le robot) : la note part, la ligne est Prête
  const arrivee = ligne({ docs: [...sansOrdo, ORDO], details: note!, preparation: MYEASY });
  assert.equal(arrivee.etat, "pret", arrivee.phrase);
  assert.equal(arrivee.pieces[1].note, undefined);
  // Une pièce arrivée n'est pas notée introuvable
  assert.equal(rechercheFinie(details, { missions: { m1: fini }, absentes: new Set(), le: "x" }), null);
  // Le nom du logiciel du magasin dans la note : MyEasy, sinon le nom de l'accès, sinon « le logiciel »
  assert.equal(nomDuLogiciel("myeasy", []), "MyEasy");
  assert.equal(nomDuLogiciel("", [{ nom: "Mon Logiciel Test", url: "https://exemple.test" }]), "Mon Logiciel Test");
  assert.equal(nomDuLogiciel("", []), "le logiciel");
  assert.equal(etatRecherche("facture", { recherche: null, missions: {}, logiciel: null }), "impossible");
});

test("portail inconnu : Miya ne lit ni ne cherche rien (la plateforme d'abord), la ligne ne dit donc pas « Miya cherche »", () => {
  const facture = { id: "fa2", dossier_id: "d2", numero: "9420", statut: "emise", date_emission: "2026-12-23", montant_ttc: 300, part_mutuelle: 100, client_nom: "TEST Autre",
    details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Plateforme Inventée" } } };
  const blocs = construireChaine({ factures: [facture], dossiers: [{ id: "d2", titre: "TEST Autre", champs: {}, type: "Lunettes" }], documents: [{ ...DOUTEUX, dossier_id: "d2" }],
    pecs: [], champs, fiches: [fiche], aujourdhui: "2026-12-24", preparation: MYEASY });
  const l = blocs.flatMap((b) => b.lignes).find((x) => x.factureId === "fa2")!;
  assert.equal(l.etat, "a_verifier");
  assert.doesNotMatch(l.phrase, /Miya (cherche|lit)/);
  assert.deepEqual(l.preparation, { accordALire: null, aLire: [], manques: [] });
  assert.ok(l.pieces.every((p) => !p.note && !p.recherche));
});

test("la recherche : robot du magasin seulement, jamais pendant l'essai ; consignes en LECTURE SEULE, jamais le portail ni « Facturer »", () => {
  const acces = [{ nom: "MyEasy", url: "https://logiciel.exemple.test" }];
  assert.deepEqual(preparationDuMagasin({ robot: "local", parametres: { logiciel: "myeasy" } }, acces), { lecture: true, logiciel: "MyEasy" });
  assert.deepEqual(preparationDuMagasin({ robot: "cloud", parametres: { logiciel: "myeasy" } }, acces), { lecture: true, logiciel: null });
  assert.deepEqual(preparationDuMagasin({ robot: "local", parametres: { logiciel: "myeasy" } }, []), { lecture: true, logiciel: null });
  assert.deepEqual(preparationDuMagasin({ robot: "local", mode_demo: true }, acces), { lecture: false, logiciel: null });
  const consignes = instructionsRecherche({ client: "TEST Client", naissance: "1980-01-02", numeroFacture: "9419", dateFacture: "2026-12-23", portail: "Mutuelle Portail Test",
    logiciel: "MyEasy", pieces: [{ cle: "ordonnance:lunettes", libelle: "Ordonnance lunettes", genre: "Ordonnance" }, { cle: "facture", libelle: "Facture", genre: "Facture" }] });
  assert.match(consignes, /^LECTURE SEULE dans MyEasy/);
  assert.match(consignes, /facture n° 9419 du 23\/12\/2026 sur Mutuelle Portail Test : ordonnance lunettes, facture/);
  assert.match(consignes, /Ne clique JAMAIS sur « Facturer »/);
  assert.match(consignes, /ne refacture pas, ne télétransmets pas, ne commande rien/);
  assert.match(consignes, /N'ouvre JAMAIS le portail Mutuelle Portail Test/);
  assert.match(consignes, /n'utilise pas document_manquant/);
  assert.match(consignes, /nommer_document/);
  assert.equal(titreRecherche("Mutuelle Portail Test", "TEST Client"), "Récupérer les pièces pour le dépôt sur Mutuelle Portail Test — TEST Client");
  assert.match(messageLectureSeule("Facturer"), /LECTURE SEULE.*« Facturer »/);
  assert.match(MESSAGE_PAS_DE_DOCUMENT_MANQUANT, /En attente de document/);
});

test("robot : recherche en lecture seule (aucun geste qui engage, aucun autre site, pas de document_manquant), pièces du logiciel rangées, ordonnance nommée", () => {
  const robot = lire("worker/robot.ts");
  assert.match(robot, /const recherchePieces = estRecherchePieces\(m\);/);
  // Aucun geste qui engage : refusé avant même les réglages du magasin
  assert.match(robot, /if \(recherchePieces && geste\) \{[\s\S]{0,300}return messageLectureSeule\(cible\.libelle\);/);
  // Aucun autre site que le logiciel (jamais le portail de la plateforme)
  assert.match(robot, /if \(recherchePieces && !sites\.some\(\(s\) => s\.id === cible\.id\)\) return/);
  // Pas de « En attente de document »
  assert.match(robot, /case "document_manquant": \{\s*\/\/[^\n]*\n\s*if \(recherchePieces\) \{ texte = MESSAGE_PAS_DE_DOCUMENT_MANQUANT; erreur = true; break; \}/);
  // Les pièces téléchargées dans le logiciel sont rangées (et nommées) pendant une recherche
  assert.equal((robot.match(/site\.type === "logiciel" && !facturation && !recherchePieces/g) ?? []).length, 2);
  // La fin de la recherche est marquée pour le site (introuvable seulement si le robot à jour a cherché)
  assert.match(robot, /recherchePieces && statut === "terminee" \? \{ donnees: \{ \.\.\.donnees, recherche_robot: \{ fin: maintenant/);
  // L'ordonnance : nommable (avec son équipement), seulement dans une recherche, gardée temporaire
  assert.ok((GENRES_NOMMABLES as readonly string[]).includes("ordonnance"));
  assert.deepEqual(sujetNomme("ordonnance"), { genre: "ordonnance" });
  assert.match(robot, /equipement: \{ type: "string", enum: \["lunettes", "lentilles"\]/);
  assert.match(robot, /if \(sujet\.genre === "ordonnance" && !recherchePieces\)/);
  assert.match(robot, /update\(\{ temporaire: true, expire_le: new Date\(\)\.toISOString\(\) \}\)/);
});

test("lecture d'un document douteux : la bonne pièce seulement (genre, client, n° de facture, équipement, signature) ; nom avec SIGNE", () => {
  const facture = { genre: "Facture", numeros: ["9419"] };
  assert.deepEqual(pieceReconnue(lu("facture", { numero_facture: "09419" }), facture), { genre: "facture", equipement: null, numero: "09419", signe: false });
  assert.equal(pieceReconnue(lu("facture", { numero_facture: "9420" }), facture), null);
  assert.equal(pieceReconnue(lu("facture"), facture), null);
  assert.equal(pieceReconnue(lu("facture", { numero_facture: "9419", meme_client: false }), facture), null);
  assert.equal(pieceReconnue(lu("devis"), facture), null);
  const ordo = { genre: "Ordonnance", equipement: "LUNETTES" as const };
  assert.equal(pieceReconnue(lu("ordonnance", { equipement: "lentilles" }), ordo), null);
  assert.deepEqual(pieceReconnue(lu("ordonnance", { equipement: "les_deux" }), ordo)?.equipement, "LUNETTES");
  assert.equal(pieceReconnue(lu("accord_pec", { numero_accord: "AC-AUTRE" }), { genre: "Accord PEC", accord: "AC-TEST-9" }), null);
  assert.equal(pieceReconnue(lu("accord_pec", { signe_par_le_client: false }), { genre: "Accord PEC", signee: true }), null);
  assert.equal(pieceReconnue(lu("accord_pec", { signe_par_le_client: true }), { genre: "Accord PEC", signee: true })?.signe, true);
  assert.equal(nomAvecSigne("TEST CLIENT ACCORD PEC LUNETTES 2026.pdf", "ACCORD PEC"), "TEST CLIENT ACCORD PEC SIGNE LUNETTES 2026.pdf");
  assert.equal(nomAvecSigne("TEST CLIENT FACTURE 9419 LUNETTES 2026.pdf", "FACTURE 9419"), "TEST CLIENT FACTURE 9419 SIGNEE LUNETTES 2026.pdf");
  assert.equal(nomAvecSigne("TEST CLIENT ACCORD PEC SIGNE 2026.pdf", "ACCORD PEC"), "TEST CLIENT ACCORD PEC SIGNE 2026.pdf");
});

// ---------------------------------------------------------------- Date de facture, plus de « autre date »

test("la date de facture sur chaque ligne : champ du dossier d'abord, sinon date d'émission ; écran, chaîne, papier, PDF", () => {
  assert.equal(ligne().dateFacture, "2026-12-23");
  assert.equal(ligne({ champs: { ...VALEURS, date_facture: "2026-12-21" } }).dateFacture, "2026-12-21");
  const page = lire("app/espace/facturer-plateformes/ListeChaine.tsx");
  assert.match(page, /const factureDu = \(l: Pick<LigneAvecLiens, "numero" \| "dateFacture">\) => `Facture n° \$\{l\.numero\}\$\{l\.dateFacture \? ` du \$\{jjmmaaaa\(l\.dateFacture\)\}` : ""\}`;/);
  // « Travailler à la chaîne » : la même phrase
  assert.equal((page.match(/factureDu\(l\)/g) ?? []).length, 1);
  // La ligne fine : « Facture n° … du … » (le n° et la date que le portail demande s'y copient d'un clic)
  assert.match(page, /<span className="muted fp-numero">Facture n° \{facture\.numero \? <CopieCourte i=\{facture\.numero\} \/> : l\.numero\}\s*\{l\.dateFacture && <> du \{facture\.date \? <CopieCourte i=\{facture\.date\} \/> : jjmmaaaa\(l\.dateFacture\)\}<\/>\}<\/span>/);
  const imprime = lire("app/espace/facturer-plateformes/page.tsx");
  assert.match(imprime, /factureEtDate\(l\.numero, l\.dateFacture\)/);
  assert.match(imprime, /<th scope="col">Date de facture<\/th>/);
});

test("plus de « autre date » : un clic « Facturé sur X » = dépôt d'aujourd'hui, sans date à choisir dans la liste ni dans la chaîne", () => {
  const page = lire("app/espace/facturer-plateformes/ListeChaine.tsx");
  const aide = lire("app/espace/facturer-plateformes/page.tsx");
  assert.doesNotMatch(page, /autre date/i);
  assert.doesNotMatch(aide, /autre date/i);
  assert.doesNotMatch(page, /type="date"/);
  assert.doesNotMatch(page, /autreDate/);
  // Les deux boutons envoient la date du jour
  assert.match(page, /facturer\(l, aujourdhui\)/);
  assert.match(page, /onClick=\{\(\) => valider\(aujourdhui\)\}/);
  // La phrase du bas de page est courte et juste : dépôt d'aujourd'hui, suivi du paiement à partir de ce jour
  assert.match(aide, /« Facturé sur … » note le dépôt d’aujourd’hui\s+dans le dossier ; le suivi du paiement part de ce jour\./);
});
