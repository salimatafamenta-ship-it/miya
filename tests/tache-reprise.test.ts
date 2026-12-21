// Corrections après relecture des formulaires « Dossier existant » et « Tâche du magasin » : réponses reprises d'une
// tâche à l'autre, réponses bornées par les autorisations du magasin, départ d'une mission répétée après une panne,
// bloc d'autorisations réécrit au départ.
import test from "node:test";
import assert from "node:assert/strict";
import {
  ORIGINE_DEJA_DONNEE, avecReponsesDejaDonnees, concilierReponses, questionsUtiles, reponsesDejaDonnees, reponsesRetenues,
} from "../lib/tache-questions";
import { prochainJour } from "../lib/tache-lancement";
import { ligneMissionTache, remplacerAutorisations, type DemandeTache } from "../lib/tache-mission";
import { blocAutorisations, instructionsSavoir } from "../lib/garde-mission";

test("réponse d'une tâche précédente : une réponse propre à la demande (PEC, motif) est reposée, jamais reprise", () => {
  const pecs = [{ id: "a", organisme: "Almerys" }, { id: "b", organisme: "Viamedis" }];
  const dossier = { "pec.choisie": { valeur: "Almerys" }, "annulation.motif": { valeur: "Doublon" }, "refus.motif": { valeur: "Ordonnance périmée" } };
  const annuler = questionsUtiles("annuler_pec", { pecs, dossier });
  assert.deepEqual(annuler.aPoser.map((q) => q.id), ["pec.choisie", "annulation.motif", "annulation.suite"]);
  assert.ok(!annuler.connues.some((c) => c.origine === ORIGINE_DEJA_DONNEE));
  assert.ok(questionsUtiles("refus", { pecs, dossier }).aPoser.some((q) => q.id === "refus.motif"));
  assert.deepEqual(reponsesDejaDonnees("annuler_pec", { pecs, dossier }), {});
});

test("réponse d'une tâche précédente : une réponse qui décrit le dossier est reprise et part avec la nouvelle mission", () => {
  const dossier = { "vente.couverture": { valeur: "Mutuelle sans tiers payant" }, "commande.qui": { valeur: "L’opticien" } };
  const vente = questionsUtiles("vente_pec", { dossier });
  assert.ok(vente.connues.some((c) => c.question.id === "vente.couverture" && c.origine === ORIGINE_DEJA_DONNEE));
  // Elle n'est pas un champ posté : elle est ajoutée à la demande, puis retenue comme les autres
  const deja = reponsesDejaDonnees("commander", { dossier });
  assert.deepEqual(deja, { "commande.qui": "L’opticien" });
  assert.deepEqual(reponsesRetenues("commander", avecReponsesDejaDonnees({}, deja)), { "commande.qui": "L’opticien" });
  // « Modifier pour ce dossier » : la réponse saisie remplace la précédente ; un choix laissé vide la garde
  assert.deepEqual(avecReponsesDejaDonnees({ "commande.qui": "Déjà commandé" }, deja), { "commande.qui": "Déjà commandé" });
  assert.deepEqual(avecReponsesDejaDonnees({ "commande.qui": "" }, deja), { "commande.qui": "L’opticien" });
});

