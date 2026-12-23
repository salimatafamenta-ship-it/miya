// Classement « À facturer sur les plateformes » (demande du 23/12, précision de 19h20) : la décision pure partagée par
// l'enregistrement, la fin de mission, le rattrapage et les contrôles ; l'accord comparé à la facture ; la carte du
// tableau de bord. Seules raisons d'entrer dans la liste : la fiche dit « L'opticien facture lui-même sur le portail »,
// ou le portail n'accepte pas les robots. Noms d'organismes et numéros inventés ; aucune base.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decisionClassement, declassement, factureAClasser, factureClassee, ficheDeLaRegle, majClassement, missionPorteLaRegle, noteClassement,
  organismeDuDossier, type FactureAClasser, type FicheCatalogue, type MissionDuDossier,
} from "../lib/classement-portail";
import { mentionAccord, montantAccordeDuDossier, montantLu, partMutuelleFacture } from "../lib/accord-facture";
import { instructionsAvecFacturationPortail, regleDeMission, regleFacturationPortail, type CarteFacturationPortail } from "../lib/facturation-portail";
import { facturesDuTableau, texteADeposer, texteNonEnvoyees } from "../lib/tableau-factures";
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
/** Les cartes telles que chargerFacturationPortail les rend (avec `passe_par` : la seule plateforme de la mutuelle). */
const CARTES: CarteFacturationPortail[] = [
  { plateforme_id: "pa", nom: "Plateforme Alpha", reponses: { facturation_portail: OPTICIEN } },
  { mutuelle_id: "mb", nom: "Mutuelle Deux", reponses: { facturation_portail: OPTICIEN }, url: "https://pro.mutuelle-deux.example" },
  { mutuelle_id: "ma", nom: "Mutuelle Une", reponses: {}, passe_par: "Plateforme Alpha" },
  { mutuelle_id: "md", nom: "Mutuelle Quatre", reponses: {}, passe_par: "Plateforme Gamma" },
];
/** La décision telle que le passage la prend : la règle des missions (regleFacturationPortail), l'organisme, les missions. */
function decider(f: FactureAClasser, noms: { plateformes: string[]; mutuelles: string[] }, missions: MissionDuDossier[] = [mission()]) {
  const regle = regleFacturationPortail(noms, CARTES);
  return decisionClassement(f, { regle, ficheRegle: regle ? ficheDeLaRegle(regle, CARTES) : null, organisme: organismeDuDossier(noms, FICHES), missions });
}
const motif = (d: ReturnType<typeof decider>) => (d.classer ? "" : d.motif);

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

test("dossier qui ne nomme que la mutuelle : la seule plateforme par laquelle elle passe décide, pour les missions aussi", () => {
  // La règle est celle que les missions reçoivent (même fonction) : pas de classement que Miya ignorerait
  assert.equal(regleFacturationPortail({ plateformes: [], mutuelles: ["Mutuelle Une"] }, CARTES)?.plateforme, "Plateforme Alpha");
  const d = decider(facture(), { plateformes: [], mutuelles: ["Mutuelle Une"] });
  assert.deepEqual(d, { classer: true, plateforme: "Plateforme Alpha", fiche: "p:pa", raison: "opticien" });
  // Mutuelle qui a son propre portail réglé « opticien » et qui n'accepte pas les robots
  const s = decider(facture(), { plateformes: [], mutuelles: ["Mutuelle Deux"] });
  assert.deepEqual(s, { classer: true, plateforme: "Mutuelle Deux", fiche: "m:mb", raison: "sans_robot" });
  // Une plateforme nommée par le dossier passe avant celle de la mutuelle
  assert.equal(decider(facture(), { plateformes: ["Plateforme Gamma"], mutuelles: ["Mutuelle Une"] }).classer, false);
  // Mutuelle qui passe par plusieurs plateformes : Miya ne choisit pas
  assert.equal(organismeDuDossier({ plateformes: [], mutuelles: ["Mutuelle Trois"] }, FICHES), null);
  assert.equal(organismeDuDossier({ plateformes: [], mutuelles: ["Mutuelle Quatre"] }, FICHES)?.nom, "Plateforme Gamma");
});

