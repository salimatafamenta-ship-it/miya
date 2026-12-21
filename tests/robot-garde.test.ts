// Garde-fous du robot avant un geste qui engage. Tests GRATUITS : aucun appel à l'IA, aucun site.
import test from "node:test";
import assert from "node:assert/strict";
import {
  autorisationsDeLaVente, deciderGeste, estSansEnvoi, gesteEngageant, gestesFaits, intentionMission, messagePourIA, messagePourOpticien,
  validationALaReprise, operationsAValider, type ContexteGeste,
} from "../lib/robot-garde";
import { PARCOURS } from "../lib/departs";
import { OPERATIONS } from "../lib/inscription";
import { MODE_SANS_ENVOI } from "../lib/vente";
import { autorisationsDuChoix, autorisationsSansEnvoi } from "../lib/departs";

const rep = (valeur: string) => ({ valeur, source: "opticien", date: "2026-12-19" });
const SEULE = "Miya le fait seule", VALIDER = "Miya prépare, je valide", JAMAIS = "Jamais Miya";
// Le magasin pilote : ancien compte, autonomie totale, aucune réponse par opération
const pilote = { parametres: { logiciel: "MyEasy" }, autonomie: "totale" };
// Un nouveau magasin qui n'a encore rien répondu
const nouveau = { parametres: { inscription: { version: 2, nouveau: true } }, autonomie: "validation" };

const portail = (libelle: string, plus: Partial<ContexteGeste> = {}): ContexteGeste =>
  ({ libelle, typeSite: "portail_mutuelle", typeMission: "executer_savoir_faire", parcours: PARCOURS.vente_pec, ...plus });
const logiciel = (libelle: string, plus: Partial<ContexteGeste> = {}): ContexteGeste =>
  ({ libelle, typeSite: "logiciel", typeMission: "dossier_pec_complet", ...plus });
const verrier = (libelle: string, plus: Partial<ContexteGeste> = {}): ContexteGeste =>
  ({ libelle, typeSite: "verrier", typeMission: "commander_verres", ...plus });

test("geste : le bouton qui nomme l'opération donne l'opération, quel que soit le site", () => {
  assert.deepEqual(gesteEngageant(portail("Envoyer la demande")), { operations: ["auto.pec"], sur: true });
  assert.deepEqual(gesteEngageant(portail("VALIDER LA DEMANDE DE PRISE EN CHARGE")), { operations: ["auto.pec"], sur: true });
  assert.deepEqual(gesteEngageant(portail("Annuler la demande")), { operations: ["auto.annuler_pec"], sur: true });
  assert.deepEqual(gesteEngageant(portail("Confirmer l'annulation")), { operations: ["auto.annuler_pec"], sur: true });
  assert.deepEqual(gesteEngageant(portail("Envoyer la demande de dérogation")), { operations: ["auto.derogation"], sur: true });
  assert.deepEqual(gesteEngageant(portail("Envoyer la facture")), { operations: ["auto.envoi_facture"], sur: true });
  assert.deepEqual(gesteEngageant(portail("Relancer")), { operations: ["auto.relance"], sur: true });
  assert.deepEqual(gesteEngageant(verrier("Commander")), { operations: ["auto.commande"], sur: true });
  assert.deepEqual(gesteEngageant(verrier("Valider la commande")), { operations: ["auto.commande"], sur: true });
  assert.deepEqual(gesteEngageant(verrier("Passer la commande")), { operations: ["auto.commande"], sur: true });
  assert.deepEqual(gesteEngageant(verrier("Relancer")), { operations: ["auto.relance_fournisseur"], sur: true });
  assert.deepEqual(gesteEngageant(verrier("Valider la commande", { typeMission: "executer_savoir_faire", parcours: PARCOURS.lentilles })),
    { operations: ["auto.commande_lentilles"], sur: true });
  assert.deepEqual(gesteEngageant(logiciel("Facturer")), { operations: ["auto.facture"], sur: true });
  assert.deepEqual(gesteEngageant(logiciel("Valider la facture")), { operations: ["auto.facture"], sur: true });
  assert.deepEqual(gesteEngageant(logiciel("Transformer en facture")), { operations: ["auto.facture"], sur: true });
  assert.deepEqual(gesteEngageant(logiciel("Envoyer la facture à la mutuelle")), { operations: ["auto.envoi_facture"], sur: true });
  assert.deepEqual(gesteEngageant(logiciel("Télétransmettre")), { operations: ["auto.teletransmission"], sur: true });
  assert.deepEqual(gesteEngageant(logiciel("Lancer la télétransmission")), { operations: ["auto.teletransmission"], sur: true });
  assert.deepEqual(gesteEngageant(logiciel("Valider et télétransmettre la facture")), { operations: ["auto.teletransmission", "auto.facture"], sur: true });
  // Toutes les opérations rendues existent dans la liste de l'inscription
  const connues = new Set<string>(OPERATIONS.map((o) => o.id));
  for (const l of ["Envoyer la demande", "Commander", "Facturer", "Télétransmettre", "Relancer", "Annuler la demande", "Envoyer la facture"])
    for (const site of ["portail_mutuelle", "verrier", "logiciel"])
      for (const op of gesteEngageant({ libelle: l, typeSite: site, typeMission: "executer_savoir_faire" })?.operations ?? []) assert.ok(connues.has(op), op);
});

