// Documents : noms clairs, reconnaissance des nouveaux noms, doublons, inscription de ce que Miya a fait, repli avant
// la migration. Tests GRATUITS : aucun appel à l'IA, aucun navigateur, aucune base (faux client).
// Valeurs inventées seulement (MARTIN SOPHIE, 1234…).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  GENRES_DOCUMENT, anneeDe, anneeParis, contexteNom, equipementDuDossier, equipementIndique, extensionDe, genreAffirmeParLeNom, genreDuFichierLu,
  genreDuNom, majuscules, nomClairDit, nomDocument, nomDuClient, nomLibre, nomPourDocument, numeroPourNom, sujetDuDepot, sujetDuTypePiece,
  typeDuNom, typeProposePourFichier,
} from "../lib/nom-document";
import {
  avecUtilisation, envoisAInscrire, estMessagerie, lignesUtilisations, lireUtilisations, MAX_UTILISATIONS, nomVisible, phraseUtilisation,
  piecesEnvoyees, siteDUtilisation, utilisation, type Utilisation,
} from "../lib/utilisations-document";
import { pieceDejaLa, typesDesDocuments } from "../lib/changer-tache";
import {
  colonneAbsente, documentIdentique, empreinteDe, inscrireUtilisation, rangerDocumentNomme, renommerDocument, sujetNomme,
} from "../lib/documents-rangement";
import { classerDocument, vuesEquipement } from "../lib/fiche-dossier";
import { estFacture } from "../lib/facture-pdf";
import { nomDuFichier, trouverPieces, fichiersAJoindre } from "../lib/robot-onglets";

// ---------------------------------------------------------------- Le nom

test("nom : majuscules, sans accents, seulement lettres, chiffres, espaces et tirets, espaces simples", () => {
  assert.equal(majuscules("Hélène  Çélestin"), "HELENE CELESTIN");
  assert.equal(majuscules("Œillet-Lætitia"), "OEILLET-LAETITIA");
  assert.equal(majuscules("Martin (Sophie) !"), "MARTIN SOPHIE");
  assert.equal(majuscules("  d’Artagnan\tJean "), "DARTAGNAN JEAN");
  assert.equal(majuscules(null), "");
});

test("nom : le client du dossier d'abord, sinon le titre du dossier, jamais vide", () => {
  assert.equal(nomDuClient({ nom: "Martin", prenom: "Sophie" }, "autre titre"), "MARTIN SOPHIE");
  assert.equal(nomDuClient({ nom: "Lefèvre", prenom: "Zoé" }), "LEFEVRE ZOE");
  // Client provisoire ou absent : le titre (coupé avant « — précision » ou « (précision) »)
  assert.equal(nomDuClient({ nom: "(à compléter)", prenom: "" }, "MARTIN Sophie — progressifs"), "MARTIN SOPHIE");
  assert.equal(nomDuClient(null, "Durand-Petit Léa (lentilles)"), "DURAND-PETIT LEA");
  assert.equal(nomDuClient(null, ""), "CLIENT");
  assert.equal(nomDuClient(undefined, "  — "), "CLIENT");
});

test("nom : LUNETTES ou LENTILLES d'après le type du dossier (RA = lunettes), inconnu omis", () => {
  assert.equal(equipementDuDossier("Lunettes"), "LUNETTES");
  assert.equal(equipementDuDossier("Lentilles"), "LENTILLES");
  assert.equal(equipementDuDossier("Renouvellement adapté (RA)"), "LUNETTES");
  assert.equal(equipementDuDossier("Autre"), null);
  assert.equal(equipementDuDossier(null), null);
  assert.equal(equipementIndique("Ordonnance lentilles", "scan.jpg"), "LENTILLES");
  assert.equal(equipementIndique("Ordonnance", "lunettes - scan.jpg"), "LUNETTES");
  assert.equal(equipementIndique("Carte mutuelle", "carte.jpg"), null);
});

test("nom : les quatre exemples de l'opticienne, et le numéro de facture", () => {
  const base = { client: "MARTIN SOPHIE", annee: 2026, extension: "pdf" };
  assert.equal(nomDocument({ ...base, genre: "ordonnance", equipement: "LUNETTES" }), "MARTIN SOPHIE ORDOS LUNETTES 2026.pdf");
  assert.equal(nomDocument({ ...base, genre: "ordonnance", equipement: "LENTILLES" }), "MARTIN SOPHIE ORDOS LENTILLES 2026.pdf");
  assert.equal(nomDocument({ ...base, genre: "accord_pec", equipement: "LUNETTES" }), "MARTIN SOPHIE ACCORD PEC LUNETTES 2026.pdf");
  assert.equal(nomDocument({ ...base, genre: "accord_pec", equipement: "LENTILLES" }), "MARTIN SOPHIE ACCORD PEC LENTILLES 2026.pdf");
  assert.equal(nomDocument({ ...base, genre: "facture", numero: "1234", equipement: "LUNETTES" }), "MARTIN SOPHIE FACTURE 1234 LUNETTES 2026.pdf");
  assert.equal(nomDocument({ ...base, genre: "facture", equipement: null }), "MARTIN SOPHIE FACTURE 2026.pdf");
  assert.equal(nomDocument({ ...base, genre: "autre", extension: "" }), "MARTIN SOPHIE DOCUMENT 2026");
  assert.equal(numeroPourNom("FA 2026/1234"), "FA2026-1234");
  assert.equal(numeroPourNom("aucun"), "");
  assert.equal(typeDuNom({ genre: "autre", type: "Attestation C2S" }), "ATTESTATION C2S");
  assert.equal(typeDuNom({ genre: "devis_signe" }), "DEVIS SIGNE");
  // Toute la table donne un TYPE en majuscules sans accents
  for (const [cle, g] of Object.entries(GENRES_DOCUMENT)) assert.equal(majuscules(g.type), g.type, cle);
});

test("nom : extension du fichier d'origine, sinon du type ; année d'une date lue", () => {
  assert.equal(extensionDe("Scan.PDF"), "pdf");
  assert.equal(extensionDe("photo", "image/jpeg"), "jpg");
  assert.equal(extensionDe("sans", "application/zip"), "");
  assert.equal(anneeDe("2025-11-30"), 2025);
  assert.equal(anneeDe("30/11/2025"), 2025);
  assert.equal(anneeDe("bientôt"), null);
  // Le 31 décembre à 23h30 à Paris, c'est déjà l'année suivante en heure de Paris le 1er janvier à 0h30
  assert.equal(anneeParis(new Date("2026-12-31T23:30:00Z")), 2027);
  assert.equal(anneeParis(new Date("2026-06-01T12:00:00Z")), 2026);
});

test("nom : deux documents du même nom dans un dossier : (2), puis (3)", () => {
  assert.equal(nomLibre("MARTIN SOPHIE ORDOS LUNETTES 2026.pdf", []), "MARTIN SOPHIE ORDOS LUNETTES 2026.pdf");
  assert.equal(nomLibre("MARTIN SOPHIE ORDOS LUNETTES 2026.pdf", ["martin sophie ordos lunettes 2026.pdf"]), "MARTIN SOPHIE ORDOS LUNETTES 2026 (2).pdf");
  assert.equal(nomLibre("MARTIN SOPHIE ORDOS LUNETTES 2026.pdf", ["MARTIN SOPHIE ORDOS LUNETTES 2026.pdf", "MARTIN SOPHIE ORDOS LUNETTES 2026 (2).pdf"]),
    "MARTIN SOPHIE ORDOS LUNETTES 2026 (3).pdf");
  assert.equal(nomLibre("MARTIN SOPHIE DOCUMENT 2026", ["MARTIN SOPHIE DOCUMENT 2026"]), "MARTIN SOPHIE DOCUMENT 2026 (2)");
});