test("précision de 19h20 : une mission arrêtée, préparée sans envoyer ou terminée sur un portail où Miya dépose reste à Miya", () => {
  for (const statut of ["echec", "besoin_humain", "annulee", "terminee", "en_pause", "attente_document", "pause_budget"]) {
    const d = decider(facture(), { plateformes: ["Plateforme Gamma"], mutuelles: [] }, [mission({ statut })]);
    assert.equal(d.classer, false, statut);
    assert.doesNotMatch(motif(d), /Miya envoie elle-même/, statut);
  }
  assert.match(motif(decider(facture(), { plateformes: ["Plateforme Gamma"], mutuelles: [] }, [mission({ statut: "echec" })])), /à envoyer par Miya sur Plateforme Gamma : sa mission s'est arrêtée, elle est à relancer/);
  // Préparée sans envoyer (même en échec ou par « Préparer sans envoyer » de la vente) : jamais dans la liste
  for (const m of [mission({ sans_envoi: true }), mission({ sans_envoi: true, statut: "echec" })]) {
    const d = decider(facture(), { plateformes: ["Plateforme Gamma"], mutuelles: [] }, [m]);
    assert.equal(d.classer, false);
    assert.match(motif(d), /préparée sans envoyer/);
  }
  // Mission terminée qui dit avoir déposé : envoi à vérifier, pas à déposer par l'opticien
  const dit = decider(facture(), { plateformes: ["Plateforme Gamma"], mutuelles: [] }, [mission({ etat_envoi: "envoye" })]);
  assert.match(motif(dit), /Miya dit l'avoir envoyée sur Plateforme Gamma/);
  // Facture sans mission reliée : la dernière facturation du dossier dit pourquoi
  const sansLien = decider(facture({}, { mission_id: undefined }), { plateformes: ["Plateforme Gamma"], mutuelles: [] }, [mission({ sans_envoi: true })]);
  assert.match(motif(sansLien), /préparée sans envoyer/);
});

test("« Préparer sans envoyer » choisi dans la vente compte aussi (motif), jamais une raison de classer", async () => {
  const { MODE_SANS_ENVOI } = await import("../lib/vente");
  const d = decider(facture(), { plateformes: ["Plateforme Gamma"], mutuelles: [] }, [mission({ vente_mode: MODE_SANS_ENVOI })]);
  assert.equal(d.classer, false);
  assert.match(motif(d), /préparée sans envoyer/);
});

test("pas de double dépôt : une mission de Miya en route qui ne porte pas la règle bloque le classement", () => {
  const regle = regleFacturationPortail({ plateformes: ["Plateforme Alpha"], mutuelles: [] }, CARTES);
  assert.ok(regle);
  // S6 : règle posée sur la fiche après la reprise de la mission (données vides, consigne sans règle)
  for (const statut of ["en_attente", "en_cours", "a_valider", "prise_en_main", "besoin_humain", "attente_document", "en_pause", "pause_budget"]) {
    const d = decider(facture(), { plateformes: ["Plateforme Alpha"], mutuelles: [] }, [mission({ id: "m2", statut, instructions: "Facturer la vente." })]);
    assert.equal(d.classer, false, statut);
    assert.match(motif(d), /pas de double dépôt/, statut);
  }
  // S1 : le dossier ne nomme que la mutuelle (via), une facturation du dossier est en cours sans la règle
  const s1 = decider(facture(), { plateformes: [], mutuelles: ["Mutuelle Une"] }, [mission(), mission({ id: "m2", type: "facturer_logiciel", titre: "Facturer", statut: "en_cours" })]);
  assert.equal(s1.classer, false);
  // La mission porte déjà la règle (données, ou consigne des instructions) : elle ne déposera pas, la facture est classée
  const parDonnees = mission({ id: "m2", statut: "en_cours", regle_portail: regle });
  assert.equal(missionPorteLaRegle(parDonnees, regle), true);
  assert.equal(decider(facture(), { plateformes: ["Plateforme Alpha"], mutuelles: [] }, [parDonnees]).classer, true);
  const consigne = instructionsAvecFacturationPortail("Facturer la vente.", regle);
  assert.ok(regleDeMission({}, consigne));
  const parConsigne = mission({ id: "m2", statut: "besoin_humain", instructions: consigne });
  assert.equal(decider(facture(), { plateformes: ["Plateforme Alpha"], mutuelles: [] }, [parConsigne]).classer, true);
  // Une règle d'un autre portail ne compte pas
  assert.equal(missionPorteLaRegle(mission({ regle_portail: { par: "opticien", plateforme: "Plateforme Gamma" } }), regle), false);
  // Mission arrêtée sans la règle que l'opticien a dite réglée (« C'est réglé ») : elle ne repart pas seule, elle ne
  // bloque plus (sinon le blocage serait définitif) ; repartie depuis (mise à jour après la marque), elle bloque de nouveau
  const reglee = { par: "opticien", le: "2026-12-21T09:00:00Z" };
  for (const statut of ["besoin_humain", "attente_document", "en_pause", "pause_budget"]) {
    const dite = mission({ id: "m2", statut, instructions: "Facturer la vente.", reglee, updated_at: "2026-12-20T11:00:00Z" });
    assert.equal(decider(facture(), { plateformes: ["Plateforme Alpha"], mutuelles: [] }, [dite]).classer, true, statut);
    const repartie = { ...dite, updated_at: "2026-12-22T08:00:00Z" };
    assert.equal(decider(facture(), { plateformes: ["Plateforme Alpha"], mutuelles: [] }, [repartie]).classer, false, statut);
  }
  // Une mission en route (pas arrêtée) bloque, même avec une ancienne marque « réglée »
  assert.equal(decider(facture(), { plateformes: ["Plateforme Alpha"], mutuelles: [] }, [mission({ id: "m2", statut: "en_attente", reglee, updated_at: "2026-12-20T11:00:00Z" })]).classer, false);
  // Mission d'un autre dossier, ou qui ne facture pas : sans effet
  assert.equal(decider(facture(), { plateformes: ["Plateforme Alpha"], mutuelles: [] }, [mission({ id: "m3", dossier_id: "d9", statut: "en_cours" })]).classer, true);
  assert.equal(decider(facture(), { plateformes: ["Plateforme Alpha"], mutuelles: [] }, [mission({ id: "m3", titre: "Demande de prise en charge", statut: "en_cours" })]).classer, true);
});

test("pas de double dépôt : la mission de Miya dit avoir déposé la facture sans connaître la règle : jamais « à déposer par vous »", () => {
  const regle = regleFacturationPortail({ plateformes: ["Plateforme Alpha"], mutuelles: [] }, CARTES);
  assert.ok(regle);
  for (const [statut, etat] of [["terminee", "envoye"], ["echec", "envoi_a_verifier"], ["terminee", "attente_verification"], ["annulee", "envoye"]]) {
    const d = decider(facture(), { plateformes: ["Plateforme Alpha"], mutuelles: [] }, [mission({ statut, etat_envoi: etat })]);
    assert.equal(d.classer, false, `${statut} ${etat}`);
    assert.match(motif(d), /Miya dit l'avoir déposée sur Plateforme Alpha : envoi à vérifier, pas à déposer par vous/);
  }
  // Facture sans mission reliée : la dernière facturation du dossier compte
  assert.equal(decider(facture({}, { mission_id: undefined }), { plateformes: ["Plateforme Alpha"], mutuelles: [] }, [mission({ etat_envoi: "envoye" })]).classer, false);
  // La mission portait la règle (elle ne dépose pas sur ce portail) ou ne dit rien de l'envoi : classée
  assert.equal(decider(facture(), { plateformes: ["Plateforme Alpha"], mutuelles: [] }, [mission({ etat_envoi: "envoye", regle_portail: regle })]).classer, true);
  assert.equal(decider(facture(), { plateformes: ["Plateforme Alpha"], mutuelles: [] }, [mission({ etat_envoi: "prepare" })]).classer, true);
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

test("remise à Miya : une facture classée par Miya dont le portail n'est plus réglé « opticien » (même classée « préparée »)", () => {
  const regle = regleFacturationPortail({ plateformes: ["Plateforme Alpha"], mutuelles: [] }, CARTES);
  const preparee = facture({}, { transmission: "portail_opticien", portail: { plateforme: "Plateforme Gamma" }, classement: { raison: "preparee", par: "miya", note: true } });
  const d = declassement(preparee, null, "t");
  assert.ok(d);
  assert.equal(d.transmission, undefined);
  assert.equal(d.portail, undefined);
  assert.equal(d.envoi_mutuelle, "a_faire");
  assert.equal((d.classement as Record<string, unknown>).note, true);
  assert.equal((d.classement as Record<string, unknown>).retiree_le, "t");
  // Classée « préparée » sur un portail toujours réglé « l'opticien facture lui-même » : elle reste dans la liste
  assert.equal(declassement({ ...preparee, details: { ...(preparee.details as object), portail: { plateforme: "Plateforme Alpha" } } }, regle, "t"), null);
  // Classée « opticien » : remise seulement si la règle a disparu
  const opticien = facture({}, { transmission: "portail_opticien", portail: { plateforme: "Plateforme Alpha" }, classement: { raison: "opticien", par: "miya" } });
  assert.equal(declassement(opticien, regle, "t"), null);
  assert.ok(declassement(opticien, null, "t"));
  // Jamais une facture classée autrement (fin de mission avec la règle, bouton de l'opticien), ni déjà déposée
  assert.equal(declassement(facture({}, { transmission: "portail_opticien", portail: { plateforme: "Plateforme Alpha" } }), null, "t"), null);
  assert.equal(declassement(facture({}, { transmission: "portail_opticien", classement: { raison: "opticien", par: "opticien" } }), null, "t"), null);
  assert.equal(declassement({ ...opticien, details: { ...(opticien.details as object), envoi_mutuelle: "envoyee" } }, null, "t"), null);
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
  // Plateforme de la facture sans accord : le montant du dossier, jamais l'accord d'une autre plateforme (S4)
  const autre = [{ statut: "accordee", montant_accorde: 80, plateforme: "Plateforme Gamma", created_at: "2026-12-02" }];
  assert.equal(montantAccordeDuDossier(autre, { montant_accorde: "120" }, (p) => p.plateforme === "Plateforme Alpha"), 120);
  assert.equal(mentionAccord(montantAccordeDuDossier(autre, { montant_accorde: "120" }, (p) => p.plateforme === "Plateforme Alpha"), 120), null);
  assert.deepEqual(mentionAccord(montantAccordeDuDossier(autre, {}, (p) => p.plateforme === "Plateforme Alpha"), 120), { texte: "montant à vérifier", ecart: null });
  assert.equal(mentionAccord(montantLu("259,91"), 259.91), null);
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
  const { attente, aDeposer, nonEnvoyees } = facturesDuTableau(factures);
  assert.equal(attente.length, 2);
  assert.deepEqual(aDeposer, { nombre: 2, montant: 120, sansMontant: 1 });
  // Les autres factures pas encore envoyées ne sont cachées nulle part : comptées à part, avec ce qu'il en reste à encaisser
  assert.deepEqual(nonEnvoyees, { nombre: 1, montant: 100 });
  const espaces = (t: string) => t.replace(/\s/g, " ");
  assert.equal(espaces(texteNonEnvoyees(nonEnvoyees)), "Pas encore envoyée : 1 facture · 100,00 €");
  assert.equal(espaces(texteNonEnvoyees({ nombre: 2, montant: 300 })), "Pas encore envoyées : 2 factures · 300,00 €");
  // « À déposer » lu avec la condition de la liste (même nombre que la page, une facture payée encore à déposer comprise)
  const liste = [...factures.slice(1, 3), { statut: "payee", montant_ttc: 90, montant_paye: 90, part_mutuelle: 60, details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Plateforme Alpha" } } }];
  assert.deepEqual(facturesDuTableau(factures, liste).aDeposer, { nombre: 3, montant: 180, sansMontant: 1 });
  assert.deepEqual(facturesDuTableau(factures, null).aDeposer, aDeposer);
  assert.equal(espaces(texteADeposer(aDeposer)), "À déposer sur les plateformes : 2 factures · 120,00 € (1 montant à vérifier)");
  assert.equal(espaces(texteADeposer({ nombre: 1, montant: 0, sansMontant: 1 })), "À déposer sur les plateformes : 1 facture (1 montant à vérifier)");
});