test("validation : un « Valider » qui engage deux opérations ne redemande pas sans fin", () => {
  // Nouveau magasin, facturation dans le logiciel : « Valider » peut facturer et télétransmettre
  const g = gesteEngageant(logiciel("Valider", { typeMission: "facturer_logiciel", ecran: "Vérification du taux" }));
  assert.deepEqual(g?.operations, ["auto.facture", "auto.teletransmission"]);
  const aValider = operationsAValider(g, nouveau);
  assert.deepEqual(aValider, ["auto.facture", "auto.teletransmission"]);
  // L'opticien valide ce bouton : à la reprise, les deux opérations sont validées et le geste passe
  const v = validationALaReprise({ operation: aValider[0], operations: aValider, libelle: "Valider", site: "MyEasy", motif: "autorisation",
    etat: "accordee", demandee_le: "x" });
  assert.equal(deciderGeste(g, { ...nouveau, validees: v.validees }).action, "continuer");
  // Une opération « jamais » ou déjà validée n'est pas à valider ; un envoi déjà tenté l'est, même pour le pilote
  assert.deepEqual(operationsAValider(g, { ...nouveau, validees: ["auto.facture"] }), ["auto.teletransmission"]);
  assert.deepEqual(operationsAValider(gesteEngageant(portail("Envoyer la demande")), { ...pilote, dejaTentees: ["auto.pec"] }), ["auto.pec"]);
  assert.deepEqual(operationsAValider(gesteEngageant(portail("Envoyer la demande")), pilote), []);
  assert.deepEqual(operationsAValider(null, nouveau), []);
});

test("décision : un bouton d'envoi déjà cliqué sur le même écran n'est pas recliqué dans la même exécution", () => {
  const g = gesteEngageant(portail("Envoyer la demande"));
  const v = deciderGeste(g, { ...pilote, dejaClique: true });
  assert.deepEqual(v, { action: "refuser", operation: "auto.pec", motif: "deja_clique" });
  assert.match(messagePourIA(v as Exclude<typeof v, { action: "continuer" }>, "Envoyer la demande"), /Ne clique pas une seconde fois/);
  assert.equal(deciderGeste(g, pilote).action, "continuer");
});

