// Phase 3 — stratégie de consommation du robot. Tests GRATUITS : aucun appel à l'IA.
import { test } from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { categoriePlafond, routageValide } from "../lib/ia/routeur";
import { cleTour, escalade, gestesPourApprentissage, niveauTour, texteLecture, TOURS_MAX_PAR_NIVEAU, type EtatTour } from "../lib/ia/robot-strategie";
import { elaguerParLots, mesurer, LECTURES_GARDEES } from "../lib/ia/elagage";

test("robot : modèle de départ selon la catégorie ; sans réglage tout reste sur Opus ; découverte toujours Opus", () => {
  assert.equal(niveauTour("simple", {}), "opus");
  assert.equal(niveauTour("simple", { "robot:tour:simple": "sonnet" }), "sonnet");
  assert.equal(niveauTour("standard", { "robot:tour:simple": "haiku" }), "opus", "le réglage d'une autre catégorie ne s'applique pas");
  assert.equal(niveauTour("decouverte", { "robot:tour:decouverte": "haiku" }), "opus");
  assert.equal(niveauTour("inconnue", { "robot:tour:simple": "haiku" }), "opus", "catégorie inconnue → découverte → Opus");
  assert.equal(cleTour(null), "robot:tour:decouverte");
  // Le robot peut demander plus fort (après une escalade), jamais moins que le réglage
  assert.equal(niveauTour("simple", { "robot:tour:simple": "haiku" }, "sonnet"), "sonnet");
  assert.equal(niveauTour("simple", { "robot:tour:simple": "sonnet" }, "haiku"), "sonnet");
  assert.deepEqual(routageValide({ "robot:tour:simple": "haiku", "robot:tour:decouverte": "haiku", "robot:tour": "haiku" }), { "robot:tour:simple": "haiku" });
});

test("robot : catégorie de plafond tirée de la clé de mission", () => {
  const categories = { "mission:annuler_pec": "simple", "mission:dossier_pec_complet": "complexe" };
  assert.equal(categoriePlafond("mission:annuler_pec", categories), "simple");
  assert.equal(categoriePlafond("mission:dossier_pec_complet", categories), "complexe");
  assert.equal(categoriePlafond("decouverte", categories), "decouverte");
  assert.equal(categoriePlafond("mission:inconnue", categories), "standard");
});

test("robot : escalade vers le haut seulement, sur blocage ; jamais au-delà d'Opus", () => {
  const e = (x: Partial<EtatTour>): EtatTour => ({ niveau: "haiku", categorie: "simple", tours: 1, echecsDeSuite: 0, ...x });
  assert.equal(escalade(e({}), "tour"), null, "tour ordinaire : rien");
  assert.equal(escalade(e({}), "prise_en_main"), null);
  assert.deepEqual(escalade(e({ niveau: "sonnet" }), "abandon"), { vers: "opus", raison: "abandon" });
  assert.deepEqual(escalade(e({ echecsDeSuite: 2 }), "tour"), { vers: "sonnet", raison: "echecs_repetes" });
  assert.deepEqual(escalade(e({ tours: TOURS_MAX_PAR_NIVEAU.simple }), "tour"), { vers: "sonnet", raison: "trop_de_tours" });
  for (const ev of ["prise_en_main", "abandon", "reponse_tronquee", "arret_sans_action", "tour"] as const)
    assert.equal(escalade(e({ niveau: "opus", echecsDeSuite: 9, tours: 999 }), ev), null, `Opus : ${ev} ne change rien`);
});

test("robot : lecture de page — identique à la précédente → une ligne ; tronquée au-delà de 20 000 caractères", () => {
  const page = "- heading \"Patient\" [ref=e1]\n- button \"Valider\" [ref=e2]";
  assert.equal(texteLecture(page, null, "https://a/x").inchangee, false);
  const meme = texteLecture(page, { url: "https://a/x", texte: page }, "https://a/x");
  assert.ok(meme.inchangee && meme.texte.length < 100);
  assert.equal(texteLecture(page, { url: "https://a/y", texte: page }, "https://a/x").inchangee, false, "autre adresse : relue en entier");
  const longue = texteLecture("x".repeat(30_000), null, "u");
  assert.ok(longue.texte.length < 20_200 && /tronquée/.test(longue.texte));
});

test("robot : élagage groupé des anciennes lectures longues (les 2 dernières restent entières)", () => {
  const lecture = (i: number) => `lecture ${i} ` + "y".repeat(40_000);
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: "Mission" }];
  for (let i = 0; i < 3; i++) {
    messages.push({ role: "assistant", content: [{ type: "tool_use", id: `t${i}`, name: "lire_page", input: {} }] });
    messages.push({ role: "user", content: [{ type: "tool_result", tool_use_id: `t${i}`, content: lecture(i) }] });
  }
  assert.equal(elaguerParLots(messages), false, "sous le seuil (120 000 caractères) : rien n'est retiré, le cache reste intact");
  for (let i = 3; i < 5; i++) {
    messages.push({ role: "assistant", content: [{ type: "tool_use", id: `t${i}`, name: "lire_page", input: {} }] });
    messages.push({ role: "user", content: [{ type: "tool_result", tool_use_id: `t${i}`, content: lecture(i) }] });
  }
  assert.equal(elaguerParLots(messages), true);
  const textes = messages.flatMap((m) => (typeof m.content === "string" ? [] : m.content))
    .filter((b) => b.type === "tool_result").map((b) => String((b as { content: unknown }).content));
  assert.equal(textes.filter((t) => t.startsWith("lecture")).length, LECTURES_GARDEES);
  assert.ok(textes[4].startsWith("lecture 4") && textes[3].startsWith("lecture 3"), "les plus récentes sont gardées");
  assert.ok(mesurer(messages).lectures <= 2 * 40_020);
});


test("la consigne seule, les erreurs et la saisie masquée ne déclenchent pas l’apprentissage", () => {
  const sansManipulation = ["Consigne : cherchez l’onglet suivant", "(échec : réseau)", "Saisie du mot de passe (masqué)"];
  assert.deepEqual(gestesPourApprentissage(sansManipulation), []);
  assert.deepEqual(gestesPourApprentissage([...sansManipulation, "Clic sur « Clients »"]), ["Clic sur « Clients »"]);
});
