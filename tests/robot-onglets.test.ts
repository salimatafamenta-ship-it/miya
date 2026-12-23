// Onglets du robot, facture gardée dans une mission de facturation, pièces à joindre, messagerie du magasin.
// Tests GRATUITS : aucun appel à l'IA, aucun navigateur.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  agitSurLaPage, choisirOnglet, domaineAffiche, envoiFacturePossible, estMissionDeFacturation, fichiersAJoindre, trouverPieces, listeOnglets, messageEnvoyeVisible,
  messageriesAAjouter, nomDuFichier, ongletDuRaccourci, ongletDuSitePrincipal, PHRASE_ONGLET_REPRIS, phraseBascule, phraseMessagerie, raccourciEnvoi, refusFermeture, siteDeLAdresse,
} from "../lib/robot-onglets";
import { autorisationsDuChoix, PARCOURS, type ChoixDepart } from "../lib/departs";

const SEULE = "Miya le fait seule", VALIDER = "Miya prépare, je valide", JAMAIS = "Jamais Miya";
const rep = (valeur: string) => ({ valeur, source: "opticien", date: "2026-12-21" });
const aut = (operation: string, decision: string) => ({ operation, decision });

// La mission du 21/12 au magasin pilote : « Facturation · Vente prête à facturer », départ « À facturer »
const venteAFacturer = {
  choix: "facturer", point: { id: "facturer", nom: "À facturer" },
  autorisations: [aut("auto.facture", "seule"), aut("auto.vente", "seule"), aut("auto.envoi_facture", "seule"), aut("auto.teletransmission", "seule")],
};

test("facturation : type, parcours, départ « À facturer » ou facture autorisée dans la vente", () => {
  assert.ok(estMissionDeFacturation({ type: "facturer_logiciel", donnees: {} }));
  assert.ok(estMissionDeFacturation({ type: "executer_savoir_faire", donnees: { savoir_faire_id: PARCOURS.facturer, vente: venteAFacturer } }));
  assert.ok(estMissionDeFacturation({ type: "executer_savoir_faire", donnees: { savoir_faire_id: PARCOURS.facturer } }));
  assert.ok(estMissionDeFacturation({ type: "executer_savoir_faire", donnees: { vente: { choix: "facturer" } } }));
  assert.ok(estMissionDeFacturation({ type: "executer_savoir_faire", donnees: { vente: { point: { id: "facturer" } } } }));
  assert.ok(estMissionDeFacturation({ type: "executer_savoir_faire", donnees: { vente: { autorisations: [aut("auto.facture", "valider")] } } }));
});

test("facturation : rien pour une mission qui ne facture pas", () => {
  for (const m of [
    { type: "envoyer_pec", donnees: {} },
    { type: "dossier_pec_complet", donnees: null },
    { type: "commander_verres" },
    { type: "executer_savoir_faire", donnees: { savoir_faire_id: PARCOURS.vente_pec, vente: { choix: "pec", point: { id: "pec" } } } },
    { type: "executer_savoir_faire", donnees: { savoir_faire_id: PARCOURS.suivi_paiements, vente: { choix: "facture", autorisations: [aut("auto.envoi_facture", "seule")] } } },
    // Facture réglée sur « Jamais Miya » pour cette vente : Miya ne facture pas
    { type: "executer_savoir_faire", donnees: { vente: { choix: "pec", autorisations: [aut("auto.facture", "jamais")] } } },
    { type: "executer_savoir_faire", donnees: { vente: "facturer" } },
    { type: "executer_savoir_faire", donnees: { vente: { point: "facturer" } } },
  ]) assert.equal(estMissionDeFacturation(m), false, JSON.stringify(m));
});

test("facturation : une demande de prise en charge ou un « accord reçu » rappelle la facture sans facturer", () => {
  // Autorisations réellement écrites par Nouvelle vente (lancerVente) : ancien compte sans réponse, autonomie totale
  const vente = (choix: ChoixDepart["id"]) => ({
    choix, point: { id: choix },
    autorisations: autorisationsDuChoix(choix, { equipement: "Lunettes" }, { logiciel: "MyEasy" }, "totale").lignes
      .map(({ operation, decision }) => ({ operation, decision })),
  });
  for (const choix of ["pec", "accord_recu", "pec_envoyee", "devis", "commande", "facture"] as const) {
    const v = vente(choix);
    if (choix === "pec" || choix === "accord_recu") assert.ok(v.autorisations.some((l) => l.operation === "auto.facture" && l.decision === "seule"));
    assert.equal(estMissionDeFacturation({ type: "executer_savoir_faire", donnees: { vente: v } }), false, choix);
  }
  // Le départ « À facturer » reste une facturation, même sans choix ni point (facture en tête des autorisations)
  assert.ok(estMissionDeFacturation({ type: "executer_savoir_faire", donnees: { vente: vente("facturer") } }));
  assert.ok(estMissionDeFacturation({ type: "executer_savoir_faire", donnees: { vente: { autorisations: vente("facturer").autorisations } } }));
});

