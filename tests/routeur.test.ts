// Phase 2 — routeur multi-modèles. Tests GRATUITS : aucun appel à l'IA (appels simulés).
import { test } from "node:test";
import assert from "node:assert/strict";
import { adapterParams, chaine, estVerrouillee, MODELE_DE, niveauSuivant, parEscalade, routageValide, verdictStructure, verdictTexte, type Niveau } from "../lib/ia/routeur";
import { requeteRoutable } from "../lib/ia/relais";
import { etatVersion } from "../lib/robots-version";

test("routeur : sans réglage tout reste sur Opus ; routes verrouillées toujours sur Opus", () => {
  assert.deepEqual(chaine("routeur", {}), ["opus"]);
  assert.deepEqual(chaine("routeur", null), ["opus"]);
  assert.deepEqual(chaine("routeur", { routeur: "haiku" }), ["haiku", "sonnet", "opus"]);
  assert.deepEqual(chaine("ticket", { ticket: "sonnet" }), ["sonnet", "opus"]);
  assert.deepEqual(chaine("ticket", { ticket: "gpt" }), ["opus"], "valeur inconnue → Opus");
  for (const r of ["agent:prise_en_charge", "agent:facturation", "superviseur:devis", "assistant_createur", "robot:tour"]) {
    assert.ok(estVerrouillee(r), r);
    assert.deepEqual(chaine(r, { [r]: "haiku" }), ["opus"], `${r} reste sur Opus même si un réglage le demande`);
  }
  assert.ok(!estVerrouillee("agent:devis"));
  assert.ok(estVerrouillee("robot:tour:decouverte"), "plateforme inconnue : toujours Opus");
  assert.ok(!estVerrouillee("robot:tour:simple"));
  // Escalade décidée par le superviseur : jamais plus bas que le réglage, jamais plus bas que demandé
  assert.deepEqual(chaine("agent:devis", { "agent:devis": "haiku" }, "sonnet"), ["sonnet", "opus"]);
  assert.deepEqual(chaine("agent:devis", { "agent:devis": "sonnet" }, "haiku"), ["sonnet", "opus"]);
  assert.equal(niveauSuivant("haiku"), "sonnet");
  assert.equal(niveauSuivant("opus"), null);
});

test("routeur : réglage nettoyé (routes inconnues ou verrouillées et niveaux invalides ignorés)", () => {
  assert.deepEqual(routageValide({
    routeur: "haiku", ticket: "sonnet", "agent:facturation": "haiku", "superviseur:devis": "haiku",
    inconnue: "haiku", "job:lecons": "mistral", "agent:devis": "opus",
  }), { routeur: "haiku", ticket: "sonnet", "agent:devis": "opus" });
});

test("routeur : verdicts — vide, tronqué ou hors format → escalade ; refus → arrêt", () => {
  assert.equal(verdictTexte({ stop_reason: "end_turn", content: [{ type: "text", text: "Étape 1" }] }), "ok");
  assert.equal(verdictTexte({ stop_reason: "end_turn", content: [{ type: "text", text: "  " }] }), "escalader");
  assert.equal(verdictTexte({ stop_reason: "max_tokens", content: [{ type: "text", text: "Étape" }] }), "escalader");
  assert.equal(verdictTexte({ stop_reason: "refusal", content: [] }), "refus");
  assert.equal(verdictStructure({ stop_reason: "end_turn", parsed_output: { a: 1 } }), "ok");
  assert.equal(verdictStructure({ stop_reason: "end_turn", parsed_output: null }), "escalader");
  assert.equal(verdictStructure({ stop_reason: "end_turn", parsed_output: { a: 1 } }, () => false), "escalader");
  assert.equal(verdictStructure({ stop_reason: "refusal", parsed_output: null }), "refus");
});

test("routeur : escalade vers le haut seulement, un essai par modèle, jamais sur un refus ni sur une erreur", async () => {
  const essais: string[] = [];
  const reponses: Record<Niveau, string> = { haiku: "", sonnet: "ok", opus: "ok" };
  const r = await parEscalade(["haiku", "sonnet", "opus"], async (modele, niv, i) => { essais.push(`${i}:${modele}`); return reponses[niv]; },
    (x) => (x ? "ok" : "escalader"));
  assert.deepEqual(essais, [`0:${MODELE_DE.haiku}`, `1:${MODELE_DE.sonnet}`]);
  assert.equal(r.niveau, "sonnet"); assert.equal(r.escalades, 1);

  // Refus de sécurité : rendu tel quel, AUCUN autre modèle essayé
  essais.length = 0;
  const refus = await parEscalade(["haiku", "sonnet", "opus"], async (m) => { essais.push(m); return "refus"; }, () => "refus");
  assert.equal(essais.length, 1); assert.equal(refus.verdict, "refus");

  // Erreur (budget atteint, panne) : remonte, pas d'escalade
  essais.length = 0;
  await assert.rejects(parEscalade(["haiku", "opus"], async (m) => { essais.push(m); throw new Error("budget"); }, () => "ok"), /budget/);
  assert.equal(essais.length, 1);

  // Dernier modèle inutilisable : on s'arrête (pas de boucle), le résultat est rendu à l'appelant
  const fin = await parEscalade(["sonnet", "opus"], async () => "", () => "escalader");
  assert.equal(fin.niveau, "opus"); assert.equal(fin.escalades, 1);
});

test("routeur : paramètres adaptés — seul le modèle change (effort et options conservés)", () => {
  const p = { model: "claude-opus-5-5", max_tokens: 100, output_config: { effort: "medium", format: { type: "json_schema" } } };
  const h = adapterParams(p, "haiku");
  assert.equal(h.model, "claude-haiku-5-5");
  assert.deepEqual(h.output_config, p.output_config, "Haiku 5.5 accepte l'effort (low à max)");
  assert.equal(p.model, "claude-opus-5-5", "la requête d'origine n'est pas modifiée");
  assert.equal(adapterParams(p, "sonnet").model, "claude-sonnet-5-5");
});

test("routeur : le relais ne change le modèle que pour une rédaction simple (ni outils, ni réflexion, ni bêta)", () => {
  const base = { model: "claude-opus-5-5", max_tokens: 100, messages: [] };
  assert.ok(requeteRoutable("robot:rediger", base, null));
  assert.ok(requeteRoutable("robot:apprendre", base, null));
  assert.ok(!requeteRoutable("robot:tour", base, null));
  assert.ok(!requeteRoutable("robot:rediger", { ...base, tools: [] }, null));
  assert.ok(!requeteRoutable("robot:rediger", { ...base, thinking: { type: "adaptive" } }, null));
  assert.ok(!requeteRoutable("robot:rediger", base, "thinking-binding-controls-2026-08-01"));
});

test("robots : état de version comparé au site", () => {
  assert.equal(etatVersion("abc1234def", "abc1234def"), "a_jour");
  assert.equal(etatVersion("0000000", "abc1234def"), "en_retard");
  assert.equal(etatVersion(null, "abc1234def"), "inconnue");
  assert.equal(etatVersion("abc1234def", "inconnue"), "inconnue");
});
