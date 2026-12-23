// Ociane Matmut n'accepte pas les robots sur son site (23/12) : la relecture a montré que Miya pouvait encore l'ouvrir
// (consigne reprise de Mercer, accès du portail donné à la mission, « site pas encore appris »), que son portail n'était
// pas reconnu sous le nom de l'accès (« espace-professionnels-sante.ociane.matmut.fr »), et que le dépôt de pièces
// n'était pas refusé. Tests GRATUITS : aucun appel à l'IA, aucun site, aucune base (base fictive en mémoire).
import test from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  accesHorsPortail, CHOIX_FACTURATION_PORTAIL, consigneFacturationPortail, donneesAvecReglePortail, estBoutonFacturationPortail, idsHorsPortail,
  instructionsAvecFacturationPortail, messageRefusFacturationPortail, nommeLePortail, portailSansRobot, regleDeMission, regleFacturationPortail,
  siteAApprendreDuPortail, valeursPortail, type CarteFacturationPortail, type ReglePortail,
} from "../lib/facturation-portail";
import { chargerFacturationPortail } from "../lib/cartes-plateformes";
import { nomsDuDossier } from "../lib/contexte-dossier";
import { instructionsAvecSitesAApprendre, sitesAApprendreDe, type SiteAApprendre } from "../lib/robot-confirmation";
import { actionSurPortailSansRobot, decisionOuvrirSite, gardeDuSite, sitesOuvrables } from "../lib/robot-site-en-route";
import { adressePlateforme, groupesAFacturer } from "../lib/liste-facturer-plateformes";

const MERCER = "c15f083f-e90b-4656-9105-000a731d8d09";
const OCIANE = "6930eaed-e76e-47ce-970b-f1c0705d4f77";
const [MIYA, OPTICIEN] = CHOIX_FACTURATION_PORTAIL;
const URL_OCIANE = "https://espace-professionnels-sante.ociane.matmut.fr";
const cartes: CarteFacturationPortail[] = [
  { plateforme_id: MERCER, nom: "Mercer Pro Santé", reponses: { facturation_portail: OPTICIEN, donnees_facture: "N° d'accord, date" } },
  { plateforme_id: "p-almerys", nom: "Almerys", reponses: { facturation_portail: MIYA } },
  {
    mutuelle_id: OCIANE, nom: "Ociane Matmut", url: `${URL_OCIANE}/accueil`, domaines: ["ociane.matmut.fr"],
    reponses: { facturation_portail: OPTICIEN, donnees_facture: "Accord PEC signé, facture et ordonnance, sans saisie de numéro ni de date" },
  },
  { mutuelle_id: "m-mnt", nom: "MNT", domaines: ["mnt.fr"], reponses: { facturation_portail: OPTICIEN } },
  { mutuelle_id: "m-matmut", nom: "Matmut", reponses: { donnees_facture: "N° d'adhérent" } },
];
const PIECES = "Accord PEC signé, facture et ordonnance, sans saisie de numéro ni de date";
const REGLE: ReglePortail = { par: "opticien", plateforme: "Ociane Matmut", noms: ["Ociane Matmut", "OCIANE"], sans_portail: true, pieces: PIECES };
const MERCER_REGLE: ReglePortail = { par: "opticien", plateforme: "Mercer Pro Santé", noms: ["Mercer Pro Santé", "Mercer"] };
// Les accès du magasin tels qu'ils sont (noms d'adresse, ordre par nom), plus le logiciel, la messagerie et Almerys
const ACCES = [
  { id: "oc-mdp-1", nom: "espace-professionnels-sante.ociane.matmut.fr", url: `${URL_OCIANE}/utilisateur/securisation-mot-de-passe`, type: "portail_mutuelle" },
  { id: "oc-mdp-2", nom: "espace-professionnels-sante.ociane.matmut.fr", url: `${URL_OCIANE}/utilisateur/nouveau-mot-de-passe`, type: "portail_mutuelle" },
  { id: "oc-accueil", nom: "OCIANE MATMUT", url: `${URL_OCIANE}/accueil`, type: "autre" },
  { id: "myeasy", nom: "MyEasy", url: "https://myeasy.exemple", type: "logiciel" },
  { id: "gmail", nom: "Gmail", url: "https://mail.google.com", type: "email" },
  { id: "almerys", nom: "Almerys", url: "https://www.almerys.exemple", type: "portail_mutuelle" },
];

