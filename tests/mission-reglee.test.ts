// Une mission arrêtée devient « réglée » quand le dossier a avancé sans elle (lib/fiche-dossier.ts, missionReglee).
// Noms et numéros inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ETAPE_QUI_REGLE, STATUTS_ARRETES, STATUT_REGLEE, blocageMission, etatParcours, libelleReglee, missionReglee, phraseReglee,
  prochaineAction, regleeDite, regleeEnregistree,
} from "../lib/fiche-dossier";
import { PARCOURS } from "../lib/departs";

const facturation = { id: "m1", type: "executer_savoir_faire", titre: "Facturation · Vente prête à facturer", statut: "echec",
  savoir_faire_id: PARCOURS.facturer, created_at: "2026-12-22T09:00:00Z" };
const pec = { id: "m2", type: "executer_savoir_faire", titre: "Vente · Lunettes avec PEC", statut: "echec", savoir_faire_id: PARCOURS.vente_pec, created_at: "2026-12-20T09:00:00Z" };
const commande = { id: "m3", type: "commander_verres", titre: "Commander les verres", statut: "besoin_humain", created_at: "2026-12-20T09:00:00Z" };
const envoyee = { numero: "7781", statut: "emise", created_at: "2026-12-22T10:00:00Z",
  details: { source: "logiciel", envoi_mutuelle: "envoyee", envoyee_le: "2026-12-22", enregistree_par: "opticien", numero_logiciel: "7781" } };

test("mission réglée : seulement une mission arrêtée", () => {
  assert.deepEqual([...STATUTS_ARRETES], ["echec", "besoin_humain", "attente_document", "pause_budget", "en_pause"]);
  for (const statut of ["en_cours", "en_attente", "prise_en_main", "a_valider", "terminee", "annulee"]) {
    assert.equal(missionReglee({ ...facturation, statut, reglee: { par: "opticien" } }, { etape: "clos", factures: [envoyee] }), null, statut);
  }
  for (const statut of STATUTS_ARRETES) {
    assert.ok(missionReglee({ ...facturation, statut }, { etape: "facture", factures: [envoyee] }), statut);
  }
});

test("mission réglée a) : l'opticien l'a dit (donnees.reglee)", () => {
  const inconnue = { id: "m9", type: "executer_savoir_faire", titre: "Rappeler le client", statut: "echec", savoir_faire_id: "autre" };
  assert.deepEqual(missionReglee({ ...inconnue, reglee: { par: "opticien", le: "2026-12-22T10:00:00Z" } }, { etape: "pec_a_faire" }),
    { raison: "Réglé par vous", par: "opticien" });
  // Lu aussi dans `donnees` complètes
  assert.equal(missionReglee({ ...inconnue, donnees: { reglee: { par: "opticien" } } }, { etape: "pec_a_faire" })?.par, "opticien");
  assert.deepEqual(regleeEnregistree({ par: "facture", facture: "7781", le: "2026-12-22" }), { raison: "Facture n° 7781 enregistrée", par: "facture" });
  assert.equal(regleeEnregistree(null), null);
  // La mission a été mise à jour après le marquage : elle est repartie depuis, la marque ne compte plus
  const marque = { par: "opticien", le: "2026-12-22T10:00:00.000Z" };
  assert.equal(regleeEnregistree(marque, "2026-12-22T11:30:00.123456+00:00"), null);
  assert.ok(regleeEnregistree(marque, "2026-12-22T09:59:00+00:00"));
  assert.ok(regleeEnregistree(marque, null));
  assert.equal(missionReglee({ ...inconnue, updated_at: "2026-12-22T12:00:00Z", reglee: marque }, { etape: "pec_a_faire" }), null);
  assert.equal(regleeDite({ statut: "echec", updated_at: "2026-12-22T12:00:00Z", donnees: { reglee: marque } }), null);
  assert.equal(missionReglee(inconnue, { etape: "pec_a_faire" }), null);
});