test("geste : « Demander la prise en charge », « Faire la demande » sont gardés, avec prudence", () => {
  for (const l of ["Demander la prise en charge", "Demander la PEC", "Faire la demande", "Lancer la demande", "Demandez votre accord"]) {
    assert.deepEqual(gesteEngageant(portail(l)), { operations: ["auto.pec"], sur: false }, l);
  }
  assert.deepEqual(gesteEngageant(portail("Demander une dérogation"))?.operations, ["auto.derogation"]);
  // Nouveau magasin : arrêt avant le clic ; le pilote continue
  assert.equal(deciderGeste(gesteEngageant(portail("Demander la prise en charge")), nouveau).action, "valider");
  assert.equal(deciderGeste(gesteEngageant(portail("Demander la prise en charge")), pilote).action, "continuer");
  // « Demander » tout court : l'opération se lit sur l'écran, comme pour « Valider »
  const seul = portail("Demander", { typeMission: "envoyer_pec", parcours: undefined, ecran: "Demande de prise en charge" });
  assert.deepEqual(gesteEngageant(seul), { operations: ["auto.pec"], sur: false });
  assert.deepEqual(gesteEngageant({ ...seul, libelle: "Demandez" }), { operations: ["auto.pec"], sur: false });
  assert.equal(deciderGeste(gesteEngageant(seul), nouveau).action, "valider");
  assert.equal(deciderGeste(gesteEngageant(seul), pilote).action, "continuer");
  // Ouvrir le formulaire ou demander un code n'engage rien
  for (const l of ["Nouvelle demande", "Demander une nouvelle demande", "Créer la demande", "Demander un code", "Demandes"]) assert.equal(gesteEngageant(portail(l)), null, l);
});

test("geste : pendant une facturation dans le logiciel, la fenêtre « tiers payant » reste une étape de la facturation", () => {
  const g = gesteEngageant(logiciel("Valider", { typeMission: "facturer_logiciel", ecran: "Détail tiers payant" }));
  assert.deepEqual(g, { operations: ["auto.facture", "auto.teletransmission"], sur: false });
  // Le pilote continue, même si la demande du dossier est accordée
  assert.equal(deciderGeste(g, { ...pilote, dejaTentees: ["auto.pec"] }).action, "continuer");
  // Sans mission de facturation, l'écran décide toujours
  assert.deepEqual(gesteEngageant(logiciel("Valider", { ecran: "Détail tiers payant — PEC" }))?.operations, ["auto.pec"]);
  // Chez un verrier, mission de commande : l'écran « Demande de prise en charge » ne change rien à ce qui est engagé
  assert.deepEqual(gesteEngageant(verrier("Valider", { ecran: "Demande d'accord" }))?.operations, ["auto.commande"]);
});

test("geste : ce qui n'engage rien passe (recherche, connexion, saisie, menus, téléchargement)", () => {
  for (const l of ["Rechercher", "Se connecter", "Connexion", "Suivant", "Retour", "Vérifier la demande", "Nouvelle demande de prise en charge",
    "Télécharger l'accord (PDF)", "Imprimer la facture", "Commandes", "Factures", "Télétransmission", "Demandes", "Modifier",
    "Valider la recherche", "Lancer la simulation", "Calculer le remboursement", "Ajouter au panier", "Passer à l'étape suivante", ""]) {
    assert.equal(gesteEngageant(portail(l)), null, `portail : ${l}`);
    assert.equal(gesteEngageant(logiciel(l)), null, `logiciel : ${l}`);
  }
  // « Annuler » tout court ferme une fenêtre… sauf, par prudence, dans une mission d'annulation sur la plateforme
  assert.equal(gesteEngageant(portail("Annuler")), null);
  assert.deepEqual(gesteEngageant(portail("Annuler", { typeMission: "annuler_pec", parcours: null })), { operations: ["auto.annuler_pec"], sur: false });
  // Dans le logiciel, « Valider » enregistre une fiche, une visite, un devis : pas un geste qui engage
  assert.equal(gesteEngageant(logiciel("Valider")), null);
  assert.equal(gesteEngageant(logiciel("Enregistrer")), null);
});

