import { test } from "node:test";
import assert from "node:assert/strict";
import { detailsApresEnvoi } from "../lib/envoi-pec";
import { etatEnvoi } from "../lib/statut-demande";
import { etatDuDossier } from "../lib/etat-dossier";
import { missionARelancer } from "../lib/reprise-document";
import { messageTacheSansAcces } from "../lib/acces-tableau";
import { BLOC_REPRISE, instructionsDeReprise } from "../lib/reprise-mission";

// ---------------------------------------------------------------- 3. PEC envoyée par e-mail
test("PEC envoyée par e-mail : envoi noté, aucune preuve inventée, la fiche lit « Envoi à vérifier »", () => {
  const avant = { canal: "email", destinataire: "pec@mutuelle.fr", etat_envoi: "prepare" };
  const details = detailsApresEnvoi(avant, null, "2026-12-20T10:00:00.000Z");
  assert.equal(details.preuve, undefined);
  assert.deepEqual({ ...details }, { canal: "email", destinataire: "pec@mutuelle.fr", etat_envoi: "envoye" }, "les autres clés sont gardées");
  const fiche = etatEnvoi({ statut: "envoyee", details });
  assert.equal(fiche.libelle, "Envoi à vérifier");
  assert.equal(fiche.preuve, null);
  // Liste des dossiers : même lecture
  const liste = etatDuDossier({ etape: "pec_a_faire", pec: { statut: "envoyee", etat_envoi: String(details.etat_envoi), preuve: details.preuve } });
  assert.equal(liste.etat, "a_reprendre");
  assert.equal(liste.dernierResultat, "Envoi à vérifier");
});

test("PEC envoyée par e-mail : une preuve déjà enregistrée (numéro) est gardée telle quelle", () => {
  const preuve = { type: "numero", valeur: "A123", date: "2026-12-18T09:00:00.000Z" };
  const details = detailsApresEnvoi({ preuve }, null, "2026-12-20T10:00:00.000Z");
  assert.deepEqual(details.preuve, preuve);
  assert.equal(etatEnvoi({ statut: "envoyee", details }).libelle, "Envoyé");
});

// ---------------------------------------------------------------- 4. Tâche sans accès, depuis le tableau de bord
test("tableau de bord : le message dit si l'accès manque ou s'il n'est pas utilisé", () => {
  const tache = { titre: "Demander la prise en charge", site: "Almerys" };
  assert.match(messageTacheSansAcces("indisponible", tache) ?? "", /« Almerys » est indiqué comme non utilisé ou suspendu/);
  assert.match(messageTacheSansAcces("absent", tache) ?? "", /il me manque votre accès à « Almerys »/);
  // Sans motif reconnu ou sans la tâche : la page garde son message d'avant
  assert.equal(messageTacheSansAcces(undefined, tache), null);
  assert.equal(messageTacheSansAcces("trouve", tache), null);
  assert.equal(messageTacheSansAcces("<script>", tache), null);
  assert.equal(messageTacheSansAcces("indisponible", null), null);
});

// ---------------------------------------------------------------- 5. Reprise après un document reçu
test("document reçu : seule la mission qui attendait ce document repart", () => {
  const compteRendu = { raison: "Ordonnance illisible", documents: ["Ordonnance"] };
  assert.equal(missionARelancer({ statut: "attente_document", resultat: compteRendu }, "attente_document"), true);
  for (const statut of ["terminee", "en_cours", "en_attente", "prise_en_main", "besoin_humain", "echec", "a_valider", "pause_budget"]) {
    assert.equal(missionARelancer({ statut, resultat: compteRendu }, "attente_document"), false, statut);
    assert.equal(missionARelancer({ statut, resultat: compteRendu }, "sans_suite"), false, statut);
  }
});

test("document reçu : une mission annulée ne repart que si c'est le classement « Sans suite » qui l'a annulée", () => {
  const compteRendu = { raison: "Carte de mutuelle manquante", documents: ["Carte de mutuelle"] };
  // J+15 : le serveur a annulé la mission qui attendait, son compte rendu est intact
  assert.equal(missionARelancer({ statut: "annulee", resultat: compteRendu }, "sans_suite"), true);
  // Arrêtée par l'opticien (site ou robot) : elle ne repart jamais d'elle-même
  assert.equal(missionARelancer({ statut: "annulee", resultat: { raison: "Arrêtée par l’opticien." } }, "sans_suite"), false);
  assert.equal(missionARelancer({ statut: "annulee", resultat: { raison: "Arrêtée par l'opticien" } }, "sans_suite"), false);
  assert.equal(missionARelancer({ statut: "annulee", resultat: { raison: "Arrêtée par l'opticien", documents: [] } }, "sans_suite"), false);
  // Annulée alors que le dossier n'est pas « Sans suite » : ce n'est pas le classement à J+15
  assert.equal(missionARelancer({ statut: "annulee", resultat: compteRendu }, "attente_document"), false);
  // Annulée sans compte rendu : on ne sait pas qui l'a arrêtée, elle ne repart pas
  assert.equal(missionARelancer({ statut: "annulee", resultat: null }, "sans_suite"), false);
});

test("document reçu : la mission qui repart lit d'abord le bloc de reprise prudente, une seule fois", () => {
  const une = instructionsDeReprise("Demander la PEC sur Almerys.");
  assert.ok(une.startsWith(BLOC_REPRISE));
  assert.equal(instructionsDeReprise(une), une);
});