// ---------------------------------------------------------------------------------------------------------------
// La règle : Ociane réglée « opticien », reconnue sous ses autres noms ; Almerys, Mercer et les autres inchangés
// ---------------------------------------------------------------------------------------------------------------
test("règle d'Ociane : portail sans robot et ce que sa fiche demande pour facturer ; Mercer inchangé", () => {
  assert.deepEqual(regleFacturationPortail(nomsDuDossier({ mutuelle: "OCIANE" }), cartes), REGLE);
  assert.equal(portailSansRobot(REGLE), true);
  // Mercer : ni « sans_portail » ni pièces (sa carte a pourtant une réponse « donnees_facture »)
  assert.deepEqual(regleFacturationPortail({ plateformes: ["Mercer"], mutuelles: ["OCIANE"] }, cartes), MERCER_REGLE);
  assert.equal(portailSansRobot(MERCER_REGLE), false);
  assert.equal(portailSansRobot(null), false);
  // Mutuelle non réglée : rien ; demande passée par Almerys pour Ociane : rien (on facture sur Almerys)
  assert.equal(regleFacturationPortail(nomsDuDossier({ mutuelle: "Matmut" }), cartes), null);
  assert.equal(regleFacturationPortail(nomsDuDossier({ mutuelle: "OCIANE" }, { organisme: "OCIANE", plateforme: "Almerys" }), cartes), null);
});

test("le portail d'Ociane est reconnu sous le nom de l'accès écrit par le robot et sous les noms courants", () => {
  for (const plateforme of [
    "espace-professionnels-sante.ociane.matmut.fr", "OCIANE MATMUT", "Portail Ociane", "Espace pro Ociane", "Ociane (portail)", "Ociane",
    "https://espace-professionnels-sante.ociane.matmut.fr/accueil",
  ]) {
    const noms = nomsDuDossier({ mutuelle: "OCIANE", vente: { plateforme: "Autre" } }, { organisme: "OCIANE", plateforme });
    const r = regleFacturationPortail(noms, cartes);
    assert.equal(r?.plateforme, "Ociane Matmut", plateforme);
    assert.equal(r?.sans_portail, true, plateforme);
    // Le nom lu dans le dossier reste parmi les noms de la règle : son site est reconnu
    assert.ok(r?.noms.includes("Ociane Matmut"), plateforme);
  }
  // Une plateforme qui n'est pas le portail d'Ociane : jamais prise pour lui
  for (const plateforme of ["Almerys", "Viamedis", "Matmut", "SP Santé", "Kalixia"]) {
    const noms = nomsDuDossier({ mutuelle: "OCIANE" }, { organisme: "OCIANE", plateforme });
    assert.equal(regleFacturationPortail(noms, cartes), null, plateforme);
  }
  // « Portail Ociane » sans que la mutuelle du dossier soit Ociane : pas de règle (rien n'est deviné)
  assert.equal(regleFacturationPortail({ plateformes: ["Portail Ociane"], mutuelles: ["MGEN"] }, cartes), null);
  assert.equal(regleFacturationPortail({ plateformes: ["Portail Ociane"], mutuelles: [] }, cartes), null);
  // Reconnu par l'adresse du catalogue quand le nom n'a pas de mot assez long (« MNT », adresse « mnt.fr »)
  assert.equal(regleFacturationPortail({ plateformes: ["espace-pro.mnt.fr"], mutuelles: ["MNT"] }, cartes)?.plateforme, "MNT");
  assert.equal(regleFacturationPortail({ plateformes: ["Portail MNT"], mutuelles: ["MNT"] }, cartes), null);
});

