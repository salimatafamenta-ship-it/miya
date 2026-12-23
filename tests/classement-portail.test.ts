// Classement « À facturer sur les plateformes » (demande du 23/12) : la décision pure partagée par l'enregistrement, la
// fin de mission, le rattrapage et les contrôles ; l'accord comparé à la facture ; la carte du tableau de bord.
// Noms d'organismes et numéros inventés ; aucune base.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decisionClassement, declassement, factureAClasser, factureClassee, ficheDeLaRegle, majClassement, modeFacturation, noteClassement, nomsPourRegle,
  organismeDuDossier, plateformesVia, type FactureAClasser, type FicheCatalogue, type MissionDuDossier,
} from "../lib/classement-portail";
import { mentionAccord, montantAccordeDuDossier, montantLu, partMutuelleFacture } from "../lib/accord-facture";
import { regleFacturationPortail, type CarteFacturationPortail } from "../lib/facturation-portail";
import { facturesDuTableau, texteADeposer } from "../lib/tableau-factures";
import { plateformeAFacturer } from "../lib/facture-logiciel";
import { prochaineAction, etatDuDossier } from "../lib/fiche-dossier";

const OPTICIEN = "L'opticien facture lui-même sur le portail";
const facture = (p: Partial<FactureAClasser> = {}, details: Record<string, unknown> = {}): FactureAClasser => ({
  id: "f1", owner_id: "o1", dossier_id: "d1", numero: "7701", statut: "emise", date_emission: "2026-12-20", echeance: null, part_mutuelle: 120,
  details: { source: "logiciel", numero_logiciel: "7701", envoi_mutuelle: "a_faire", enregistree_par: "robot", mission_id: "m1", ...details }, ...p,
});
const mission = (p: Partial<MissionDuDossier> = {}): MissionDuDossier => ({
  id: "m1", owner_id: "o1", dossier_id: "d1", statut: "terminee", type: "executer_savoir_faire", titre: "Facturation · Vente prête à facturer", ...p,
});
const FICHES: FicheCatalogue[] = [
  { id: "pa", genre: "plateforme", nom: "Plateforme Alpha", reponses: { facturation_portail: OPTICIEN } },
  { id: "pb", genre: "plateforme", nom: "Plateforme Beta", reponses: { reglement: "Automatiquement après télétransmission" } },
  { id: "pc", genre: "plateforme", nom: "Plateforme Gamma", reponses: { reglement: "En déposant la facture sur le portail" } },
  { id: "ma", genre: "mutuelle", nom: "Mutuelle Une", reponses: { via: "Plateforme Alpha" } },
  { id: "mb", genre: "mutuelle", nom: "Mutuelle Deux", reponses: { via: "Son propre portail", facturation_portail: OPTICIEN }, url: "https://pro.mutuelle-deux.example" },
  { id: "mc", genre: "mutuelle", nom: "Mutuelle Trois", reponses: { via: "Plateforme Beta ; Plateforme Gamma" } },
  { id: "md", genre: "mutuelle", nom: "Mutuelle Quatre", reponses: { via: "Plateforme Gamma" } },
];
const CARTES: CarteFacturationPortail[] = [
  { plateforme_id: "pa", nom: "Plateforme Alpha", reponses: { facturation_portail: OPTICIEN } },
  { mutuelle_id: "mb", nom: "Mutuelle Deux", reponses: { facturation_portail: OPTICIEN }, url: "https://pro.mutuelle-deux.example" },
];
/** La décision telle que le passage la prend : règle avec la plateforme de la mutuelle (via), organisme, missions. */
function decider(f: FactureAClasser, noms: { plateformes: string[]; mutuelles: string[] }, missions: MissionDuDossier[] = [mission()]) {
  const regle = regleFacturationPortail(nomsPourRegle(noms, FICHES), CARTES);
  return decisionClassement(f, { regle, ficheRegle: regle ? ficheDeLaRegle(regle, CARTES) : null, organisme: organismeDuDossier(noms, FICHES), missions });
}

test("seules les factures faites dans le logiciel, émises, envoi à faire et pas encore classées sont à examiner", () => {
  assert.equal(factureAClasser(facture()), true);
  assert.equal(factureAClasser(facture({}, { source: undefined, numero_logiciel: "7701" })), true);
  assert.equal(factureAClasser(facture({ statut: "brouillon" })), false);
  assert.equal(factureAClasser(facture({ statut: "annulee" })), false);
  assert.equal(factureAClasser(facture({ statut: "payee" })), false);
  assert.equal(factureAClasser(facture({}, { envoi_mutuelle: "envoyee" })), false);
  assert.equal(factureAClasser(facture({}, { transmission: "portail_opticien" })), false);
  assert.equal(factureAClasser(facture({}, { source: "miya", numero_logiciel: "" })), false);
});

test("plateforme du dossier réglée « l'opticien facture lui-même » : classée sur cette plateforme, avec sa fiche", () => {
  const d = decider(facture(), { plateformes: ["Plateforme Alpha"], mutuelles: ["Mutuelle Une"] });
  assert.deepEqual(d, { classer: true, plateforme: "Plateforme Alpha", fiche: "p:pa", raison: "opticien" });
});

