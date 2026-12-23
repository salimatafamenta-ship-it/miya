// Plateformes où l'opticien facture lui-même sur le portail (Mercer Pro Santé). Tests GRATUITS : aucun appel à l'IA,
// aucun site, aucune base.
import test from "node:test";
import assert from "node:assert/strict";
import {
  CHOIX_FACTURATION_PORTAIL, consigneFacturationPortail, donneesAvecReglePortail, estBoutonFacturationPortail, factureParOpticien,
  instructionsAvecFacturationPortail, journalRefusFacturationPortail, memePlateforme, messageRefusFacturationPortail, regleDeMission,
  regleFacturationPortail, surSiteDeLaPlateforme, valeurFactureParOpticien, valeursPortail, type CarteFacturationPortail, type ReglePortail,
} from "../lib/facturation-portail";
import { chargerFacturationPortail } from "../lib/cartes-plateformes";
import { estMissionFacturation, facturesRetrouvees, ligneFactureLogiciel, numeroFactureDeMission, dateEmissionDeMission, portailALaReprise, type MissionLueFacture } from "../lib/facture-logiciel";
import { estMissionDeFacturation } from "../lib/robot-onglets";
import { BLOC_REPRISE, instructionsDeReprise } from "../lib/reprise-mission";
import { instructionsSavoir } from "../lib/garde-mission";
import { PARCOURS } from "../lib/departs";

const MERCER = "c15f083f-e90b-4656-9105-000a731d8d09";
const OPTICIEN = CHOIX_FACTURATION_PORTAIL[1];
const cartes: CarteFacturationPortail[] = [
  { plateforme_id: MERCER, nom: "Mercer Pro Santé", reponses: { pieces: "Ordonnance", facturation_portail: OPTICIEN } },
  { plateforme_id: "p-almerys", nom: "Almerys", reponses: { facturation_portail: CHOIX_FACTURATION_PORTAIL[0] } },
  { plateforme_id: "p-viamedis", nom: "Viamedis", reponses: { canal: "Par email" } },
];

test("réglage : seul « L'opticien facture lui-même » (ou « opticien ») dit que l'opticien facture ; vide = Miya, comme avant", () => {
  assert.equal(valeurFactureParOpticien(OPTICIEN), true);
  assert.equal(valeurFactureParOpticien("opticien"), true);
  assert.equal(valeurFactureParOpticien("L’Opticien facture lui-même sur le portail"), true);
  assert.equal(valeurFactureParOpticien("miya"), false);
  assert.equal(valeurFactureParOpticien(CHOIX_FACTURATION_PORTAIL[0]), false);
  assert.equal(valeurFactureParOpticien(""), false);
  assert.equal(valeurFactureParOpticien(undefined), false);
  assert.equal(valeurFactureParOpticien(42), false);
});

test("plateforme : reconnue par son identifiant ou par son nom, avec tolérance « Mercer » / « Mercer Pro Santé »", () => {
  assert.equal(factureParOpticien(MERCER, cartes), true);
  assert.equal(factureParOpticien({ id: MERCER }, cartes), true);
  for (const nom of ["Mercer", "Mercer Pro Santé", "MERCER PRO SANTE", "Mercer Pro-Santé", "Mercer ProSanté", "mercer pro santé"]) {
    assert.equal(factureParOpticien(nom, cartes), true, nom);
  }
  // Autres plateformes : Miya facture comme avant (réglée « Miya », ou pas réglée du tout)
  for (const nom of ["Almerys", "Viamedis", "Santéclair", "", "Pro Santé", "Mer"]) assert.equal(factureParOpticien(nom, cartes), false, nom);
  assert.equal(factureParOpticien(null, cartes), false);
  assert.equal(factureParOpticien("Mercer", []), false);
  // Un identifiant inconnu ne devient pas Mercer par hasard
  assert.equal(factureParOpticien({ id: "p-autre", nom: "Kalixia" }, cartes), false);
});

