import test from "node:test";
import assert from "node:assert/strict";
import {
  autresAccesApresAjout, consigneSiteAApprendreEnRoute, decisionOuvrirSite, gardeDuSite, journalSiteAjoute, messagerieOuvrable, savoirsNouveaux,
  siteAApprendreEnRoute, sitesOuvrables, trouverSite, type DejaRecu,
} from "../lib/robot-site-en-route";
import { accesDuMagasinMarques } from "../lib/robot-sites-magasin";
import { nouvelleConfirmation } from "../lib/robot-confirmation";

// Le cas du 22/12 : la mission n'a que MyEasy ; le magasin a aussi SP Santé, la messagerie, Almerys (« Je ne l'utilise
// pas ») ; un autre magasin a un accès Kalixia
const MAGASIN = "magasin-a";
const myeasy = { id: "myeasy", owner_id: MAGASIN, nom: "MyEasy", type: "logiciel", url: "https://login.myeasyoptic.com" };
const tous = [
  myeasy,
  { id: "sp", owner_id: MAGASIN, nom: "SP Santé", type: "portail_mutuelle", url: "https://www.spsante.fr/opticiens" },
  { id: "gmail", owner_id: MAGASIN, nom: "Gmail", type: "email", url: "https://mail.google.com" },
  { id: "almerys", owner_id: MAGASIN, nom: "Almerys", type: "portail_mutuelle", url: "https://www.almerys.com" },
  { id: "kalixia", owner_id: "magasin-b", nom: "Kalixia", type: "portail_mutuelle", url: "https://www.kalixia.fr" },
];
const connaissances = { "plateforme-almerys.canal": { valeur: "Je ne l'utilise pas", source: "opticien", date: "" } };
const magasin = accesDuMagasinMarques(tous, { ownerId: MAGASIN, connaissances });
const mission = [myeasy];

test("ouvrir un site en route : SP Santé du magasin s'ouvre tout de suite, sans demande, et rejoint la mission", () => {
  const cible = trouverSite("sp santé", mission, magasin);
  assert.equal(cible?.id, "sp");
  assert.deepEqual(decisionOuvrirSite({ cible: cible!, mission, ownerId: MAGASIN, messagerie: false }), { action: "ouvrir", ajout: true });
  assert.deepEqual(decisionOuvrirSite({ cible: myeasy, mission, ownerId: MAGASIN, messagerie: false }), { action: "ouvrir", ajout: false });
  assert.equal(journalSiteAjoute("SP Santé"), "Site ajouté à la mission : SP Santé");
});