test("messagerie : l'envoi de la facture suit la règle du magasin et celle de la vente", () => {
  const magasin = (d: string) => ({ connaissances: { "auto.envoi_facture": rep(d) } });
  assert.ok(envoiFacturePossible({ parametres: magasin(SEULE) }));
  assert.ok(envoiFacturePossible({ parametres: magasin(VALIDER) }));
  assert.ok(!envoiFacturePossible({ parametres: magasin(JAMAIS) }));
  // La vente ne peut que rendre plus prudent
  assert.ok(!envoiFacturePossible({ parametres: magasin(SEULE), vente: { "auto.envoi_facture": "jamais" } }));
  assert.ok(!envoiFacturePossible({ parametres: magasin(JAMAIS), vente: { "auto.envoi_facture": "seule" } }));
  // « Préparer sans envoyer » : rien ne part
  assert.ok(!envoiFacturePossible({ parametres: magasin(SEULE), sansEnvoi: true }));
  // Magasin pilote (autonomie totale, aucune réponse) et nouveau magasin (validation)
  assert.ok(envoiFacturePossible({ parametres: { logiciel: "MyEasy" }, autonomie: "totale" }));
  assert.ok(envoiFacturePossible({ parametres: { inscription: { version: 2, nouveau: true } }, autonomie: "validation" }));
});

test("messagerie : ajoutée à une mission de facturation, sans doublon ni accès d'un autre magasin", () => {
  const myeasy = { id: "a1", owner_id: "mag1", type: "logiciel", nom: "MyEasy", url: "https://myeasy.example/" };
  const gmail = { id: "a2", owner_id: "mag1", type: "email", nom: "Boîte de réception Gmail", url: "https://mail.google.com/" };
  const autreGmail = { id: "a3", owner_id: "mag2", type: "email", nom: "Gmail autre magasin", url: "https://mail.google.com/" };
  const almerys = { id: "a4", owner_id: "mag1", type: "portail_mutuelle", nom: "Almerys", url: "https://almerys.example/" };
  const tous = [myeasy, gmail, autreGmail, almerys, gmail];
  const base = { ownerId: "mag1", facturation: true, envoiPossible: true, sites: [myeasy], tous };
  assert.deepEqual(messageriesAAjouter(base).map((a) => a.id), ["a2"]);
  // Déjà une messagerie dans la mission : rien n'est ajouté
  assert.deepEqual(messageriesAAjouter({ ...base, sites: [myeasy, gmail] }), []);
  // Mission qui ne facture pas, ou envoi de la facture « Jamais Miya »
  assert.deepEqual(messageriesAAjouter({ ...base, facturation: false }), []);
  assert.deepEqual(messageriesAAjouter({ ...base, envoiPossible: false }), []);
  // Jamais la messagerie d'un autre magasin
  assert.deepEqual(messageriesAAjouter({ ...base, ownerId: "mag2" }).map((a) => a.id), ["a3"]);
  assert.deepEqual(messageriesAAjouter({ ...base, tous: [autreGmail] }), []);
});