test("geste : en cas de doute, toutes les opérations possibles sont rendues (la plus prudente décidera)", () => {
  // Bouton général sur la plateforme : la mission dit de quoi il s'agit
  assert.deepEqual(gesteEngageant(portail("Valider")), { operations: ["auto.pec"], sur: false });
  assert.deepEqual(gesteEngageant(portail("Envoyer", { typeMission: "annuler_pec", parcours: null })), { operations: ["auto.annuler_pec"], sur: false });
  assert.deepEqual(gesteEngageant(portail("Confirmer", { parcours: PARCOURS.refaire_pec })), { operations: ["auto.modifier_pec"], sur: false });
  assert.deepEqual(gesteEngageant(portail("Transmettre", { parcours: PARCOURS.controle })), { operations: ["auto.pec"], sur: false });
  // Une demande rouverte pour modification : envoi et modification sont tous deux possibles
  assert.deepEqual(gesteEngageant(portail("Envoyer la demande", { modification: true })), { operations: ["auto.pec", "auto.modifier_pec"], sur: true });
  assert.deepEqual(gesteEngageant(portail("Valider", { modification: true })), { operations: ["auto.pec", "auto.modifier_pec"], sur: false });
  // L'écran nomme l'opération : fenêtre de confirmation, titre du formulaire
  assert.deepEqual(gesteEngageant(portail("Oui", { ecran: "Confirmez-vous l'envoi de la demande de prise en charge ?" })), { operations: ["auto.pec"], sur: false });
  assert.equal(gesteEngageant(portail("Oui", { ecran: "Voulez-vous afficher l'aide ?" })), null);
  assert.equal(gesteEngageant(portail("Suivant", { ecran: "Demande de prise en charge" })), null);
  assert.deepEqual(gesteEngageant(logiciel("Valider", { ecran: "Facture n° 12 — télétransmission" })), { operations: ["auto.teletransmission", "auto.facture"], sur: false });
  assert.deepEqual(gesteEngageant(logiciel("Valider", { ecran: "Détail tiers payant — PEC" })), { operations: ["auto.pec"], sur: false });
  assert.deepEqual(gesteEngageant(logiciel("Valider", { typeMission: "facturer_logiciel" })), { operations: ["auto.facture", "auto.teletransmission"], sur: false });
  assert.deepEqual(gesteEngageant(verrier("Valider")), { operations: ["auto.commande"], sur: false });
  assert.deepEqual(gesteEngageant({ libelle: "Envoyer", typeSite: "autre", typeMission: "executer_savoir_faire" }),
    { operations: ["auto.pec", "auto.envoi_facture", "auto.relance"], sur: false });
  assert.equal(gesteEngageant({ libelle: "Valider", typeSite: "autre", typeMission: "executer_savoir_faire" }), null);
  // Une simulation ou une recherche affichée à l'écran n'engage rien
  assert.equal(gesteEngageant(portail("Valider", { ecran: "Simulation de prise en charge" })), null);
  assert.equal(gesteEngageant(portail("Valider", { ecran: "Rechercher un bénéficiaire" })), null);
  // Parcours « Devis · Estimation » : un « Valider » sans objet lance la simulation ; un vrai envoi reste gardé
  assert.equal(gesteEngageant(portail("Valider", { parcours: PARCOURS.devis })), null);
  assert.deepEqual(gesteEngageant(portail("Envoyer", { parcours: PARCOURS.devis })), { operations: ["auto.pec"], sur: false });
  assert.deepEqual(gesteEngageant(portail("Envoyer la demande", { parcours: PARCOURS.devis })), { operations: ["auto.pec"], sur: true });
});

test("geste : la connexion n'est reconnue que si l'écran le dit ou si le robot vient de saisir le mot de passe", () => {
  assert.equal(gesteEngageant(portail("Valider", { connexion: true, ecran: "Connexion professionnelle" })), null);
  assert.equal(gesteEngageant(portail("Valider", { connexion: true, apresMotDePasse: true })), null);
  // Un mot de passe demandé pour confirmer un envoi n'est pas une connexion
  assert.deepEqual(gesteEngageant(portail("Valider", { connexion: true, ecran: "Signature de la demande" })), { operations: ["auto.pec"], sur: false });
  assert.deepEqual(gesteEngageant(portail("Envoyer la demande", { connexion: true, ecran: "Signature" })), { operations: ["auto.pec"], sur: true });
});

test("intention : type de mission, parcours publié, sinon titre", () => {
  assert.deepEqual(intentionMission({ typeMission: "annuler_pec" }), ["auto.annuler_pec"]);
  assert.deepEqual(intentionMission({ typeMission: "executer_savoir_faire", parcours: PARCOURS.commander }), ["auto.commande"]);
  assert.deepEqual(intentionMission({ typeMission: "executer_savoir_faire", parcours: PARCOURS.devis }), []);
  assert.deepEqual(intentionMission({ typeMission: "executer_savoir_faire", titreMission: "Relancer la mutuelle" }), ["auto.relance"]);
  assert.deepEqual(intentionMission({ typeMission: "executer_savoir_faire", titreMission: "Demander la prise en charge (version Almerys)" }), ["auto.pec"]);
  assert.deepEqual(intentionMission({ typeMission: "executer_savoir_faire", titreMission: "Créer la visite" }), []);
});