test("noms tolérants mais pas trop larges", () => {
  assert.equal(memePlateforme("Mercer", "Mercer Pro Santé"), true);
  assert.equal(memePlateforme("Mercer Pro Santé", "Mercer"), true);
  assert.equal(memePlateforme("SP Santé", "SP"), false); // deux lettres ne reconnaissent rien d'autre
  assert.equal(memePlateforme("Santéclair", "Santé"), false);
  assert.equal(memePlateforme("", "Mercer"), false);
});

test("règle d'un dossier : la plateforme nommée par le dossier (ou sa mutuelle), avec le nom du catalogue", () => {
  assert.deepEqual(regleFacturationPortail({ plateformes: ["Mercer"], mutuelles: ["Humanis"] }, cartes),
    { par: "opticien", plateforme: "Mercer Pro Santé", noms: ["Mercer Pro Santé", "Mercer"] });
  assert.deepEqual(regleFacturationPortail({ plateformes: ["Mercer Pro Santé"] }, cartes),
    { par: "opticien", plateforme: "Mercer Pro Santé", noms: ["Mercer Pro Santé"] });
  assert.equal(regleFacturationPortail({ plateformes: ["Almerys"], mutuelles: ["MGEN"] }, cartes), null);
  assert.equal(regleFacturationPortail({ plateformes: [] }, cartes), null);
  assert.equal(regleFacturationPortail({ plateformes: [], mutuelles: ["Mercer"] }, cartes)?.plateforme, "Mercer Pro Santé");
  // Une plateforme nommée l'emporte sur la mutuelle : demande faite sur Almerys pour la mutuelle « Mercer »
  assert.equal(regleFacturationPortail({ plateformes: ["Almerys"], mutuelles: ["Mercer"] }, cartes), null);
});

test("lecture des cartes : seulement celles qui ont le réglage, avec le nom ; erreur de lecture = null (rien ne change)", async () => {
  const db = (erreur = false) => ({
    from: (table: string) => {
      const r = table === "cartes_catalogue"
        ? { data: [{ plateforme_id: MERCER, reponses: { facturation_portail: OPTICIEN } }, { plateforme_id: "p-viamedis", reponses: { canal: "x" } }], error: erreur ? { message: "x" } : null }
        : { data: [{ id: MERCER, nom: "Mercer Pro Santé" }], error: null };
      const q = { select: () => q, not: () => q, is: () => q, then: (ok: (v: unknown) => unknown) => Promise.resolve(r).then(ok) };
      return q;
    },
  });
  assert.deepEqual(await chargerFacturationPortail(db()), [{ plateforme_id: MERCER, nom: "Mercer Pro Santé", reponses: { facturation_portail: OPTICIEN } }]);
  assert.equal(await chargerFacturationPortail(db(true)), null);
});

// ---------------------------------------------------------------------------------------------------------------
// Point 2 : la mission de facturation d'une plateforme réglée « opticien »
// ---------------------------------------------------------------------------------------------------------------
const REGLE: ReglePortail = { par: "opticien", plateforme: "Mercer Pro Santé", noms: ["Mercer Pro Santé", "Mercer"] };
const BASE = instructionsSavoir({ titre: "Facturation · Vente prête à facturer", procedure: "1. Facturer dans MyEasy\n2. Facturer sur le portail Mercer", contexte: "Client : CLIENT FICTIF", source: "dossier" });

