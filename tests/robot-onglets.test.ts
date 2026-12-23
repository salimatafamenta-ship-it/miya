// Onglets du robot, facture gardée dans une mission de facturation, pièces à joindre, messagerie du magasin.
// Tests GRATUITS : aucun appel à l'IA, aucun navigateur.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  agitSurLaPage, choisirOnglet, domaineAffiche, envoiFacturePossible, estMissionDeFacturation, fichiersAJoindre, trouverPieces, listeOnglets, messageEnvoyeVisible,
  messageriesAAjouter, nomDuFichier, ongletDEntrainement, ongletDeLaMission, ongletDuRaccourci, ongletDuSitePrincipal, ouvertureDuSite, PHRASE_ONGLET_REPRIS,
  phraseBascule, repriseDeLaMemeMission, phraseMessagerie, raccourciEnvoi, refusFermeture, siteDeLAdresse,
  ecranDUneAutreMission, gardePourUneAutre, garderOnglet, MAX_ONGLETS_GARDES, memoireDesOnglets, ongletDeReprise, ongletEncoreGarde, ongletsAFermer,
  PHRASE_REPRISE_ECRAN_CHANGE, PHRASE_REPRISE_ECRAN_ROUVERT, REFUS_ONGLET_GARDE, aTourneAilleurs, siteARetenirEnFin, siteDeLOnglet,
} from "../lib/robot-onglets";
import { deciderGeste, gesteEngageant } from "../lib/robot-garde";
import { MODE_SANS_ENVOI } from "../lib/vente";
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
  assert.match(PHRASE_ONGLET_REPRIS, /sans recharger/);
  // L'interdiction ne vaut que pour l'écran trouvé en arrivant : la mission (facturer, archiver un document dans la fiche
  // et l'enregistrer…) se fait ensuite normalement dans cet onglet
  assert.match(PHRASE_ONGLET_REPRIS, /Sur l'écran affiché en arrivant, ne valide et n'enregistre rien/);
  assert.match(PHRASE_ONGLET_REPRIS, /puis fais ta mission normalement dans cet onglet/);
  assert.doesNotMatch(PHRASE_ONGLET_REPRIS, /n'y valide rien|n'y enregistre rien/);
});

test("reprise de la même mission : son onglet est retrouvé parmi tous les onglets, sans l'avertissement d'une autre mission", () => {
  // Ce qui fait une reprise de la même mission
  assert.equal(repriseDeLaMemeMission({ reprise: { le: "2026-12-23T10:00:00.000Z", raison: "à valider" } }), true);
  assert.equal(repriseDeLaMemeMission({ envoiAccorde: { le: "2026-12-23T10:00:00.000Z", par: "u1" } }), true);
  assert.equal(repriseDeLaMemeMission({ confirmationValidee: true }), true);
  assert.equal(repriseDeLaMemeMission({ gestesValides: 1 }), true);
  // Nouvelle mission (ou objets vides) : ce n'est pas une reprise
  assert.equal(repriseDeLaMemeMission({}), false);
  assert.equal(repriseDeLaMemeMission({ reprise: null, envoiAccorde: {}, confirmationValidee: false, gestesValides: 0 }), false);

  const adresseDe = (o: { url: string }) => o.url;
  const logiciel = { url: "https://app.logiciel-exemple.com/ventes/123" };
  const plateforme = { url: "https://portail.plateforme-exemple.fr/demande/42" };
  const gmail = { url: "https://mail.google.com/mail/u/0/" };
  const compte = { url: "https://accounts.google.com/" };
  const vide = { url: "about:blank" };
  const siteLogiciel = "https://login.logiciel-exemple.com/";
  const sitePlateforme = "https://www.plateforme-exemple.fr/connexion";
  // Le cas relevé : logiciel dans l'onglet 1 (actuel), la plateforme de la mission dans l'onglet 2 → l'onglet 2
  assert.equal(ongletDeLaMission({ adressesSites: [sitePlateforme], actuel: logiciel, ouverts: [logiciel, plateforme], adresseDe }), plateforme);
  // L'onglet actuel d'abord s'il est sur un site de la mission
  assert.equal(ongletDeLaMission({ adressesSites: [siteLogiciel, sitePlateforme], actuel: logiciel, ouverts: [plateforme, logiciel], adresseDe }), logiciel);
  assert.equal(ongletDeLaMission({ adressesSites: [siteLogiciel, sitePlateforme], actuel: vide, ouverts: [vide, plateforme, logiciel], adresseDe }), plateforme);
  // Aucun onglet sur un site de la mission : null, le robot ouvre le site
  assert.equal(ongletDeLaMission({ adressesSites: [sitePlateforme], actuel: logiciel, ouverts: [logiciel, gmail], adresseDe }), null);
  // Site « à trouver » (recherche Google) : jamais un onglet Google déjà ouvert ; messagerie Gmail : son propre onglet seulement
  assert.equal(ongletDeLaMission({ adressesSites: ["https://www.google.com/search?q=portail"], actuel: gmail, ouverts: [gmail, compte], adresseDe }), null);
  assert.equal(ongletDeLaMission({ adressesSites: ["https://mail.google.com/"], actuel: compte, ouverts: [compte, gmail], adresseDe }), gmail);
});

test("ouvrir_site : l'onglet actuel d'abord, jamais Gmail pour une recherche Google, jamais à la place de MyEasy", () => {
  const adresseDe = (o: { url: string }) => o.url;
  const logiciel = { url: "https://app.logiciel-exemple.com/ventes/123" };
  const gmail = { url: "https://mail.google.com/mail/u/0/#inbox" };
  const compte = { url: "https://accounts.google.com/" };
  const ancienneRecherche = { url: "https://www.google.fr/search?q=autre+portail" };
  const vide = { url: "about:blank" };
  const recherche = "https://www.google.com/search?q=portail%20connexion%20espace%20professionnel%20opticien";
  // Le cas relevé : MyEasy, puis Gmail laissé par une facturation ; la plateforme « à trouver » n'est jamais Gmail
  assert.deepEqual(ouvertureDuSite({ adresseSite: recherche, actuel: logiciel, ouverts: [logiciel, gmail], adresseDe }), { action: "nouvel_onglet" });
  assert.deepEqual(ouvertureDuSite({ adresseSite: recherche, actuel: gmail, ouverts: [logiciel, gmail], adresseDe }), { action: "nouvel_onglet" });
  assert.deepEqual(ouvertureDuSite({ adresseSite: recherche, actuel: compte, ouverts: [compte], adresseDe }), { action: "nouvel_onglet" });
  // Ni une ancienne recherche laissée dans un autre onglet ; la recherche s'ouvre ici si l'onglet actuel est vide ou déjà une recherche
  assert.deepEqual(ouvertureDuSite({ adresseSite: recherche, actuel: logiciel, ouverts: [ancienneRecherche, logiciel], adresseDe }), { action: "nouvel_onglet" });
  assert.deepEqual(ouvertureDuSite({ adresseSite: recherche, actuel: ancienneRecherche, ouverts: [logiciel, ancienneRecherche], adresseDe }), { action: "ici" });
  assert.deepEqual(ouvertureDuSite({ adresseSite: recherche, actuel: vide, ouverts: [gmail, vide], adresseDe }), { action: "ici" });
  // Plateforme : l'onglet actuel s'il y est déjà (même si un onglet plus ancien y est aussi), sinon l'onglet existant
  const plateformeAncienne = { url: "https://portail.plateforme-exemple.fr/accueil" };
  const plateformeActuelle = { url: "https://www.plateforme-exemple.fr/demande/42" };
  const sitePlateforme = "https://www.plateforme-exemple.fr/connexion";
  assert.deepEqual(ouvertureDuSite({ adresseSite: sitePlateforme, actuel: plateformeActuelle, ouverts: [plateformeAncienne, logiciel, plateformeActuelle], adresseDe }),
    { action: "garder", onglet: plateformeActuelle });
  assert.deepEqual(ouvertureDuSite({ adresseSite: sitePlateforme, actuel: logiciel, ouverts: [logiciel, plateformeAncienne], adresseDe }),
    { action: "aller", onglet: plateformeAncienne });
  // Aucun onglet sur la plateforme : un onglet neuf, MyEasy n'est jamais remplacé
  assert.deepEqual(ouvertureDuSite({ adresseSite: sitePlateforme, actuel: logiciel, ouverts: [logiciel], adresseDe }), { action: "nouvel_onglet" });
  // Messagerie Gmail : l'onglet Gmail déjà ouvert est repris (même hôte), jamais l'onglet du compte Google
  assert.deepEqual(ouvertureDuSite({ adresseSite: "https://mail.google.com/", actuel: logiciel, ouverts: [logiciel, compte, gmail], adresseDe }),
    { action: "aller", onglet: gmail });
  assert.deepEqual(ouvertureDuSite({ adresseSite: "https://mail.google.com/", actuel: compte, ouverts: [logiciel, compte], adresseDe }), { action: "nouvel_onglet" });
});