test("décision : le magasin pilote (ancien compte, autonomie totale) continue comme avant", () => {
  for (const c of [portail("Envoyer la demande"), portail("Valider"), verrier("Commander"), logiciel("Télétransmettre"), logiciel("Facturer"), portail("Relancer")]) {
    assert.equal(deciderGeste(gesteEngageant(c), pilote).action, "continuer", c.libelle);
  }
  assert.deepEqual(deciderGeste(null, nouveau), { action: "continuer", operations: [] });
});

test("décision : « jamais » refuse, « valider » arrête et demande, « seule » continue", () => {
  const p = { parametres: { ...nouveau.parametres, connaissances: { "auto.pec": rep(SEULE), "auto.commande": rep(JAMAIS), "auto.facture": rep(VALIDER) } }, autonomie: "validation" };
  assert.deepEqual(deciderGeste(gesteEngageant(portail("Envoyer la demande")), p), { action: "continuer", operations: ["auto.pec"] });
  assert.deepEqual(deciderGeste(gesteEngageant(verrier("Commander")), p), { action: "refuser", operation: "auto.commande", motif: "jamais" });
  assert.deepEqual(deciderGeste(gesteEngageant(logiciel("Facturer")), p), { action: "valider", operation: "auto.facture", motif: "autorisation" });
  // Sans réponse, un nouveau magasin n'a rien autorisé : Miya s'arrête et demande
  assert.deepEqual(deciderGeste(gesteEngageant(logiciel("Télétransmettre")), p), { action: "valider", operation: "auto.teletransmission", motif: "autorisation" });
  assert.deepEqual(deciderGeste(gesteEngageant(portail("Envoyer la demande")), nouveau), { action: "valider", operation: "auto.pec", motif: "autorisation" });
  // Ancien compte en mode « validation » : même arrêt avant le geste
  assert.equal(deciderGeste(gesteEngageant(portail("Envoyer la demande")), { parametres: {}, autonomie: "validation" }).action, "valider");
});

test("décision : en cas de doute, la réponse la plus prudente s'applique", () => {
  const p = { parametres: { ...nouveau.parametres, connaissances: { "auto.pec": rep(SEULE), "auto.modifier_pec": rep(JAMAIS), "auto.teletransmission": rep(VALIDER), "auto.facture": rep(SEULE) } } };
  // Envoi ou modification ? La modification est interdite : le geste douteux est refusé
  assert.deepEqual(deciderGeste(gesteEngageant(portail("Valider", { modification: true })), p), { action: "refuser", operation: "auto.modifier_pec", motif: "jamais" });
  // Facture ou télétransmission ? La télétransmission attend une validation : on demande
  assert.deepEqual(deciderGeste(gesteEngageant(logiciel("Valider", { typeMission: "facturer_logiciel" })), p), { action: "valider", operation: "auto.teletransmission", motif: "autorisation" });
});

test("décision : « préparer sans envoyer » refuse tout geste qui engage, même autorisé, même validé", () => {
  assert.equal(estSansEnvoi({ vente: { mode: MODE_SANS_ENVOI } }), true);
  assert.equal(estSansEnvoi({ sans_envoi: true }), true);
  assert.equal(estSansEnvoi({ sans_envoi: "oui" }), true);
  for (const d of [{}, null, undefined, { sans_envoi: false }, { sans_envoi: "false" }, { vente: { mode: "envoyer" } }, { vente: "x" }]) assert.equal(estSansEnvoi(d), false);
  for (const c of [portail("Envoyer la demande"), portail("Valider"), verrier("Commander"), logiciel("Facturer"), logiciel("Télétransmettre")]) {
    const v = deciderGeste(gesteEngageant(c), { ...pilote, sansEnvoi: true, validees: ["auto.pec", "auto.commande", "auto.facture", "auto.teletransmission"] });
    assert.equal(v.action, "refuser", c.libelle);
    assert.equal(v.action === "refuser" && v.motif, "sans_envoi");
  }
  // Ce qui n'engage rien reste possible : la préparation continue
  assert.equal(deciderGeste(gesteEngageant(portail("Rechercher")), { ...pilote, sansEnvoi: true }).action, "continuer");
  assert.equal(deciderGeste(gesteEngageant(logiciel("Enregistrer")), { ...pilote, sansEnvoi: true }).action, "continuer");
});