test("mission réglée b) : dossier payé, clos ou sans suite", () => {
  const inconnue = { id: "m9", type: "executer_savoir_faire", titre: "Rappeler le client", statut: "besoin_humain" };
  assert.deepEqual(missionReglee(inconnue, { etape: "paye" }), { raison: "Dossier classé « Payé »", par: "dossier" });
  assert.equal(missionReglee(inconnue, { etape: "clos" })?.raison, "Dossier classé « Clos »");
  assert.equal(missionReglee(inconnue, { etape: "sans_suite" })?.raison, "Dossier classé « Sans suite »");
  assert.equal(missionReglee(inconnue, { etape: "facture" }), null);
  // Annuler une PEC ou répondre à un contrôle : lancés justement sur un dossier fini, seul l'opticien les règle
  assert.equal(missionReglee({ id: "a", type: "annuler_pec", titre: "Annulation de la prise en charge", statut: "echec" }, { etape: "sans_suite" }), null);
  assert.equal(missionReglee({ ...inconnue, savoir_faire_id: PARCOURS.annuler_pec }, { etape: "clos" }), null);
  assert.equal(missionReglee({ ...inconnue, savoir_faire_id: PARCOURS.controle }, { etape: "paye" }), null);
  assert.equal(missionReglee({ ...inconnue, savoir_faire_id: PARCOURS.controle, reglee: { par: "opticien" } }, { etape: "paye" })?.par, "opticien");
});

test("mission réglée c) : facturation, seulement avec une facture entièrement faite", () => {
  assert.deepEqual(missionReglee(facturation, { etape: "facture", factures: [envoyee] }), { raison: "Facture n° 7781 enregistrée", par: "facture" });
  // Pas encore envoyée : la carte et « Reprendre » restent
  const aEnvoyer = { ...envoyee, details: { ...envoyee.details, envoi_mutuelle: "a_faire", envoyee_le: undefined } };
  assert.equal(missionReglee(facturation, { etape: "facture", factures: [aEnvoyer] }), null);
  // À facturer par l'opticien sur une plateforme : pas réglée non plus
  const portail = { ...aEnvoyer, details: { ...aEnvoyer.details, transmission: "portail_opticien", portail: { plateforme: "Plateforme Exemple" } } };
  assert.equal(missionReglee(facturation, { etape: "facture", factures: [portail] }), null);
  // Facturée sur la plateforme : réglée
  assert.ok(missionReglee(facturation, { etape: "facture", factures: [{ ...portail, details: { ...portail.details, envoi_mutuelle: "envoyee", envoyee_le: "2026-12-22" } }] }));
  // Brouillon ou annulée : pas une facture faite
  assert.equal(missionReglee(facturation, { etape: "facture", factures: [{ ...envoyee, statut: "brouillon" }] }), null);
  assert.equal(missionReglee(facturation, { etape: "facture", factures: [{ ...envoyee, statut: "annulee" }] }), null);
  // Facture d'avant le réglage d'envoi (sans `envoi_mutuelle`) : faite
  assert.ok(missionReglee(facturation, { etape: "facture", factures: [{ numero: "FA-1", statut: "envoyee", details: {}, created_at: "2026-12-23T00:00:00Z" }] }));
  // Une facture plus ancienne que la mission, envoyée avant elle et sans lien avec elle, ne la règle pas (nouvel essai)
  const ancienne = { ...envoyee, created_at: "2026-12-01T00:00:00Z", details: { ...envoyee.details, envoyee_le: "2026-12-01" } };
  assert.equal(missionReglee(facturation, { etape: "facture", factures: [ancienne] }), null);
  // Enregistrée avant la mission mais envoyée (ou facturée sur la plateforme) depuis son lancement : réglée
  assert.ok(missionReglee(facturation, { etape: "facture", factures: [{ ...ancienne, details: { ...ancienne.details, envoyee_le: "2026-12-22" } }] }));
  // … sauf si c'est la facture de cette mission (même numéro, ou details.mission_id)
  assert.ok(missionReglee({ ...facturation, type: "facturer_logiciel", savoir_faire_id: null, numero: "7781" },
    { etape: "facture", factures: [ancienne] }));
  assert.ok(missionReglee(facturation, { etape: "facture", factures: [{ ...ancienne, details: { ...ancienne.details, mission_id: "m1" } }] }));
  // Payée ou en retard de paiement : la facture est partie
  assert.ok(missionReglee(facturation, { etape: "facture", factures: [{ numero: "FA-2", statut: "payee", details: {}, created_at: "2026-12-23T00:00:00Z" }] }));
  // Vente avec garanties : la facture est « émise » par Miya AVANT la mission qui doit la créer dans le logiciel
  // (même référence F-…, sans envoi) ; la mission échoue : rien n'est fait, la carte reste
  const telet = { id: "m5", type: "facturer_logiciel", titre: "Facturer et télétransmettre F-2026-0007", statut: "echec", numero: "F-2026-0007", created_at: "2026-12-22T09:00:01Z" };
  const preparee = { numero: "F-2026-0007", statut: "emise", created_at: "2026-12-22T09:00:00Z", details: { emise_le: "2026-12-22", part_mutuelle: 120 } };
  assert.equal(missionReglee(telet, { etape: "facture", factures: [preparee] }), null);
  assert.equal(missionReglee({ ...telet, statut: "besoin_humain" }, { etape: "facture", factures: [preparee] }), null);
  // « J'ai vérifié, la facture existe dans le logiciel » : la facture existe, sa télétransmission n'est pas prouvée
  const confirmee = { ...preparee, details: { ...preparee.details, numero_logiciel: "5501", confirmee_par: "opticien" } };
  assert.equal(missionReglee(telet, { etape: "facture", factures: [confirmee] }), null);
  // Une mission de facturation n'est pas réglée par l'étape seule (« Facturé » sans facture enregistrée)
  assert.equal(missionReglee(facturation, { etape: "facture", factures: [] }), null);
});