test("dossier qui ne nomme que la mutuelle : la plateforme par laquelle elle passe (réponse « via ») décide", () => {
  const d = decider(facture(), { plateformes: [], mutuelles: ["Mutuelle Une"] });
  assert.equal(d.classer && d.plateforme, "Plateforme Alpha");
  // Mutuelle qui a son propre portail réglé « opticien » et qui n'accepte pas les robots
  const s = decider(facture(), { plateformes: [], mutuelles: ["Mutuelle Deux"] });
  assert.deepEqual(s, { classer: true, plateforme: "Mutuelle Deux", fiche: "m:mb", raison: "sans_robot" });
});

test("un arrêt de mission n'est jamais une raison : c'est à Miya de reprendre et de déposer", () => {
  for (const statut of ["echec", "besoin_humain", "annulee", "terminee"]) {
    const d = decider(facture(), { plateformes: ["Plateforme Gamma"], mutuelles: [] }, [mission({ statut })]);
    assert.equal(d.classer, false, statut);
  }
  const d = decider(facture(), { plateformes: ["Plateforme Gamma"], mutuelles: [] }, [mission({ statut: "echec" })]);
  assert.match(!d.classer ? d.motif : "", /mission arrêtée/);
});

test("préparée par Miya sans envoyer, sur un portail : classée « préparée », jamais pendant qu'une mission est en route", () => {
  const preparee = mission({ sans_envoi: true });
  const d = decider(facture(), { plateformes: ["Plateforme Gamma"], mutuelles: [] }, [preparee]);
  assert.deepEqual(d, { classer: true, plateforme: "Plateforme Gamma", fiche: "p:pc", raison: "preparee" });
  // Une facturation du dossier en route : rien
  const enRoute = decider(facture(), { plateformes: ["Plateforme Gamma"], mutuelles: [] }, [preparee, mission({ id: "m2", statut: "en_cours" })]);
  assert.equal(enRoute.classer, false);
  // Télétransmission : pas de portail où déposer
  const tele = decider(facture(), { plateformes: ["Plateforme Beta"], mutuelles: [] }, [preparee]);
  assert.equal(tele.classer, false);
  // Mutuelle qui passe par plusieurs plateformes : Miya ne choisit pas
  const plusieurs = decider(facture(), { plateformes: [], mutuelles: ["Mutuelle Trois"] }, [preparee]);
  assert.equal(plusieurs.classer, false);
  // Mutuelle qui passe par une seule plateforme à portail
  const via = decider(facture(), { plateformes: [], mutuelles: ["Mutuelle Quatre"] }, [preparee]);
  assert.equal(via.classer && via.plateforme, "Plateforme Gamma");
});

test("« Préparer sans envoyer » choisi dans la vente compte aussi", async () => {
  const { MODE_SANS_ENVOI } = await import("../lib/vente");
  const d = decider(facture(), { plateformes: ["Plateforme Gamma"], mutuelles: [] }, [mission({ vente_mode: MODE_SANS_ENVOI })]);
  assert.equal(d.classer, true);
});

test("comment l'organisme se facture, d'après sa fiche", () => {
  assert.equal(modeFacturation({ facturation_portail: "Miya facture sur le portail" }), "portail");
  assert.equal(modeFacturation({ reglement: "En déposant la facture sur le portail" }), "portail");
  assert.equal(modeFacturation({ reglement: "Automatiquement après télétransmission" }), "autre");
  assert.equal(modeFacturation({ reglement: "En envoyant la facture par email" }), "autre");
  assert.equal(modeFacturation({ reglement: "Autre", facturation: "Dépôt de la facture et de l'accord" }), "portail");
  assert.equal(modeFacturation({}), null);
  assert.deepEqual(plateformesVia({ via: "Plateforme Alpha ; Son propre portail" }), { plateformes: ["Plateforme Alpha"], propre: true, selon: false });
});

test("classement : transmission, plateforme et fiche écrites, montants, numéro et envoi intacts, échéance retirée", () => {
  const f = facture({ echeance: "2027-01-20" }, { portail: { accord: "", montant: 98.5 } });
  const maj: { echeance: null; details: Record<string, unknown> } = majClassement(f, { classer: true, plateforme: "Plateforme Alpha", fiche: "p:pa", raison: "opticien" }, { accord: "AC-0001", quand: "2026-12-23T18:00:00.000Z" });
  assert.equal(maj.echeance, null);
  assert.equal(maj.details.transmission, "portail_opticien");
  assert.deepEqual(maj.details.portail, { accord: "AC-0001", montant: 98.5, plateforme: "Plateforme Alpha", fiche: "p:pa", date_delivrance: "2026-12-20" });
  assert.equal(maj.details.envoi_mutuelle, "a_faire");
  assert.equal(maj.details.numero_logiciel, "7701");
  assert.equal(Object.keys(maj).sort().join(","), "details,echeance");
  // Elle entre dans la liste (même règle que la page) et la fiche du dossier dit quoi faire
  const classee = { ...f, details: maj.details };
  assert.equal(factureClassee(classee), true);
  assert.equal(plateformeAFacturer(classee), "Plateforme Alpha");
  assert.equal(prochaineAction({ etape: "facture", factures: [classee] }).texte, "Facturer la facture n° 7701 sur Plateforme Alpha.");
  assert.match(etatDuDossier({ etape: "facture", type: "Lunettes", champs: {}, factures: [classee] } as Parameters<typeof etatDuDossier>[0]), /à facturer sur Plateforme Alpha/);
});