test("décision : la validation de l'opticien vaut pour l'opération validée, pas pour une autre, et jamais contre un « jamais »", () => {
  const g = gesteEngageant(portail("Envoyer la demande"));
  assert.deepEqual(deciderGeste(g, { ...nouveau, validees: ["auto.pec"] }), { action: "continuer", operations: ["auto.pec"] });
  assert.equal(deciderGeste(g, { ...nouveau, validees: ["auto.commande"] }).action, "valider");
  const interdit = { parametres: { ...nouveau.parametres, connaissances: { "auto.pec": rep(JAMAIS) } } };
  assert.equal(deciderGeste(g, { ...interdit, validees: ["auto.pec"] }).action, "refuser");
});

test("décision : un envoi déjà tenté avant une pause n'est jamais rejoué sans validation, même en autonomie totale", () => {
  const g = gesteEngageant(portail("Envoyer la demande"));
  assert.deepEqual(deciderGeste(g, { ...pilote, dejaTentees: ["auto.pec"] }), { action: "valider", operation: "auto.pec", motif: "deja_tente" });
  assert.equal(deciderGeste(g, { ...pilote, dejaTentees: ["auto.commande"] }).action, "continuer");
  assert.equal(deciderGeste(g, { ...pilote, dejaTentees: ["auto.pec"], validees: ["auto.pec"] }).action, "continuer");
  // Double-clic sur un bouton d'envoi : refusé, un seul clic
  assert.deepEqual(deciderGeste(g, { ...pilote, clics: 2 }), { action: "refuser", operation: "auto.pec", motif: "double_clic" });
  assert.equal(deciderGeste(gesteEngageant(portail("Rechercher")), { ...pilote, clics: 2 }).action, "continuer");
});