test("entraînement : l'onglet MyEasy n'est jamais remplacé ni doublé ; rechargé seulement si le chemin appris l'exige", () => {
  const adresseDe = (o: { url: string }) => o.url;
  const logiciel = { url: "https://app.logiciel-exemple.com/ventes/123" };
  const plateforme = { url: "https://www.plateforme-exemple.fr/accueil" };
  const vide = { url: "about:blank" };
  const siteLogiciel = "https://login.logiciel-exemple.com/";
  const cheminAppris = "https://app.logiciel-exemple.com/clients/recherche";
  // Démonstration « Montrez-moi » sur le logiciel déjà ouvert : son onglet est repris, sans recharger
  assert.deepEqual(ongletDEntrainement({ adresseVisee: siteLogiciel, logiciel: true, cheminExige: false, actuel: logiciel, ouverts: [logiciel], adresseDe }),
    { action: "garder", onglet: logiciel, charger: false });
  assert.deepEqual(ongletDEntrainement({ adresseVisee: siteLogiciel, logiciel: true, cheminExige: false, actuel: vide, ouverts: [vide, logiciel], adresseDe }),
    { action: "aller", onglet: logiciel, charger: false });
  // Essai sur un chemin appris du logiciel : même onglet ; la page apprise n'est ouverte que si l'onglet n'y est pas déjà
  assert.deepEqual(ongletDEntrainement({ adresseVisee: cheminAppris, logiciel: true, cheminExige: true, actuel: plateforme, ouverts: [plateforme, logiciel], adresseDe }),
    { action: "aller", onglet: logiciel, charger: true });
  const dejaSurLaPage = { url: `${cheminAppris}?onglet=client#haut` };
  assert.deepEqual(ongletDEntrainement({ adresseVisee: cheminAppris, logiciel: true, cheminExige: true, actuel: dejaSurLaPage, ouverts: [dejaSurLaPage], adresseDe }),
    { action: "garder", onglet: dejaSurLaPage, charger: false });
  // Site visé qui n'est pas le logiciel : un onglet neuf quand l'onglet actuel affiche un autre site (MyEasy reste tel quel)
  const sitePlateforme = "https://www.plateforme-exemple.fr/connexion";
  assert.deepEqual(ongletDEntrainement({ adresseVisee: sitePlateforme, logiciel: false, cheminExige: false, actuel: logiciel, ouverts: [logiciel, plateforme], adresseDe }),
    { action: "nouvel_onglet", charger: true });
  assert.deepEqual(ongletDEntrainement({ adresseVisee: sitePlateforme, logiciel: false, cheminExige: false, actuel: plateforme, ouverts: [logiciel, plateforme], adresseDe }),
    { action: "garder", onglet: plateforme, charger: false });
  // Onglet actuel vide : le site s'y ouvre
  assert.deepEqual(ongletDEntrainement({ adresseVisee: sitePlateforme, logiciel: false, cheminExige: false, actuel: vide, ouverts: [vide], adresseDe }),
    { action: "ici", charger: true });
  assert.deepEqual(ongletDEntrainement({ adresseVisee: siteLogiciel, logiciel: true, cheminExige: false, actuel: vide, ouverts: [vide, plateforme], adresseDe }),
    { action: "ici", charger: true });
});

