// La conversation du dossier : au plus une tâche par réponse, sans doublon, « Pour information » sauf rappel demandé.
import test from "node:test";
import assert from "node:assert/strict";
import { rappelDemande, tacheDeConversation } from "../lib/taches-conversation";
import { niveauTache } from "../lib/taches-priorite";

test("rafale : plusieurs étapes deviennent UNE tâche, la liste dans le détail", () => {
  const t = tacheDeConversation(["Scanner l'ordonnance", "Appeler la mutuelle", "  ", "scanner l’ordonnance", "Vérifier le devis"], "Prépare la suite");
  assert.equal(t?.titre, "Scanner l'ordonnance (et 2 autres points)");
  assert.equal(t?.detail, "Points notés par Miya dans la conversation :\n- Scanner l'ordonnance\n- Appeler la mutuelle\n- Vérifier le devis");
  assert.deepEqual(t?.lien, { origine: "conversation", rappel: false });
  assert.equal(tacheDeConversation(["Appeler la mutuelle"], "ok")?.titre, "Appeler la mutuelle");
  assert.equal(tacheDeConversation(["A", "B"], "ok")?.titre, "A (et 1 autre point)");
});

test("pas de doublon avec une tâche ouverte du dossier ; rien à créer : aucune tâche", () => {
  assert.equal(tacheDeConversation(["Ordonnance à scanner avant le 26/12"], "x", ["📄 Ordonnance à scanner avant le 26/12"]), null);
  assert.equal(tacheDeConversation([], "x"), null);
  assert.equal(tacheDeConversation(["Appeler", "Scanner"], "x", ["appeler"])?.titre, "Scanner");
});

test("rappel demandé explicitement : la tâche passe « À faire », sinon « Pour information »", () => {
  for (const m of ["Rappelle-moi d'appeler la mutuelle demain", "Fais-moi penser à commander les verres", "Ajoute une tâche pour vérifier le devis", "N'oublie pas la carte mutuelle", "mets un rappel pour lundi",
    "Mets ça à faire pour demain", "Peux-tu me le rappeler vendredi ?", "Note-le dans les choses à faire"]) {
    assert.equal(rappelDemande(m), true, m);
  }
  for (const m of ["Relance la facturation", "Le n° adhérent est 123", "Où en est ma PEC ?", "Rappelle le client pour sa monture"]) {
    assert.equal(rappelDemande(m), false, m);
  }
  const base = { id: "a", type: "autre", source: "agent", created_at: "2026-12-22T12:23:00Z", dossier_id: "d1" };
  const suggestion = tacheDeConversation(["Vérifier la mutuelle"], "Le client a changé de mutuelle")!;
  const rappel = tacheDeConversation(["Appeler la mutuelle"], "Rappelle-moi d'appeler la mutuelle")!;
  assert.equal(niveauTache({ ...base, ...suggestion }, new Map()).niveau, "information");
  assert.equal(niveauTache({ ...base, ...rappel }, new Map()).niveau, "a_faire");
});