test("mission réglée d) : la table des opérations, ligne par ligne", () => {
  assert.deepEqual({ ...ETAPE_QUI_REGLE }, {
    "auto.pec": "commande",
    "auto.commande": "a_facturer", "auto.commande_lentilles": "a_facturer",
    "auto.relance": "paye", "auto.lettrage": "paye",
  });
  // Demande de prise en charge (parcours « Vente avec PEC » : auto.pec) : « Commandé » ou plus loin. « Devis » ne
  // suffit pas : le site met le dossier au devis en créant la mission « Dossier PEC complet »
  assert.equal(missionReglee(pec, { etape: "pec_a_faire" }), null);
  assert.equal(missionReglee(pec, { etape: "attente_document" }), null, "« En attente de document » n'est jamais plus loin");
  assert.equal(missionReglee(pec, { etape: "devis" }), null);
  assert.equal(missionReglee({ id: "x", type: "dossier_pec_complet", titre: "Dossier PEC complet", statut: "echec" }, { etape: "devis" }), null);
  assert.deepEqual(missionReglee(pec, { etape: "commande" }), { raison: "Dossier passé à « Commandé »", par: "dossier" });
  // Ancienne mission d'assistant (type envoyer_pec : auto.pec)
  assert.equal(missionReglee({ id: "x", type: "envoyer_pec", titre: "Demande de PEC", statut: "attente_document" }, { etape: "devis" }), null);
  assert.ok(missionReglee({ id: "x", type: "envoyer_pec", titre: "Demande de PEC", statut: "attente_document" }, { etape: "commande" }));
  // Modifier et refaire une PEC, dérogation : lancées justement sur un dossier au devis ou commandé, jamais réglées par l'étape
  assert.equal(missionReglee({ ...pec, savoir_faire_id: PARCOURS.refaire_pec }, { etape: "commande" }), null);
  assert.equal(missionReglee({ ...pec, savoir_faire_id: PARCOURS.derogation }, { etape: "a_facturer" }), null);
  // Commande (auto.commande) : à facturer ou plus loin
  const commandeEchec = { ...commande, statut: "echec" };
  assert.equal(missionReglee(commandeEchec, { etape: "commande" }), null);
  assert.equal(missionReglee(commandeEchec, { etape: "devis" }), null);
  assert.equal(missionReglee(commandeEchec, { etape: "a_facturer" })?.raison, "Dossier passé à « À facturer »");
  assert.ok(missionReglee({ ...commandeEchec, type: "executer_savoir_faire", savoir_faire_id: PARCOURS.commander }, { etape: "facture" }));
  // « Besoin de vous » : sa question reste posée, l'étape seule ne la règle jamais
  assert.equal(missionReglee(commande, { etape: "a_facturer" }), null);
  assert.equal(missionReglee({ ...pec, statut: "besoin_humain" }, { etape: "commande" }), null);
  // Opération inconnue (devis, suivi, tâche du magasin) : seulement a) ou b)
  assert.equal(missionReglee({ ...pec, savoir_faire_id: PARCOURS.devis }, { etape: "commande" }), null);
  assert.equal(missionReglee({ ...pec, savoir_faire_id: PARCOURS.suivi_paiements }, { etape: "facture" }), null);
  assert.equal(missionReglee({ ...pec, savoir_faire_id: "tache-du-magasin" }, { etape: "facture" }), null);
  assert.ok(missionReglee({ ...pec, savoir_faire_id: PARCOURS.suivi_paiements }, { etape: "paye" }));
});