test("messages : l'IA sait quoi faire, l'opticien sait pourquoi Miya s'est arrêtée", () => {
  const valider = { action: "valider", operation: "auto.pec", motif: "autorisation" } as const;
  assert.match(messagePourIA(valider, "Envoyer la demande"), /attend la validation de l'opticien/);
  assert.match(messagePourOpticien(valider, "Envoyer la demande", "Almerys"), /Envoyer une demande de prise en charge : tout est prêt\. Miya s'est arrêtée avant de cliquer sur « Envoyer la demande » \(Almerys\)/);
  assert.match(messagePourOpticien(valider, "Valider", "Almerys", false), /Ce bouton peut engager « Envoyer une demande de prise en charge »/);
  assert.match(messagePourOpticien({ action: "valider", operation: "auto.pec", motif: "deja_tente" }, "Envoyer", "Almerys"), /une tentative a déjà été faite et son résultat n'est pas certain/);
  const jamais = { action: "refuser", operation: "auto.commande", motif: "jamais" } as const;
  assert.match(messagePourIA(jamais, "Commander"), /le magasin a choisi de s'occuper lui-même de « Commander les verres »/);
  assert.match(messagePourOpticien(jamais, "Commander", "Hephilens"), /vous avez choisi de vous en occuper vous-même/);
  const sans = { action: "refuser", operation: "auto.pec", motif: "sans_envoi" } as const;
  assert.match(messagePourIA(sans, "Envoyer la demande"), /Préparer sans envoyer/);
  assert.match(messagePourOpticien(sans, "Envoyer la demande", "Almerys"), /Rien n'est parti/);
  assert.match(messagePourIA({ action: "refuser", operation: "auto.pec", motif: "double_clic" }, "Envoyer"), /une seule fois/);
});

test("validation : seul l'accord écrit par « Valider et lancer » vaut, pour les opérations de ce bouton", () => {
  const demandee = { operation: "auto.pec", libelle: "Envoyer la demande", site: "Almerys", motif: "autorisation", etat: "demandee", demandee_le: "2026-12-20T09:00:00Z" };
  // Mission relancée autrement (commentaire du dossier, document ajouté) : l'état reste « demandee », ce n'est pas un accord
  const r = validationALaReprise(demandee, "2026-12-20T09:05:00Z");
  assert.deepEqual(r.validees, []);
  assert.equal(r.change, false);
  assert.equal(r.validation?.etat, "demandee");
  // Accordée par l'opticien (et pas encore utilisée, même après une reprise bloquée pour vérification) : elle vaut
  const accordee = { ...demandee, etat: "accordee", accordee_le: "2026-12-20T09:05:00Z" };
  assert.deepEqual(validationALaReprise(accordee, "x").validees, ["auto.pec"]);
  assert.equal(validationALaReprise(accordee, "x").change, false);
  // Un bouton à deux opérations : la validation les couvre toutes les deux
  assert.deepEqual(validationALaReprise({ ...accordee, operation: "auto.facture", operations: ["auto.facture", "auto.teletransmission"] }).validees,
    ["auto.facture", "auto.teletransmission"]);
  // Utilisée : elle ne vaut plus rien, Miya redemandera
  assert.deepEqual(validationALaReprise({ ...demandee, etat: "utilisee" }, "x").validees, []);
  for (const v of [null, undefined, "oui", {}, { etat: "demandee" }]) assert.deepEqual(validationALaReprise(v, "x").validees, []);
  assert.deepEqual(gestesFaits({ gestes_faits: [{ t: "x", operations: ["auto.pec"], libelle: "Envoyer", site: "Almerys" }, "n'importe quoi", null] }).length, 1);
  assert.deepEqual(gestesFaits(null), []);
});

test("geste : sur une plateforme ou chez un verrier, « Enregistrer », « Signer », « Supprimer » sont douteux : on demande", () => {
  assert.deepEqual(gesteEngageant(portail("Enregistrer la demande")), { operations: ["auto.pec"], sur: false });
  assert.deepEqual(gesteEngageant(portail("Enregistrer")), { operations: ["auto.pec"], sur: false });
  assert.deepEqual(gesteEngageant(portail("Signer")), { operations: ["auto.pec"], sur: false });
  assert.deepEqual(gesteEngageant(portail("Supprimer", { typeMission: "annuler_pec", parcours: null })), { operations: ["auto.annuler_pec"], sur: false });
  assert.deepEqual(gesteEngageant(verrier("Enregistrer")), { operations: ["auto.commande"], sur: false });
  // Le nouveau magasin sans réponse est arrêté pour validation ; le magasin pilote continue
  assert.equal(deciderGeste(gesteEngageant(portail("Enregistrer la demande")), nouveau).action, "valider");
  assert.equal(deciderGeste(gesteEngageant(portail("Enregistrer la demande")), pilote).action, "continuer");
  // Hors de ces cas, rien ne change : logiciel, suppression hors annulation, estimation, ouverture d'un formulaire
  assert.equal(gesteEngageant(logiciel("Enregistrer")), null);
  assert.equal(gesteEngageant(portail("Supprimer")), null);
  assert.equal(gesteEngageant(portail("Enregistrer", { parcours: PARCOURS.devis })), null);
  assert.equal(gesteEngageant(portail("Enregistrer", { ecran: "Simulation de remboursement" })), null);
  assert.equal(gesteEngageant(portail("Nouvelle demande")), null);
  assert.equal(gesteEngageant(portail("Créer la demande")), null);
});

test("geste : un écran qui parle à la fois d'une demande et d'une annulation garde les deux opérations possibles", () => {
  const g = gesteEngageant(portail("Oui", { ecran: "Envoyer la demande de prise en charge ? Vous pourrez l'annuler plus tard." }));
  assert.deepEqual(g, { operations: ["auto.annuler_pec", "auto.pec"], sur: false });
  // « Jamais » pour l'une des deux suffit à refuser, même si l'autre est confiée à Miya
  const reglages = (pec: string, annuler: string) => ({ parametres: { ...nouveau.parametres, connaissances: { "auto.pec": rep(pec), "auto.annuler_pec": rep(annuler) } }, autonomie: "validation" });
  assert.equal(deciderGeste(g, reglages(JAMAIS, SEULE)).action, "refuser");
  assert.equal(deciderGeste(g, reglages(SEULE, JAMAIS)).action, "refuser");
  assert.equal(deciderGeste(g, reglages(SEULE, SEULE)).action, "continuer");
  // L'écran ne parle que de l'annulation : l'annulation seule
  assert.deepEqual(gesteEngageant(portail("Oui", { ecran: "Confirmer l'annulation ?" }))?.operations, ["auto.annuler_pec"]);
});

test("vente : « Préparer sans envoyer » est lu sur la valeur écrite par Nouvelle vente (MODE_SANS_ENVOI)", () => {
  assert.equal(estSansEnvoi({ vente: { mode: MODE_SANS_ENVOI, choix: "pec" } }), true);
  // Les autres boutons de la vente n'empêchent rien
  for (const mode of ["confier", "confier_suivant", "preparer", "brouillon"]) assert.equal(estSansEnvoi({ vente: { mode } }), false, mode);
});

test("vente : les autorisations écrites pour la vente ne peuvent que rendre le robot plus prudent", () => {
  // Le magasin laisse Miya faire seule ; la vente demande la validation avant envoi
  const p = { parametres: { inscription: { version: 2, nouveau: true }, connaissances: { "auto.pec": rep(SEULE), "auto.facture": rep(SEULE), "auto.commande": rep(VALIDER) } }, autonomie: "validation" };
  const lignes = autorisationsDuChoix("pec", { equipement: "Lunettes", commande: "miya", validerAvantEnvoi: true, suites: { facture: "jamais" } }, p.parametres, p.autonomie);
  const donnees = { vente: { mode: "confier", autorisations: lignes.lignes.map(({ operation, decision }) => ({ operation, decision })) } };
  const vente = autorisationsDeLaVente(donnees);
  assert.equal(vente["auto.pec"], "valider");
  assert.equal(vente["auto.facture"], "jamais");
  assert.equal(deciderGeste(gesteEngageant(portail("Envoyer la demande")), p).action, "continuer");
  assert.equal(deciderGeste(gesteEngageant(portail("Envoyer la demande")), { ...p, vente }).action, "valider");
  assert.equal(deciderGeste(gesteEngageant(logiciel("Facturer")), { ...p, vente }).action, "refuser");
  // Une vente ne peut jamais élargir : « seule » écrit pour la vente ne lève pas la validation du magasin
  const large = autorisationsDeLaVente({ vente: { autorisations: [{ operation: "auto.commande", decision: "seule" }] } });
  assert.equal(deciderGeste(gesteEngageant(verrier("Commander")), { ...p, vente: large }).action, "valider");
  // Sans envoi : la vente écrit « valider » partout où le magasin disait « seule »
  const sansEnvoi = autorisationsSansEnvoi(lignes.lignes, true).map(({ operation, decision }) => ({ operation, decision }));
  assert.ok(Object.values(autorisationsDeLaVente({ vente: { autorisations: sansEnvoi } })).every((d) => d !== "seule"));
  // Lignes illisibles ignorées, deux lignes pour la même opération : la plus prudente
  assert.deepEqual(autorisationsDeLaVente({ vente: { autorisations: [null, { operation: "auto.pec" }, { operation: "auto.pec", decision: "peut-être" }] } }), {});
  assert.deepEqual(autorisationsDeLaVente({ vente: { autorisations: [{ operation: "auto.pec", decision: "jamais" }, { operation: "auto.pec", decision: "seule" }] } }), { "auto.pec": "jamais" });
  for (const d of [null, undefined, {}, { vente: "x" }, { vente: { autorisations: "x" } }]) assert.deepEqual(autorisationsDeLaVente(d), {});
  // Le magasin pilote sans vente : rien ne change
  assert.equal(deciderGeste(gesteEngageant(portail("Envoyer la demande")), { ...pilote, vente: autorisationsDeLaVente({}) }).action, "continuer");
});
