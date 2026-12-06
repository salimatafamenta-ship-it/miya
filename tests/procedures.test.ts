import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { executerProcedure, lirePlan, proposerProcedure } from "../lib/procedures/moteur";
import { champDemontre, navigateurProcedure, navigateurSurveille, observerGesteProcedure, observerRechercheDemontree, requeteRejeuAutorisee } from "../lib/procedures/playwright";
import { piloteFictif } from "../lib/procedures/pilote";
import { creerPlanRecherche, entrainementAutorise, entrainementAutoriseRobot, lireEntrainement, modeTestEntrainement, sessionEntrainement } from "../lib/procedures/entrainement";
import { COMPTE_FICTIF, planMyEasyFictif, servirMyEasyFictif } from "../scripts/banc/myeasy-fictif";

test("un poste jumelé utilise l'autorisation du relais, jamais la variable locale", () => {
  assert.equal(entrainementAutoriseRobot("pilote", true, true, undefined), true);
  assert.equal(entrainementAutoriseRobot("pilote", true, undefined, "pilote"), false);
  assert.equal(entrainementAutoriseRobot("pilote", true, "true", "pilote"), false);
  assert.equal(entrainementAutoriseRobot("autre", false, true, "pilote"), false);
  assert.equal(entrainementAutoriseRobot("pilote", false, false, "pilote"), true);
});

test("le test pilote n’utilise jamais l’IA par défaut faute de plan ou si le pilote est désactivé", () => {
  const options = { pilote: true, historique: false, referencePresente: false, planPublie: false };
  assert.equal(modeTestEntrainement(options), "indisponible");
  assert.equal(modeTestEntrainement({ ...options, planPublie: true }), "supervise");
  assert.equal(modeTestEntrainement({ ...options, pilote: false, planPublie: true, referencePresente: true }), "indisponible");
  assert.equal(modeTestEntrainement({ ...options, historique: true }), "historique");
  assert.equal(modeTestEntrainement({ ...options, pilote: false }), "historique");
});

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

test("publication surveillée : forme stricte, accès HTTPS et magasin pilote explicite", () => {
  const champs = { compte: "Compte magasin fictif", bouton: "Rechercher", resultat: "Résultats" };
  assert.equal(entrainementAutorise("autre", "magasin-pilote"), false);
  assert.equal(entrainementAutorise("magasin-pilote", "magasin-pilote"), true);
  assert.equal(sessionEntrainement("http://myeasy.invalid/recherche", champs), null);
  const session = sessionEntrainement("https://myeasy.invalid/recherche?ancien=secret-fictif", champs);
  assert.ok(session);
  const plan = creerPlanRecherche("demo-fictive", "Référence", session);
  assert.ok(plan);
  const charge = { accesId: "12345678-0000-4000-8000-000000000001", session, plan };
  assert.deepEqual(lireEntrainement(charge), charge);
  assert.equal(lireEntrainement({ ...charge, session: { ...session, origine: "https://myeasy.invalid/autre" } }), null);
  assert.equal(lireEntrainement({ ...charge, plan: { ...plan, etapes: [...plan.etapes, plan.etapes[1]] } }), null);
  assert.ok(!JSON.stringify(charge).includes("secret-fictif"));
});

test("démonstration et rejeu HTTPS simulés : compte, formulaire GET, résultat et refus d’un POST", {
  skip: !process.env.MIYA_CHROMIUM && !process.env.MIYA_TEST_BROWSER,
}, async () => {
  const url = "https://myeasy.invalid/recherche";
  const session = sessionEntrainement(url, { compte: "Magasin fictif", bouton: "Rechercher", resultat: "Résultats" });
  assert.ok(session);
  const browser = await chromium.launch({ executablePath: process.env.MIYA_CHROMIUM });
  try {
    const page = await browser.newPage();
    let method = "get", compte = "Magasin fictif", soumissions = 0;
    await page.route("**/*", async (route) => {
      const cible = new URL(route.request().url());
      if (cible.hostname !== "myeasy.invalid" || cible.pathname !== "/recherche") return route.abort();
      const resultat = cible.searchParams.has("reference");
      if (resultat) soumissions++;
      await route.fulfill({ contentType: "text/html; charset=utf-8", body: `
        <header><span>${compte}</span></header>
        <form action="/recherche" method="${method}"><label>Référence <input name="reference"></label><button>Rechercher</button></form>
        ${resultat ? '<section aria-label="Résultats"><table><tr><td>Résultat fictif</td></tr></table></section>' : ''}
      ` });
    });
    await page.goto(url);
    await page.getByRole("textbox").fill("ESSAI-DEMONSTRATION");
    const nom = await champDemontre(page, session);
    assert.equal(nom, "Référence");
    const plan = creerPlanRecherche("demo-fictive", nom!, session);
    const rejouer = async () => executerProcedure(plan, { reference: "ESSAI-REJEU" }, async () => {
      await page.goto(url);
      return navigateurSurveille(page, session);
    });
    const ok = await rejouer();
    assert.equal(ok.issue, "terminee");
    assert.equal(ok.resultat, "unique");
    assert.equal(ok.mesures.appelsIA, 0);
    assert.equal(soumissions, 1);
    method = "post";
    assert.equal((await rejouer()).issue, "interface_modifiee");
    assert.equal(soumissions, 1);
    method = "get";
    compte = "Autre magasin fictif";
    assert.equal((await rejouer()).issue, "session_invalide");
    assert.equal(soumissions, 1);
  } finally { await browser.close(); }
});

