// Priorité des tâches de « À traiter » : Urgent, À faire, Pour information ; regroupées par dossier, la plus récente d'abord.
import test from "node:test";
import assert from "node:assert/strict";
import { genreTacheMission, grouperTaches, niveauTache, titreNormalise, type MissionTri, type TacheTri } from "../lib/taches-priorite";

const t = (o: Partial<TacheTri> & { id: string; titre: string }): TacheTri => ({ type: "autre", source: "agent", created_at: "2026-12-22T10:00:00Z", detail: "", lien: {}, dossier_id: null, ...o });
const carte = (...ms: MissionTri[]) => new Map(ms.map((m) => [m.id, m]));
const m1: MissionTri = { id: "m1", statut: "prise_en_main", dossier_id: "d1", titre: "Facturation", created_at: "2026-12-20T10:00:00Z" };

test("titre normalisé : sans emoji, sans majuscules ni espaces en trop", () => {
  assert.equal(titreNormalise("⚠️  Facturation · Vente prête : ÉCHEC "), "facturation · vente prête : échec");
  assert.equal(titreNormalise("Ordonnance à scanner dans le logiciel avant le 26/12."), titreNormalise("ordonnance à scanner dans le logiciel avant le 26/12"));
  assert.equal(titreNormalise(null), "");
});

test("urgent : Miya attend votre main sur une mission qui attend encore", () => {
  const pem = t({ id: "a", titre: "🙋 URGENT : Miya a besoin de vous — Facturation", type: "prise_en_main", lien: { mission_id: "m1" } });
  assert.equal(niveauTache(pem, carte(m1)).niveau, "urgent");
  assert.equal(niveauTache(pem, carte({ ...m1, statut: "besoin_humain" })).niveau, "urgent");
  // La mission ne l'attend plus (relancée, terminée) ou n'existe plus : simple information
  assert.equal(niveauTache(pem, carte({ ...m1, statut: "en_cours" })).niveau, "information");
  assert.equal(niveauTache(pem, carte()).niveau, "information");
});

test("urgent : service bloqué ; information : seuil de budget non bloquant", () => {
  assert.equal(niveauTache(t({ id: "a", titre: "IA indisponible : crédits épuisés ou clé invalide", type: "blocage" }), carte()).niveau, "urgent");
  assert.equal(niveauTache(t({ id: "b", titre: "⏸️ Service Miya momentanément indisponible", type: "mission", lien: { mission_id: "m1" } }), carte(m1)).niveau, "urgent");
  assert.equal(niveauTache(t({ id: "c", titre: "Budget IA atteint : appels bloqués", type: "blocage" }), carte()).niveau, "urgent");
  assert.equal(niveauTache(t({ id: "d", titre: "Budget IA : 50 % atteint", type: "blocage" }), carte()).niveau, "information");
});

test("à faire : échec ou aide de la DERNIÈRE mission ; information pour un essai déjà dépassé", () => {
  const ancien: MissionTri = { id: "m0", statut: "echec", dossier_id: "d1", titre: "Facturation", created_at: "2026-12-19T10:00:00Z" };
  const dernier: MissionTri = { id: "m2", statut: "echec", dossier_id: "d1", titre: "Facturation", created_at: "2026-12-21T10:00:00Z" };
  const missions = carte(ancien, dernier);
  assert.equal(niveauTache(t({ id: "a", titre: "⚠️ Facturation : échec", type: "mission", lien: { mission_id: "m2" }, dossier_id: "d1" }), missions).niveau, "a_faire");
  assert.equal(niveauTache(t({ id: "b", titre: "⚠️ Facturation : échec", type: "mission", lien: { mission_id: "m0" }, dossier_id: "d1" }), missions).niveau, "information");
  // Une autre mission du même dossier (autre titre) ne rend pas l'essai « dépassé »
  const autre = carte(ancien, { ...dernier, titre: "Demande de prise en charge" });
  assert.equal(niveauTache(t({ id: "c", titre: "🙋 Facturation : j'ai besoin de vous", type: "mission", lien: { mission_id: "m0" }, dossier_id: "d1" }), autre).niveau, "a_faire");
});

