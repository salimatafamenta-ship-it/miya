import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { executerProcedure, lirePlan, proposerProcedure } from "../lib/procedures/moteur";
import { navigateurProcedure, observerGesteProcedure } from "../lib/procedures/playwright";
import { piloteFictif } from "../lib/procedures/pilote";
import { COMPTE_FICTIF, planMyEasyFictif, servirMyEasyFictif } from "../scripts/banc/myeasy-fictif";

test("prévol : demande seulement l’entrée manquante, sans création de navigateur", async () => {
  const bilan = await executerProcedure(planMyEasyFictif, {}, async () => assert.fail("pas de navigateur"));
  assert.equal(bilan.issue, "information_manquante");
  assert.deepEqual(bilan.manquantes, ["reference"]);
  assert.equal(bilan.mesures.appelsIA, 0);
});

test("démonstration : proposition typée sans valeur patient ni action arbitraire", () => {
  const proposition = proposerProcedure("v2", planMyEasyFictif.etapes);
  assert.equal(proposition?.statut, "propose");
  assert.deepEqual(proposition?.plan.entree, ["reference"]);
  assert.equal(lirePlan({ ...planMyEasyFictif, entree: [] }), null);
  assert.equal(lirePlan({ ...planMyEasyFictif, etapes: [{ type: "script", code: "invalide" }] }), null);
});

test("prise en main ou arrêt : le moteur cesse avant la prochaine action", async () => {
  let verifications = 0;
  let actions = 0;
  const bilan = await executerProcedure(planMyEasyFictif, { reference: "ESSAI-1" }, async () => ({
    verifierSession: async () => true, unique: async () => true,
    saisir: async () => { actions++; }, rechercher: async () => assert.fail("recherche interrompue"),
  }), async () => ++verifications < 4);
  assert.equal(bilan.issue, "interrompue");
  assert.equal(actions, 1);
});

test("MyEasy fictif sur Chromium : nominal sans IA, absence, ambiguïté, dérive et mauvais compte", {
  skip: !process.env.MIYA_CHROMIUM && !process.env.MIYA_TEST_BROWSER,
}, async () => {
  const { serveur, url } = await servirMyEasyFictif();
  try {
    const browser = await chromium.launch({ executablePath: process.env.MIYA_CHROMIUM });
    try {
      const page = await browser.newPage();
      // Le banc ne peut joindre que son propre site HTTP.
      await page.route("**/*", (route) => new URL(route.request().url()).origin === new URL(url).origin
        ? route.continue() : route.abort());
      await page.goto(url);
      const champ = page.getByRole("textbox", { name: "Référence client fictive" });
      await champ.fill("ESSAI-999");
      const entree = await observerGesteProcedure(page, new URL(url).origin, COMPTE_FICTIF, { type: "texte" });
      const bouton = await page.getByRole("button", { name: "Rechercher" }).boundingBox();
      assert.ok(bouton);
      const recherche = await observerGesteProcedure(page, new URL(url).origin, COMPTE_FICTIF,
        { type: "clic", x: bouton.x + bouton.width / 2, y: bouton.y + bouton.height / 2 });
      assert.deepEqual([entree, recherche], planMyEasyFictif.etapes.slice(1));
      assert.ok(!JSON.stringify([entree, recherche]).includes("ESSAI-999"));
      for (const [reference, query, issue, resultat, actions] of [
        ["ESSAI-1", "", "terminee", "unique", 2],
        ["ESSAI-0", "", "terminee", "absent", 2],
        ["ESSAI-2", "", "resultat_ambigu", "multiple", 2],
        ["ESSAI-1", "?derive", "interface_modifiee", undefined, 1],
        ["ESSAI-1", "?autre-compte", "session_invalide", undefined, 0],
      ] as const) {
        const bilan = await executerProcedure(planMyEasyFictif, { reference }, async () => {
          await page.goto(url + query);
          return navigateurProcedure(page, new URL(url).origin,
            async () => await page.locator("body").getAttribute("data-miya-compte") === COMPTE_FICTIF);
        });
        assert.equal(bilan.issue, issue);
        assert.equal(bilan.resultat, resultat);
        assert.equal(bilan.mesures.actionsSansIA, actions);
        assert.equal(bilan.mesures.appelsIA, 0);
        assert.equal(bilan.mesures.coutUsd, 0);
      }
    } finally { await browser.close(); }
  } finally { await new Promise<void>((resolve) => serveur.close(() => resolve())); }
});

test("pilote worker : réservé au compte de recette, à l’origine locale et aux références fictives", () => {
  const contexte = { demo: true, mission: "executer_savoir_faire", url: "http://127.0.0.1:7777", dossier: null, documents: [] };
  const charge = { plan_fictif: planMyEasyFictif, entrees_fictives: { reference: "ESSAI-1", autre: "donnée non autorisée" } };
  const origine = "http://127.0.0.1:7777";
  assert.deepEqual(piloteFictif(contexte, charge, origine)?.entrees, { reference: "ESSAI-1" });
  assert.equal(piloteFictif({ ...contexte, demo: false }, charge, origine), null);
  assert.equal(piloteFictif({ ...contexte, dossier: "fictif" }, charge, origine), null);
  assert.equal(piloteFictif(contexte, charge, undefined), null);
  assert.equal(piloteFictif({ ...contexte, url: "https://exemple.invalid/" }, charge, origine), null);
});