test("messagerie : la phrase de départ nomme l'accès, interdit d'inventer une adresse", () => {
  assert.equal(phraseMessagerie([]), "");
  const p = phraseMessagerie(["Boîte de réception Gmail"]);
  assert.match(p, /ouvrir_site \(« Boîte de réception Gmail »\)/);
  assert.match(p, /onglet à côté du logiciel, sans fermer le logiciel/);
  assert.match(p, /n'invente jamais une adresse/);
  assert.match(p, /demander_prise_en_main/);
});

test("messagerie : chaque chose à sa place dans l'e-mail (À, Objet, corps, trombone), relu avant « Envoyer »", () => {
  const p = phraseMessagerie(["Gmail du magasin"]);
  const ordre = ["« Nouveau message »", "champ « À », et seulement là", "Clique sur le champ « Objet », puis tape l'objet",
    "Clique dans le corps du message, puis tape le texte", "icône trombone", "relis la page avec lire_page"];
  let avant = -1;
  for (const morceau of ordre) {
    const i = p.indexOf(morceau);
    assert.ok(i > avant, `« ${morceau} » à sa place dans la phrase`);
    avant = i;
  }
  assert.match(p, /vérifie « À », « Objet » et les pièces jointes, facture comprise/);
  assert.match(p, /Ne tape jamais dans la barre de recherche de la messagerie/);
  // Toujours aucun identifiant ni adresse inventée : seuls les noms d'accès apparaissent
  assert.ok(!/@/.test(p));
});

test("messagerie : « Message envoyé » est une preuve, pas le dossier « Messages envoyés »", () => {
  assert.ok(messageEnvoyeVisible("Message envoyé.\nAnnuler\nAfficher le message"));
  assert.ok(messageEnvoyeVisible("Boîte de réception\nMessage envoyé"));
  assert.ok(messageEnvoyeVisible("Votre message a bien été envoyé."));
  assert.ok(messageEnvoyeVisible("E-mail envoyé avec succès"));
  assert.ok(!messageEnvoyeVisible("Boîte de réception\nMessages envoyés\nBrouillons"));
  assert.ok(!messageEnvoyeVisible("Envoi en cours…"));
  assert.ok(!messageEnvoyeVisible("Le message n'a pas été envoyé"));
  assert.ok(!messageEnvoyeVisible("Message envoyé à Almerys le 12/11/2026 avec la facture"));
  assert.ok(!messageEnvoyeVisible(null));
});

test("messagerie : Ctrl+Entrée envoie comme le bouton « Envoyer »", () => {
  for (const c of ["ctrl+Return", "ctrl+Enter", "Control+Return", "cmd+Return", "ctrl+shift+Return"]) assert.ok(raccourciEnvoi(c), c);
  for (const c of ["Return", "Enter", "shift+Return", "ctrl+a", "ctrl+Tab"]) assert.ok(!raccourciEnvoi(c), c);
});

test("onglets : le domaine seulement, jamais l'adresse complète", () => {
  assert.equal(domaineAffiche("https://www.myeasy.example/facture/5409?jeton=abc123"), "myeasy.example");
  assert.equal(domaineAffiche("https://mail.google.com/mail/u/0/#inbox"), "mail.google.com");
  assert.equal(domaineAffiche("blob:https://app.myeasy.example/6f1c2d"), "app.myeasy.example");
  assert.equal(domaineAffiche("about:blank"), "page vide");
  assert.equal(domaineAffiche(""), "page vide");
  assert.equal(domaineAffiche("data:application/pdf;base64,JVBERi0"), "document");
  assert.equal(domaineAffiche("chrome://downloads"), "page du navigateur");
  assert.equal(domaineAffiche("n'importe quoi"), "adresse illisible");
  const liste = listeOnglets([
    { titre: "MyEasy - Facture", url: "https://myeasy.example/facture?session=secret", actuel: false },
    { titre: "Aperçu facture 5409", url: "blob:https://myeasy.example/abc", actuel: true },
    { titre: "", url: "about:blank", actuel: false },
  ]);
  assert.equal(liste, "Onglets ouverts :\n1. « MyEasy - Facture » (myeasy.example)\n2. « Aperçu facture 5409 » (myeasy.example) : onglet actuel\n3. « sans titre » (page vide)");
  assert.ok(!/secret|session|\/facture/.test(liste));
  assert.equal(listeOnglets([]), "Aucun onglet ouvert.");
  const phrase = phraseBascule("nouveau", "Aperçu", "https://myeasy.example/apercu?token=x");
  assert.match(phrase, /Un nouvel onglet s'est ouvert : « Aperçu » \(myeasy\.example\)/);
  assert.ok(!phrase.includes("token"));
  assert.match(phraseBascule("ferme", "MyEasy", "https://myeasy.example/"), /s'est fermé : tu es revenue sur l'onglet « MyEasy »/);
});

test("onglets : après une action, le dernier onglet ouvert est montré ; s'il se ferme, retour au précédent encore ouvert", () => {
  // Un aperçu s'ouvre à côté du logiciel
  assert.deepEqual(choisirOnglet({ actuel: "logiciel", ouverts: ["logiciel", "apercu"], nouveaux: ["apercu"], historique: ["logiciel"] }),
    { onglet: "apercu", raison: "nouveau" });
  // Deux onglets ouverts par la même action : le dernier
  assert.deepEqual(choisirOnglet({ actuel: "a", ouverts: ["a", "b", "c"], nouveaux: ["b", "c"], historique: ["a"] }).onglet, "c");
  // Onglet ouvert puis refermé aussitôt (téléchargement) : on reste où on est
  assert.deepEqual(choisirOnglet({ actuel: "a", ouverts: ["a"], nouveaux: ["b"], historique: ["a"] }), { onglet: "a", raison: "inchange" });
  // Rien de nouveau
  assert.deepEqual(choisirOnglet({ actuel: "a", ouverts: ["a", "b"], nouveaux: [], historique: ["a"] }), { onglet: "a", raison: "inchange" });
  // L'aperçu se ferme tout seul : retour au précédent encore ouvert, pas au dernier de la liste
  assert.deepEqual(choisirOnglet({ actuel: "apercu", ouverts: ["logiciel", "gmail"], nouveaux: [], historique: ["logiciel", "gmail", "logiciel", "apercu"] }),
    { onglet: "logiciel", raison: "ferme" });
  // Historique vide de pages ouvertes : le dernier onglet ouvert
  assert.deepEqual(choisirOnglet({ actuel: "x", ouverts: ["y", "z"], nouveaux: [], historique: ["x"] }), { onglet: "z", raison: "ferme" });
  // Plus aucun onglet
  assert.deepEqual(choisirOnglet({ actuel: "x", ouverts: [], nouveaux: [], historique: ["x"] }), { onglet: null, raison: "ferme" });
  // Fermé, mais une action a ouvert un nouvel onglet : le nouvel onglet
  assert.deepEqual(choisirOnglet({ actuel: "x", ouverts: ["y", "n"], nouveaux: ["n"], historique: ["y", "x"] }), { onglet: "n", raison: "nouveau" });
});

test("onglets : après une bascule, une action choisie sur l'onglet d'avant n'est pas faite ; regarder reste possible", () => {
  for (const a of ["left_click", "double_click", "type", "key", "scroll", "cliquer", "remplir", "choisir", "ouvrir_url", "saisir_mot_de_passe"]) assert.ok(agitSurLaPage(a), a);
  for (const a of ["screenshot", "zoom", "wait", "lire_page", "lire_document", "onglets", "ouvrir_site", "terminer_mission", "demander_prise_en_main"]) assert.ok(!agitSurLaPage(a), a);
});

test("onglets : les raccourcis que l'IA tente changent d'onglet", () => {
  // 3 onglets, l'actuel est le premier (index 0)
  assert.equal(ongletDuRaccourci("ctrl+Tab", 0, 3), 1);
  assert.equal(ongletDuRaccourci("ctrl+Tab", 2, 3), 0);
  assert.equal(ongletDuRaccourci("ctrl+shift+Tab", 0, 3), 2);
  assert.equal(ongletDuRaccourci("Control+Shift+tab", 1, 3), 0);
  assert.equal(ongletDuRaccourci("ctrl+Page_Down", 0, 3), 1);
  assert.equal(ongletDuRaccourci("ctrl+pagedown", 1, 3), 2);
  assert.equal(ongletDuRaccourci("ctrl+Page_Up", 0, 3), 2);
  assert.equal(ongletDuRaccourci("ctrl+pageup", 2, 3), 1);
  assert.equal(ongletDuRaccourci("ctrl+1", 2, 3), 0);
  assert.equal(ongletDuRaccourci("ctrl+2", 0, 3), 1);
  assert.equal(ongletDuRaccourci("ctrl+5", 0, 3), null);
  assert.equal(ongletDuRaccourci("ctrl+9", 0, 3), 2);
  assert.equal(ongletDuRaccourci("cmd+2", 0, 3), 1);
  // Ce ne sont pas des changements d'onglet
  for (const c of ["Tab", "shift+Tab", "alt+Tab", "ctrl+a", "ctrl+c", "ctrl+Return", "Page_Down", "ctrl+alt+2", "2"]) assert.equal(ongletDuRaccourci(c, 0, 3), null, c);
  assert.equal(ongletDuRaccourci("ctrl+Tab", 0, 0), null);
});

test("onglets : jamais fermer le dernier onglet, ni le dernier onglet du logiciel", () => {
  const onglets = [{ logiciel: true }, { logiciel: false }, { logiciel: false }];
  assert.equal(refusFermeture(onglets, 1), null);
  assert.match(refusFermeture(onglets, 0) ?? "", /dernier onglet du logiciel/);
  assert.equal(refusFermeture([{ logiciel: true }, { logiciel: true }], 0), null);
  assert.match(refusFermeture([{ logiciel: false }], 0) ?? "", /seul onglet/);
  assert.match(refusFermeture(onglets, 3) ?? "", /Aucun onglet n° 4/);
  assert.match(refusFermeture(onglets, -1) ?? "", /Aucun onglet/);
});

test("onglets : le site d'un onglet, par son hôte puis son domaine", () => {
  const sites = [
    { nom: "À trouver", url: "https://www.google.com/search?q=almerys" },
    { nom: "Gmail", url: "https://mail.google.com/mail/u/0/" },
    { nom: "MyEasy", url: "https://app.myeasy.example/connexion" },
  ];
  assert.equal(siteDeLAdresse("https://mail.google.com/mail/u/0/#inbox?compose=new", sites)?.nom, "Gmail");
  assert.equal(siteDeLAdresse("https://impression.myeasy.example/apercu.pdf", sites)?.nom, "MyEasy");
  assert.equal(siteDeLAdresse("blob:https://app.myeasy.example/1", sites), null);
  assert.equal(siteDeLAdresse("https://autre.example/", sites), null);
  assert.equal(siteDeLAdresse("about:blank", sites), null);
});

test("pièces : tout ce qui a été récupéré est joignable ; un seul fichier : le plus récent, et le robot le sait", () => {
  const ordonnance = "/tmp/mission-x/ordonnance.pdf";
  const accord = "/tmp/mission-x/accord.pdf";
  const facture = "/tmp/mission-x/0b8f4c2e-1d3a-4c5b-9e7f-123456789abc-facture-5409.pdf";
  assert.equal(nomDuFichier(facture), "facture-5409.pdf");
  assert.equal(nomDuFichier("C:\\Temp\\mission-1\\accord.pdf"), "accord.pdf");
  const tous = fichiersAJoindre([ordonnance, accord, facture], true);
  assert.deepEqual(tous.fichiers, [ordonnance, accord, facture]);
  assert.match(tous.message, /^Fichiers joints : « ordonnance\.pdf », « accord\.pdf », « facture-5409\.pdf »\./);
  const seul = fichiersAJoindre([ordonnance, accord, facture], false);
  assert.deepEqual(seul.fichiers, [facture]);
  assert.match(seul.message, /n'accepte qu'un fichier : « facture-5409\.pdf » \(le plus récent\)/);
  assert.match(seul.message, /choisir_pieces/);
  // 21/12 (JOVINAC) : « Joindre la prescription » n'accepte qu'un fichier ; le robot choisit l'ordonnance, pas la facture
  const choisie = fichiersAJoindre([ordonnance, accord, facture], false, trouverPieces([ordonnance, accord, facture], ["Ordonnance.pdf"]).trouves);
  assert.deepEqual(choisie.fichiers, [ordonnance]);
  assert.match(choisie.message, /Pièce choisie jointe : « ordonnance\.pdf »/);
  assert.deepEqual(fichiersAJoindre([ordonnance, accord, facture], true, [accord, ordonnance]).fichiers, [accord, ordonnance]);
  // Pièce choisie qui n'est plus joignable : comportement habituel
  assert.deepEqual(fichiersAJoindre([accord, facture], false, ["/ailleurs/x.pdf"]).fichiers, [facture]);
  // Retrouver par une partie du nom, sans accents ni majuscules ; ambigu ou absent → introuvable
  assert.deepEqual(trouverPieces([ordonnance, accord, facture], ["« ORDONNANCE »"]).trouves, [ordonnance]);
  assert.deepEqual(trouverPieces([ordonnance, accord, facture], ["5409"]).trouves, [facture]);
  assert.deepEqual(trouverPieces([ordonnance, accord, facture], [".pdf"]).inconnus, [".pdf"]);
  assert.deepEqual(trouverPieces([ordonnance, accord], ["carte vitale"]), { trouves: [], inconnus: ["carte vitale"] });
  assert.deepEqual(fichiersAJoindre([accord], false).fichiers, [accord]);
  assert.deepEqual(fichiersAJoindre([accord, accord], true).fichiers, [accord]);
  assert.deepEqual(fichiersAJoindre([], true).fichiers, []);
  assert.match(fichiersAJoindre([], false).message, /aucune pièce/);
});

test("début de mission : l'onglet déjà ouvert sur le logiciel est repris tel quel, sans recharger", () => {
  const adresseDe = (o: { url: string }) => o.url;
  const logiciel = { url: "https://app.logiciel-exemple.com/ventes/123" };
  const messagerie = { url: "https://mail.exemple.org/boite" };
  const vide = { url: "about:blank" };
  const acces = "https://login.logiciel-exemple.com/";
  // Onglet actuel ailleurs : le robot passe sur l'onglet du logiciel (même domaine, autre sous-domaine)
  assert.equal(ongletDuSitePrincipal({ adresseSite: acces, actuel: messagerie, ouverts: [messagerie, logiciel], adresseDe }), logiciel);
  // Onglet actuel déjà sur le logiciel : il reste
  const autreLogiciel = { url: "https://login.logiciel-exemple.com/" };
  assert.equal(ongletDuSitePrincipal({ adresseSite: acces, actuel: logiciel, ouverts: [autreLogiciel, logiciel], adresseDe }), logiciel);
  // Aucun onglet sur le logiciel : null, le robot ouvre le site
  assert.equal(ongletDuSitePrincipal({ adresseSite: acces, actuel: vide, ouverts: [vide, messagerie], adresseDe }), null);
  // Onglet actuel fermé (absent des ouverts) : jamais repris
  assert.equal(ongletDuSitePrincipal({ adresseSite: acces, actuel: logiciel, ouverts: [vide], adresseDe }), null);
  // Adresse illisible : null
  assert.equal(ongletDuSitePrincipal({ adresseSite: "pas une adresse", actuel: logiciel, ouverts: [logiciel], adresseDe }), null);
  // Un autre site qui commence pareil sans être le même domaine ne compte pas
  const imitation = { url: "https://logiciel-exemple.com.autre.net/" };
  assert.equal(ongletDuSitePrincipal({ adresseSite: acces, actuel: imitation, ouverts: [imitation], adresseDe }), null);
  // Site « à trouver » (adresse = recherche Google) : jamais un onglet Google déjà ouvert (messagerie, compte)
  const gmail = { url: "https://mail.google.com/mail/u/0/" };
  const compte = { url: "https://accounts.google.com/" };
  for (const recherche of ["https://www.google.com/search?q=portail", "https://www.google.fr/search?q=portail", "https://www.google.co.uk/search?q=x"]) {
    assert.equal(ongletDuSitePrincipal({ adresseSite: recherche, actuel: gmail, ouverts: [gmail, compte], adresseDe }), null);
  }
  // L'IA est prévenue qu'elle reprend l'écran d'une mission précédente, sans recharger
  assert.match(PHRASE_ONGLET_REPRIS, /mission précédente/);
  assert.match(PHRASE_ONGLET_REPRIS, /n'y valide rien/);
  assert.match(PHRASE_ONGLET_REPRIS, /sans recharger/);
});

test("code du robot : au début d'une mission, l'onglet du logiciel n'est jamais rechargé ni remplacé", () => {
  const code = readFileSync(new URL("../worker/robot.ts", import.meta.url), "utf8");
  // Début d'une mission IA : onglet repris hors démonstration surveillée et hors reprise ; sinon onglet neuf avant d'ouvrir le site
  assert.match(code, /const ongletRepris = !dejaSurSite && !cibleOuverture\s*\?\s*ongletDuSitePrincipal\(\{ adresseSite: acces\.url/);
  assert.match(code, /ongletReprisAuDebut = true;/);
  assert.match(code, /if \(!cibleOuverture\) await ongletNeufSiOccupe\(\);\s*await page\.goto\(sessionMontree/);
  // Essai sans chemin appris : même règle ; avec un chemin appris (entraînement), le chemin est ouvert
  assert.match(code, /const ongletLogiciel = planExistant \? null\s*: ongletDuSitePrincipal\(/);
  assert.match(code, /if \(!planExistant\) await ongletNeufSiOccupe\(\);/);
  // Premier message à l'IA
  assert.match(code, /\(ongletReprisAuDebut \? PHRASE_ONGLET_REPRIS : ""\) \+\s*"Commence par une capture d'écran/);
});