test("une seule note, qui dit où et pourquoi, et l'écart avec l'accord", () => {
  const note = noteClassement("7701", { classer: true, plateforme: "Plateforme Alpha", fiche: null, raison: "opticien" }, { texte: "Écart de 1,50 € avec l'accord", ecart: 1.5 });
  assert.equal(note, "Facture n° 7701 : à déposer par vous sur Plateforme Alpha (la fiche de ce portail dit que c'est vous qui facturez). Elle est dans « À facturer sur les plateformes ». Écart de 1,50 € avec l'accord.");
});

test("envoi confié à Miya après la préparation : la facture sort de la liste pendant que Miya dépose", () => {
  const classee = facture({}, { transmission: "portail_opticien", portail: { plateforme: "Plateforme Gamma" }, classement: { raison: "preparee", par: "miya", note: true } });
  assert.equal(declassement(classee, [mission({ sans_envoi: true })], "t"), null);
  const d = declassement(classee, [mission({ statut: "en_attente", sans_envoi: null })], "t");
  assert.ok(d);
  assert.equal(d.transmission, undefined);
  assert.equal(d.portail, undefined);
  assert.equal((d.classement as Record<string, unknown>).note, true);
  // Une facture classée par la règle de la fiche ne sort jamais
  assert.equal(declassement(facture({}, { transmission: "portail_opticien", classement: { raison: "opticien", par: "miya" } }), [mission({ statut: "en_attente" })], "t"), null);
});

// ---------------------------------------------------------------- Accord = facture (au centime)

test("accord = facture : égal au centime, écart dit, montant inconnu à vérifier", () => {
  assert.equal(mentionAccord(120, 120), null);
  assert.equal(mentionAccord(120, 120.004), null);
  assert.deepEqual(mentionAccord(120, 118.5), { texte: "Écart de 1,50 € avec l'accord", ecart: -1.5 });
  assert.deepEqual(mentionAccord(null, 120), { texte: "montant à vérifier", ecart: null });
  assert.deepEqual(mentionAccord(120, null), { texte: "montant à vérifier", ecart: null });
  assert.equal(montantLu("1 200,50 €"), 1200.5);
  assert.equal(montantLu("abc"), null);
  assert.equal(partMutuelleFacture({ part_mutuelle: 0, details: { portail: { montant: 80 } } }), 80);
  const pecs = [
    { statut: "accordee", montant_accorde: 90, plateforme: "Plateforme Beta", created_at: "2026-12-02" },
    { statut: "accordee", montant_accorde: 120, plateforme: "Plateforme Alpha", created_at: "2026-12-01" },
    { statut: "refusee", montant_accorde: 300, plateforme: "Plateforme Alpha", created_at: "2026-12-03" },
  ];
  assert.equal(montantAccordeDuDossier(pecs, {}, (p) => p.plateforme === "Plateforme Alpha"), 120);
  assert.equal(montantAccordeDuDossier(pecs, {}), 90);
  assert.equal(montantAccordeDuDossier([], { montant_accorde: "75,20" }), 75.2);
});

// ---------------------------------------------------------------- Tableau de bord

test("tableau de bord : pas de paiement attendu avant le dépôt ; les factures à déposer sont comptées à part", () => {
  const factures = [
    { statut: "emise", montant_ttc: 400, montant_paye: 0, part_mutuelle: 150, details: { envoi_mutuelle: "envoyee" } },
    { statut: "emise", montant_ttc: 300, montant_paye: 0, part_mutuelle: 120, details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Plateforme Alpha" } } },
    { statut: "en_retard", montant_ttc: 200, montant_paye: 0, part_mutuelle: 0, details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Plateforme Alpha" } } },
    { statut: "emise", montant_ttc: 100, montant_paye: 0, part_mutuelle: 50, details: { envoi_mutuelle: "a_faire" } },
    { statut: "payee_partiel", montant_ttc: 250, montant_paye: 50, part_mutuelle: 0, details: {} },
  ];
  const { attente, aDeposer } = facturesDuTableau(factures);
  assert.equal(attente.length, 2);
  assert.deepEqual(aDeposer, { nombre: 2, montant: 120, sansMontant: 1 });
  const espaces = (t: string) => t.replace(/\s/g, " ");
  assert.equal(espaces(texteADeposer(aDeposer)), "À déposer sur les plateformes : 2 factures · 120,00 € (1 montant à vérifier)");
  assert.equal(espaces(texteADeposer({ nombre: 1, montant: 0, sansMontant: 1 })), "À déposer sur les plateformes : 1 facture (1 montant à vérifier)");
});