test("nom : le contexte du dossier donne l'année du document et le numéro de facture déjà connus", () => {
  const ctx = contexteNom({ titre: "MARTIN Sophie", type: "Lentilles", champs: {
    date_accord: "2025-12-02", numero_facture: "1234",
    vente: { fiche: { correction: { date: "2025-10-15" }, facture: { date: "2025-12-20" } } },
  } }, { nom: "Martin", prenom: "Sophie" });
  assert.deepEqual(ctx.annees, { accord: 2025, facture: 2025, ordonnance: 2025 });
  const maintenant = new Date("2026-03-01T10:00:00Z");
  assert.equal(nomPourDocument(ctx, { genre: "accord_pec" }, { nomOrigine: "accord.pdf", maintenant }), "MARTIN SOPHIE ACCORD PEC LENTILLES 2025.pdf");
  assert.equal(nomPourDocument(ctx, { genre: "facture" }, { nomOrigine: "x.pdf", maintenant }), "MARTIN SOPHIE FACTURE 1234 LENTILLES 2025.pdf");
  assert.equal(nomPourDocument(ctx, { genre: "carte_mutuelle" }, { nomOrigine: "IMG_1.JPG", maintenant }), "MARTIN SOPHIE CARTE MUTUELLE LENTILLES 2026.jpg");
  // Le type choisi (« Ordonnance lunettes ») l'emporte sur le type du dossier ; collision évitée
  assert.equal(nomPourDocument(ctx, { genre: "ordonnance" }, { nomOrigine: "o.jpg", equipement: "LUNETTES", maintenant, existants: ["MARTIN SOPHIE ORDOS LUNETTES 2025.jpg"] }),
    "MARTIN SOPHIE ORDOS LUNETTES 2025 (2).jpg");
  // Rien de connu : année du jour à Paris, pas d'équipement
  assert.equal(nomPourDocument(contexteNom(null), { genre: "autre" }, { nomOrigine: "a.pdf", maintenant }), "CLIENT DOCUMENT 2026.pdf");
});

test("nom : le type choisi par l'opticienne donne le TYPE (Documents, points de départ, Nouvelle vente)", () => {
  assert.deepEqual(sujetDuTypePiece("Ordonnance"), { genre: "ordonnance" });
  assert.deepEqual(sujetDuTypePiece("Ordonnance lentilles"), { genre: "ordonnance" });
  assert.deepEqual(sujetDuTypePiece("Carte mutuelle 2"), { genre: "carte_mutuelle" });
  assert.deepEqual(sujetDuTypePiece("Attestation Vitale"), { genre: "attestation_vitale" });
  assert.deepEqual(sujetDuTypePiece("Devis signé"), { genre: "devis_signe" });
  assert.deepEqual(sujetDuTypePiece("Devis"), { genre: "devis" });
  assert.deepEqual(sujetDuTypePiece("Accord PEC"), { genre: "accord_pec" });
  assert.deepEqual(sujetDuTypePiece("Facture"), { genre: "facture" });
  assert.deepEqual(sujetDuTypePiece("Autre"), { genre: "autre" });
  assert.deepEqual(sujetDuTypePiece(""), { genre: "autre" });
  // Pas dans la table : genre « autre », mais son TYPE dans le nom ; « Demande de dérogation » n'est pas une demande de PEC
  assert.deepEqual(sujetDuTypePiece("Attestation C2S"), { genre: "autre", type: "Attestation C2S" });
  assert.deepEqual(sujetDuTypePiece("Demande de dérogation"), { genre: "autre", type: "Demande de dérogation" });
  assert.deepEqual(sujetDuTypePiece("Devis normalisé"), { genre: "devis" });
});

// ---------------------------------------------------------------- Reconnaissance des noms (anciens et nouveaux)

test("genre : les nouveaux noms sont reconnus (ORDOS, ACCORD PEC, FACTURE, DEVIS SIGNE…), les anciens aussi", () => {
  assert.equal(genreDuNom("MARTIN SOPHIE ORDOS LUNETTES 2026.pdf"), "ordonnance");
  assert.equal(genreDuNom("MARTIN SOPHIE ORDOS LENTILLES 2026 (2).jpg"), "ordonnance");
  assert.equal(genreDuNom("MARTIN SOPHIE ACCORD PEC LUNETTES 2026.pdf"), "accord_pec");
  assert.equal(genreDuNom("MARTIN SOPHIE REFUS PEC LUNETTES 2026.pdf"), "refus_pec");
  assert.equal(genreDuNom("MARTIN SOPHIE DEMANDE PEC LUNETTES 2026.pdf"), "demande_pec");
  assert.equal(genreDuNom("MARTIN SOPHIE FACTURE 1234 LUNETTES 2026.pdf"), "facture");
  assert.equal(genreDuNom("MARTIN SOPHIE DEVIS SIGNE LUNETTES 2026.pdf"), "devis_signe");
  assert.equal(genreDuNom("MARTIN SOPHIE DEVIS LUNETTES 2026.pdf"), "devis");
  assert.equal(genreDuNom("MARTIN SOPHIE CARTE MUTUELLE 2026.jpg"), "carte_mutuelle");
  assert.equal(genreDuNom("MARTIN SOPHIE ATTESTATION VITALE 2026.jpg"), "attestation_vitale");
  assert.equal(genreDuNom("MARTIN SOPHIE BON DE COMMANDE LUNETTES 2026.pdf"), "bon_commande");
  assert.equal(genreDuNom("MARTIN SOPHIE MANDAT 2026.pdf"), "mandat");
  assert.equal(genreDuNom("MARTIN SOPHIE FICHE ATELIER LUNETTES 2026.pdf"), "fiche_atelier");
  assert.equal(genreDuNom("MARTIN SOPHIE DOCUMENT 2026.pdf"), null);
  // Anciens noms
  assert.equal(genreDuNom("Ordonnance - scan.jpg"), "ordonnance");
  assert.equal(genreDuNom("ordo.jpg"), "ordonnance");
  assert.equal(genreDuNom("Accord_PEC.pdf"), "accord_pec");
  assert.equal(genreDuNom("document-2026-12-23-1.pdf"), null);
  // Une facture dont le nom contient « PEC » reste une facture
  assert.equal(genreDuNom("FACTURE PEC 1234.pdf"), "facture");
  assert.equal(genreDuNom("MARTIN SOPHIE FACTURE 1234 LUNETTES 2026 accord pec.pdf"), "facture");
});