test("code du robot : au début d'une mission, l'onglet du logiciel n'est jamais rechargé ni remplacé", () => {
  const code = readFileSync(new URL("../worker/robot.ts", import.meta.url), "utf8");
  const debut = code.slice(code.indexOf("const ouvertsAuDebut = "), code.indexOf("await attendreStabilisationPage(page, 15_000);", code.indexOf("const ouvertsAuDebut = ")));
  assert.ok(debut.length > 0, "bloc du début de mission introuvable");
  // Reprise de la même mission : décidée avec la pause, l'envoi accordé et les validations de l'opticien
  assert.match(debut, /repriseDeLaMemeMission\(\{\s*reprise, envoiAccorde: donnees\.envoi_accorde, confirmationValidee: confirmation\?\.etat === "validee", gestesValides: validees\.size/);
  // Démonstration surveillée : ni onglet remplacé ni rechargement (aucun chemin exigé), jamais un onglet gardé
  assert.match(debut, /if \(cibleOuverture\) \{[\s\S]*?ouvrirPourEntrainement\(ongletDEntrainement\(\{[\s\S]*?cheminExige: false,\s*actuel: page, ouverts: ongletsLibres\(\)/);
  // Reprise : l'onglet gardé pour elle (mémoire des onglets) ; écran changé ou rouvert : l'IA est prévenue
  const reprise = debut.slice(debut.indexOf("} else if (repriseDeSaMission) {"), debut.indexOf("ongletDuSitePrincipal("));
  assert.match(reprise, /ongletDeReprise\(\{\s*mission: m\.id, adressesSites: sites\.map\(\(s\) => s\.url\), actuel: page, ouverts: ouvertsAuDebut, adresseDe: \(p\) => p\.url\(\), memoire: memoireOnglets/);
  assert.match(reprise, /if \(repris\.ecranChange\) phraseOngletDebut = PHRASE_REPRISE_ECRAN_CHANGE;/);
  assert.match(reprise, /await page\.goto\(acces\.url, \{ waitUntil: "domcontentloaded" \}\);\s*phraseOngletDebut = PHRASE_REPRISE_ECRAN_ROUVERT;/);
  assert.doesNotMatch(reprise, /PHRASE_ONGLET_REPRIS/);
  // Nouvelle mission : l'onglet du site principal repris (jamais celui gardé pour une autre mission ; l'IA prévenue s'il
  // a servi à une autre mission, calculé AVANT d'y aller), sinon un onglet neuf avant d'ouvrir le site
  const nouvelle = debut.slice(debut.indexOf("ongletDuSitePrincipal("));
  assert.match(nouvelle, /mission: m\.id, memoire: memoireOnglets/);
  assert.match(nouvelle, /const autreMission = ecranDUneAutreMission\(memoireOnglets, ongletRepris, m\.id\);\s*if \(ongletRepris !== page\) await allerSurOnglet\(ongletRepris\);\s*if \(autreMission\) phraseOngletDebut = PHRASE_ONGLET_REPRIS;/);
  assert.equal(code.split("phraseOngletDebut = PHRASE_ONGLET_REPRIS;").length - 1, 1);
  assert.doesNotMatch(code, /ongletReprisAuDebut/);
  assert.doesNotMatch(code, /page\.goto\(sessionMontree/);
  assert.doesNotMatch(code, /page\.goto\(planExistant/);
  // Essai sur un chemin appris : le même choix d'onglet, avec le chemin exigé, parmi les onglets libres
  assert.match(code, /await ouvrirPourEntrainement\(ongletDEntrainement\(\{\s*adresseVisee: adresseApprise, logiciel: estLogicielDuMagasin\(adresseApprise\), cheminExige: true,\s*actuel: page, ouverts: ongletsLibres\(\)/);
  // ouvrir_site : le choix d'onglet de lib/robot-onglets.ts (plus de recherche d'onglet par domaine dans le robot)
  assert.match(code, /const choixOnglet = ouvertureDuSite\(\{\s*adresseSite: cible\.url, actuel: page/);
  assert.doesNotMatch(code, /domaineDe\(p\.url\(\)\) === cibleDomaine/);
  // Premier message à l'IA
  assert.match(code, /phraseOngletDebut \+\s*"Commence par une capture d'écran/);
});

// ---------------------------------------------------------------------------
// Mémoire des onglets du Chrome du magasin : onglet gardé pour une mission en attente, dernière mission de chaque onglet
// ---------------------------------------------------------------------------
type O = { nom: string; url: string };
const adresseDe = (o: O) => o.url;
const ALMERYS = "https://www.plateforme-exemple.fr/connexion";
const LOGICIEL = "https://login.logiciel-exemple.com/";

/** Le Chrome du magasin, tel que le robot le tient (worker/robot.ts) : onglets ouverts et mémoire. */
function chromeDuMagasin(...onglets: O[]) {
  const gardes = new Map<string, O>();
  const dernieres = new WeakMap<O, string>();
  return { ouverts: [...onglets], gardes, dernieres, memoire: memoireDesOnglets(gardes, dernieres) };
}

test("mémoire des onglets : gardé pour une mission, dernière mission, au plus 5 gardes, levées d'après la mission", () => {
  const a = { nom: "a", url: "https://x.fr/1" }, b = { nom: "b", url: "https://x.fr/2" };
  const c = chromeDuMagasin(a, b);
  assert.equal(c.memoire.gardePar(a), undefined);
  assert.equal(c.memoire.derniereMission(a), undefined);
  garderOnglet(c.gardes, "m1", a);
  c.dernieres.set(a, "m1");
  assert.equal(c.memoire.gardePar(a), "m1");
  assert.equal(c.memoire.derniereMission(a), "m1");
  assert.equal(gardePourUneAutre(c.memoire, a, "m2"), true);
  assert.equal(gardePourUneAutre(c.memoire, a, "m1"), false);
  assert.equal(gardePourUneAutre(c.memoire, b, "m2"), false);
  assert.equal(gardePourUneAutre(undefined, a, "m2"), false);
  assert.equal(ecranDUneAutreMission(c.memoire, a, "m1"), false);
  assert.equal(ecranDUneAutreMission(c.memoire, a, "m2"), true);
  // Onglet jamais utilisé par une mission connue (ouvert à la main, robot redémarré) : l'IA est prévenue aussi
  assert.equal(ecranDUneAutreMission(c.memoire, b, "m2"), true);
  // Un onglet n'est gardé que pour une mission ; une mission ne garde qu'un onglet
  garderOnglet(c.gardes, "m2", a);
  assert.equal(c.memoire.gardePar(a), "m2");
  assert.equal(c.gardes.has("m1"), false);
  garderOnglet(c.gardes, "m2", b);
  assert.equal(c.memoire.gardePar(a), undefined);
  assert.equal(c.memoire.gardePar(b), "m2");
  // Au-delà de MAX_ONGLETS_GARDES, la garde la plus ancienne est levée
  const g = new Map<string, O>();
  for (let i = 0; i <= MAX_ONGLETS_GARDES; i++) garderOnglet(g, `m${i}`, { nom: String(i), url: "https://x.fr" });
  assert.equal(g.size, MAX_ONGLETS_GARDES);
  assert.equal(g.has("m0"), false);
  assert.equal(g.has(`m${MAX_ONGLETS_GARDES}`), true);
  // Encore gardé tant que la mission peut reprendre sur cet écran
  for (const statut of ["a_valider", "besoin_humain", "en_pause", "pause_budget", "en_attente", "en_cours", "prise_en_main"]) {
    assert.equal(ongletEncoreGarde({ statut, donnees: {} }), true, statut);
  }
  assert.equal(ongletEncoreGarde({ statut: "terminee", donnees: { sans_envoi: true } }), true);
  assert.equal(ongletEncoreGarde({ statut: "terminee", donnees: { vente: { mode: MODE_SANS_ENVOI } } }), true);
  // « C'est bon, envoyer » déjà cliqué et mission finie, terminée normalement, annulée, en échec, introuvable : garde levée
  assert.equal(ongletEncoreGarde({ statut: "terminee", donnees: { sans_envoi: true, envoi_accorde: { le: "2026-12-23T10:00:00.000Z", par: "u1" } } }), false);
  assert.equal(ongletEncoreGarde({ statut: "terminee", donnees: {} }), false);
  assert.equal(ongletEncoreGarde({ statut: "annulee", donnees: { sans_envoi: true } }), false);
  assert.equal(ongletEncoreGarde({ statut: "echec", donnees: {} }), false);
  assert.equal(ongletEncoreGarde(null), false);
  assert.equal(ongletEncoreGarde(undefined), false);
});

test("« C'est bon, envoyer » : la mission retrouve SON écran ; la mission suivante sur la même plateforme ouvre un autre onglet", () => {
  // Magasin réglé sur « Préparer sans envoyer », plateforme comme site principal. Les clients sont fictifs.
  const logiciel = { nom: "logiciel", url: "https://app.logiciel-exemple.com/accueil" };
  const recapA = { nom: "plateforme : récapitulatif du client A", url: "https://pro.plateforme-exemple.fr/demande/recap" };
  const c = chromeDuMagasin(logiciel, recapA);
  c.dernieres.set(recapA, "mission-A");
  // La mission A finit « préparée » sur ce récapitulatif : son onglet est gardé pour elle
  garderOnglet(c.gardes, "mission-A", recapA);
  // Mission B (client B, même plateforme) : l'onglet gardé n'est jamais repris, ni au début ni par ouvrir_site
  assert.equal(ongletDuSitePrincipal({ adresseSite: ALMERYS, actuel: recapA, ouverts: c.ouverts, adresseDe, mission: "mission-B", memoire: c.memoire }), null);
  assert.equal(ongletDuSitePrincipal({ adresseSite: ALMERYS, actuel: logiciel, ouverts: c.ouverts, adresseDe, mission: "mission-B", memoire: c.memoire }), null);
  assert.deepEqual(ouvertureDuSite({ adresseSite: ALMERYS, actuel: logiciel, ouverts: c.ouverts, adresseDe, mission: "mission-B", memoire: c.memoire }), { action: "nouvel_onglet" });
  // Sans mémoire (avant ce lot), le récapitulatif du client A aurait été repris pour le client B
  assert.equal(ongletDuSitePrincipal({ adresseSite: ALMERYS, actuel: logiciel, ouverts: c.ouverts, adresseDe }), recapA);
  // B travaille donc dans un nouvel onglet ; le robot l'y note
  const recapB = { nom: "plateforme : récapitulatif du client B", url: "https://pro.plateforme-exemple.fr/demande/recap" };
  c.ouverts.push(recapB);
  c.dernieres.set(recapB, "mission-B");
  garderOnglet(c.gardes, "mission-B", recapB);
  // L'opticienne clique « C'est bon, envoyer » pour A : A repart exactement sur son récapitulatif, sans avertissement
  assert.equal(repriseDeLaMemeMission({ envoiAccorde: { le: "2026-12-23T11:00:00.000Z", par: "u1" } }), true);
  assert.deepEqual(ongletDeReprise({ mission: "mission-A", adressesSites: [ALMERYS], actuel: logiciel, ouverts: c.ouverts, adresseDe, memoire: c.memoire }),
    { onglet: recapA, ecranChange: false });
  // Même si l'onglet de B est l'onglet actuel et sur le même site : jamais l'écran de B pour A
  assert.deepEqual(ongletDeReprise({ mission: "mission-A", adressesSites: [ALMERYS], actuel: recapB, ouverts: c.ouverts, adresseDe, memoire: c.memoire }),
    { onglet: recapA, ecranChange: false });
});

test("envoi accordé alors que l'onglet a servi entre-temps à une autre mission : l'IA est prévenue, ou le site est rouvert", () => {
  const logiciel = { nom: "logiciel", url: "https://app.logiciel-exemple.com/client/2" };
  const plateforme = { nom: "plateforme", url: "https://pro.plateforme-exemple.fr/demande/recap" };
  const c = chromeDuMagasin(logiciel, plateforme);
  // A s'est arrêtée « à valider » sur la plateforme : onglet gardé… puis une autre mission y est quand même passée
  // (ex. raccourci clavier d'un ancien robot, garde levée au-delà de 5) : le robot l'a noté
  garderOnglet(c.gardes, "mission-A", plateforme);
  c.dernieres.set(plateforme, "mission-B");
  const r = ongletDeReprise({ mission: "mission-A", adressesSites: [ALMERYS], actuel: logiciel, ouverts: c.ouverts, adresseDe, memoire: c.memoire });
  assert.deepEqual(r, { onglet: plateforme, ecranChange: true });
  // Garde levée (ou jamais posée, ex. le logiciel du magasin, partagé) et onglet repris par B : repris, l'IA prévenue
  c.gardes.clear();
  assert.deepEqual(ongletDeReprise({ mission: "mission-A", adressesSites: [ALMERYS], actuel: logiciel, ouverts: c.ouverts, adresseDe, memoire: c.memoire }),
    { onglet: plateforme, ecranChange: true });
  c.dernieres.set(logiciel, "mission-B");
  assert.deepEqual(ongletDeReprise({ mission: "mission-A", adressesSites: [LOGICIEL], actuel: logiciel, ouverts: c.ouverts, adresseDe, memoire: c.memoire }),
    { onglet: logiciel, ecranChange: true });
  // Logiciel resté tel que A l'a laissé : repris sans avertissement
  c.dernieres.set(logiciel, "mission-A");
  assert.deepEqual(ongletDeReprise({ mission: "mission-A", adressesSites: [LOGICIEL], actuel: plateforme, ouverts: c.ouverts, adresseDe, memoire: c.memoire }),
    { onglet: logiciel, ecranChange: false });
  // Parmi deux onglets sur ses sites, celui où A a travaillé en dernier d'abord
  const autrePlateforme = { nom: "plateforme 2", url: "https://pro.plateforme-exemple.fr/accueil" };
  c.ouverts.push(autrePlateforme);
  c.dernieres.set(autrePlateforme, "mission-A");
  assert.deepEqual(ongletDeReprise({ mission: "mission-A", adressesSites: [ALMERYS], actuel: logiciel, ouverts: c.ouverts, adresseDe, memoire: c.memoire }),
    { onglet: autrePlateforme, ecranChange: false });
  // Jamais l'onglet gardé pour une autre mission en attente
  garderOnglet(c.gardes, "mission-C", autrePlateforme);
  assert.deepEqual(ongletDeReprise({ mission: "mission-A", adressesSites: [ALMERYS], actuel: logiciel, ouverts: c.ouverts, adresseDe, memoire: c.memoire }),
    { onglet: plateforme, ecranChange: true });
  // Onglet fermé, robot redémarré : aucun onglet, le robot rouvre le site dans un nouvel onglet
  assert.equal(ongletDeReprise({ mission: "mission-A", adressesSites: [ALMERYS], actuel: logiciel, ouverts: [logiciel, autrePlateforme], adresseDe, memoire: c.memoire }), null);
  // Les deux phrases disent de retrouver la demande et de vérifier le client avant le geste validé
  for (const phrase of [PHRASE_REPRISE_ECRAN_CHANGE, PHRASE_REPRISE_ECRAN_ROUVERT]) {
    assert.match(phrase, /Avant tout geste, surtout avant le geste que l'opticien a validé, vérifie que l'écran est bien celui du client de cette mission : nom, prénom et date de naissance/);
    assert.match(phrase, /Ne valide et n'envoie jamais ce qui n'est pas à son nom/);
  }
  assert.match(PHRASE_REPRISE_ECRAN_CHANGE, /a servi depuis à une autre mission/);
  assert.match(PHRASE_REPRISE_ECRAN_CHANGE, /Ne recharge pas la page et ne rouvre pas l'adresse de connexion/);
  assert.match(PHRASE_REPRISE_ECRAN_ROUVERT, /n'est plus ouvert/);
});

test("ouvrir_site : jamais l'onglet gardé pour une mission en attente ; onglet laissé par une autre mission : l'IA est prévenue", () => {
  // Dossier PEC complet du client A arrêté « à valider » sur la plateforme (onglet 2) ; le dossier PEC complet du client B
  // commence sur le logiciel (onglet 1), puis ouvre la plateforme
  const logiciel = { nom: "logiciel", url: "https://app.logiciel-exemple.com/visite/456" };
  const recapA = { nom: "plateforme : récapitulatif du client A", url: "https://pro.plateforme-exemple.fr/pec/recap" };
  const c = chromeDuMagasin(logiciel, recapA);
  c.dernieres.set(logiciel, "mission-A");
  c.dernieres.set(recapA, "mission-A");
  garderOnglet(c.gardes, "mission-A", recapA);
  // Début de B sur le logiciel : repris (partagé), l'IA prévenue qu'une autre mission l'a laissé
  const debut = ongletDuSitePrincipal({ adresseSite: LOGICIEL, actuel: logiciel, ouverts: c.ouverts, adresseDe, mission: "mission-B", memoire: c.memoire });
  assert.equal(debut, logiciel);
  assert.equal(ecranDUneAutreMission(c.memoire, logiciel, "mission-B"), true);
  c.dernieres.set(logiciel, "mission-B");
  // ouvrir_site(plateforme) : un nouvel onglet, jamais le récapitulatif du client A
  assert.deepEqual(ouvertureDuSite({ adresseSite: ALMERYS, actuel: logiciel, ouverts: c.ouverts, adresseDe, mission: "mission-B", memoire: c.memoire }),
    { action: "nouvel_onglet" });
  // Plateforme ouverte dans un onglet non gardé laissé par une autre mission : « aller », et l'IA est prévenue
  const laisse = { nom: "plateforme laissée", url: "https://pro.plateforme-exemple.fr/accueil" };
  c.ouverts.push(laisse);
  c.dernieres.set(laisse, "mission-Z");
  const choix = ouvertureDuSite({ adresseSite: ALMERYS, actuel: logiciel, ouverts: c.ouverts, adresseDe, mission: "mission-B", memoire: c.memoire });
  assert.deepEqual(choix, { action: "aller", onglet: laisse });
  assert.equal(choix.action === "aller" && ecranDUneAutreMission(c.memoire, choix.onglet, "mission-B"), true);
  // Onglet où B travaille déjà : « garder », sans avertissement
  c.dernieres.set(laisse, "mission-B");
  const ici = ouvertureDuSite({ adresseSite: ALMERYS, actuel: laisse, ouverts: c.ouverts, adresseDe, mission: "mission-B", memoire: c.memoire });
  assert.deepEqual(ici, { action: "garder", onglet: laisse });
  assert.equal(ecranDUneAutreMission(c.memoire, laisse, "mission-B"), false);
  // Onglet actuel gardé pour une autre mission (ne devrait pas arriver) : jamais rien n'y est ouvert
  const vide = { nom: "vide", url: "about:blank" };
  garderOnglet(c.gardes, "mission-C", vide);
  assert.deepEqual(ouvertureDuSite({ adresseSite: "https://autre-site.fr/", actuel: vide, ouverts: [vide], adresseDe, mission: "mission-B", memoire: c.memoire }),
    { action: "nouvel_onglet" });
  // La mission qui le garde, elle, y revient
  assert.deepEqual(ouvertureDuSite({ adresseSite: ALMERYS, actuel: logiciel, ouverts: [logiciel, recapA], adresseDe, mission: "mission-A", memoire: c.memoire }),
    { action: "aller", onglet: recapA });
  // L'outil onglets marque les onglets gardés et refuse d'y aller
  assert.match(listeOnglets([{ titre: "Récapitulatif", url: recapA.url, actuel: false, garde: true }]), /gardé pour une autre mission en attente, n'y touche pas/);
  assert.doesNotMatch(listeOnglets([{ titre: "Accueil", url: logiciel.url, actuel: true }]), /gardé/);
  assert.match(REFUS_ONGLET_GARDE, /^Refusé : cet onglet garde le dernier écran d'une autre mission/);
});

test("messagerie enregistrée « gmail.com » : l'onglet Gmail déjà ouvert est repris, pas un nouvel onglet à chaque facture", () => {
  const logiciel = { nom: "logiciel", url: "https://app.logiciel-exemple.com/ventes/1" };
  const gmail = { nom: "gmail", url: "https://mail.google.com/mail/u/0/#inbox" };
  const compte = { nom: "compte", url: "https://accounts.google.com/" };
  for (const adresse of ["https://gmail.com", "https://www.gmail.com/", "https://mail.google.com/"]) {
    assert.deepEqual(ouvertureDuSite({ adresseSite: adresse, actuel: logiciel, ouverts: [logiciel, compte, gmail], adresseDe }), { action: "aller", onglet: gmail }, adresse);
    assert.equal(ongletDeLaMission({ adressesSites: [adresse], actuel: logiciel, ouverts: [logiciel, gmail], adresseDe }), gmail, adresse);
  }
  // Jamais l'onglet du compte Google, ni un autre site en « gmail »
  assert.deepEqual(ouvertureDuSite({ adresseSite: "https://gmail.com", actuel: logiciel, ouverts: [logiciel, compte], adresseDe }), { action: "nouvel_onglet" });
  const imitation = { nom: "imitation", url: "https://gmail.com.autre-site.net/" };
  assert.deepEqual(ouvertureDuSite({ adresseSite: "https://gmail.com", actuel: logiciel, ouverts: [logiciel, imitation], adresseDe }), { action: "nouvel_onglet" });
});

test("fin de mission : les PDF et aperçus ouverts par les sites sont refermés ; logiciel, onglets gardés et écrans utiles restent", () => {
  const logiciel = { nom: "logiciel", url: "https://app.logiciel-exemple.com/" };
  const plateforme = { nom: "plateforme", url: "https://pro.plateforme-exemple.fr/accueil" };
  const pdf = { nom: "pdf", url: "blob:https://pro.plateforme-exemple.fr/1b2c" };
  const apercu = { nom: "aperçu", url: "https://cdn.documents-exemple.net/apercu/42" };
  const vide = { nom: "vide", url: "about:blank" };
  const doublon = { nom: "plateforme 2", url: "https://pro.plateforme-exemple.fr/document/7" };
  const recap = { nom: "récapitulatif gardé", url: "https://autre-portail.fr/recap" };
  const logiciel2 = { nom: "logiciel 2", url: "https://app.logiciel-exemple.com/fenetre" };
  const sites: Record<string, string> = { "pro.plateforme-exemple.fr": "plateforme", "app.logiciel-exemple.com": "logiciel", "autre-portail.fr": "autre" };
  const siteDe = (o: O) => { try { return sites[new URL(o.url).hostname] ?? null; } catch { return null; } };
  const base = {
    garde: (o: O) => o === recap, logiciel: (o: O) => siteDe(o) === "logiciel", siteDe,
  };
  const ouverts = [logiciel, plateforme, pdf, apercu, vide, doublon, recap, logiciel2];
  const fermes = ongletsAFermer({ ...base, ouverts, ouvertsParLeSite: [pdf, apercu, vide, doublon, recap, logiciel2], actuel: logiciel });
  assert.deepEqual(fermes, [pdf, apercu, vide, doublon]);
  // Onglets ouverts par le robot (plateforme ouverte par ouvrir_site) ou avant la mission : jamais refermés
  assert.deepEqual(ongletsAFermer({ ...base, ouverts, ouvertsParLeSite: [], actuel: logiciel }), []);
  // Fenêtre de la plateforme ouverte par le site : gardée si c'est le seul onglet sur ce site, ou l'écran de fin
  assert.deepEqual(ongletsAFermer({ ...base, ouverts: [logiciel, doublon], ouvertsParLeSite: [doublon], actuel: logiciel }), []);
  assert.deepEqual(ongletsAFermer({ ...base, ouverts: [logiciel, plateforme, doublon], ouvertsParLeSite: [doublon], actuel: doublon }), []);
  // Deux fenêtres du même site ouvertes par le site : une seule reste
  assert.deepEqual(ongletsAFermer({ ...base, ouverts: [logiciel, plateforme, doublon], ouvertsParLeSite: [plateforme, doublon], actuel: logiciel }), [plateforme]);
  // Jamais tous les onglets
  assert.deepEqual(ongletsAFermer({ ...base, ouverts: [pdf], ouvertsParLeSite: [pdf], actuel: null }), []);
  assert.deepEqual(ongletsAFermer({ ...base, ouverts: [pdf, vide], ouvertsParLeSite: [pdf, vide], actuel: null }), [pdf]);
});

test("code du robot : onglet gardé à la fin d'une mission en attente, téléchargements toujours rangés, onglets refermés", () => {
  const code = readFileSync(new URL("../worker/robot.ts", import.meta.url), "utf8");
  // Mémoire au niveau du robot (comme le Chrome du magasin), vidée quand ce Chrome se ferme
  assert.match(code, /const derniereMissionDeLOnglet = new WeakMap<Page, string>\(\);\nconst ongletsGardes = new Map<string, Page>\(\);/);
  assert.match(code, /contexteLocalPersistant = null;\n  ongletsGardes\.clear\(\);/);
  assert.match(code, /contexte = contexteLocalPersistant;[\s\S]{0,120}await leverGardesPerimees\(m\.id\);/);
  // L'onglet de départ n'est jamais celui gardé pour une autre mission
  assert.match(code, /let page = contexte\.pages\(\)\.find\(\(p\) => !p\.isClosed\(\) && !gardePourUneAutre\(memoireOnglets, p, m\.id\)\)/);
  // Chaque onglet où la mission passe est noté (dernière mission)
  assert.match(code, /const allerSurOnglet = async \(p: Page\) => \{\s*page = p; ecran\.page = p;\s*travailleDans\(p\);/);
  // Attente : validation ou question, préparée sans envoi, pause (pas un redémarrage)
  assert.match(code, /if \(attente \|\| question\) \{\s*garderLOnglet = true;/);
  assert.match(code, /if \(prepare && sansEnvoi && statut === "terminee"\) garderLOnglet = true;/);
  assert.match(code, /if \(motif !== "redemarrage"\) garderLOnglet = true;/);
  // Fin : garde levée puis reposée si la mission attend ; jamais l'onglet du logiciel du magasin
  const fin = code.slice(code.indexOf("ongletsGardes.delete(m.id);"), code.indexOf("await navigateur.close();"));
  assert.match(fin, /if \(garderLOnglet && !page\.isClosed\(\) && !estLogicielDuMagasin\(page\.url\(\)\)\) garderOnglet\(ongletsGardes, m\.id, page\);/);
  assert.match(fin, /ongletsAFermer\(\{[\s\S]*?ouvertsParLeSite: \[\.\.\.ouvertsPendantLaMission\]\.filter\(\(p\) => !ouvertsParLeRobot\.has\(p\)\)/);
  // ouvrir_site : jamais l'onglet gardé ; onglet d'une autre mission : l'avertissement dans le résultat de l'outil
  // (l'outil ouvrir_site et la réponse à une question sur le site passent tous deux par ouvrirSite)
  assert.match(code.slice(code.indexOf("case \"ouvrir_site\": {"), code.indexOf("case \"onglets\": {")), /await ouvrirSite\(String\(a\.input\.nom \?\? ""\)\)/);
  const ouvrir = code.slice(code.indexOf("const ouvrirSite = async"), code.indexOf("const repondreSurLeSite = async"));
  assert.match(ouvrir, /mission: m\.id, memoire: memoireOnglets/);
  assert.match(ouvrir, /ecranDUneAutre = ecranDUneAutreMission\(memoireOnglets, choixOnglet\.onglet, m\.id\);\s*if \(choixOnglet\.onglet !== page\) await allerSurOnglet/);
  assert.match(ouvrir, /\$\{ecranDUneAutre \? `\$\{PHRASE_ONGLET_REPRIS\.trim\(\)\}\\n` : ""\}/);
  assert.doesNotMatch(ouvrir, /contexte\.newPage\(\)/);
  // Outil onglets et raccourcis : jamais d'aller ni de fermer sur l'onglet gardé d'une autre mission
  assert.match(code, /if \(\(action === "aller" \|\| action === "fermer"\) && gardePourUneAutre\(memoireOnglets, cible, m\.id\)\) \{ texte = REFUS_ONGLET_GARDE; erreur = true; break; \}/);
  assert.match(code, /if \(gardePourUneAutre\(memoireOnglets, ouverts\[i\], m\.id\)\) return `Onglet n° \$\{i \+ 1\} : \$\{REFUS_ONGLET_GARDE\}`;/);
  // Chrome du magasin : téléchargements acceptés même s'il a été ouvert par un entraînement ; aucune erreur non rattrapée
  assert.match(code, /acceptDownloads: garderNavigateurOuvert \|\| !parcoursSurveille/);
  const telechargement = code.slice(code.indexOf("const surTelechargement = async"), code.indexOf("const surReponse = async"));
  assert.match(telechargement, /try \{\s*const tmp = await fichierUnique\(nom\);[\s\S]*await dl\.saveAs\(tmp\);[\s\S]*\} catch \(e\) \{[\s\S]*avis\.push/);
});

// ---------------------------------------------------------------------------
// Relecture du 23/12 : site de l'onglet repris, essais dans l'onglet du logiciel, « C'est réglé », raccourcis clavier,
// dernier écran jamais refermé, magasin à plusieurs postes
// ---------------------------------------------------------------------------
test("reprise sur l'onglet Gmail gardé (messagerie enregistrée « gmail.com ») : l'envoi validé est jugé pour la messagerie, jamais pour le logiciel", () => {
  // Facture : Miya le fait seule ; Télétransmission : Jamais Miya ; Envoi de la facture : Miya prépare, je valide
  const connaissances = { "auto.facture": rep(SEULE), "auto.teletransmission": rep(JAMAIS), "auto.envoi_facture": rep(VALIDER) };
  const accesLogiciel = { id: "acces-logiciel", nom: "Logiciel", url: "https://www.logiciel-exemple.com/connexion", type: "logiciel" };
  const messagerie = { id: "acces-messagerie", nom: "Messagerie", url: "https://gmail.com", type: "email" };
  const sites = [accesLogiciel, messagerie];
  const logiciel = { nom: "logiciel", url: "https://app.logiciel-exemple.com/factures/12" };
  const gmail = { nom: "gmail", url: "https://mail.google.com/mail/u/0/#inbox?compose=abc" };
  const c = chromeDuMagasin(logiciel, gmail);
  c.dernieres.set(gmail, "mission-A");
  // 1re exécution : « Envoyer » arrêté « à valider » dans Gmail, onglet gardé ; l'opticienne valide, la mission repart
  garderOnglet(c.gardes, "mission-A", gmail);
  const repris = ongletDeReprise({ mission: "mission-A", adressesSites: sites.map((s) => s.url), actuel: logiciel, ouverts: c.ouverts, adresseDe, memoire: c.memoire });
  assert.deepEqual(repris, { onglet: gmail, ecranChange: false });
  // Nouvelle exécution du robot, rien de retenu pour l'onglet : son adresse suffit (« gmail.com » est « mail.google.com »)
  assert.equal(siteDeLAdresse(gmail.url, sites), messagerie);
  const site = siteDeLOnglet({ url: gmail.url, sites });
  assert.equal(site, messagerie);
  // « Envoyer » est donc l'envoi de la facture, que l'opticienne vient de valider : il part
  const ecran = "Nouveau message À mutuelle@exemple.fr Objet Facture 2026-123";
  const geste = gesteEngageant({ libelle: "Envoyer", typeSite: site?.type ?? "", typeMission: "facturer_logiciel", ecran, facturation: true });
  assert.deepEqual(geste?.operations, ["auto.envoi_facture"]);
  assert.deepEqual(deciderGeste(geste, { parametres: { connaissances }, validees: ["auto.envoi_facture"] }), { action: "continuer", operations: ["auto.envoi_facture"] });
  // Jugé comme un geste du logiciel (ce qui arrivait avant), il était refusé : facture et télétransmission « Jamais Miya »
  const commeLogiciel = gesteEngageant({ libelle: "Envoyer", typeSite: "logiciel", typeMission: "facturer_logiciel", ecran, facturation: true });
  assert.equal(deciderGeste(commeLogiciel, { parametres: { connaissances }, validees: ["auto.envoi_facture"] }).action, "refuser");
});

test("site d'un onglet : la messagerie « gmail.com » sur son seul hôte ; le site retenu tant que l'onglet reste sur le même hôte", () => {
  const myeasy = { id: "m", nom: "MyEasy", url: "https://app.myeasy.example/connexion" };
  const gmail = { id: "g", nom: "Messagerie", url: "https://gmail.com" };
  const outlook = { id: "o", nom: "Outlook", url: "https://outlook.com/" };
  const portail = { id: "p", nom: "Portail", url: "https://www.portail-exemple.fr/" };
  for (const u of ["https://mail.google.com/mail/u/0/#inbox", "https://www.gmail.com/"]) assert.equal(siteDeLAdresse(u, [myeasy, gmail]), gmail, u);
  // Jamais une recherche Google, le compte Google ou une imitation pour la messagerie
  for (const u of ["https://www.google.com/search?q=almerys", "https://accounts.google.com/", "https://gmail.com.autre-site.net/"]) {
    assert.equal(siteDeLAdresse(u, [myeasy, gmail]), null, u);
  }
  // « outlook.com » enregistré, onglet sur « outlook.live.com » : l'adresse ne le dit pas, le site retenu (ouvrir_site) oui
  const sites = [myeasy, outlook];
  const surOutlook = "https://outlook.live.com/mail/0/";
  assert.equal(siteDeLOnglet({ url: surOutlook, sites }), null);
  const retenu = { acces: "o", hote: "outlook.live.com" };
  assert.equal(siteDeLOnglet({ url: surOutlook, retenu, sites }), outlook);
  // L'onglet est allé ailleurs : son adresse d'abord, sinon le site retenu
  assert.equal(siteDeLOnglet({ url: "https://app.myeasy.example/clients", retenu, sites }), myeasy);
  assert.equal(siteDeLOnglet({ url: "https://login.live.com/", retenu, sites }), outlook);
  // Site ajouté en route à la 1re exécution (absent des sites de la mission à la reprise) : cherché parmi les accès du magasin
  const sso = { acces: "p", hote: "sso.portail-exemple.net" };
  assert.equal(siteDeLOnglet({ url: "https://sso.portail-exemple.net/recap", retenu: sso, sites, accesDuMagasin: [myeasy, outlook, portail] }), portail);
  // PDF affiché dans l'onglet (adresse « blob: ») : le site retenu
  assert.equal(siteDeLOnglet({ url: "blob:https://www.portail-exemple.fr/1b2c", retenu: { acces: "p", hote: "" }, sites, accesDuMagasin: [portail] }), portail);
  // Jamais un accès qui n'est ni un site de la mission ni un accès de son magasin
  assert.equal(siteDeLOnglet({ url: "https://sso.portail-exemple.net/recap", retenu: { acces: "x", hote: "sso.portail-exemple.net" }, sites, accesDuMagasin: [myeasy] }), null);
});

test("code du robot : à la reprise, le site de l'onglet repris est retrouvé, même quand c'est déjà l'onglet actuel", () => {
  const code = readFileSync(new URL("../worker/robot.ts", import.meta.url), "utf8");
  // Site retenu pour chaque onglet, au niveau du robot (comme le Chrome du magasin), plus seulement pour une exécution
  assert.match(code, /const siteRetenuDeLOnglet = new WeakMap<Page, SiteRetenu>\(\);/);
  assert.doesNotMatch(code, /siteDeOnglet/);
  assert.match(code, /const s = siteDeLOnglet\(\{ url: p\.url\(\), retenu: siteRetenuDeLOnglet\.get\(p\), sites, accesDuMagasin: tous \?\? \[\] \}\);\s*if \(s\) site = s;/);
  assert.match(code, /siteRetenuDeLOnglet\.set\(page, \{ acces: cible\.id, hote: hoteDeOnglet\(page\) \}\);/);
  // Reprise : toujours par allerSurOnglet (qui retrouve le site de l'onglet)
  const debutReprise = code.indexOf("} else if (repriseDeSaMission) {");
  const reprise = code.slice(debutReprise, code.indexOf("ongletDuSitePrincipal(", debutReprise));
  assert.match(reprise, /if \(repris\) \{\s*(\/\/[^\n]*\n\s*)*await allerSurOnglet\(repris\.onglet\);/);
  assert.doesNotMatch(reprise, /repris\.onglet !== page/);
  // Fin de mission : un écran que son adresse ne rattache à aucun site garde le site où le robot était
  const fin = code.slice(code.indexOf("ongletsGardes.delete(m.id);"), code.indexOf("await navigateur.close();"));
  assert.match(fin, /const aRetenir = siteARetenirEnFin\(\{ url: page\.url\(\), retenu: siteRetenuDeLOnglet\.get\(page\), sites, site \}\);\s*if \(aRetenir\) siteRetenuDeLOnglet\.set\(page, aRetenir\);/);
});

test("fin de mission : le site du dernier écran est retenu seulement quand son adresse ne le dit pas", () => {
  const plateforme = { id: "p", url: "https://pro.plateforme-exemple.fr/connexion" };
  const logiciel = { id: "l", url: "https://app.logiciel-exemple.com/" };
  const sites = [logiciel, plateforme];
  // PDF ou portail atteint par connexion unique, pendant que le robot était sur la plateforme : la plateforme est retenue
  assert.deepEqual(siteARetenirEnFin({ url: "blob:https://pro.plateforme-exemple.fr/1b2c", sites, site: plateforme }), { acces: "p", hote: "" });
  assert.deepEqual(siteARetenirEnFin({ url: "https://sso.mutuelle-exemple.net/espace", sites, site: plateforme }), { acces: "p", hote: "sso.mutuelle-exemple.net" });
  // Et la reprise le retrouve sur cet onglet
  assert.equal(siteDeLOnglet({ url: "https://sso.mutuelle-exemple.net/espace", retenu: { acces: "p", hote: "sso.mutuelle-exemple.net" }, sites }), plateforme);
  // Adresse d'un site de la mission, site déjà retenu pour ce même hôte (ouvrir_site), onglet vide : rien à retenir
  assert.equal(siteARetenirEnFin({ url: "https://pro.plateforme-exemple.fr/recap", sites, site: logiciel }), null);
  assert.equal(siteARetenirEnFin({ url: "https://outlook.live.com/mail/0/", retenu: { acces: "o", hote: "outlook.live.com" }, sites, site: logiciel }), null);
  for (const url of ["about:blank", "chrome://downloads/", ""]) assert.equal(siteARetenirEnFin({ url, sites, site: logiciel }), null, url);
});

test("essai sur l'onglet du logiciel pendant qu'une mission attend : la mission, à sa reprise, est prévenue que l'écran a changé", () => {
  // A s'est arrêtée « à valider » sur le logiciel (jamais gardé : partagé) ; un essai « Rechercher un client » part de ce
  // même onglet, déjà l'onglet actuel, et cherche un autre client
  const logiciel = { nom: "logiciel", url: "https://app.logiciel-exemple.com/client/123" };
  const c = chromeDuMagasin(logiciel);
  c.dernieres.set(logiciel, "mission-A");
  assert.equal(ongletDuSitePrincipal({ adresseSite: LOGICIEL, actuel: logiciel, ouverts: c.ouverts, adresseDe, mission: "essai-E", memoire: c.memoire }), logiciel);
  // L'essai note l'onglet à son nom (travailleDans) : A, à sa reprise, reçoit « ÉCRAN CHANGÉ »
  c.dernieres.set(logiciel, "essai-E");
  assert.deepEqual(ongletDeReprise({ mission: "mission-A", adressesSites: [LOGICIEL], actuel: logiciel, ouverts: c.ouverts, adresseDe, memoire: c.memoire }),
    { onglet: logiciel, ecranChange: true });
  const code = readFileSync(new URL("../worker/robot.ts", import.meta.url), "utf8");
  // Essai progressif : l'onglet est noté après le choix d'onglet, même s'il n'a pas changé
  const essai = code.slice(code.indexOf("if (donnees.entrainement_progressif) {"), code.indexOf("const bilan = await executerEssaiProgressifSansIA("));
  assert.match(essai, /\n      travailleDans\(page\);\n      await attendreStabilisationPage\(page, 15_000\);/);
  // Rejeu et parcours fictif : l'onglet actuel est noté avant d'y ouvrir le site
  assert.match(code, /travailleDans\(page\);\s*await page\.goto\(plan\.session\.origine \+ plan\.session\.chemin/);
  assert.match(code, /travailleDans\(page\);\s*await page\.goto\(acces\.url, \{ waitUntil: "domcontentloaded" \}\);\s*await diffuser\(\);\s*return navigateurProcedure/);
  // Fin de mission : le dernier écran est noté au nom de la mission, quel que soit le chemin qui l'y a menée
  const fin = code.slice(code.indexOf("ongletsGardes.delete(m.id);"), code.indexOf("await navigateur.close();"));
  assert.match(fin, /if \(!page\.isClosed\(\)\) \{\s*(\/\/[^\n]*\n\s*)*travailleDans\(page\);/);
});

test("« C'est réglé » : la garde de l'onglet est levée ; une mission repartie depuis le garde encore", () => {
  const reglee = { par: "opticien", le: "2026-12-23T10:00:00.000Z" };
  for (const statut of ["besoin_humain", "en_pause", "echec"]) {
    assert.equal(ongletEncoreGarde({ statut, donnees: { reprise: { tours: 3 }, reglee }, updated_at: "2026-12-23T09:00:00.000Z" }), false, statut);
  }
  assert.equal(ongletEncoreGarde({ statut: "besoin_humain", donnees: { reglee } }), false);
  assert.equal(ongletEncoreGarde({ statut: "terminee", donnees: { sans_envoi: true, reglee: { par: "facture", le: "2026-12-23T10:00:00.000Z", facture: "F-12" } } }), false);
  // Relancée après le marquage (mise à jour plus récente) : la marque ne compte plus (lib/fiche-dossier.ts), l'onglet reste gardé
  assert.equal(ongletEncoreGarde({ statut: "en_attente", donnees: { reglee }, updated_at: "2026-12-23T11:00:00.000Z" }), true);
  // Garde levée : la mission suivante sur la même plateforme reprend cet onglet au lieu d'en ouvrir un de plus
  const logiciel = { nom: "logiciel", url: "https://app.logiciel-exemple.com/" };
  const plateforme = { nom: "plateforme", url: "https://pro.plateforme-exemple.fr/recap" };
  const c = chromeDuMagasin(logiciel, plateforme);
  garderOnglet(c.gardes, "mission-Q", plateforme);
  assert.deepEqual(ouvertureDuSite({ adresseSite: ALMERYS, actuel: logiciel, ouverts: c.ouverts, adresseDe, mission: "mission-B", memoire: c.memoire }), { action: "nouvel_onglet" });
  if (!ongletEncoreGarde({ statut: "besoin_humain", donnees: { reglee } })) c.gardes.delete("mission-Q");
  assert.deepEqual(ouvertureDuSite({ adresseSite: ALMERYS, actuel: logiciel, ouverts: c.ouverts, adresseDe, mission: "mission-B", memoire: c.memoire }), { action: "aller", onglet: plateforme });
  // Le robot lit la date de mise à jour avec le statut
  const code = readFileSync(new URL("../worker/robot.ts", import.meta.url), "utf8");
  assert.match(code, /\.select\("id, statut, donnees, updated_at"\)\.in\("id", ids\)/);
});

test("raccourcis : Ctrl+Tab passe par-dessus l'onglet gardé pour une autre mission ; Ctrl+2 vise son numéro (refusé par le robot)", () => {
  // Onglets : 1. logiciel (actuel), 2. récapitulatif gardé pour une autre mission, 3. messagerie libre
  const garde = (i: number) => i === 1;
  assert.equal(ongletDuRaccourci("ctrl+Tab", 0, 3, garde), 2);
  assert.equal(ongletDuRaccourci("ctrl+Page_Down", 0, 3, garde), 2);
  assert.equal(ongletDuRaccourci("ctrl+shift+Tab", 2, 3, garde), 0);
  assert.equal(ongletDuRaccourci("ctrl+Page_Up", 2, 3, garde), 0);
  assert.equal(ongletDuRaccourci("ctrl+2", 0, 3, garde), 1);
  // Tous les autres onglets gardés : l'onglet actuel ; aucun onglet gardé : comme avant
  assert.equal(ongletDuRaccourci("ctrl+Tab", 0, 3, (i) => i !== 0), 0);
  assert.equal(ongletDuRaccourci("ctrl+Tab", 0, 3), 1);
  assert.equal(ongletDuRaccourci("ctrl+Tab", 0, 1, () => true), 0);
  const code = readFileSync(new URL("../worker/robot.ts", import.meta.url), "utf8");
  assert.match(code, /ongletDuRaccourci\(combo, ouverts\.indexOf\(page\), ouverts\.length, \(n\) => gardePourUneAutre\(memoireOnglets, ouverts\[n\], m\.id\)\)/);
});

test("fin de mission : le dernier écran n'est jamais refermé, même hors des sites du magasin (fenêtre de connexion, portail)", () => {
  const logiciel = { nom: "logiciel", url: "https://app.logiciel-exemple.com/" };
  const plateforme = { nom: "plateforme", url: "https://pro.plateforme-exemple.fr/accueil" };
  const connexion = { nom: "connexion par carte", url: "https://connexion-exemple.net/authentification" };
  const pdf = { nom: "pdf", url: "blob:https://pro.plateforme-exemple.fr/1b2c" };
  const base = {
    garde: () => false, logiciel: (o: O) => o === logiciel,
    siteDe: (o: O) => (o === logiciel ? "logiciel" : o === plateforme ? "plateforme" : null),
  };
  // Mission arrêtée « besoin_humain » sur la fenêtre de connexion ouverte par la plateforme : elle reste pour l'opticienne
  assert.deepEqual(ongletsAFermer({ ...base, ouverts: [logiciel, plateforme, connexion], ouvertsParLeSite: [connexion], actuel: connexion }), []);
  // Les autres écrans ouverts par le site hors des sites du magasin sont toujours refermés
  assert.deepEqual(ongletsAFermer({ ...base, ouverts: [logiciel, plateforme, connexion, pdf], ouvertsParLeSite: [connexion, pdf], actuel: connexion }), [pdf]);
});

test("magasin à plusieurs postes : mission revenue d'un autre poste, son écran resté ici est périmé (ÉCRAN CHANGÉ)", () => {
  const finIci = "2026-12-23T10:00:00.000Z";
  const journalIci = [{ t: "2026-12-23T09:58:00.000Z", texte: "Récapitulatif rempli" }, { t: "2026-12-23T09:59:30.000Z", texte: "À valider" }];
  assert.equal(aTourneAilleurs(journalIci, finIci), false);
  const journalAilleurs = [...journalIci, { t: "2026-12-23T11:05:00.000Z", texte: "Demande envoyée" }];
  assert.equal(aTourneAilleurs(journalAilleurs, finIci), true);
  // Rien de connu ici (robot redémarré), ou journal illisible : non
  assert.equal(aTourneAilleurs(journalAilleurs, undefined), false);
  assert.equal(aTourneAilleurs(null, finIci), false);
  assert.equal(aTourneAilleurs([{ t: "pas une date" }, "x", null], finIci), false);
  // L'onglet gardé ici pour A est repris (sans le recharger), mais l'IA est prévenue
  const logiciel = { nom: "logiciel", url: "https://app.logiciel-exemple.com/client/9" };
  const recap = { nom: "récapitulatif", url: "https://pro.plateforme-exemple.fr/demande/recap" };
  const c = chromeDuMagasin(logiciel, recap);
  c.dernieres.set(recap, "mission-A");
  garderOnglet(c.gardes, "mission-A", recap);
  const reprise = (ailleurs: boolean, adresses = [ALMERYS]) =>
    ongletDeReprise({ mission: "mission-A", adressesSites: adresses, actuel: logiciel, ouverts: c.ouverts, adresseDe, memoire: c.memoire, ailleurs });
  assert.deepEqual(reprise(true), { onglet: recap, ecranChange: true });
  assert.deepEqual(reprise(false), { onglet: recap, ecranChange: false });
  // Onglet du logiciel (jamais gardé) laissé par A ici : de même
  c.gardes.clear();
  c.dernieres.set(logiciel, "mission-A");
  assert.deepEqual(reprise(false, [LOGICIEL]), { onglet: logiciel, ecranChange: false });
  assert.deepEqual(reprise(true, [LOGICIEL]), { onglet: logiciel, ecranChange: true });
  assert.match(PHRASE_REPRISE_ECRAN_CHANGE, /ou ta mission a continué sur un autre poste du magasin/);
  // Le robot retient la fin de chaque exécution ici et compare au journal de la mission qu'il reprend
  const code = readFileSync(new URL("../worker/robot.ts", import.meta.url), "utf8");
  assert.match(code, /const ailleurs = aTourneAilleurs\(m\.journal, finDesMissionsIci\.get\(m\.id\)\);/);
  assert.match(code, /memoire: memoireOnglets,\s*ailleurs,\s*\}\);/);
  const fin = code.slice(code.indexOf("ongletsGardes.delete(m.id);"), code.indexOf("await navigateur.close();"));
  assert.match(fin, /finDesMissionsIci\.set\(m\.id, new Date\(\)\.toISOString\(\)\);/);
});
