// Une question du robot ne bloque pas tout le magasin : attente courte, puis la mission est libérée,
// et la réponse de l'opticien relance la même demande. Contrôle de reprise associé (lib/ia/reprise.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { ATTENTE_REPONSE_MS, etapeDeLaQuestion, rappelQuestion, suiteAttente, textesQuestion, type Question } from "../lib/robot-question";
import { controleReprise, memoriserReprise } from "../lib/ia/reprise";

const attente = { question: true, ecouleMs: 0, activite: false, reponse: false, enPause: false };
const q: Question = { texte: "Quel est le numéro d'adhérent ?", etape: "Saisie de l'adhérent (Portail, page « Nouvelle demande »)", posee_le: "2027-01-05T10:00:00.000Z" };

test("attente : sans réponse au bout du délai, la mission est libérée", () => {
  assert.equal(suiteAttente(attente), "attendre");
  assert.equal(suiteAttente({ ...attente, ecouleMs: ATTENTE_REPONSE_MS - 1 }), "attendre");
  assert.equal(suiteAttente({ ...attente, ecouleMs: ATTENTE_REPONSE_MS }), "liberer");
});

test("attente : une réponse écrite rend la main au robot tout de suite", () => {
  assert.equal(suiteAttente({ ...attente, reponse: true, ecouleMs: 5_000 }), "rendre");
});

test("attente : dès que l'opticien agit à l'écran, il garde la main", () => {
  assert.equal(suiteAttente({ ...attente, activite: true, ecouleMs: ATTENTE_REPONSE_MS * 3 }), "attendre");
  assert.equal(suiteAttente({ ...attente, activite: true, reponse: true }), "attendre");
  assert.equal(suiteAttente({ ...attente, enPause: true, ecouleMs: ATTENTE_REPONSE_MS * 3 }), "attendre");
});

test("attente : hors question (démonstration, prise de main, formation), rien ne change", () => {
  assert.equal(suiteAttente({ ...attente, question: false, ecouleMs: ATTENTE_REPONSE_MS * 10 }), "attendre");
  assert.equal(suiteAttente({ ...attente, question: false, reponse: true }), "attendre");
});

test("étape : celle que l'IA nomme, avec le site et la page ; sinon le site et la page", () => {
  assert.equal(etapeDeLaQuestion({ etape: "Saisie  de l'adhérent", site: "Portail", titrePage: "Nouvelle demande" }), "Saisie de l'adhérent (Portail, page « Nouvelle demande »)");
  assert.equal(etapeDeLaQuestion({ site: "Portail", titrePage: "Nouvelle demande" }), "Portail, page « Nouvelle demande »");
  assert.equal(etapeDeLaQuestion({ etape: 12, site: "Portail", titrePage: "" }), "Portail");
});

test("textes : l'opticien lit la question, l'étape et comment répondre", () => {
  const t = textesQuestion(q, "Demande de prise en charge");
  assert.match(t.raison, /Miya attend votre réponse/);
  assert.match(t.raison, /Quel est le numéro d'adhérent \?/);
  assert.match(t.raison, /Étape : Saisie de l'adhérent/);
  assert.match(t.tacheTitre, /Demande de prise en charge/);
  assert.match(t.tacheDetail, /Répondez dans la conversation du dossier/);
  assert.match(t.tacheDetail, /Les autres dossiers continuent/);
  assert.match(t.note, /Répondez ici/);
});

test("reprise : la question est rappelée à l'IA avec la réponse de l'opticien", () => {
  assert.equal(rappelQuestion(null, ["x"]), "");
  const avec = rappelQuestion(q, ["Adhérent 123456"]);
  assert.match(avec, /Quel est le numéro d'adhérent \?/);
  assert.match(avec, /Sa réponse : « Adhérent 123456 »/);
  assert.match(avec, /sans refaire ce qui est déjà fait/);
  const sans = rappelQuestion(q, []);
  assert.match(sans, /sans réponse écrite/);
  assert.match(sans, /une seule fois/);
});

const etat = { tours: 4, journal: [{ t: "10:00", texte: "Clic « Valider la recherche »" }], telecharges: [], consignes: [] };
const ctx = { pecAvecDocument: false, pecDejaTraitee: false };

test("reprise après une question : la réponse suffit, sans « J'ai vérifié », si rien n'a été engagé", () => {
  // Un bouton « Valider la recherche » a été cliqué (libellé sensible), mais aucun geste qui engage
  const r = memoriserReprise("Question", { ...etat, sensibles: [{ t: "10:00", texte: "clic sur « Valider la recherche »" }], question: q });
  assert.deepEqual(r.question, q);
  assert.deepEqual(controleReprise(r, ctx), { bloquer: false, raisons: [] });
});

test("reprise après une question : un envoi déjà fait bloque toujours la reprise", () => {
  const gestes = [{ t: "10:01", operations: ["auto.pec"], libelle: "Envoyer la demande", site: "Portail" }];
  const r = memoriserReprise("Question", { ...etat, sensibles: [], gestes, question: q });
  const c = controleReprise(r, ctx);
  assert.equal(c.bloquer, true);
  assert.deepEqual(c.raisons, ["Action déjà faite avant la pause : clic sur « Envoyer la demande » (Portail)"]);
  // Les autres contrôles restent en vigueur
  assert.equal(controleReprise({ ...memoriserReprise("Question", { ...etat, question: q }) }, { pecAvecDocument: false, pecDejaTraitee: true }).bloquer, true);
});

test("reprise hors question : le contrôle existant ne change pas", () => {
  const r = memoriserReprise("Budget", { ...etat, sensibles: [{ t: "10:00", texte: "clic sur « Valider la recherche »" }] });
  assert.equal(r.question, undefined);
  assert.equal(r.gestes, undefined);
  assert.equal(r.du_logiciel, undefined);
  assert.equal(controleReprise(r, ctx).bloquer, true);
  assert.equal(controleReprise({ ...r, verifiee: true }, ctx).bloquer, false);
});

test("reprise : les documents venus du logiciel sont gardés en mémoire d'une pause à l'autre", () => {
  const r = memoriserReprise("Budget", { ...etat, telecharges: ["d1", "d2"], du_logiciel: ["d2"] });
  assert.deepEqual(r.du_logiciel, ["d2"]);
});