test("classement de la fiche : le genre enregistré l'emporte, sinon les nouveaux noms comme les anciens", () => {
  assert.equal(classerDocument({ nom: "MARTIN SOPHIE ORDOS LUNETTES 2026.jpg" }).genre, "Ordonnance");
  assert.equal(classerDocument({ nom: "MARTIN SOPHIE ACCORD PEC LUNETTES 2026.pdf" }).genre, "Accord PEC");
  assert.equal(classerDocument({ nom: "MARTIN SOPHIE ACCORD PEC LUNETTES 2026.pdf" }).aImprimer, true);
  assert.equal(classerDocument({ nom: "MARTIN SOPHIE REFUS PEC LUNETTES 2026.pdf" }).genre, "Refus PEC");
  assert.equal(classerDocument({ nom: "MARTIN SOPHIE FACTURE 1234 LUNETTES 2026.pdf" }).genre, "Facture");
  assert.deepEqual(classerDocument({ nom: "MARTIN SOPHIE DEVIS SIGNE LUNETTES 2026.pdf" }), { genre: "Devis signé", aImprimer: false, aFaireSigner: false });
  assert.deepEqual(classerDocument({ nom: "MARTIN SOPHIE DEVIS LUNETTES 2026.pdf" }), { genre: "Devis", aImprimer: true, aFaireSigner: true });
  // Le genre enregistré décide, même si le nom dit autre chose ; « autre » : pas de genre affiché
  assert.equal(classerDocument({ nom: "MARTIN SOPHIE DOCUMENT 2026.pdf", genre: "accord_pec" }).genre, "Accord PEC");
  assert.equal(classerDocument({ nom: "MARTIN SOPHIE ATTESTATION C2S 2026.pdf", genre: "autre" }).genre, null);
  // Genre inconnu (valeur illisible) : le nom décide
  assert.equal(classerDocument({ nom: "Facture 1234.pdf", genre: "???" }).genre, "Facture");
  // La vue « Ordonnance » de la fiche trouve une ordonnance nommée ORDOS, ou reconnue par son genre
  const vues = vuesEquipement({ type: "Lunettes", champs: {}, documents: [{ nom: "MARTIN SOPHIE ORDOS LUNETTES 2026.jpg" }] });
  assert.equal(vues[0].lignes.find((l) => l.label === "Ordonnance jointe")?.valeur, "MARTIN SOPHIE ORDOS LUNETTES 2026.jpg");
  const parGenre = vuesEquipement({ type: "Lunettes", champs: {}, documents: [{ nom: "MARTIN SOPHIE DOCUMENT 2026.jpg", genre: "ordonnance" }] });
  assert.equal(parGenre[0].lignes.find((l) => l.label === "Ordonnance jointe")?.valeur, "MARTIN SOPHIE DOCUMENT 2026.jpg");
});

test("facture du robot : reconnue par le nouveau nom ou par le genre, jamais un accord", () => {
  const aucun = new Set<string>();
  assert.ok(estFacture({ id: "a", nom: "MARTIN SOPHIE FACTURE 1234 LUNETTES 2026.pdf", type: "application/pdf" }, aucun));
  assert.ok(estFacture({ id: "b", nom: "MARTIN SOPHIE DOCUMENT 2026.pdf", type: "application/pdf", genre: "facture" }, aucun));
  assert.ok(!estFacture({ id: "c", nom: "MARTIN SOPHIE ACCORD PEC LUNETTES 2026.pdf", type: "application/pdf" }, aucun));
  assert.ok(!estFacture({ id: "d", nom: "MARTIN SOPHIE FACTURE 1234 LUNETTES 2026.pdf", type: "application/pdf", genre: "accord_pec" }, aucun));
});