test("consigne : faire la facture dans le logiciel, relever les valeurs, ne pas facturer sur le portail, terminer", () => {
  const c = consigneFacturationPortail(REGLE);
  assert.match(c, /^CONSIGNE PRIORITAIRE — facturation sur le portail « Mercer Pro Santé »/);
  assert.match(c, /facture dans le logiciel/);
  assert.match(c, /Tu ne factures JAMAIS sur ce portail/);
  assert.match(c, /numéro d'accord/);
  assert.match(c, /date de délivrance est la date de la facture/i);
  assert.match(c, /montant pris en charge/);
  assert.match(c, /terminer_mission/);
  assert.match(c, /n'invente rien/);
  assert.doesNotMatch(c, /identifiant|mot de passe/i);
});

test("instructions : consigne en tête, une seule fois, retirée si la règle change, placée après le bloc de reprise", () => {
  const avec = instructionsAvecFacturationPortail(BASE, REGLE);
  assert.ok(avec.startsWith("CONSIGNE PRIORITAIRE"));
  assert.ok(avec.endsWith(BASE));
  // Rejouable : relue à chaque relance, jamais en double
  assert.equal(instructionsAvecFacturationPortail(avec, REGLE), avec);
  assert.equal(avec.split("CONSIGNE PRIORITAIRE").length, 2);
  // Réglage revenu à « Miya facture » : la consigne disparaît, le reste est intact
  assert.equal(instructionsAvecFacturationPortail(avec, null), BASE);
  assert.equal(instructionsAvecFacturationPortail(BASE, null), BASE);
  assert.equal(instructionsAvecFacturationPortail(null, null), "");
  // Reprise : le bloc de reprise reste en tête (et n'est pas ajouté deux fois), la consigne juste après
  const reprise = instructionsAvecFacturationPortail(instructionsDeReprise(avec), REGLE);
  assert.ok(reprise.startsWith(BLOC_REPRISE));
  assert.equal(instructionsDeReprise(reprise), reprise);
  assert.ok(reprise.indexOf("CONSIGNE PRIORITAIRE") > reprise.indexOf(BLOC_REPRISE));
  assert.equal(reprise.split("CONSIGNE PRIORITAIRE").length, 2);
  assert.ok(reprise.endsWith(BASE));
  const repriseSansConsigne = instructionsAvecFacturationPortail(instructionsDeReprise(BASE), REGLE);
  assert.ok(repriseSansConsigne.startsWith(`${BLOC_REPRISE}\n\nCONSIGNE PRIORITAIRE`));
});

test("règle de la mission : donnees.facturation_portail, sinon relue dans la consigne ; rien sinon", () => {
  assert.deepEqual(regleDeMission({ facturation_portail: REGLE }), REGLE);
  assert.deepEqual(regleDeMission({ facturation_portail: { par: "opticien", plateforme: "Mercer" } }), { par: "opticien", plateforme: "Mercer", noms: ["Mercer"] });
  assert.deepEqual(regleDeMission({}, instructionsAvecFacturationPortail(BASE, REGLE)), { par: "opticien", plateforme: "Mercer Pro Santé", noms: ["Mercer Pro Santé"] });
  assert.equal(regleDeMission({}, BASE), null);
  assert.equal(regleDeMission(null), null);
  assert.equal(regleDeMission({ facturation_portail: { par: "miya", plateforme: "Mercer" } }), null);
  // Données de la mission : règle ajoutée, remplacée ou retirée, le reste gardé ; rien à écrire si elle n'a pas changé
  const d = { savoir_faire_id: "x", vente: { choix: "facturer" } };
  assert.deepEqual(donneesAvecReglePortail(d, REGLE), { ...d, facturation_portail: REGLE });
  assert.equal(donneesAvecReglePortail({ ...d, facturation_portail: { noms: REGLE.noms, plateforme: REGLE.plateforme, par: "opticien" } }, REGLE), null);
  assert.deepEqual(donneesAvecReglePortail({ ...d, facturation_portail: REGLE }, null), d);
  assert.equal(donneesAvecReglePortail(d, null), null);
});

test("garde-fou : seulement sur le site de la plateforme, jamais dans le logiciel ni la messagerie", () => {
  const mercer = { nom: "Mercer", type: "portail_mutuelle", url: "https://prosante.mercernet.fr/login" };
  assert.equal(surSiteDeLaPlateforme(mercer, "https://prosante.mercernet.fr/pec/123", REGLE), true);
  assert.equal(surSiteDeLaPlateforme({ nom: "Portail tiers payant", type: "portail_mutuelle", url: "https://prosante.mercernet.fr" }, "", REGLE), true);
  // Accès « à trouver » (recherche) : la page ouverte est celle de Mercer
  assert.equal(surSiteDeLaPlateforme({ nom: "Recherche", type: "portail_mutuelle", url: "https://www.google.com/search?q=x" }, "https://prosante.mercernet.fr/x", REGLE), true);
  assert.equal(surSiteDeLaPlateforme({ nom: "Mercer Pro Santé", type: "portail_mutuelle", url: "" }, "", REGLE), true);
  // Le logiciel et la messagerie : la facture s'y fait et s'y envoie comme avant
  assert.equal(surSiteDeLaPlateforme({ nom: "MyEasy", type: "logiciel", url: "https://myeasy.fr" }, "https://myeasy.fr/factures", REGLE), false);
  assert.equal(surSiteDeLaPlateforme({ nom: "Gmail", type: "email", url: "https://mail.google.com" }, "https://mail.google.com", REGLE), false);
  // Mercer atteint par un lien ou un onglet ouvert depuis le logiciel (le « site » reste le logiciel) : garde-fou actif
  assert.equal(surSiteDeLaPlateforme({ nom: "MyEasy", type: "logiciel", url: "https://myeasy.fr" }, "https://prosante.mercernet.fr", REGLE), true);
  assert.equal(surSiteDeLaPlateforme({ nom: "Gmail", type: "email", url: "https://mail.google.com" }, "https://prosante.mercernet.fr/pec", REGLE), true);
  // Une autre plateforme de la mission
  assert.equal(surSiteDeLaPlateforme({ nom: "Almerys", type: "portail_mutuelle", url: "https://www.almerys.com" }, "https://www.almerys.com/pec", REGLE), false);
  assert.equal(surSiteDeLaPlateforme(mercer, "https://prosante.mercernet.fr", null), false);
});

test("boutons de facturation reconnus (Mercer : « Facturer PEC » puis la confirmation) ; consulter reste permis", () => {
  for (const b of ["Facturer", "Facturer PEC", "FACTURER LA PEC", "Valider la facture", "Transmettre la facture", "Envoyer la facture",
    "Déposer la facture", "Enregistrer la facturation", "Facturez", "Oui, facturer", "Valider et imprimer la facture",
    "Transmettre et voir la facture"]) assert.equal(estBoutonFacturationPortail(b), true, b);
  // « Voulez-vous réellement facturer cette PEC ? » : la confirmation est refusée aussi
  for (const b of ["Oui", "OK", "Confirmer", "Valider"]) {
    assert.equal(estBoutonFacturationPortail(b, "Voulez-vous réellement facturer cette PEC ?"), true, b);
    assert.equal(estBoutonFacturationPortail(b, "Demande de PEC — Visualiser la demande"), false, `${b} hors facturation`);
  }
  for (const b of ["Visualiser la demande", "Demande de PEC", "Rechercher", "Factures", "Mes factures", "Voir la facture",
    "Télécharger la facture", "Imprimer", "Annuler", "Rechercher les PEC à facturer", "Se connecter", "Détail de la facture", ""]) {
    assert.equal(estBoutonFacturationPortail(b), false, b);
  }
  assert.equal(estBoutonFacturationPortail(null), false);
});

test("messages : clairs pour l'IA et pour l'opticien, sans identifiant", () => {
  const ia = messageRefusFacturationPortail(REGLE, "Facturer PEC");
  assert.match(ia, /« Mercer Pro Santé » est facturée par l'opticien/);
  assert.match(ia, /termine la mission avec les valeurs relevées/);
  assert.match(ia, /terminer_mission/);
  assert.match(journalRefusFacturationPortail(REGLE, "Facturer PEC"), /« Facturer PEC » non cliqué : sur Mercer Pro Santé, c'est vous qui facturez/);
});

test("valeurs relevées : n° d'accord, date de délivrance, montant ; jamais inventées", () => {
  const resume = "Facture n°7738 émise le 22/12/2026 dans le logiciel, non facturée sur Mercer Pro Santé (à facturer par l'opticien). " +
    "Accord de prise en charge n° 2026-77812. Date de délivrance 22/12/2026. Montant pris en charge 245,50 €";
  assert.deepEqual(valeursPortail({ succes: true, numero: "7738", resume, montant_accorde: null }, REGLE),
    { plateforme: "Mercer Pro Santé", accord: "2026-77812", date_delivrance: "2026-12-22", montant: 245.5 });
  // montant_accorde rendu par terminer_mission
  assert.equal(valeursPortail({ resume, montant_accorde: 300 }, REGLE).montant, 300);
  // Date de délivrance non dite : celle de la facture (règle de l'opticienne) ; rien du tout : vide
  assert.equal(valeursPortail({ resume: "Facture n°7738 émise le 21/12/2026." }, REGLE).date_delivrance, "2026-12-21");
  assert.deepEqual(valeursPortail({ resume: "Facture n°7738 faite. Accord de prise en charge n° non relevé. Date de délivrance non relevé. Montant pris en charge non relevé." }, REGLE),
    { plateforme: "Mercer Pro Santé", accord: "", date_delivrance: "", montant: null });
  assert.deepEqual(valeursPortail(null, REGLE), { plateforme: "Mercer Pro Santé", accord: "", date_delivrance: "", montant: null });
  assert.equal(valeursPortail({ resume: "Montant pris en charge 1 200,00 €." }, REGLE).montant, 1200);
  // Autres façons d'écrire le n° d'accord
  assert.equal(valeursPortail({ resume: "Numéro d'accord : 2026-889." }, REGLE).accord, "2026-889");
  assert.equal(valeursPortail({ resume: "N° d’accord de prise en charge : 778899" }, REGLE).accord, "778899");
  assert.equal(valeursPortail({ resume: "Accord de PEC n°AB-12." }, REGLE).accord, "AB-12");
  assert.equal(valeursPortail({ resume: "Accord de prise en charge n° 2026 123456. Date de délivrance 22/12/2026." }, REGLE).accord, "2026 123456");
  assert.equal(valeursPortail({ resume: "Accord n° 778899 22/12/2026" }, REGLE).accord, "778899");
  // Jamais le n° de facture ni une date prise pour un accord ou un montant
  assert.equal(valeursPortail({ resume: "PEC accordée : facture n°7738 émise le 22/12/2026" }, REGLE).accord, "");
  assert.equal(valeursPortail({ resume: "Montant pris en charge non lu, date 22/12/2026" }, REGLE).montant, null);
  assert.equal(valeursPortail({ resume: "Montant pris en charge : 300,00 €" }, REGLE).montant, 300);
});

test("fin de mission : la facture est retrouvée et enregistrée « à facturer par l'opticien », avec les valeurs du portail", () => {
  const resume = "Facture n°7738 émise le 22/12/2026 dans le logiciel, non facturée sur Mercer Pro Santé (à facturer par l'opticien). " +
    "Accord de prise en charge n° 77812. Date de délivrance 22/12/2026. Montant pris en charge 245,50 €";
  const m: MissionLueFacture = {
    id: "m1", owner_id: "o1", dossier_id: "d1", statut: "terminee", type: "executer_savoir_faire", titre: "Facturation · Vente prête à facturer",
    savoir_faire_id: PARCOURS.facturer, resultat: { succes: true, numero: "7738", resume, montant_accorde: null, statut_pec: null },
    facturation_portail: REGLE, updated_at: "2026-12-22T15:00:00Z",
  };
  // Le compte rendu demandé par la consigne fait reconnaître le numéro de facture et sa date
  assert.equal(numeroFactureDeMission(m), "7738");
  assert.equal(dateEmissionDeMission(m), "2026-12-22");
  const [r] = facturesRetrouvees([m], []);
  assert.deepEqual(r.portail, { plateforme: "Mercer Pro Santé", accord: "77812", date_delivrance: "2026-12-22", montant: 245.5 });
  const ligne = ligneFactureLogiciel("o1", { dossierId: "d1", numero: r.numero, date: r.date, missionId: r.missionId, par: "robot", portail: r.portail }, "CLIENT FICTIF");
  assert.equal(ligne.details.envoi_mutuelle, "a_faire");
  assert.equal(ligne.details.transmission, "portail_opticien");
  assert.deepEqual(ligne.details.portail, r.portail);
  assert.equal(ligne.echeance, null); // ni retard ni relance avant que l'opticien ait facturé
  // Une mission sans la règle : enregistrement d'avant, sans rien de plus
  const [avant] = facturesRetrouvees([{ ...m, facturation_portail: null }], []);
  assert.equal(avant.portail, undefined);
  assert.equal("transmission" in ligneFactureLogiciel("o1", { dossierId: "d1", numero: "7738", date: "2026-12-22", par: "robot" }, "X").details, false);
  // La règle lue dans donnees complètes (lecture sans colonne à plat)
  const [complet] = facturesRetrouvees([{ ...m, facturation_portail: undefined, donnees: { facturation_portail: REGLE } }], []);
  assert.equal(complet.portail?.plateforme, "Mercer Pro Santé");
});

test("consigne seulement pour une mission qui facture : un suivi, une annulation ou une commande d'une vente « À facturer » ne la reçoit pas", () => {
  const vente = { choix: "facturer" };
  for (const [nom, parcours] of [["suivi des paiements", PARCOURS.suivi_paiements], ["annulation", PARCOURS.annuler_pec], ["commande", PARCOURS.commander]] as const) {
    const m = { type: "executer_savoir_faire", titre: nom, donnees: { savoir_faire_id: parcours, vente } };
    // La lecture du robot compte ces missions comme des facturations (choix de la vente gardé) ; celle du site, non
    assert.equal(estMissionDeFacturation(m), true, nom);
    assert.equal(estMissionFacturation(m), false, nom);
    // À la reprise : rien à relire, et une règle déjà écrite est retirée
    assert.equal(portailALaReprise({ ...m, dossier_id: "d1" }), null, nom);
    assert.equal(portailALaReprise({ ...m, dossier_id: "d1", donnees: { ...m.donnees, facturation_portail: REGLE } }), "retirer", nom);
    assert.equal(portailALaReprise({ ...m, dossier_id: "d1", instructions: instructionsAvecFacturationPortail("Procédure", REGLE) }), "retirer", nom);
  }
  const facturation = { type: "executer_savoir_faire", titre: "Facturation · Vente prête à facturer", donnees: { savoir_faire_id: PARCOURS.facturer } };
  assert.equal(portailALaReprise({ ...facturation, dossier_id: "d1" }), "relire");
  assert.equal(portailALaReprise({ type: "facturer_logiciel", dossier_id: "d1" }), "relire");
  assert.equal(portailALaReprise({ ...facturation, dossier_id: null }), null);
  // Retirer la consigne rend le texte d'avant
  assert.equal(instructionsAvecFacturationPortail(instructionsAvecFacturationPortail("Procédure", REGLE), null), "Procédure");
});

test("tâche prévue lancée par l'opticien : la consigne mise en tête survit à la réécriture des autorisations du jour", async () => {
  const { remplacerAutorisations } = await import("../lib/tache-mission");
  const avant = instructionsSavoir({ titre: "Vente prête à facturer", procedure: "1. Facturer dans MyEasy", autorisations: ["- Facturer : seule."] });
  const parti = remplacerAutorisations(instructionsAvecFacturationPortail(avant, REGLE), ["- Facturer : valider d'abord."]);
  assert.ok(parti.startsWith(consigneFacturationPortail(REGLE)));
  assert.match(parti, /Facturer : valider d'abord\./);
  assert.doesNotMatch(parti, /Facturer : seule\./);
  assert.deepEqual(regleDeMission({}, parti)?.plateforme, "Mercer Pro Santé");
  // Réglage revenu à « Miya » : la consigne est retirée, les autorisations restent celles du jour
  const sans = remplacerAutorisations(instructionsAvecFacturationPortail(parti, null), ["- Facturer : seule."]);
  assert.equal(sans, avant);
});