test("recherche SPA : seul le GET démontré avec la référence attendue est admis", () => {
  const contexte = sessionEntrainement("https://myeasy.invalid/clients", { compte: "Magasin", bouton: "Rechercher", resultat: "Résultats" });
  assert.ok(contexte);
  const session = { ...contexte, rechercheHttp: { chemin: "/api/search", parametre: "q" } };
  const requete = { url: "https://myeasy.invalid/api/search?q=fictif", methode: "GET", type: "fetch", documentPrincipal: false };
  assert.equal(requeteRejeuAutorisee(session, "fictif", requete), true);
  assert.equal(requeteRejeuAutorisee(contexte, "fictif", requete), false);
  assert.equal(requeteRejeuAutorisee(session, "autre", requete), false);
  assert.equal(requeteRejeuAutorisee(session, "fictif", { ...requete, methode: "POST" }), false);
  assert.equal(requeteRejeuAutorisee(session, "fictif", { ...requete, url: requete.url + "&action=confirmer" }), false);
  assert.equal(requeteRejeuAutorisee(session, "fictif", { ...requete, url: requete.url.replace("myeasy.invalid", "autre.invalid") }), false);
  assert.equal(requeteRejeuAutorisee(session, "fictif", { ...requete, url: "https://myeasy.invalid/api/delete", type: "image" }), false);
  assert.equal(requeteRejeuAutorisee(session, "fictif", {
    ...requete, url: "https://myeasy.invalid/clients?q=fictif", type: "document", documentPrincipal: true,
  }), false);
  const plan = creerPlanRecherche("demo-spa", "Référence", session);
  assert.ok(lireEntrainement({ accesId: "12345678-0000-4000-8000-000000000001", session, plan }));
  assert.equal(lireEntrainement({
    accesId: "12345678-0000-4000-8000-000000000001", session: { ...session, rechercheHttp: { chemin: "/api/facturer", parametre: "q" } }, plan,
  }), null);
});

test("démonstration et rejeu d’une recherche XHR/GET sans navigation ni réemploi d’un résultat périmé", {
  skip: !process.env.MIYA_CHROMIUM && !process.env.MIYA_TEST_BROWSER,
}, async () => {
  const url = "https://myeasy.invalid/clients";
  const contexte = sessionEntrainement(url, { compte: "Magasin fictif", bouton: "Rechercher", resultat: "Résultats" });
  assert.ok(contexte);
  const browser = await chromium.launch({ executablePath: process.env.MIYA_CHROMIUM });
  try {
    const page = await browser.newPage();
    let remplir = true;
    await page.route("**/*", (route) => {
      const cible = new URL(route.request().url());
      if (cible.hostname !== "myeasy.invalid") return route.abort();
      if (cible.pathname === "/api/search") return route.fulfill({ json: { resultat: cible.searchParams.get("q") } });
      if (cible.pathname !== "/clients") return route.abort();
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: `
        <header><span>Magasin fictif</span></header>
        <label>Référence<input id="ref"></label><button>Rechercher</button>
        <section aria-label="Résultats"><table><tr><td>Résultat précédent</td></tr></table></section>
        <script>
          document.querySelector("button").onclick = async () => {
            const req = new XMLHttpRequest();
            req.onload = () => {
              if (${remplir}) document.querySelector("td").textContent = JSON.parse(req.responseText).resultat;
            };
            req.open("GET", "/api/search?q=" + encodeURIComponent(document.querySelector("#ref").value));
            req.send();
          };
        </script>
      ` });
    });
    await page.goto(url);
    await page.getByRole("textbox").fill("ESSAI-DÉMONSTRATION");
    const champ = await champDemontre(page, contexte);
    assert.equal(champ, "Référence");
    const bouton = page.getByRole("button", { name: contexte.bouton });
    const boite = await bouton.boundingBox();
    assert.ok(boite);
    const demo = await observerRechercheDemontree(page, contexte, champ!, {
      x: boite.x + boite.width / 2, y: boite.y + boite.height / 2,
    }, () => bouton.click());
    assert.deepEqual(demo, { native: false, transport: { chemin: "/api/search", parametre: "q" } });
    assert.ok(!JSON.stringify(demo).includes("DÉMONSTRATION"));
    const session = { ...contexte, rechercheHttp: demo.transport ?? undefined };
    const plan = creerPlanRecherche("demo", champ!, session);
    const rejouer = async () => executerProcedure(plan, { reference: "ESSAI-REJEU" }, async () => {
      await page.goto(url);
      return navigateurSurveille(page, session);
    });
    const ok = await rejouer();
    assert.equal(ok.issue, "terminee");
    assert.equal(ok.resultat, "unique");
    assert.equal(ok.mesures.appelsIA, 0);
    remplir = false;
    assert.equal((await rejouer()).issue, "interface_modifiee");
  } finally { await browser.close(); }
});