test("une réponse du formulaire ne donne jamais à Miya plus que le magasin n'autorise", () => {
  // « Je m'en occupe » : refusée, avec ce qu'il faut changer
  const jamais = concilierReponses({ "commande.qui": "Miya" }, { "auto.commande": "jamais" });
  assert.match(jamais.refus ?? "", /Je m’en occupe.*Commander les verres.*Qui commande cet équipement/);
  assert.match(concilierReponses({ apres_accord: "Finaliser la vente selon mandat" }, { "auto.commande": "seule", "auto.facture": "jamais" }).refus ?? "", /Facturer le dossier/);
  // « Miya prépare, je valide » (ou décision inconnue) : écrite pour le robot avec la limite
  const valider = concilierReponses({ "commande.qui": "Miya", "annulation.motif": "Doublon" }, { "auto.commande": "valider" });
  assert.equal(valider.refus, null);
  assert.match(valider.reponses["commande.qui"], /^Miya, en s’arrêtant avant de valider.*Commander les verres/);
  assert.equal(valider.reponses["annulation.motif"], "Doublon");
  assert.match(concilierReponses({ apres_accord: "Finaliser la vente selon mandat" }, {}).reponses.apres_accord, /Commander les verres, Facturer le dossier/);
  // « Miya le fait seule », ou une réponse qui ne confie rien : inchangée
  assert.deepEqual(concilierReponses({ "commande.qui": "Miya" }, { "auto.commande": "seule" }), { reponses: { "commande.qui": "Miya" }, refus: null });
  assert.deepEqual(concilierReponses({ "commande.qui": "L’opticien" }, { "auto.commande": "jamais" }).refus, null);
  // Les instructions portent la réponse bornée ; la demande gardée pour la suivante garde la réponse d'origine
  const demande: DemandeTache = { genre: "dossier", savoirFaireId: "s1", dossierId: "d1", reponses: { "commande.qui": "Miya" }, mode: "confier" };
  const { ligne } = ligneMissionTache({
    ownerId: "o1", demande, titre: "Commander les verres", signature: "sig", accesId: "a1", autresAcces: [], documentIds: [], savoirFaireId: "s1",
    procedure: "1. Commander", autorisations: [], statutGarde: "en_attente", lancement: null, maintenant: { date: "2026-12-21", heure: "10:00" },
    instant: "2026-12-21T09:00:00.000Z", reponsesEcrites: valider.reponses,
  });
  assert.match(ligne.instructions, /Qui commande cet équipement \? Miya, en s’arrêtant avant de valider/);
  assert.equal(ligne.donnees.tache.demande.reponses["commande.qui"], "Miya");
});

test("tâche répétée : après une panne du passage horaire, une seule mission, puis la suivante à un jour à venir", () => {
  const ici = { date: "2026-12-25", heure: "03:00" };
  // À l'heure : le jour suivant habituel
  assert.equal(prochainJour({ le: "2026-12-25", frequence: "quotidien" }, ici), "2026-12-26");
  // Quatre jours de retard : on repart de demain, pas du 22
  assert.equal(prochainJour({ le: "2026-12-21", frequence: "quotidien" }, ici), "2026-12-26");
  // Chaque lundi : le prochain lundi à venir, pas le lundi manqué
  assert.equal(prochainJour({ le: "2026-12-14", frequence: "hebdomadaire", jour_semaine: 1 }, ici), "2026-12-28");
  // Chaque mois le 5 : le 5 à venir
  assert.equal(prochainJour({ le: "2026-11-05", frequence: "mensuel", jour_mois: 5 }, { date: "2026-12-10", heure: "03:00" }), "2027-01-05");
  // « Lancer maintenant » avant la date : la suivante reste calculée depuis la date prévue
  assert.equal(prochainJour({ le: "2026-12-28", frequence: "hebdomadaire", jour_semaine: 1 }, { date: "2026-12-22", heure: "10:00" }), "2027-01-04");
  assert.equal(prochainJour({ le: "2026-12-28" }, ici), null);
});

test("départ d'une mission prévue : le bloc d'autorisations est remplacé par celui du jour, jamais doublé", () => {
  const avant = instructionsSavoir({ titre: "T", procedure: "1. Faire", contexte: "Client : X", source: "dossier", autorisations: ["- Commander : autorisé, Miya le fait seule."] }) +
    "\nDemande de l'opticien : rien";
  const ajd = ["- Commander : prépare tout jusqu'au dernier écran, n'envoie et ne valide rien."];
  const apres = remplacerAutorisations(avant, ajd);
  assert.equal(apres, instructionsSavoir({ titre: "T", procedure: "1. Faire", contexte: "Client : X", source: "dossier", autorisations: ajd }) + "\nDemande de l'opticien : rien");
  assert.equal(apres.split("Autorisations du magasin pour cette mission").length, 2);
  assert.ok(!apres.includes("Miya le fait seule"));
  // Plus rien à dire : le bloc disparaît ; aucun bloc avant : il est inséré à sa place habituelle
  const sans = instructionsSavoir({ titre: "T", procedure: "1. Faire", autorisations: [] });
  assert.equal(remplacerAutorisations(instructionsSavoir({ titre: "T", procedure: "1. Faire", autorisations: ajd }), []), sans);
  assert.equal(remplacerAutorisations(sans, ajd), instructionsSavoir({ titre: "T", procedure: "1. Faire", autorisations: ajd }));
  assert.ok(remplacerAutorisations("Texte libre", ajd).endsWith(blocAutorisations(ajd)));
});