test("un résultat d'un essai dépassé reste à faire ; un e-mail au titre « indisponible » n'est pas une alerte de service", () => {
  const ancien: MissionTri = { id: "m0", statut: "annulee", dossier_id: "d1", titre: "Demande de PEC", created_at: "2026-12-19T10:00:00Z" };
  const dernier: MissionTri = { id: "m2", statut: "en_cours", dossier_id: "d1", titre: "Demande de PEC", created_at: "2026-12-21T10:00:00Z" };
  assert.equal(niveauTache(t({ id: "a", titre: "Demande de PEC : envoi à vérifier", type: "mission", lien: { mission_id: "m0" }, dossier_id: "d1" }), carte(ancien, dernier)).niveau, "a_faire");
  assert.equal(niveauTache(t({ id: "b", titre: "Email mutuelle : portail momentanément indisponible", type: "email", lien: { email_id: "e" } }), carte()).niveau, "a_faire");
  assert.equal(niveauTache(t({ id: "c", titre: "IA indisponible : crédits épuisés ou clé invalide", type: "blocage" }), carte()).niveau, "urgent");
});

test("à faire : accès manquant, document à scanner, tâche ajoutée par l'opticien, assistant bloqué", () => {
  assert.equal(niveauTache(t({ id: "a", titre: "Facturation : ajoutez l'accès à votre logiciel", type: "acces" }), carte()).niveau, "a_faire");
  assert.equal(niveauTache(t({ id: "b", titre: "Ordonnance à scanner dans le logiciel avant le 26/12", lien: { document_id: "x" } }), carte()).niveau, "a_faire");
  assert.equal(niveauTache(t({ id: "c", titre: "Appeler Mme Martin", source: "opticien" }), carte()).niveau, "a_faire");
  assert.equal(niveauTache(t({ id: "d", titre: "Facture : je n'ai pas pu terminer", type: "blocage", detail: "Erreur" }), carte()).niveau, "a_faire");
  assert.equal(niveauTache(t({ id: "e", titre: "Demande de prise en charge : à faire par vous" }), carte()).niveau, "a_faire");
});

test("information : synthèse, suggestions de la conversation (anciennes et nouvelles), sauf rappel demandé", () => {
  assert.equal(niveauTache(t({ id: "a", titre: "Synthèse de la semaine : 120.00 € en attente", type: "synthese", source: "planifie" }), carte()).niveau, "information");
  assert.equal(niveauTache(t({ id: "b", titre: "Vérifier la mutuelle de M. Exemple", dossier_id: "d1" }), carte()).niveau, "information");
  assert.equal(niveauTache(t({ id: "c", titre: "Vérifier la mutuelle", dossier_id: "d1", lien: { origine: "conversation" } }), carte()).niveau, "information");
  assert.equal(niveauTache(t({ id: "d", titre: "Rappeler le client", dossier_id: "d1", lien: { origine: "conversation", rappel: true } }), carte()).niveau, "a_faire");
});

test("genre d'une tâche de mission : état ou résultat", () => {
  assert.equal(genreTacheMission("⚠️ Facturation : échec"), "etat");
  assert.equal(genreTacheMission("Facturation : vérifiez avant de reprendre"), "etat");
  assert.equal(genreTacheMission("📄 Document manquant : ordonnance"), "etat");
  assert.equal(genreTacheMission("🔴 Prise en charge refusée"), "resultat");
  assert.equal(genreTacheMission("Demande de prise en charge : envoi à vérifier"), "resultat");
  assert.equal(genreTacheMission("À vous : Envoyer la facture"), "resultat");
});

test("groupes : trois niveaux dans l'ordre, regroupés par dossier, la plus récente d'abord", () => {
  const taches = [
    t({ id: "1", titre: "Appeler", source: "opticien", dossier_id: "d1", created_at: "2026-12-20T10:00:00Z" }),
    t({ id: "2", titre: "Ajoutez l'accès", type: "acces", dossier_id: "d2", created_at: "2026-12-22T10:00:00Z" }),
    t({ id: "3", titre: "Scanner", source: "opticien", dossier_id: "d1", created_at: "2026-12-21T10:00:00Z" }),
    t({ id: "4", titre: "Synthèse", type: "synthese" }),
    t({ id: "5", titre: "🙋 URGENT : Miya a besoin de vous — Facturation", type: "prise_en_main", lien: { mission_id: "m1" }, dossier_id: "d1" }),
    t({ id: "6", titre: "Relancer", type: "relance", created_at: "2026-12-21T12:00:00Z" }),
  ];
  const g = grouperTaches(taches, carte(m1));
  assert.deepEqual(g.map((x) => [x.niveau, x.total]), [["urgent", 1], ["a_faire", 4], ["information", 1]]);
  assert.deepEqual(g[1].blocs.map((b) => [b.dossierId, b.taches.map((x) => x.id)]), [["d2", ["2"]], [null, ["6"]], ["d1", ["3", "1"]]]);
  assert.equal(g[0].blocs[0].taches[0].raison, "Miya attend votre main");
  // Aucun groupe ne disparaît : un groupe vide reste, avec 0
  assert.deepEqual(grouperTaches([], carte()).map((x) => x.total), [0, 0, 0]);
});