test("lecture des cartes : les adresses du catalogue des mutuelles sont gardées", async () => {
  const lignes: Record<string, Record<string, unknown>[]> = {
    cartes_catalogue: [
      { plateforme_id: MERCER, mutuelle_id: null, reponses: { facturation_portail: OPTICIEN } },
      { plateforme_id: null, mutuelle_id: OCIANE, reponses: { facturation_portail: OPTICIEN } },
    ],
    plateformes_tp: [{ id: MERCER, nom: "Mercer Pro Santé", owner_id: null }],
    mutuelles: [{ id: OCIANE, nom: "Ociane Matmut", url: `${URL_OCIANE}/accueil`, domaines: ["ociane.matmut.fr"], owner_id: null }],
  };
  const lues = await chargerFacturationPortail(baseFictive(lignes) as never);
  assert.deepEqual(lues?.[1], { mutuelle_id: OCIANE, nom: "Ociane Matmut", reponses: { facturation_portail: OPTICIEN }, url: `${URL_OCIANE}/accueil`, domaines: ["ociane.matmut.fr"] });
  assert.equal(regleFacturationPortail({ plateformes: ["espace-professionnels-sante.ociane.matmut.fr"], mutuelles: ["OCIANE"] }, lues ?? [])?.plateforme, "Ociane Matmut");
});