test("ouvrir un site en route : jamais « Je ne l'utilise pas », un autre magasin, ni la messagerie sans envoi de facture permis", () => {
  // L'accès d'un autre magasin n'est même pas dans la liste du magasin
  assert.equal(trouverSite("Kalixia", mission, magasin), null);
  assert.equal(decisionOuvrirSite({ cible: tous[4], mission, ownerId: MAGASIN, messagerie: true }).action, "refuser");
  const almerys = decisionOuvrirSite({ cible: trouverSite("Almerys", mission, magasin)!, mission, ownerId: MAGASIN, messagerie: true });
  assert.equal(almerys.action, "refuser");
  assert.match(almerys.action === "refuser" ? almerys.message : "", /Je ne l'utilise pas/);
  const gmail = trouverSite("Gmail", mission, magasin)!;
  assert.equal(decisionOuvrirSite({ cible: gmail, mission, ownerId: MAGASIN, messagerie: false }).action, "refuser");
  assert.deepEqual(decisionOuvrirSite({ cible: gmail, mission, ownerId: MAGASIN, messagerie: true }), { action: "ouvrir", ajout: true });
  assert.deepEqual(sitesOuvrables(mission, magasin, { ownerId: MAGASIN, messagerie: false }), ["MyEasy", "SP Santé"]);
});

test("trouver un site : le nom exact d'abord, l'accès utilisable avant un doublon « Je ne l'utilise pas »", () => {
  const doublons = [{ id: "a1", nom: "Viamedis", indisponible: true }, { id: "a2", nom: "Viamedis" }];
  assert.equal(trouverSite("Viamedis", [], doublons)?.id, "a2");
  assert.equal(trouverSite("via", [], doublons)?.id, "a2");
  assert.equal(trouverSite("", [], doublons), null);
});

test("autres_acces_ids : ajout seulement, sans doublon, jamais le site principal", () => {
  assert.deepEqual(autresAccesApresAjout(null, "myeasy", "sp"), ["sp"]);
  assert.deepEqual(autresAccesApresAjout(["gmail"], "myeasy", "sp"), ["gmail", "sp"]);
  assert.equal(autresAccesApresAjout(["sp"], "myeasy", "sp"), null);
  assert.equal(autresAccesApresAjout([], "myeasy", "myeasy"), null);
});

test("ce que Miya sait du site ouvert en route : chargé comme au départ, sans répéter ce qu'elle a déjà reçu, borné", () => {
  const deja: DejaRecu = { procedures: ["p-deja"], lecons: ["Toujours vérifier le numéro d'adhérent"], consignes: [], documents: ["d-deja"] };
  const r = savoirsNouveaux("SP Santé", {
    procedures: [{ id: "p-deja", titre: "Déjà reçue", procedure: "1. rien" }, { id: "p1", titre: "Facturer sur SP Santé", procedure: "1. Menu Factures\n2. Nouvelle facture" }],
    lecons: ["Toujours vérifier le numéro d'adhérent", "Le n° de facture MyEasy va dans « Référence »"],
    consignes: ["Se connecter avec le compte opticien"],
    documents: [{ id: "d-deja", titre: "Guide", url: null, fichier: "g.pdf", nature: "guide" }, { id: "d1", titre: "Guide facturation", url: "https://x.example", fichier: null, nature: "guide" }],
  }, deja);
  assert.match(r.texte, /^Ce que Miya sait de « SP Santé » :/);
  assert.match(r.texte, /### Facturer sur SP Santé\n1\. Menu Factures/);
  assert.match(r.texte, /Référence/);
  assert.match(r.texte, /\[d1\] Guide facturation \(page web\)/);
  assert.doesNotMatch(r.texte, /Déjà reçue|numéro d'adhérent|\[d-deja\]/);
  assert.deepEqual(r.documents.map((d) => d.id), ["d1"]);
  assert.deepEqual(r.deja.procedures, ["p-deja", "p1"]);
  // Une seconde ouverture n'apporte rien de nouveau
  const encore = savoirsNouveaux("SP Santé", { procedures: [{ id: "p1", titre: "x", procedure: "y" }], lecons: [], consignes: [], documents: [] }, r.deja);
  assert.equal(encore.texte, "Ce que Miya sait de « SP Santé » t'a déjà été donné.");
  // Rien de connu
  assert.match(savoirsNouveaux("Portail X", { procedures: [], lecons: [], consignes: [], documents: [] }, deja).texte, /n'a encore rien appris/);
  // Borné : une très longue procédure est coupée, le total ne dépasse pas la limite
  const longues = Array.from({ length: 10 }, (_, i) => ({ id: `l${i}`, titre: `P${i}`, procedure: "x".repeat(5_000) }));
  assert.ok(savoirsNouveaux("Y", { procedures: longues, lecons: [], consignes: [], documents: [] }, deja).texte.length < 9_000);
});

test("site pas encore appris ouvert en route : plateforme sans aucune procédure → « Je valide ? » comme au départ", () => {
  const sp = { nom: "SP Santé", url: "https://www.spsante.fr/opticiens", type: "portail_mutuelle" };
  assert.deepEqual(siteAApprendreEnRoute({ cible: sp, connus: [], procedures: 0 }), { plateforme: "SP Santé", noms: ["SP Santé"] });
  assert.equal(siteAApprendreEnRoute({ cible: sp, connus: [], procedures: 2 }), null, "procédure apprise : les réglages du magasin seuls");
  assert.equal(siteAApprendreEnRoute({ cible: sp, connus: [{ plateforme: "SP Santé", noms: ["SP Santé"] }], procedures: 0 }), null, "déjà déclaré par le site");
  assert.equal(siteAApprendreEnRoute({ cible: { nom: "Essilor", url: "https://e.example", type: "verrier" }, connus: [], procedures: 0 }), null);
  assert.match(consigneSiteAApprendreEnRoute("SP Santé"), /demander_confirmation/);
});

test("garde-fous du site : règle du portail puis « Je valide ? », pour un site ouvert en route comme au départ", () => {
  const site = { nom: "SP Santé", url: "https://www.spsante.fr/opticiens", type: "portail_mutuelle" };
  const regle = { par: "opticien" as const, plateforme: "SP Santé", noms: ["SP Santé"] };
  const envoyer = { libelle: "Envoyer la facture", ecran: "Récapitulatif" };
  // Plateforme facturée par l'opticien : « Facturer » refusé, quoi qu'il arrive
  assert.equal(gardeDuSite({ reglePortail: regle, sitesAApprendre: [], site, pageUrl: site.url, cible: { libelle: "Facturer" }, confirmation: null }).action, "refuser_portail");
  // Site pas encore appris ajouté en route : « Je valide ? » avant l'envoi
  const appris = siteAApprendreEnRoute({ cible: site, connus: [], procedures: 0 })!;
  assert.equal(gardeDuSite({ reglePortail: null, sitesAApprendre: [appris], site, pageUrl: site.url, cible: envoyer, confirmation: null }).action, "confirmer");
  const validee = { ...nouvelleConfirmation("Facture 5438", "SP Santé", "2026-12-22T10:00:00Z"), etat: "validee" as const };
  assert.deepEqual(gardeDuSite({ reglePortail: null, sitesAApprendre: [appris], site, pageUrl: site.url, cible: envoyer, confirmation: validee }), { action: "continuer", confirme: true });
  // Le logiciel du magasin n'est pas concerné
  assert.deepEqual(gardeDuSite({ reglePortail: regle, sitesAApprendre: [appris], site: { nom: "MyEasy", url: "https://login.myeasyoptic.com", type: "logiciel" },
    pageUrl: "https://login.myeasyoptic.com/facture", cible: { libelle: "Facturer" }, confirmation: null }), { action: "continuer", confirme: false });
});

test("messagerie du magasin : ouverte hors facturation (code, ordonnance, accord reçus par e-mail), fermée seulement pour une facturation sans envoi permis", () => {
  // Mission de prise en charge : Miya ouvre Gmail elle-même, comme avant ce lot
  const pec = messagerieOuvrable({ facturation: false, envoiFacture: false });
  assert.equal(pec, true);
  const gmail = trouverSite("Gmail", mission, magasin)!;
  assert.deepEqual(decisionOuvrirSite({ cible: gmail, mission, ownerId: MAGASIN, messagerie: pec }), { action: "ouvrir", ajout: true });
  assert.ok(sitesOuvrables(mission, magasin, { ownerId: MAGASIN, messagerie: pec }).includes("Gmail"));
  // Facturation : seulement si l'envoi de la facture est permis
  assert.equal(messagerieOuvrable({ facturation: true, envoiFacture: true }), true);
  assert.equal(messagerieOuvrable({ facturation: true, envoiFacture: false }), false);
});

test("doublon d'un site : ouvrir_site prend le vrai compte (identifiant ou mot de passe enregistré), pas le favori importé avant lui", () => {
  // Comme la base les donne au robot : sans la colonne calculée « compte », le favori d'abord
  const favori = { id: "sp-favori", owner_id: MAGASIN, nom: "SP Santé", type: "portail_mutuelle", url: "https://www.spsante.fr", identifiant: null, mot_de_passe_chiffre: null };
  const vrai = { id: "sp-vrai", owner_id: MAGASIN, nom: "SP Santé", type: "portail_mutuelle", url: "https://www.spsante.fr/opticiens", identifiant: null, mot_de_passe_chiffre: "chiffre" };
  assert.equal(trouverSite("SP Santé", mission, [myeasy, favori, vrai])?.id, "sp-vrai");
  assert.equal(trouverSite("sp", mission, [myeasy, favori, { ...vrai, mot_de_passe_chiffre: null, identifiant: "opt-1" }])?.id, "sp-vrai");
  // Sans rien pour les distinguer (robot du magasin), l'ordre de la base est gardé ; un site de la mission passe d'abord
  assert.equal(trouverSite("SP Santé", mission, [myeasy, favori, { ...vrai, mot_de_passe_chiffre: null }])?.id, "sp-favori");
  assert.equal(trouverSite("SP Santé", [myeasy, favori], [vrai])?.id, "sp-favori");
});
