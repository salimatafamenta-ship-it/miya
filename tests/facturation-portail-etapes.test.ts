// Plateformes où l'opticien facture lui-même (Mercer Pro Santé) : les deux étapes affichées et les deux boutons de la
// fiche du dossier. Tests GRATUITS : aucun appel à l'IA, aucun site, aucune base.
import test from "node:test";
import assert from "node:assert/strict";
import { ETAPE_LIBELLE } from "../lib/dossiers";
import {
  envoiEnregistre, envoiMutuelle, FACTURE_PAS_ENVOYEE, libelleAFacturerSur, libelleEtapeDossier, libelleFactureNonEnvoyee,
  libellesFactureNonEnvoyee, ligneFactureLogiciel, noteEnvoi, passageSurPlateforme, peutPasserSurPlateforme, plateformeAFacturer,
} from "../lib/facture-logiciel";
import { detailsAvecPortail, emissionDe } from "../lib/facture-emission";
import { lignesFactures } from "../lib/contexte-dossier";
import { accordPropose, plateformeProposee, portailSaisi, type CarteFacturationPortail } from "../lib/facturation-portail";

const MERCER = "c15f083f-e90b-4656-9105-000a731d8d09";
const cartes: CarteFacturationPortail[] = [{ plateforme_id: MERCER, nom: "Mercer Pro Santé", reponses: { facturation_portail: "L'opticien facture lui-même sur le portail" } }];
const portail = { plateforme: "Mercer Pro Santé", accord: "AC-778", date_delivrance: "2026-12-22", montant: 300 };
const aFacturer = { statut: "emise", details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail } };

test("Trois libellés bien distincts pour un dossier facturé", () => {
  // Étape 1 faite, étape 2 à faire par l'opticien
  assert.equal(libelleEtapeDossier("facture", ETAPE_LIBELLE, [aFacturer]), "Facturé sur le logiciel · à facturer sur Mercer Pro Santé");
  assert.equal(libelleAFacturerSur("Mercer Pro Santé"), "Facturé sur le logiciel · à facturer sur Mercer Pro Santé");
  // Envoi par e-mail pas encore fait : l'existant
  assert.equal(libelleEtapeDossier("facture", ETAPE_LIBELLE, [{ statut: "emise", details: { envoi_mutuelle: "a_faire" } }]), FACTURE_PAS_ENVOYEE);
  // Étape 2 faite : « Facturé · attente paiement »
  const faite = { statut: "emise", details: { ...aFacturer.details, envoi_mutuelle: "envoyee", envoyee_le: "2026-12-23" } };
  assert.equal(libelleEtapeDossier("facture", ETAPE_LIBELLE, [faite]), "Facturé · attente paiement");
  // Le portail passe avant l'e-mail quand le dossier a les deux ; une facture annulée ne compte pas
  assert.equal(libelleFactureNonEnvoyee([{ statut: "emise", details: { envoi_mutuelle: "a_faire" } }, aFacturer]), libelleAFacturerSur("Mercer Pro Santé"));
  assert.equal(libelleFactureNonEnvoyee([{ ...aFacturer, statut: "annulee" }]), null);
  assert.equal(libelleFactureNonEnvoyee([{ statut: "emise", details: {} }]), null);
  // Plateforme sans nom gardé : un libellé quand même lisible
  assert.equal(plateformeAFacturer({ statut: "emise", details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien" } }), "la plateforme");
  assert.equal(plateformeAFacturer({ statut: "brouillon", details: aFacturer.details }), null);
  assert.equal(plateformeAFacturer({ statut: "emise", details: { envoi_mutuelle: "a_faire" } }), null);
});

test("Ligne « Envoi » et note de la conversation : plateforme ou e-mail", () => {
  assert.equal(envoiMutuelle(aFacturer.details)?.valeur, "À facturer par vous sur Mercer Pro Santé");
  assert.equal(envoiMutuelle({ ...aFacturer.details, envoi_mutuelle: "envoyee", envoyee_le: "2026-12-23" })?.valeur, "Facturé sur Mercer Pro Santé le 23/12/2026");
  assert.equal(envoiMutuelle({ envoi_mutuelle: "a_faire" })?.valeur, "Pas encore envoyée à la mutuelle");
  assert.equal(noteEnvoi("7738", "2026-12-23", aFacturer.details), "Facturé sur Mercer Pro Santé par l'opticien le 23/12/2026 (facture n°7738).");
  assert.equal(noteEnvoi("7709", "2026-12-23", { envoi_mutuelle: "a_faire" }), "Facture n°7709 envoyée à la mutuelle le 23/12/2026 (indiqué par l'opticien).");
});

test("Étape 2 « Facturé sur <Plateforme> » : même effet que l'envoi à la mutuelle", () => {
  const e = envoiEnregistre(aFacturer, "2026-12-23");
  assert.ok(!("erreur" in e));
  assert.equal(e.echeance, "2027-01-22");
  // Ce qu'il fallait saisir sur le portail est gardé
  assert.deepEqual(e.details.portail, portail);
  assert.equal(e.details.transmission, "portail_opticien");
  assert.equal(e.details.envoi_mutuelle, "envoyee");
  assert.ok("erreur" in envoiEnregistre({ statut: "emise", details: e.details }, "2026-12-24"));
});

test("Bouton « Facturé sur le logiciel, pas sur la plateforme » : plateforme et accord pré-remplis, saisie vérifiée", () => {
  // La plateforme réglée « opticien » que le dossier nomme, avec le nom du catalogue
  assert.equal(plateformeProposee({ plateformes: ["Almerys", "Mercer"], mutuelles: [] }, cartes), "Mercer Pro Santé");
  // Sinon la première plateforme nommée, sinon rien (jamais inventée)
  assert.equal(plateformeProposee({ plateformes: ["Almerys"], mutuelles: [] }, cartes), "Almerys");
  assert.equal(plateformeProposee({ plateformes: [], mutuelles: ["MGEN"] }, cartes), "");
  const pecs = [
    { plateforme: "Mercer Pro Santé", numero_pec: "AC-1", statut: "refusee", created_at: "2026-12-20" },
    { plateforme: "Almerys", numero_pec: "AL-9", statut: "accordee", created_at: "2026-12-21" },
    { plateforme: "Mercer", numero_pec: "AC-778", statut: "accordee", created_at: "2026-12-19" },
  ];
  assert.equal(accordPropose(pecs, "Mercer Pro Santé"), "AC-778");
  assert.equal(accordPropose(pecs.slice(0, 1), "Mercer Pro Santé"), "");
  assert.equal(accordPropose(pecs, ""), "AL-9");
  assert.deepEqual(portailSaisi({ plateforme: " Mercer  Pro Santé ", accord: "", date: "2026-12-22", montant: null }),
    { plateforme: "Mercer Pro Santé", accord: "", date_delivrance: "2026-12-22", montant: null });
  assert.ok("erreur" in portailSaisi({ plateforme: "", accord: "", date: "2026-12-22", montant: null }));
  assert.ok("erreur" in portailSaisi({ plateforme: "Mercer", accord: "x".repeat(81), date: "2026-12-22", montant: null }));
  // La facture enregistrée attend l'étape 2, sans échéance (ni retard ni relance)
  const ligne = ligneFactureLogiciel("o1", { dossierId: "d1", numero: "7738", date: "2026-12-22", montantTtc: 420, partMutuelle: 300, par: "opticien", envoyeeLe: null,
    portail: { plateforme: "Mercer Pro Santé", accord: "AC-778", date_delivrance: "2026-12-22", montant: 300 } }, "CLIENT FICTIF");
  assert.equal(ligne.echeance, null);
  assert.equal(ligne.details.envoi_mutuelle, "a_faire");
  assert.equal(ligne.details.transmission, "portail_opticien");
  assert.equal(plateformeAFacturer({ statut: ligne.statut, details: ligne.details }), "Mercer Pro Santé");
});

test("Listes de dossiers : libellé par dossier, lecture limitée au magasin, rien en cas d'erreur", async () => {
  const filtres: [string, unknown][] = [];
  const lignes = [
    { dossier_id: "d1", statut: "emise", details: aFacturer.details },
    { dossier_id: "d2", statut: "emise", details: { envoi_mutuelle: "a_faire" } },
  ];
  const requete = (erreur: boolean) => {
    const q = {
      select: () => q, in: () => q,
      eq: (c: string, v: unknown) => { filtres.push([c, v]); return q; },
      then: (ok: (r: unknown) => unknown) => ok(erreur ? { data: null, error: { message: "x" } } : { data: lignes, error: null }),
    };
    return q;
  };
  const libelles = await libellesFactureNonEnvoyee({ from: () => requete(false) } as never, "o1", ["d1", "d2", "d1"]);
  assert.equal(libelles.get("d1"), "Facturé sur le logiciel · à facturer sur Mercer Pro Santé");
  assert.equal(libelles.get("d2"), FACTURE_PAS_ENVOYEE);
  assert.ok(filtres.some(([c, v]) => c === "owner_id" && v === "o1"));
  assert.equal((await libellesFactureNonEnvoyee({ from: () => requete(true) } as never, "o1", ["d1"])).size, 0);
});

test("Facture déjà enregistrée « pas encore envoyée » (n°7738) : elle passe « à facturer sur Mercer », sans seconde facture", () => {
  const ancienne = { statut: "emise", details: { origine: "logiciel", numero_logiciel: "7738", envoi_mutuelle: "a_faire", mission_id: "m1" } };
  assert.equal(peutPasserSurPlateforme(ancienne), true);
  const maj = passageSurPlateforme(ancienne, portail);
  assert.ok(!("erreur" in maj));
  // Tout le reste est gardé ; plus d'échéance tant que l'opticien n'a pas facturé sur le portail
  assert.deepEqual(maj, { details: { ...ancienne.details, transmission: "portail_opticien", portail }, echeance: null });
  assert.equal(plateformeAFacturer({ statut: "emise", details: maj.details }), "Mercer Pro Santé");
  // Déjà sur une plateforme, déjà envoyée, brouillon ou annulée : refusé
  for (const f of [aFacturer, { statut: "emise", details: { envoi_mutuelle: "envoyee" } }, { statut: "emise", details: {} },
    { ...ancienne, statut: "brouillon" }, { ...ancienne, statut: "annulee" }]) {
    assert.equal(peutPasserSurPlateforme(f), false);
    assert.ok("erreur" in passageSurPlateforme(f, portail));
  }
});

test("Facture préparée par Miya (« Facturer et télétransmettre ») sur une plateforme réglée « L'opticien » : à facturer sur la plateforme une fois émise", () => {
  const regle = { par: "opticien" as const, plateforme: "Mercer Pro Santé", noms: ["Mercer Pro Santé"] };
  const o = { client_nom: "CLIENT FICTIF", total_ttc: 420, part_mutuelle: 300 };
  const details = detailsAvecPortail(o, regle, "AC-778", null);
  assert.deepEqual(details, { ...o, envoi_mutuelle: "a_faire", transmission: "portail_opticien",
    portail: { plateforme: "Mercer Pro Santé", accord: "AC-778", date_delivrance: "", montant: 300 } });
  // Sans règle : les données d'avant, telles quelles
  assert.equal(detailsAvecPortail(o, null, "", null), o);
  // Montant inconnu : vide, jamais le TTC
  assert.equal((detailsAvecPortail({ total_ttc: 420 }, regle, "", null).portail as { montant: unknown }).montant, null);
  // Émission (numéro du logiciel) : sans échéance, date de délivrance = date de la facture, dans la liste
  const e = emissionDe({ id: "f1", numero: "F-2026-0001", dossier_id: "d1", date_emission: "2026-12-20", echeance: null, details }, "7738", "2026-12-22", "m1");
  assert.equal(e.maj.echeance, null);
  assert.equal((e.maj.details.portail as { date_delivrance: string }).date_delivrance, "2026-12-22");
  assert.equal(plateformeAFacturer({ statut: e.maj.statut, details: e.maj.details }), "Mercer Pro Santé");
  // Facture ordinaire dont l'envoi est noté : l'échéance d'avant, décalée au jour de l'émission
  const ordinaire = emissionDe({ id: "f2", numero: "F-2026-0002", dossier_id: "d1", date_emission: "2026-12-20", echeance: "2027-01-19", details: { ...o, envoi_mutuelle: "envoyee" } }, "7739", "2026-12-22", "m2");
  assert.equal(ordinaire.maj.echeance, "2027-01-21");
  assert.equal(ordinaire.maj.details.portail, undefined);
  // Rien ne dit l'envoi (créée et télétransmise par la mission dans le logiciel) : l'échéance d'avant, décalée au jour
  // de l'émission, jamais « pas encore envoyée » ni à déposer par l'opticien
  const teletransmise = emissionDe({ id: "f3", numero: "F-2026-0003", dossier_id: "d1", date_emission: "2026-12-20", echeance: "2027-01-19", details: { ...o, teletransmission: true } }, "7740", "2026-12-22", "m2");
  assert.equal(teletransmise.maj.echeance, "2027-01-21");
  assert.equal(teletransmise.maj.details.envoi_mutuelle, undefined);
  assert.equal(teletransmise.maj.details.transmission, undefined);
  assert.equal(plateformeAFacturer({ statut: teletransmise.maj.statut, details: teletransmise.maj.details }), null);
});

test("Ce que le robot lit d'une facture à facturer par l'opticien sur la plateforme : ni envoi, ni facturation sur le portail", () => {
  assert.deepEqual(lignesFactures([{ numero: "7738", ...aFacturer }]),
    ["Facture n°7738 déjà faite dans le logiciel (ne jamais la refaire) : à facturer sur Mercer Pro Santé par l'opticien lui-même ; ne l'envoie pas et ne la facture pas sur le portail."]);
  // Envoi par e-mail : comme avant
  assert.deepEqual(lignesFactures([{ numero: "7739", statut: "emise", details: { envoi_mutuelle: "a_faire" } }]),
    ["Facture n°7739 déjà faite dans le logiciel (ne jamais la refaire) : pas encore envoyée à la mutuelle."]);
  // Étape 2 faite : « déjà envoyée »
  assert.match(lignesFactures([{ numero: "7738", statut: "emise", details: { ...aFacturer.details, envoi_mutuelle: "envoyee" } }])[0], /déjà envoyée/);
});