// ---------------------------------------------------------------------------------------------------------------
// La consigne : ne jamais ouvrir le portail, tout relever dans le logiciel et le dossier, ni facture ni dépôt
// ---------------------------------------------------------------------------------------------------------------
test("consigne d'Ociane : le portail n'est jamais ouvert, même pour consulter ; les pièces de sa fiche sont rassemblées", () => {
  const c = consigneFacturationPortail(REGLE);
  assert.match(c, /^CONSIGNE PRIORITAIRE — facturation sur le portail « Ociane Matmut »/);
  assert.match(c, /Le portail « Ociane Matmut » n'accepte pas les robots : tu ne l'ouvres JAMAIS, même pour consulter \(ni ouvrir_site, ni lien, ni adresse\)/);
  assert.match(c, /même si une autre consigne plus bas \(site pas encore appris, procédure, fiche\) le demande/);
  assert.match(c, /2\. Relève, dans le logiciel du magasin et le dossier seulement \(n'ouvre pas le portail « Ociane Matmut »\)/);
  assert.doesNotMatch(c, /en consultant la demande/);
  assert.doesNotMatch(c, /Si le portail refuse l'accès/);
  assert.match(c, /part payée par la mutuelle/);
  assert.match(c, new RegExp(`Ce que la fiche de « Ociane Matmut » demande pour facturer : ${PIECES}\\.`));
  assert.match(c, /3\. Sur « Ociane Matmut », ne clique sur aucun bouton de facturation ni de dépôt de pièces/);
  assert.match(c, /Pièces pour Ociane Matmut : … dans le dossier ; … manquantes/);
  assert.doesNotMatch(c, /identifiant|mot de passe/i);
  // Le compte rendu demandé se relit toujours (n° d'accord, date, montant) avec la ligne des pièces en plus
  const resume = "Facture n°7001 émise le 23/12/2026 dans le logiciel, non facturée sur Ociane Matmut (à facturer par l'opticien). " +
    "Accord de prise en charge n°2026 123456 Date de délivrance 23/12/2026. Montant pris en charge 120,00 €. Pièces pour Ociane Matmut : facture dans le dossier ; ordonnance manquante";
  assert.deepEqual(valeursPortail({ resume }, REGLE), { plateforme: "Ociane Matmut", accord: "2026 123456", date_delivrance: "2026-12-23", montant: 120 });
  // Mercer : il peut toujours consulter la demande sur le portail ; le dépôt de pièces est refusé aussi
  const m = consigneFacturationPortail(MERCER_REGLE);
  assert.match(m, /sur le portail en consultant la demande, sans rien modifier/);
  assert.doesNotMatch(m, /n'accepte pas les robots/);
  assert.doesNotMatch(m, /demande pour facturer/);
  assert.match(m, /ni de dépôt de pièces/);
});

test("règle relue dans les données ou dans la seule consigne : « sans_portail » et les pièces suivent ; Mercer sans eux", () => {
  assert.deepEqual(regleDeMission({ facturation_portail: REGLE }), REGLE);
  const lue = regleDeMission({}, instructionsAvecFacturationPortail("Procédure", REGLE));
  assert.deepEqual(lue, { par: "opticien", plateforme: "Ociane Matmut", noms: ["Ociane Matmut"], sans_portail: true });
  assert.deepEqual(regleDeMission({}, instructionsAvecFacturationPortail("Procédure", MERCER_REGLE)), { par: "opticien", plateforme: "Mercer Pro Santé", noms: ["Mercer Pro Santé"] });
  // Données : une règle d'avant sans la marque est remplacée par celle du jour ; rien à écrire si rien ne change
  const sansMarque = { facturation_portail: { par: "opticien", plateforme: "Ociane Matmut", noms: ["Ociane Matmut", "OCIANE"] } };
  assert.deepEqual(donneesAvecReglePortail(sansMarque, REGLE), { facturation_portail: REGLE });
  assert.equal(donneesAvecReglePortail({ facturation_portail: REGLE }, REGLE), null);
});

// ---------------------------------------------------------------------------------------------------------------
// Les sites de la mission : le portail retiré, jamais parmi les sites à apprendre, jamais réclamé
// ---------------------------------------------------------------------------------------------------------------
const OCIANE_A_APPRENDRE: SiteAApprendre = { plateforme: "OCIANE", noms: ["OCIANE", "OCIANE MATMUT"], action_id: "a1", action: "Envoyer la facture à la mutuelle" };
const SP_A_APPRENDRE: SiteAApprendre = { plateforme: "SP Santé", noms: ["SP Santé"], action_id: "a1", action: "Envoyer la facture à la mutuelle" };

test("accès de la mission : les trois accès du portail d'Ociane retirés ; logiciel, messagerie et Almerys gardés", () => {
  assert.deepEqual(accesHorsPortail(ACCES, REGLE).map((a) => a.id), ["myeasy", "gmail", "almerys"]);
  assert.deepEqual(accesHorsPortail(ACCES, MERCER_REGLE).map((a) => a.id), ACCES.map((a) => a.id));
  assert.deepEqual(accesHorsPortail(ACCES, null).map((a) => a.id), ACCES.map((a) => a.id));
  // Identifiants : un accès non lu reste (rien n'est deviné)
  assert.deepEqual(idsHorsPortail(["oc-mdp-1", "oc-mdp-2", "oc-accueil", "almerys", "inconnu"], ACCES, REGLE), ["almerys", "inconnu"]);
  assert.deepEqual(idsHorsPortail(["oc-mdp-1", "almerys"], ACCES, MERCER_REGLE), ["oc-mdp-1", "almerys"]);
  // Noms : le portail sous ses noms, jamais un autre site
  for (const n of ["OCIANE", "Ociane Matmut", "espace-professionnels-sante.ociane.matmut.fr", "Portail Ociane"]) assert.equal(nommeLePortail(n, REGLE), true, n);
  for (const n of ["SP Santé", "Almerys", "MyEasy", ""]) assert.equal(nommeLePortail(n, REGLE), false, n);
  assert.equal(siteAApprendreDuPortail(OCIANE_A_APPRENDRE, REGLE), true);
  assert.equal(siteAApprendreDuPortail(SP_A_APPRENDRE, REGLE), false);
  assert.equal(siteAApprendreDuPortail(OCIANE_A_APPRENDRE, MERCER_REGLE), false);
});

test("« site pas encore appris » : le bloc du portail d'Ociane est retiré des instructions et des données, celui d'un autre site reste", () => {
  const base = "1. Facturer dans MyEasy\n2. Déposer la facture sur le portail de la mutuelle";
  // Bloc écrit par lib/robot-confirmation.ts pour Ociane seule (« Par son site, en direct ») : retiré, la consigne en tête
  const avecBloc = instructionsAvecSitesAApprendre(base, [OCIANE_A_APPRENDRE], { OCIANE: ["- Chemin : Facturation > Dépôt"] });
  const t = instructionsAvecFacturationPortail(avecBloc, REGLE);
  assert.ok(t.startsWith("CONSIGNE PRIORITAIRE — facturation sur le portail « Ociane Matmut »"));
  assert.doesNotMatch(t, /CONSIGNE PRIORITAIRE — site pas encore appris/);
  assert.doesNotMatch(t, /Ouvre-le avec ouvrir_site/);
  assert.ok(t.endsWith(base));
  assert.deepEqual(sitesAApprendreDe({}, t), []);
  // Rejouable : relue à la relance, rien ne change
  assert.equal(instructionsAvecFacturationPortail(t, REGLE), t);
  // Bloc qui nomme aussi un autre site : gardé (la consigne, avant lui, l'emporte pour le portail)
  const deux = instructionsAvecSitesAApprendre(base, [OCIANE_A_APPRENDRE, SP_A_APPRENDRE]);
  const t2 = instructionsAvecFacturationPortail(deux, REGLE);
  assert.ok(t2.indexOf("CONSIGNE PRIORITAIRE — facturation sur le portail") < t2.indexOf("CONSIGNE PRIORITAIRE — site pas encore appris"));
  assert.ok(t2.includes("CONSIGNE PRIORITAIRE — site pas encore appris"));
  // Mercer : le bloc reste tel quel
  assert.match(instructionsAvecFacturationPortail(avecBloc, MERCER_REGLE), /CONSIGNE PRIORITAIRE — site pas encore appris/);
  // Données : Ociane retirée des sites à apprendre, SP Santé gardée ; plus aucun site : la clé disparaît
  const d = { savoir_faire_id: "x", sites_a_apprendre: [OCIANE_A_APPRENDRE, SP_A_APPRENDRE] };
  assert.deepEqual(donneesAvecReglePortail(d, REGLE), { savoir_faire_id: "x", sites_a_apprendre: [SP_A_APPRENDRE], facturation_portail: REGLE });
  assert.deepEqual(donneesAvecReglePortail({ savoir_faire_id: "x", sites_a_apprendre: [OCIANE_A_APPRENDRE] }, REGLE), { savoir_faire_id: "x", facturation_portail: REGLE });
  assert.deepEqual(donneesAvecReglePortail(d, MERCER_REGLE), { ...d, facturation_portail: MERCER_REGLE });
  // Avec les données de la mission et les instructions retirées, le robot ne relit plus Ociane nulle part
  assert.deepEqual(sitesAApprendreDe(donneesAvecReglePortail({ sites_a_apprendre: [OCIANE_A_APPRENDRE] }, REGLE), t), []);
});

// ---------------------------------------------------------------------------------------------------------------
// Le robot (après son redéploiement) : ouvrir_site, ouvrir_url, et tout geste sur une page du portail refusés
// ---------------------------------------------------------------------------------------------------------------
test("robot : le portail d'Ociane ne s'ouvre pas, même s'il est parmi les sites d'une ancienne mission", () => {
  const mission = [{ id: "myeasy", nom: "MyEasy", type: "logiciel" }, { id: "oc-mdp-2", nom: ACCES[1].nom, url: ACCES[1].url, type: "portail_mutuelle" }];
  const magasin = ACCES.map((a) => ({ ...a, owner_id: "o1" }));
  for (const cible of magasin.filter((a) => ["oc-mdp-1", "oc-mdp-2", "oc-accueil"].includes(a.id))) {
    const d = decisionOuvrirSite({ cible, mission, ownerId: "o1", messagerie: true, reglePortail: REGLE });
    assert.equal(d.action, "refuser", cible.id);
    assert.match(d.action === "refuser" ? d.message : "", /n'accepte pas les robots : ne l'ouvre pas, même pour consulter/);
  }
  assert.deepEqual(decisionOuvrirSite({ cible: magasin[5], mission, ownerId: "o1", messagerie: true, reglePortail: REGLE }), { action: "ouvrir", ajout: true });
  assert.deepEqual(decisionOuvrirSite({ cible: magasin[3], mission, ownerId: "o1", messagerie: true, reglePortail: REGLE }), { action: "ouvrir", ajout: false });
  // Mercer, ou aucune règle : comme avant
  assert.deepEqual(decisionOuvrirSite({ cible: magasin[1], mission, ownerId: "o1", messagerie: true, reglePortail: MERCER_REGLE }), { action: "ouvrir", ajout: false });
  assert.deepEqual(decisionOuvrirSite({ cible: magasin[2], mission, ownerId: "o1", messagerie: true }), { action: "ouvrir", ajout: true });
  assert.deepEqual(sitesOuvrables(mission, magasin, { ownerId: "o1", messagerie: true, reglePortail: REGLE }), ["MyEasy", "Gmail", "Almerys"]);
});

test("robot : sur une page du portail d'Ociane, aucun clic, aucune saisie, aucune connexion ; il peut en repartir", () => {
  const logiciel = { nom: "MyEasy", url: "https://myeasy.exemple", type: "logiciel" };
  const page = `${URL_OCIANE}/accueil`;
  for (const outil of ["left_click", "type", "key", "cliquer", "remplir", "choisir", "saisir_identifiant", "saisir_mot_de_passe", "choisir_pieces"]) {
    assert.deepEqual(actionSurPortailSansRobot({ reglePortail: REGLE, outil, site: logiciel, pageUrl: page }), REGLE, outil);
  }
  for (const outil of ["screenshot", "onglets", "ouvrir_site", "terminer_mission", "lire_page"]) {
    assert.equal(actionSurPortailSansRobot({ reglePortail: REGLE, outil, site: logiciel, pageUrl: page }), null, outil);
  }
  // Dans le logiciel, ou pour Mercer : rien n'est refusé ici
  assert.equal(actionSurPortailSansRobot({ reglePortail: REGLE, outil: "left_click", site: logiciel, pageUrl: "https://myeasy.exemple/factures" }), null);
  assert.equal(actionSurPortailSansRobot({ reglePortail: MERCER_REGLE, outil: "left_click", site: logiciel, pageUrl: "https://prosante.mercernet.fr" }), null);
  // Le garde-fou du clic : tout geste refusé sur ce portail, même « Rechercher » ou sans libellé
  for (const libelle of ["Rechercher", "Se connecter", ""]) {
    assert.equal(gardeDuSite({ reglePortail: REGLE, site: logiciel, pageUrl: page, cible: { libelle } }).action, "refuser_portail", libelle);
  }
  assert.equal(gardeDuSite({ reglePortail: REGLE, site: logiciel, pageUrl: "https://myeasy.exemple", cible: { libelle: "Valider la facture" } }).action, "continuer");
  const msg = messageRefusFacturationPortail(REGLE, "");
  assert.match(msg, /n'accepte pas les robots, tu n'y fais rien \(ni clic, ni saisie, ni connexion\)/);
  assert.match(msg, /Reviens au logiciel du magasin/);
});

test("garde-fou du portail : dépôt de pièces et gestes classés « facturer » ou « envoyer la facture » refusés", () => {
  const cas: [string, string | null][] = [
    ["Déposer", "Dépôt de pièces justificatives"], ["Envoyer", "Dépôt de facture"], ["Transmettre", "Dépôt de facture"],
    ["Soumettre", "Dépôt de facture"], ["Envoyer les pièces", null], ["Déposer les documents", null], ["Valider le dépôt", null],
    ["Valider", "Déposer une facture"], ["Déposer la facture", null], ["Facturer", null], ["Déposer", null], ["Téléverser", null],
    ["Joindre les justificatifs", null],
  ];
  for (const [l, e] of cas) assert.equal(estBoutonFacturationPortail(l, e), true, `${l} / ${e}`);
  // Consulter reste permis, et « Envoyer » hors d'un écran de facture ou de dépôt aussi
  for (const [l, e] of [["Voir les pièces déposées", null], ["Télécharger les documents", null], ["Rechercher", "Dépôt de facture"],
    ["Envoyer", "Demande de prise en charge"], ["Valider", "Demande de PEC — Visualiser la demande"], ["Documents", null]] as [string, string | null][]) {
    assert.equal(estBoutonFacturationPortail(l, e), false, `${l} / ${e}`);
  }
  // Mercer : un geste que les réglages classent « envoyer la facture » sur son portail est refusé, même sans mot reconnu
  const mercer = { nom: "Mercer", url: "https://prosante.mercernet.fr", type: "portail_mutuelle" };
  const page = "https://prosante.mercernet.fr/pec/1";
  assert.equal(gardeDuSite({ reglePortail: MERCER_REGLE, site: mercer, pageUrl: page, cible: { libelle: "OK" }, operations: ["auto.envoi_facture"] }).action, "refuser_portail");
  assert.equal(gardeDuSite({ reglePortail: MERCER_REGLE, site: mercer, pageUrl: page, cible: { libelle: "OK" }, operations: ["auto.facture"] }).action, "refuser_portail");
  assert.equal(gardeDuSite({ reglePortail: MERCER_REGLE, site: mercer, pageUrl: page, cible: { libelle: "OK" }, operations: ["auto.pec"] }).action, "continuer");
  assert.equal(gardeDuSite({ reglePortail: MERCER_REGLE, site: mercer, pageUrl: page, cible: { libelle: "Rechercher" } }).action, "continuer");
  // Hors du portail (logiciel, messagerie) : la facture s'y fait et s'y envoie comme avant
  const gmail = { nom: "Gmail", url: "https://mail.google.com", type: "email" };
  assert.equal(gardeDuSite({ reglePortail: MERCER_REGLE, site: gmail, pageUrl: "https://mail.google.com/x", cible: { libelle: "Envoyer" }, operations: ["auto.envoi_facture"] }).action, "continuer");
  assert.equal(gardeDuSite({ reglePortail: REGLE, site: gmail, pageUrl: "https://mail.google.com/x", cible: { libelle: "Envoyer" }, operations: ["auto.envoi_facture"] }).action, "continuer");
});

// ---------------------------------------------------------------------------------------------------------------
// La liste « À facturer sur les plateformes »
// ---------------------------------------------------------------------------------------------------------------
test("liste : « Ociane » et « Ociane Matmut » font un seul bloc ; « Ouvrir » mène à l'accueil du portail", () => {
  const facture = (id: string, plateforme: string, date: string) => ({
    id, dossier_id: `d-${id}`, numero: `F${id}`, statut: "emise", date_emission: date, part_mutuelle: 10,
    details: { source: "logiciel", envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme, accord: "", date_delivrance: date, montant: 120 } },
  });
  const factures = [facture("1", "Ociane", "2026-12-21"), facture("2", "Ociane Matmut", "2026-12-22"), facture("3", "Mercer", "2026-12-20"),
    facture("4", "Mercer Pro Santé", "2026-12-19"), facture("5", "Almerys", "2026-12-18")];
  const dossiers = factures.map((f) => ({ id: f.dossier_id, titre: `CLIENT ${f.id}`, champs: {} }));
  const groupes = groupesAFacturer(factures, dossiers);
  assert.deepEqual(groupes.map((g) => [g.plateforme, g.lignes.map((l) => l.numero)]), [
    ["Almerys", ["F5"]], ["Mercer Pro Santé", ["F4", "F3"]], ["Ociane Matmut", ["F1", "F2"]],
  ]);
  // Les accès réels du magasin, dans l'ordre des noms : l'accès nommé « OCIANE MATMUT » (accueil) passe avant les pages
  // de mot de passe enregistrées sous le nom de leur adresse
  const acces = ACCES.slice(0, 3);
  assert.equal(adressePlateforme("Ociane Matmut", acces), `${URL_OCIANE}/accueil`);
  assert.equal(adressePlateforme("Ociane", acces), `${URL_OCIANE}/accueil`);
  // Sans accès nommé : celui dont l'adresse contient tous les mots, puis le premier qui la nomme (comme avant)
  assert.equal(adressePlateforme("Ociane Matmut", acces.slice(0, 2)), `${URL_OCIANE}/utilisateur/securisation-mot-de-passe`);
  assert.equal(adressePlateforme("Ociane Matmut", [{ nom: "Matmut", url: "https://matmut.exemple/pro", type: "portail_mutuelle" }, acces[1]]), acces[1].url);
  assert.equal(adressePlateforme("Mercer Pro Santé", acces), null);
});

// ---------------------------------------------------------------------------------------------------------------
// Les sites d'une mission qui repart : le portail retiré (règle relue, ou celle de la mission si la lecture échoue)
// ---------------------------------------------------------------------------------------------------------------
/** Une base fictive en mémoire : filtres eq, neq, in, is, not(is null) ; select ignoré ; rien n'est écrit. */
function baseFictive(tables: Record<string, Record<string, unknown>[]>, o: { echec?: string[] } = {}) {
  return {
    from(table: string) {
      let lignes = [...(tables[table] ?? [])];
      const echec = o.echec?.includes(table);
      const rendre = () => (echec ? { data: null, error: { message: "lecture impossible" } } : { data: lignes, error: null });
      const q = {
        select: () => q, order: () => q, limit: () => q,
        eq: (c: string, v: unknown) => { lignes = lignes.filter((l) => l[c] === v); return q; },
        neq: (c: string, v: unknown) => { lignes = lignes.filter((l) => l[c] !== v); return q; },
        in: (c: string, v: unknown[]) => { lignes = lignes.filter((l) => v.includes(l[c])); return q; },
        is: (c: string, v: unknown) => { lignes = lignes.filter((l) => (l[c] ?? null) === v); return q; },
        not: (c: string) => { lignes = lignes.filter((l) => l[c] != null); return q; },
        maybeSingle: () => Promise.resolve(echec ? rendre() : { data: lignes[0] ?? null, error: null }),
        then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(rendre()).then(ok, ko),
      };
      return q;
    },
  };
}

// lib/savoirs.ts est réservé au serveur : le marqueur « server-only » est remplacé par sa version vide
const M = Module as unknown as { _resolveFilename: (demande: string, ...reste: unknown[]) => string };
const resoudre = M._resolveFilename;
M._resolveFilename = function (this: unknown, demande: string, ...reste: unknown[]) {
  return resoudre.call(this, demande === "server-only" ? path.join(process.cwd(), "node_modules/server-only/empty.js") : demande, ...reste);
};

test("mission qui repart : le portail d'Ociane quitte ses sites ; autre dossier ou réglage illisible sans règle : rien n'est retiré", async () => {
  const { autresALaReprise, autresSansPortail } = await import("../lib/savoirs");
  const tables = (mutuelle: string) => ({
    acces: ACCES.map((a) => ({ ...a, owner_id: "o1" })),
    magasins: [{ owner_id: "o1", autonomie: "totale", parametres: {} }],
    dossiers: [{ id: "d1", owner_id: "o1", champs: { mutuelle, vente: { plateforme: "Autre" } } }],
    prises_en_charge: [],
    cartes_catalogue: [{ plateforme_id: null, mutuelle_id: OCIANE, reponses: { facturation_portail: OPTICIEN } }],
    plateformes_tp: [],
    mutuelles: [{ id: OCIANE, nom: "Ociane Matmut", owner_id: null, url: `${URL_OCIANE}/accueil`, domaines: ["ociane.matmut.fr"] }],
  });
  // La mission réelle : « Facturation · Vente prête à facturer », créée avant la règle, avec l'accès du portail d'Ociane
  const mission = {
    type: "executer_savoir_faire", titre: "Facturation · Vente prête à facturer", dossier_id: "d1", acces_id: "myeasy",
    autres_acces_ids: ["oc-mdp-2", "almerys"], donnees: {},
  };
  const db = (t: ReturnType<typeof tables>, echec?: string[]) => baseFictive(t, { echec }) as unknown as SupabaseClient;
  const apres = await autresALaReprise(db(tables("OCIANE")), "o1", mission);
  assert.ok(!apres.some((id) => ["oc-mdp-1", "oc-mdp-2", "oc-accueil"].includes(id)), apres.join());
  assert.ok(apres.includes("almerys"));
  // Dossier d'une autre mutuelle : rien n'est retiré
  assert.deepEqual((await autresALaReprise(db(tables("MGEN")), "o1", mission)).filter((id) => id !== "gmail"), ["oc-mdp-2", "almerys"]);
  // Cartes des mutuelles illisibles (migration pas encore appliquée) et mission sans règle : comme avant
  assert.deepEqual((await autresALaReprise(db(tables("OCIANE"), ["cartes_catalogue"]), "o1", mission)).filter((id) => id !== "gmail"), ["oc-mdp-2", "almerys"]);
  // … mais une règle déjà posée dans la mission reste appliquée
  const avecRegle = { ...mission, donnees: { facturation_portail: REGLE } };
  assert.ok(!(await autresALaReprise(db(tables("OCIANE"), ["mutuelles"]), "o1", avecRegle)).includes("oc-mdp-2"));
  // autresSansPortail : lecture des accès impossible → liste telle quelle (la consigne protège) ; Mercer → telle quelle
  assert.deepEqual(await autresSansPortail(db(tables("OCIANE")), "o1", ["oc-mdp-1", "oc-accueil", "myeasy"], REGLE), ["myeasy"]);
  assert.deepEqual(await autresSansPortail(db(tables("OCIANE"), ["acces"]), "o1", ["oc-mdp-1", "myeasy"], REGLE), ["oc-mdp-1", "myeasy"]);
  assert.deepEqual(await autresSansPortail(db(tables("OCIANE")), "o1", ["oc-mdp-1", "myeasy"], MERCER_REGLE), ["oc-mdp-1", "myeasy"]);
  // Les accès d'un autre magasin ne sont jamais lus
  const autre = tables("OCIANE");
  autre.acces = autre.acces.map((a) => ({ ...a, owner_id: "o2" }));
  assert.deepEqual(await autresSansPortail(db(autre), "o1", ["oc-mdp-1", "myeasy"], REGLE), ["oc-mdp-1", "myeasy"]);
});