test("mission réglée : libellés, carte, prochaine action et état du parcours", () => {
  const r = missionReglee(facturation, { etape: "facture", factures: [envoyee] })!;
  assert.equal(libelleReglee(r), "réglée : facture n° 7781 enregistrée");
  assert.equal(phraseReglee(r), "a été réglée : facture n° 7781 enregistrée");
  assert.equal(libelleReglee({ raison: "Réglé par vous", par: "opticien" }), "réglée par vous");
  assert.equal(phraseReglee({ raison: "Réglé par vous", par: "opticien" }), "a été réglée par vous");

  // Plus de carte, plus de prochaine action
  const m = { ...facturation, resultat: { resume: "Erreur 403 sur la plateforme." } };
  assert.ok(blocageMission(m, { derniere: true }));
  assert.equal(blocageMission(m, { derniere: true, reglee: true }), null);
  assert.equal(prochaineAction({ blocage: blocageMission(m, { derniere: true, reglee: true }) }).texte, "Aucune action en attente.");

  // Vente sans parcours détaillé : « Réglé » (vert) avec la raison
  const vente = { etapes: [], statuts: new Map<string, string>(), confirmees: new Set<string>() };
  assert.deepEqual(etatParcours({ ...vente, missionsDossier: [STATUT_REGLEE], regleeDerniere: r.raison }),
    { cle: "termine", libelle: "Réglé", ton: "succes", detail: "Facture n° 7781 enregistrée." });
  assert.equal(etatParcours({ ...vente, missionsDossier: [STATUT_REGLEE] }).detail, "Réglé par vous.");
  // Avant : « Parcours bloqué » pour la même mission
  assert.equal(etatParcours({ ...vente, missionsDossier: ["echec"] }).libelle, "Parcours bloqué");
  // Une mission plus ancienne réglée ne bloque plus ; une autre qui attend l'opticien bloque toujours
  assert.equal(etatParcours({ ...vente, missionsDossier: ["terminee", STATUT_REGLEE] }).libelle, "Mission terminée");
  assert.equal(etatParcours({ ...vente, missionsDossier: [STATUT_REGLEE, "besoin_humain"] }).libelle, "Parcours bloqué");

  // Parcours détaillé : une étape dont la mission est réglée compte comme faite
  const etapes = [{ id: "a", libelle: "Demander la prise en charge" }, { id: "b", libelle: "Commander les verres" }];
  const avant = etatParcours({ etapes, statuts: new Map([["a", "echec"]]), confirmees: new Set<string>() });
  assert.equal(avant.libelle, "Parcours bloqué");
  const apres = etatParcours({ etapes, statuts: new Map([["a", STATUT_REGLEE]]), confirmees: new Set<string>() });
  assert.deepEqual(apres, { cle: "en_cours", libelle: "Parcours en cours", ton: "", detail: "Étape suivante : Commander les verres." });
  assert.equal(etatParcours({ etapes, statuts: new Map([["a", STATUT_REGLEE], ["b", "terminee"]]), confirmees: new Set<string>() }).libelle, "Parcours terminé");
});

test("listes de missions : seulement ce que donnees.reglee dit, pour une mission arrêtée", () => {
  assert.deepEqual(regleeDite({ statut: "echec", donnees: { reglee: { par: "opticien" } } }), { raison: "Réglé par vous", par: "opticien" });
  assert.equal(regleeDite({ statut: "en_cours", donnees: { reglee: { par: "opticien" } } }), null);
  assert.equal(regleeDite({ statut: "echec", donnees: {} }), null);
  assert.equal(regleeDite({ statut: "echec", donnees: null }), null);
});