test("pièces jointes : le fichier temporaire porte exactement le nom du document, choisir_pieces le retrouve", () => {
  const f1 = "/tmp/mission-x/0b4c2a8e-1f3d-4c5b-9a7e-2d6f8b1c3e5a/MARTIN SOPHIE FACTURE 1234 LUNETTES 2026.pdf";
  const f2 = "/tmp/mission-x/3f2a9c1d-7b6e-4d5a-8c9b-1e2f3a4b5c6d/MARTIN SOPHIE ACCORD PEC LUNETTES 2026.pdf";
  assert.equal(nomDuFichier(f1), "MARTIN SOPHIE FACTURE 1234 LUNETTES 2026.pdf");
  assert.deepEqual(trouverPieces([f1, f2], ["martin sophie accord pec lunettes 2026.pdf"]).trouves, [f2]);
  assert.deepEqual(trouverPieces([f1, f2], ["FACTURE 1234"]).trouves, [f1]);
  assert.match(fichiersAJoindre([f1, f2], true).message, /« MARTIN SOPHIE FACTURE 1234 LUNETTES 2026\.pdf »/);
  // Le code du robot : chaque pièce dans son sous-dossier, plus de préfixe unique dans le nom du fichier joint
  const robot = readFileSync(new URL("../worker/robot.ts", import.meta.url), "utf8");
  assert.doesNotMatch(robot, /path\.join\(dossierTmp, `\$\{randomUUID\(\)\}-/);
  assert.match(robot, /const fichierUnique = async \(nom: string, sousDossier: string = randomUUID\(\)\)/);
  assert.match(robot, /return path\.join\(dossier, nomDeFichierSur\(nom\)\)/);
});

// ---------------------------------------------------------------- Inscription

const U = (quoi: Utilisation["quoi"], le: string, site: string | null, mission: string | null = "m1", titre: string | null = "Facturation — MARTIN Sophie"): Utilisation =>
  ({ le, quoi, site, mission_id: mission, mission_titre: titre });

test("inscription : ajoutée au fil de l'eau, une seule fois par mission et site, 30 au plus (les plus récentes)", () => {
  const a = avecUtilisation([], U("joint", "2026-12-22T13:02:00.000Z", "APGIS"))!;
  assert.equal(a.length, 1);
  assert.equal(avecUtilisation(a, U("joint", "2026-12-22T13:05:00.000Z", "APGIS")), null);
  assert.equal(avecUtilisation(a, U("envoye", "2026-12-22T13:06:00.000Z", "APGIS"))!.length, 2);
  // Lu par l'assistant (sans mission) : chaque lecture compte
  const lu = utilisation("lu", { missionTitre: "Prise en charge", le: "2026-12-23T13:25:00.000Z" });
  assert.equal(avecUtilisation(avecUtilisation([], lu), lu)!.length, 2);
  let liste: Utilisation[] = [];
  for (let i = 0; i < 40; i++) liste = avecUtilisation(liste, U("lu", new Date(Date.UTC(2026, 11, 1, 10, i)).toISOString(), null, `m${i}`))!;
  assert.equal(liste.length, MAX_UTILISATIONS);
  assert.equal(liste[0].mission_id, "m10");
  // Une valeur illisible (colonne absente, entrée abîmée) : ignorée
  assert.deepEqual(lireUtilisations(null), []);
  assert.deepEqual(lireUtilisations([{ quoi: "pirate", le: "2026-12-01" }, { quoi: "lu", le: "pas une date" }, 3]), []);
});

test("inscription : la messagerie s'écrit « e-mail », jamais son adresse", () => {
  assert.equal(siteDUtilisation({ nom: "Boîte du magasin", type: "email" }), "e-mail");
  assert.equal(siteDUtilisation({ nom: "Boîte de réception - contact@exemple.fr - Gmail" }), "e-mail");
  assert.equal(siteDUtilisation({ nom: "Génération", type: "portail_mutuelle" }), "Génération");
  assert.equal(siteDUtilisation(null), null);
  assert.ok(estMessagerie("e-mail"));
  assert.ok(!estMessagerie("APGIS"));
});

test("inscription : les phrases affichées sous le document (heure de Paris)", () => {
  assert.equal(phraseUtilisation(U("envoye", "2026-12-23T13:31:00.000Z", "Génération")), "Envoyé à Génération le 23/12 à 14h31 · Facturation");
  assert.equal(phraseUtilisation(U("joint", "2026-12-22T13:02:00.000Z", "APGIS")), "Joint sur APGIS le 22/12 à 14h02 — envoi non confirmé");
  assert.equal(phraseUtilisation(U("lu", "2026-12-23T13:25:00.000Z", null)), "Lu par Miya le 23/12 à 14h25");
  assert.equal(phraseUtilisation(U("depose_logiciel", "2026-12-21T09:00:00.000Z", "MyEasy")), "Déposé dans MyEasy le 21/12");
  assert.equal(phraseUtilisation(U("envoye", "2026-12-23T13:31:00.000Z", "e-mail")), "Envoyé par e-mail le 23/12 à 14h31 · Facturation");
  assert.equal(phraseUtilisation(U("joint", "2026-12-23T13:30:00.000Z", "e-mail")), "Joint à un e-mail le 23/12 à 14h30 — envoi non confirmé");
});

test("inscription : la plus récente d'abord, 3 au plus et « et N autres », une pièce envoyée n'est montrée qu'une fois", () => {
  const liste = [
    U("lu", "2026-12-23T13:25:00.000Z", null, null, null),
    U("joint", "2026-12-23T13:29:00.000Z", "Génération"),
    U("envoye", "2026-12-23T13:31:00.000Z", "Génération"),
    U("joint", "2026-12-22T13:02:00.000Z", "APGIS", "m0", "Prise en charge"),
    U("depose_logiciel", "2026-12-21T09:00:00.000Z", "MyEasy", "m9", "Archiver"),
    U("joint", "2026-12-21T08:59:00.000Z", "MyEasy", "m9", "Archiver"),
  ];
  const r = lignesUtilisations(liste);
  assert.deepEqual(r.lignes, [
    "Envoyé à Génération le 23/12 à 14h31 · Facturation",
    "Lu par Miya le 23/12 à 14h25",
    "Joint sur APGIS le 22/12 à 14h02 — envoi non confirmé",
  ]);
  assert.equal(r.autres, 1);
  assert.deepEqual(lignesUtilisations(undefined), { lignes: [], autres: 0 });
});

test("inscription : fin d'une mission dont l'envoi est confirmé, les pièces jointes sur ce site deviennent envoyées", () => {
  const docs = [
    { id: "d1", utilisations: [U("joint", "2026-12-23T13:29:00.000Z", "Génération")] },
    { id: "d2", utilisations: [U("joint", "2026-12-23T13:29:00.000Z", "APGIS")] },
    { id: "d3", utilisations: [U("joint", "2026-12-23T13:29:00.000Z", "Génération"), U("envoye", "2026-12-23T13:31:00.000Z", "Génération")] },
    { id: "d4", utilisations: [U("joint", "2026-12-23T13:29:00.000Z", "Génération", "autre-mission")] },
    { id: "d5", utilisations: [U("joint", "2026-12-23T13:29:00.000Z", "e-mail")] },
  ];
  assert.deepEqual(envoisAInscrire(docs, "m1", ["Génération", "e-mail"]), [{ id: "d1", site: "Génération" }, { id: "d5", site: "e-mail" }]);
  assert.deepEqual(envoisAInscrire(docs, "m1", []), []);
});

// ---------------------------------------------------------------- Écritures : faux client

type Appel = { table: string; op: "select" | "insert" | "update"; colonnes?: string; filtres: [string, unknown][]; valeur?: unknown };
type Ligne = Record<string, unknown>;

/**
 * Faux client : une table `documents` en mémoire. « migree » : la base connaît les nouvelles colonnes ; sinon toute
 * lecture ou écriture qui les nomme est refusée comme le fait la vraie base (colonne inconnue).
 */
function fauxClient(o: { migree: boolean; documents?: Ligne[]; dossier?: Ligne | null; client?: Ligne | null }) {
  const nouvelles = ["genre", "nom_origine", "empreinte", "utilisations"];
  const documents: Ligne[] = (o.documents ?? []).map((d) => ({ ...d }));
  const appels: Appel[] = [];
  const envois: string[] = [], retraits: string[] = [];
  let n = 0;
  const from = (table: string) => {
    const a: Appel = { table, op: "select", filtres: [] };
    const nomme = (cols: string[]) => !o.migree && cols.some((c) => nouvelles.includes(c));
    const fin = (unique: boolean) => {
      appels.push(a);
      const cols = a.op === "select" ? String(a.colonnes ?? "").split(",").map((c) => c.trim())
        : a.op === "insert" || a.op === "update" ? Object.keys(a.valeur as Ligne) : [];
      if (nomme(cols) || (!o.migree && a.filtres.some(([c]) => nouvelles.includes(c)))) {
        return Promise.resolve({ data: null, error: { code: a.op === "select" ? "42703" : "PGRST204", message: "column does not exist" } });
      }
      const filtre = (l: Ligne) => a.filtres.every(([c, v]) => (Array.isArray(v) ? v.includes(l[c]) : c === "utilisations" ? JSON.stringify(l[c] ?? []) === v : l[c] === v));
      if (table === "dossiers") return Promise.resolve({ data: o.dossier ?? null, error: null });
      if (table === "clients") return Promise.resolve({ data: o.client ?? null, error: null });
      if (table !== "documents") return Promise.resolve({ data: null, error: null });
      if (a.op === "insert") {
        const l: Ligne = { id: `doc-${++n}`, ...(a.valeur as Ligne) };
        if (o.migree && !("utilisations" in l)) l.utilisations = [];
        documents.push(l);
        return Promise.resolve({ data: unique ? { id: l.id } : [{ id: l.id }], error: null });
      }
      const lignes = documents.filter(filtre);
      if (a.op === "update") { for (const l of lignes) Object.assign(l, a.valeur as Ligne); return Promise.resolve({ data: lignes.map((l) => ({ id: l.id })), error: null }); }
      return Promise.resolve({ data: unique ? lignes[0] ?? null : lignes, error: null });
    };
    const q: Record<string, unknown> = {
      select: (c?: string) => { if (a.op === "select") a.colonnes = c; return q; },
      insert: (v: unknown) => { a.op = "insert"; a.valeur = v; return q; },
      update: (v: unknown) => { a.op = "update"; a.valeur = v; return q; },
      eq: (k: string, v: unknown) => { a.filtres.push([k, v]); return q; },
      in: (k: string, v: unknown) => { a.filtres.push([k, v]); return q; },
      order: () => q, limit: () => q,
      single: () => fin(true), maybeSingle: () => fin(true),
      then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => fin(false).then(ok, ko),
    };
    return q;
  };
  const storage = { from: () => ({
    upload: (chemin: string) => { envois.push(chemin); return Promise.resolve({ data: {}, error: null }); },
    remove: (chemins: string[]) => { retraits.push(...chemins); return Promise.resolve({ data: {}, error: null }); },
  }) };
  return { db: { from, storage } as unknown as SupabaseClient, documents, appels, envois, retraits };
}

const DOSSIER = { titre: "MARTIN Sophie", type: "Lunettes", client_id: "c1", champs: {} };
const CLIENT = { nom: "Martin", prenom: "Sophie" };
const contenu = Buffer.from("%PDF-1.4 facture fictive 1234");

test("rangement : nom clair, nom d'origine et empreinte gardés, rien d'un autre magasin n'est lu", async () => {
  const f = fauxClient({ migree: true, dossier: DOSSIER, client: CLIENT });
  const r = await rangerDocumentNomme(f.db, { ownerId: "o1", dossierId: "d1", contenu, mime: "application/pdf", nomOrigine: "document-2026-12-23-1.pdf",
    source: "portail", sujet: { genre: "facture", numero: "1234" } });
  assert.equal(r?.existant, false);
  assert.match(r?.nom ?? "", /^MARTIN SOPHIE FACTURE 1234 LUNETTES 20\d\d\.pdf$/);
  const l = f.documents[0];
  assert.equal(l.nom, r?.nom);
  assert.equal(l.genre, "facture");
  assert.equal(l.nom_origine, "document-2026-12-23-1.pdf");
  assert.equal(l.empreinte, empreinteDe(contenu));
  assert.equal(l.owner_id, "o1");
  assert.equal(f.envois.length, 1);
  assert.doesNotMatch(f.envois[0], / /);
  for (const a of f.appels.filter((x) => x.op === "select")) assert.equal(a.filtres.find(([c]) => c === "owner_id")?.[1], "o1", a.table);
});

test("doublon : le même fichier dans le même dossier n'est ni recréé ni envoyé, l'identifiant existant est rendu", async () => {
  const f = fauxClient({ migree: true, dossier: DOSSIER, client: CLIENT, documents: [
    { id: "ancien", owner_id: "o1", dossier_id: "d1", nom: "document-2026-12-23-1.pdf", empreinte: empreinteDe(contenu), utilisations: [] },
  ] });
  const r = await rangerDocumentNomme(f.db, { ownerId: "o1", dossierId: "d1", contenu, mime: "application/pdf", nomOrigine: "document-2026-12-23-3.pdf",
    source: "portail", sujet: { genre: "facture" }, utilisation: utilisation("lu", { missionId: "m1", missionTitre: "Facturation" }) });
  assert.deepEqual({ id: r?.id, existant: r?.existant, nom: r?.nom }, { id: "ancien", existant: true, nom: "document-2026-12-23-1.pdf" });
  assert.equal(f.documents.length, 1);
  assert.equal(f.envois.length, 0);
  // L'inscription va sur le document existant ; son nom n'a pas changé
  assert.equal((f.documents[0].utilisations as unknown[]).length, 1);
  assert.equal(f.documents[0].nom, "document-2026-12-23-1.pdf");
  // Même contenu dans un autre dossier ou un autre magasin : pas un doublon
  assert.equal(await documentIdentique(f.db, "o2", "d1", empreinteDe(contenu)), null);
  assert.equal(await documentIdentique(f.db, "o1", "d2", empreinteDe(contenu)), null);
  // Collision de nom avec un autre fichier : « (2) »
  const autre = await rangerDocumentNomme(f.db, { ownerId: "o1", dossierId: "d1", contenu: Buffer.from("autre"), mime: "application/pdf",
    nomOrigine: "x.pdf", source: "portail", sujet: { genre: "accord_pec" } });
  const encore = await rangerDocumentNomme(f.db, { ownerId: "o1", dossierId: "d1", contenu: Buffer.from("encore"), mime: "application/pdf",
    nomOrigine: "y.pdf", source: "portail", sujet: { genre: "accord_pec" } });
  assert.match(autre?.nom ?? "", /^MARTIN SOPHIE ACCORD PEC LUNETTES 20\d\d\.pdf$/);
  assert.equal(encore?.nom, (autre?.nom ?? "").replace(/\.pdf$/, " (2).pdf"));
});

test("repli sans migration : la ligne est créée sans les nouvelles colonnes, l'inscription ne casse rien", async () => {
  const f = fauxClient({ migree: false, dossier: DOSSIER, client: CLIENT });
  const r = await rangerDocumentNomme(f.db, { ownerId: "o1", dossierId: "d1", contenu, mime: "application/pdf", nomOrigine: "scan.pdf",
    source: "scan", temporaire: true, sujet: { genre: "ordonnance" }, utilisation: utilisation("lu") });
  assert.ok(r?.id);
  assert.match(r?.nom ?? "", /^MARTIN SOPHIE ORDOS LUNETTES 20\d\d\.pdf$/);
  const l = f.documents[0];
  assert.deepEqual(Object.keys(l).sort(), ["chemin", "dossier_id", "id", "nom", "owner_id", "source", "temporaire", "type"]);
  assert.equal(l.temporaire, true);
  // Premier essai avec les nouvelles colonnes, refusé ; second essai sans
  const inserts = f.appels.filter((a) => a.op === "insert");
  assert.equal(inserts.length, 2);
  assert.ok("empreinte" in (inserts[0].valeur as Ligne));
  // Pas de recherche de doublon possible : elle répond « rien » sans erreur
  assert.equal(await documentIdentique(f.db, "o1", "d1", empreinteDe(contenu)), null);
  assert.equal(await inscrireUtilisation(f.db, "o1", r!.id, utilisation("joint", { site: "APGIS", missionId: "m1" })), false);
  // Renommer (nommer_document, n° de facture) : le nom seul
  const nouveau = await renommerDocument(f.db, { ownerId: "o1", documentId: r!.id, dossierId: "d1", nomActuel: r!.nom,
    sujet: { genre: "accord_pec" }, contexte: contexteNom(DOSSIER, CLIENT) });
  assert.match(nouveau ?? "", /^MARTIN SOPHIE ACCORD PEC LUNETTES 20\d\d\.pdf$/);
  assert.equal(f.documents[0].nom, nouveau);
  assert.equal("genre" in f.documents[0], false);
  assert.ok(colonneAbsente({ code: "PGRST204", message: "Could not find the 'genre' column of 'documents' in the schema cache" }));
  assert.ok(!colonneAbsente({ code: "23505", message: "duplicate key" }));
});

test("inscription en base : relue puis écrite seulement si elle n'a pas changé (garde), dans le magasin", async () => {
  const f = fauxClient({ migree: true, documents: [{ id: "x", owner_id: "o1", dossier_id: "d1", nom: "a.pdf", utilisations: [U("lu", "2026-12-23T13:25:00.000Z", null, null, null)] }] });
  assert.equal(await inscrireUtilisation(f.db, "o1", "x", U("joint", "2026-12-23T13:29:00.000Z", "Génération")), true);
  assert.equal((f.documents[0].utilisations as unknown[]).length, 2);
  const maj = f.appels.find((a) => a.op === "update")!;
  assert.equal(maj.filtres.find(([c]) => c === "owner_id")?.[1], "o1");
  assert.equal(maj.filtres.find(([c]) => c === "utilisations")?.[1], JSON.stringify([U("lu", "2026-12-23T13:25:00.000Z", null, null, null)]));
  // Déjà inscrit pour cette mission et ce site : rien n'est réécrit
  assert.equal(await inscrireUtilisation(f.db, "o1", "x", U("joint", "2026-12-23T13:40:00.000Z", "Génération")), true);
  assert.equal(f.appels.filter((a) => a.op === "update").length, 1);
  // Document d'un autre magasin : rien
  assert.equal(await inscrireUtilisation(f.db, "o2", "x", U("lu", "2026-12-23T13:41:00.000Z", null, null, null)), false);
});

test("renommage par l'IA : seulement un genre qu'elle peut affirmer, numéro de facture lisible", () => {
  assert.deepEqual(sujetNomme("accord_pec"), { genre: "accord_pec" });
  assert.deepEqual(sujetNomme("facture", "FA 1234"), { genre: "facture", numero: "FA1234" });
  assert.deepEqual(sujetNomme("facture", "aucun"), { genre: "facture" });
  // Ordonnance récupérée dans le logiciel pour un dépôt (recherche de pièces) : nommable, avec son équipement
  assert.deepEqual(sujetNomme("ordonnance"), { genre: "ordonnance" });
  // Devis normalisé (24/12) : nommable, signé ou non ; une commande n'est pas un genre
  assert.deepEqual(sujetNomme("devis"), { genre: "devis" });
  assert.deepEqual(sujetNomme("devis_signe"), { genre: "devis_signe" });
  assert.equal(sujetNomme("commande"), null);
});

test("branchements : chaque création de document passe par le rangement nommé", () => {
  const lire = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  assert.match(lire("lib/missions.ts"), /return rangerDocumentNomme\(db, \{/);
  assert.match(lire("lib/agents/run.ts"), /const doc = await rangerDocumentNomme\(db, \{/);
  assert.match(lire("app/espace/actions.ts"), /sujet: sujetDuDepot\(p\.type, p\.fichier\.name\), equipement: equipementIndique\(p\.type, p\.fichier\.name\), corriger: p\.type !== "Autre"/);
  assert.match(lire("app/espace/actions.ts"), /\(déjà dans le dossier\)/);
  const robot = lire("worker/robot.ts");
  assert.match(robot, /await rangerDocumentNomme\(db, \{ ownerId: m\.owner_id, dossierId: m\.dossier_id/);
  assert.match(robot, /await inscrire\(id, "joint", siteJoint\)/);
  assert.match(robot, /if \(doc\.id\) await inscrire\(doc\.id, "lu"\)/);
  assert.match(robot, /utilisation\("depose_logiciel"/);
  assert.match(robot, /inscrireEnvois\(sitesDEnvoi\(gestesEngages, !!preuve\)\)/);
  // Aucune autre insertion directe dans la table des documents
  for (const p of ["lib/missions.ts", "lib/agents/run.ts", "worker/robot.ts", "app/espace/actions.ts"]) {
    assert.doesNotMatch(lire(p), /from\("documents"\)\.insert\(/, p);
  }
  // L'onglet Documents relit sans les nouvelles colonnes avant la migration
  const page = lire("app/espace/dossiers/[id]/page.tsx");
  assert.match(page, /select\(`\$\{COLONNES_DOCS\}, genre, utilisations`\)/);
  assert.match(page, /colonneAbsente\(r\.error\)/);
  assert.match(page, /<UtilisationsDocument utilisations=\{doc\.utilisations\} \/>/);
});

// ---------------------------------------------------------------- Relecture du 23/12

test("relecture : une facture ajoutée en « Autre » (ou en « Facture ») reste la facture du dossier", async () => {
  // Le type proposé pour « Facture_5409.pdf » dans l'onglet Documents : Facture ; en « Autre », le nom décide
  assert.equal(typeProposePourFichier("Facture_5409.pdf", false), "Facture");
  assert.deepEqual(sujetDuDepot("Autre", "Facture_5409.pdf"), { genre: "facture" });
  assert.deepEqual(sujetDuDepot("Facture", "scan.pdf"), { genre: "facture" });
  assert.deepEqual(sujetDuDepot("Autre", "Courrier PEC refusée.pdf"), { genre: "refus_pec" });
  assert.deepEqual(sujetDuDepot("Autre", "photo.jpg"), { genre: "autre" });
  assert.deepEqual(sujetDuDepot("Carte mutuelle", "Facture_5409.pdf"), { genre: "carte_mutuelle" });
  const pieces = readFileSync(new URL("../components/PiecesJointes.tsx", import.meta.url), "utf8");
  assert.match(pieces, /TYPES_PIECE = \[[^\]]*"Facture", "Autre"\]/);
  // Rangée après la migration (genre) comme avant (nom seul) : estFacture la reconnaît
  for (const migree of [true, false]) {
    const f = fauxClient({ migree, dossier: DOSSIER, client: CLIENT });
    const r = await rangerDocumentNomme(f.db, { ownerId: "o1", dossierId: "d1", contenu: Buffer.from("%PDF facture 5409"), mime: "application/pdf",
      nomOrigine: "Facture_5409.pdf", source: "scan", sujet: sujetDuDepot("Autre", "Facture_5409.pdf") });
    assert.match(r?.nom ?? "", /^MARTIN SOPHIE FACTURE LUNETTES 20\d\d\.pdf$/);
    const l = f.documents[0];
    assert.ok(estFacture({ id: String(l.id), nom: String(l.nom), type: String(l.type), genre: (l.genre as string | undefined) ?? null }, new Set()), `migrée : ${migree}`);
  }
});

test("relecture : le nom d'un nouveau document n'affirme un accord que si « accord » est écrit", () => {
  // Nommer un nouveau document (robot, e-mail, scan, pièce en « Autre ») : règle stricte
  assert.equal(genreAffirmeParLeNom("Courrier PEC refusée.pdf"), "refus_pec");
  assert.equal(genreAffirmeParLeNom("Rejet_PEC.pdf"), "refus_pec");
  assert.equal(genreAffirmeParLeNom("Reponse_PEC.pdf"), null);
  assert.equal(genreAffirmeParLeNom("PEC_123456.pdf"), null);
  assert.equal(genreAffirmeParLeNom("prise_en_charge_123.pdf"), null);
  assert.equal(genreAffirmeParLeNom("Notification PEC.pdf"), null);
  assert.equal(genreAffirmeParLeNom("Attestation_C2S.pdf"), null);
  assert.equal(genreAffirmeParLeNom("courrier-mutuelle.pdf"), null);
  assert.equal(genreAffirmeParLeNom("Decompte_Harmonie_novembre.pdf"), null);
  assert.equal(genreAffirmeParLeNom("Accord_PEC.pdf"), "accord_pec");
  assert.equal(genreAffirmeParLeNom("PEC accordée 1234.pdf"), "accord_pec");
  assert.equal(genreAffirmeParLeNom("accuse-de-depot.pdf"), "demande_pec");
  assert.equal(genreAffirmeParLeNom("Facture_5409.pdf"), "facture");
  assert.equal(genreAffirmeParLeNom("carte-mutuelle.jpg"), "carte_mutuelle");
  assert.equal(genreAffirmeParLeNom("carte_tiers_payant.jpg"), "carte_mutuelle");
  assert.equal(genreAffirmeParLeNom("attestation vitale.jpg"), "attestation_vitale");
  assert.equal(genreAffirmeParLeNom("ordo.jpg"), "ordonnance");
  assert.equal(genreAffirmeParLeNom("MARTIN SOPHIE ACCORD PEC LUNETTES 2026.pdf"), "accord_pec");
  assert.equal(genreAffirmeParLeNom("MARTIN SOPHIE FACTURE 1234 LUNETTES 2026 accord pec.pdf"), "facture");
  // Classer un document déjà enregistré : l'ancienne règle large, un refus n'est plus un accord
  assert.equal(genreDuNom("Courrier PEC refusée.pdf"), "refus_pec");
  assert.equal(genreDuNom("Reponse_PEC.pdf"), "accord_pec");
  assert.equal(classerDocument({ nom: "Courrier PEC refusée.pdf" }).genre, "Refus PEC");
  // Proposition de l'onglet Documents : « PEC » ou « attestation » seuls ne proposent ni accord ni Vitale
  assert.equal(typeProposePourFichier("Reponse_PEC.pdf", true), "Autre");
  assert.equal(typeProposePourFichier("Attestation_C2S.pdf", true), "Autre");
  assert.equal(typeProposePourFichier("Accord PEC.pdf", true), "Accord PEC");
  assert.equal(typeProposePourFichier("IMG_1234.jpg", false), "Ordonnance");
  assert.equal(typeProposePourFichier("IMG_1234.jpg", true), "Autre");
  // Le robot, les e-mails et les scans nomment avec la règle stricte
  const lire = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  assert.match(lire("worker/robot.ts"), /\{ genre: genreAffirmeParLeNom\(nomOrigine\) \?\? "autre" \}/);
  assert.match(lire("lib/agents/run.ts"), /sujet: \{ genre: genreAffirmeParLeNom\(f\.nom\) \?\? "autre" \}/);
  assert.match(lire("lib/missions.ts"), /sujet: nommage\.sujet \?\? \{ genre: genreAffirmeParLeNom\(f\.nom\) \?\? "autre" \}/);
  for (const p of ["worker/robot.ts", "lib/agents/run.ts", "lib/missions.ts", "app/espace/actions.ts"]) assert.doesNotMatch(lire(p), /genreDuNom\(/, p);
});

test("relecture : « Changer de tâche » reconnaît les pièces rangées sous les nouveaux noms ou par leur genre", () => {
  const types = typesDesDocuments(["MARTIN SOPHIE CARTE MUTUELLE LUNETTES 2026.jpg", "MARTIN SOPHIE ORDOS LUNETTES 2026.jpg"]);
  assert.deepEqual(types, ["Carte mutuelle", "Ordonnance"]);
  assert.ok(pieceDejaLa("Carte mutuelle", types));
  assert.ok(pieceDejaLa("Ordonnance lunettes", types));
  assert.ok(!pieceDejaLa("Accord PEC", types));
  // Genre enregistré : il décide ; type libre écrit dans le nom (« ATTESTATION C2S ») : ce type, pas « Attestation Vitale »
  assert.deepEqual(typesDesDocuments([
    { nom: "MARTIN SOPHIE DOCUMENT LUNETTES 2026.pdf", genre: "accord_pec" },
    { nom: "MARTIN SOPHIE ATTESTATION C2S LUNETTES 2026.pdf", genre: "autre" },
    "MARTIN SOPHIE DECOMPTE 2026 (2).pdf",
    "MARTIN SOPHIE FACTURE 1234 LUNETTES 2026.pdf",
    "MARTIN SOPHIE DEVIS SIGNE LUNETTES 2026.pdf",
  ]), ["Accord PEC", "Attestation C2S", "Décompte", "Facture", "Devis signé"]);
  assert.deepEqual(typesDesDocuments(["MARTIN SOPHIE ATTESTATION C2S 2026.pdf"]), ["Attestation C2S"]);
  // Anciens noms : comme avant (un nom quelconque ne compte pas) ; « DOCUMENT » ne compte pas
  assert.deepEqual(typesDesDocuments(["Carte mutuelle - carte.pdf", "photo.jpg", "ordonnance_martin.jpg", "MARTIN SOPHIE DOCUMENT 2026.pdf",
    { nom: "MARTIN SOPHIE DOCUMENT 2026.pdf", genre: "autre" }]), ["Carte mutuelle"]);
  assert.equal(nomClairDit("MARTIN SOPHIE TABLEAU DE GARANTIES LENTILLES 2026.pdf", "Tableau de garanties"), true);
  assert.equal(nomClairDit("tableau de garanties.pdf", "Tableau de garanties"), false);
  // La lecture du dossier passe le genre, et relit sans lui avant la migration
  const serveur = readFileSync(new URL("../lib/changer-tache-serveur.ts", import.meta.url), "utf8");
  assert.match(serveur, /select\("id, nom, genre"\)/);
  assert.match(serveur, /colonneAbsente\(avec\.error\)/);
  assert.match(serveur, /typesPieces: typesDesDocuments\(documents\)/);
});

test("relecture : un fichier redéposé sous un autre type prend ce type (genre, nom, ordonnance temporaire)", async () => {
  const photo = Buffer.from("photo IMG_1234 carte mutuelle");
  const empreinte = empreinteDe(photo);
  // Déposée d'abord en « Ordonnance » (proposé par défaut) : ORDOS, temporaire, avec une date de suppression
  const f = fauxClient({ migree: true, dossier: DOSSIER, client: CLIENT, documents: [
    { id: "x", owner_id: "o1", dossier_id: "d1", nom: "MARTIN SOPHIE ORDOS LUNETTES 2026.jpg", genre: "ordonnance", temporaire: true,
      expire_le: "2026-12-28T10:00:00.000Z", empreinte, nom_origine: "IMG_1234.jpg", utilisations: [] },
  ] });
  const depot = (type: string, o: { corriger?: boolean } = {}) => rangerDocumentNomme(f.db, { ownerId: "o1", dossierId: "d1", contenu: photo,
    mime: "image/jpeg", nomOrigine: "IMG_1234.jpg", source: "scan", temporaire: type === "Ordonnance", sujet: sujetDuDepot(type, "IMG_1234.jpg"),
    corriger: o.corriger ?? type !== "Autre" });
  const r = await depot("Carte mutuelle");
  assert.deepEqual({ id: r?.id, existant: r?.existant, corrige: r?.corrige }, { id: "x", existant: true, corrige: true });
  assert.equal(r?.nom, "MARTIN SOPHIE CARTE MUTUELLE LUNETTES 2026.jpg");
  assert.deepEqual({ nom: f.documents[0].nom, genre: f.documents[0].genre, temporaire: f.documents[0].temporaire, expire_le: f.documents[0].expire_le },
    { nom: "MARTIN SOPHIE CARTE MUTUELLE LUNETTES 2026.jpg", genre: "carte_mutuelle", temporaire: false, expire_le: null });
  assert.equal(f.documents.length, 1);
  assert.equal(f.envois.length, 0);
  // Même type une seconde fois : rien ne change, le message dira « déjà dans le dossier »
  const encore = await depot("Carte mutuelle");
  assert.equal(encore?.corrige, undefined);
  assert.equal(f.appels.filter((a) => a.op === "update").length, 1);
  // « Autre » ne défait pas un type choisi ; le robot et les assistants ne corrigent jamais
  assert.equal((await depot("Autre"))?.corrige, undefined);
  assert.equal((await depot("Ordonnance", { corriger: false }))?.corrige, undefined);
  assert.equal(f.documents[0].genre, "carte_mutuelle");
  // Cas inverse : une ordonnance d'abord en « Autre », redéposée en « Ordonnance » : ORDOS et temporaire
  const g = fauxClient({ migree: true, dossier: DOSSIER, client: CLIENT, documents: [
    { id: "y", owner_id: "o1", dossier_id: "d1", nom: "MARTIN SOPHIE DOCUMENT LUNETTES 2026.jpg", genre: "autre", temporaire: false, empreinte, utilisations: [] },
  ] });
  const r2 = await rangerDocumentNomme(g.db, { ownerId: "o1", dossierId: "d1", contenu: photo, mime: "image/jpeg", nomOrigine: "IMG_1234.jpg",
    source: "scan", temporaire: true, sujet: sujetDuDepot("Ordonnance", "IMG_1234.jpg"), corriger: true });
  assert.equal(r2?.corrige, true);
  assert.deepEqual({ nom: g.documents[0].nom, genre: g.documents[0].genre, temporaire: g.documents[0].temporaire },
    { nom: "MARTIN SOPHIE ORDOS LUNETTES 2026.jpg", genre: "ordonnance", temporaire: true });
  // Le message de retour le dit
  assert.match(readFileSync(new URL("../app/espace/actions.ts", import.meta.url), "utf8"), /\(déjà dans le dossier, type corrigé\)/);
});

test("relecture : « Envoyé à … » seulement pour les pièces qui partaient au geste d'envoi", () => {
  const ordo = { id: "ordo", fichier: "/tmp/m/1/MARTIN SOPHIE ORDOS LUNETTES 2026.jpg", choisie: false };
  const carte = { id: "carte", fichier: "/tmp/m/2/MARTIN SOPHIE CARTE MUTUELLE LUNETTES 2026.jpg", choisie: false };
  const facture = { id: "facture", fichier: "/tmp/m/3/MARTIN SOPHIE FACTURE 1234 LUNETTES 2026.pdf", choisie: false };
  // Champ multiple, toutes les pièces jointes par défaut ; l'IA retire la carte et la facture : seule l'ordonnance est affichée
  const ecran = "Pièces jointes\nMARTIN_SOPHIE_ORDOS_LUNETTES_2026.jpg  (120 Ko)  Retirer\nEnvoyer la demande";
  assert.deepEqual(piecesEnvoyees([ordo, carte, facture], ecran), ["ordo"]);
  // Une pièce choisie par l'IA (choisir_pieces) part même si le site n'affiche pas son nom
  assert.deepEqual(piecesEnvoyees([{ ...facture, choisie: true }, carte], "Envoyer"), ["facture"]);
  assert.equal(nomVisible("/tmp/m/1/MARTIN SOPHIE ORDOS LUNETTES 2026.jpg", "martin sophie ordos lunettes 2026"), true);
  assert.equal(nomVisible("/tmp/m/1/a.pdf", "a.pdf"), false);
  // Fin de mission confirmée : seules les pièces retenues deviennent « envoyées » ; les autres restent « Joint »
  const docs = ["ordo", "carte", "facture"].map((id) => ({ id, utilisations: [U("joint", "2026-12-23T14:55:00.000Z", "Almerys")] }));
  const retenues = new Map([["Almerys", new Set(piecesEnvoyees([ordo, carte, facture], ecran))]]);
  assert.deepEqual(envoisAInscrire(docs, "m1", ["Almerys"], retenues), [{ id: "ordo", site: "Almerys" }]);
  // Brouillon abandonné (« Nouveau message » puis rien d'envoyé avec ces pièces) : rien n'est retenu, rien n'est « envoyé »
  assert.deepEqual(envoisAInscrire(docs, "m1", ["Almerys"], new Map()), []);
  const lignes = lignesUtilisations(docs[1].utilisations).lignes;
  assert.match(lignes[0], /^Joint sur Almerys le 23\/12 à 15h55 — envoi non confirmé$/);
  // Le robot : retenue au geste d'envoi, oubli au « Nouveau message », inscription limitée aux pièces retenues
  const robot = readFileSync(new URL("../worker/robot.ts", import.meta.url), "utf8");
  assert.match(robot, /await retenirPiecesEnvoyees\(\)\.catch/);
  assert.match(robot, /ouvreNouveauMessage\(cible\.libelle\)\) jointesEnCours\.delete/);
  assert.match(robot, /envoisAInscrire\([^)]*, m\.id, sitesEnvoi, retenuesPourEnvoi\)/);
  assert.match(robot, /const choisie = !!choisies\?\.length && choix\.fichiers\.every/);
});

test("relecture : le stockage garde le nom d'origine, même avant la migration", async () => {
  const f = fauxClient({ migree: false, dossier: DOSSIER, client: CLIENT });
  const r = await rangerDocumentNomme(f.db, { ownerId: "o1", dossierId: "d1", contenu: Buffer.from("decompte"), mime: "application/pdf",
    nomOrigine: "Decompte_Harmonie_novembre.pdf", source: "email", sujet: { genre: genreAffirmeParLeNom("Decompte_Harmonie_novembre.pdf") ?? "autre" } });
  assert.match(r?.nom ?? "", /^MARTIN SOPHIE DOCUMENT LUNETTES 20\d\d\.pdf$/);
  assert.match(f.envois[0], /^o1\/[0-9a-f-]{36}-Decompte_Harmonie_novembre\.pdf$/);
  assert.equal(f.documents[0].chemin, f.envois[0]);
  // Nom d'origine vide : le nom clair
  const g = fauxClient({ migree: true, dossier: DOSSIER, client: CLIENT });
  await rangerDocumentNomme(g.db, { ownerId: "o1", dossierId: "d1", contenu: Buffer.from("x"), mime: "application/pdf", nomOrigine: "",
    source: "genere", sujet: { genre: "devis" } });
  assert.match(g.envois[0], /-MARTIN_SOPHIE_DEVIS_LUNETTES_20\d\d\.pdf$/);
});

test("relecture : dépôt groupé lu par l'assistant, chaque fichier nommé d'après lui ; année de l'ordonnance lue", async () => {
  assert.equal(genreDuFichierLu("ordonnance.jpg", false), "ordonnance");
  assert.equal(genreDuFichierLu("carte_mutuelle.jpg", false), "carte_mutuelle");
  assert.equal(genreDuFichierLu("IMG_1234.jpg", false), "autre");
  assert.equal(genreDuFichierLu("IMG_1234.jpg", true), "ordonnance");
  const missions = readFileSync(new URL("../lib/missions.ts", import.meta.url), "utf8");
  assert.match(missions, /const genre = genreDuFichierLu\(f\.nom, ctx\.fichiers\.length === 1\)/);
  assert.match(missions, /annee: genre === "ordonnance" \? anneeOrdonnance : null/);
  assert.match(missions, /const anneeOrdonnance = anneeDe\(o\.date_ordonnance\)/);
  // Ordonnance du 15/12/2026 lue le 5/01/2027 : « … 2026 »
  const f = fauxClient({ migree: true, dossier: DOSSIER, client: CLIENT });
  const r = await rangerDocumentNomme(f.db, { ownerId: "o1", dossierId: "d1", contenu: Buffer.from("ordo"), mime: "image/jpeg", nomOrigine: "ordonnance.jpg",
    source: "scan", temporaire: true, sujet: { genre: "ordonnance" }, annee: anneeDe("15/12/2026") });
  assert.equal(r?.nom, "MARTIN SOPHIE ORDOS LUNETTES 2026.jpg");
  assert.equal(nomPourDocument(contexteNom(DOSSIER, CLIENT), { genre: "ordonnance" }, { nomOrigine: "o.jpg", annee: 2026, maintenant: new Date("2027-01-05T10:00:00Z") }),
    "MARTIN SOPHIE ORDOS LUNETTES 2026.jpg");
});

test("relecture : dossiers « Dérogation », « Deuxième paire » et « Solaire » : LUNETTES ; l'équipement de la vente d'abord", () => {
  assert.equal(equipementDuDossier("Dérogation"), "LUNETTES");
  assert.equal(equipementDuDossier("Deuxième paire"), "LUNETTES");
  assert.equal(equipementDuDossier("Solaire"), "LUNETTES");
  assert.equal(equipementDuDossier("Autre", "Lentilles"), "LENTILLES");
  assert.equal(equipementDuDossier("Dérogation", "Lunettes"), "LUNETTES");
  const ctx = contexteNom({ titre: "MARTIN Sophie", type: "Dérogation", champs: { vente: { equipement: "Lunettes" } } }, CLIENT);
  assert.equal(ctx.equipement, "LUNETTES");
  assert.equal(nomPourDocument(ctx, { genre: "ordonnance" }, { nomOrigine: "ordo.jpg", annee: 2026 }), "MARTIN SOPHIE ORDOS LUNETTES 2026.jpg");
  assert.equal(nomPourDocument(contexteNom({ type: "Dérogation", champs: {} }, CLIENT), { genre: "accord_pec" }, { nomOrigine: "a.pdf", annee: 2026 }),
    "MARTIN SOPHIE ACCORD PEC LUNETTES 2026.pdf");
});
