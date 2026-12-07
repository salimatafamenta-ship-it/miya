import { strict as assert } from "node:assert";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import test from "node:test";
import { chromium } from "playwright";
import { executerProcedure, type ActionProcedure, type PlanProcedure } from "../lib/procedures/moteur";
import {
  COMPTE_AUTO,
  configurationEntrainement,
  creerPlanRecherche,
  lireEntrainement,
  memeDomaineRacine,
  planifierTestTache,
  sessionEntrainement,
  verifierOrigineAcces,
} from "../lib/procedures/entrainement";
import {
  analyserProcedureEcrite,
  fusionnerCorrectionEtape,
  messageBlocageOpticien,
  resumerEtatApprentissage,
} from "../lib/procedures/apprentissage";
import {
  champDemontre,
  detecterClicNavigation,
  detecterCompteVisible,
  detecterZoneResultats,
  estPageBlanche,
  executerEssaiProgressifSansIA,
  navigateurSurveille,
  observerRechercheAutomatique,
  protegerRejeu,
  requeteDemonstrationAutorisee,
  requeteRejeuAutorisee,
} from "../lib/procedures/playwright";

const ETAPES_RECHERCHER_CLIENT_MYEASY = [
  { texte: "1. Aller sur MyEasy (onglet Client)." },
  { texte: "2. Ouvrir la fiche client existante ou rechercher le client par son nom et prénom (ou numéro de sécurité sociale / téléphone)." },
  { texte: "3. Saisir le nom et prénom du client dans le champ de recherche puis cliquer sur Rechercher." },
  { texte: "4. Vérifier les résultats affichés dans la liste des clients." },
  { texte: "5. Si plusieurs clients homonymes apparaissent, vérifier la date de naissance et demander confirmation à l’opticien avant de choisir." },
  { texte: "6. Si aucun client ne correspond exactement, ne pas deviner et passer à la création après autorisation." },
  { texte: "Créer un client dans MyEasy", brique: "mini-creer-client" },
];

test("analyse des 7 étapes écrites de « Rechercher un client dans MyEasy » : ne déclare jamais le texte comme maîtrisé et protège homonymes + création", () => {
  const analyse = analyserProcedureEcrite(ETAPES_RECHERCHER_CLIENT_MYEASY);
  assert.equal(analyse.length, 7);
  // Aucune étape déduite du texte seul ne doit être qualifiée de maîtrisée
  assert.equal(analyse.some((e) => e.statut === "maitrisee"), false);
  // Étape 1 (onglet Client) : déduite du texte, jamais testée
  assert.equal(analyse[0]?.statut, "deduite_non_testee");
  assert.equal(analyse[0]?.candidatTexte?.role, "tab");
  assert.equal(analyse[0]?.candidatTexte?.nom, "Client");
  // Étape 5 (homonymes) et 6 (règle métier) : intervention humaine obligatoire
  assert.equal(analyse[4]?.statut, "intervention_humaine");
  // Étape 7 (mini-tâche sensible Créer un client) : protégée
  assert.equal(analyse[6]?.statut, "mini_tache_protegee");
  const resume = resumerEtatApprentissage(analyse);
  assert.equal(resume.maitrisees, 0);
  assert.ok(resume.interventionsHumaines >= 2);
  assert.equal(resume.prochaineAMontrer?.numero, 1);
});

test("analyse avec plan validé + test réussi sans IA : marque uniquement les étapes couvertes comme maîtrisées et garde les règles sensibles protégées", () => {
  const session = sessionEntrainement("https://app.myeasyoptique.fr/clients", {
    compte: COMPTE_AUTO, bouton: "Rechercher", resultat: "Liste des clients", resultatRole: "table",
  });
  assert.ok(session);
  const plan = creerPlanRecherche("demo-1", "Nom ou n° client", session, [{ type: "cliquer", cible: { role: "tab", nom: "Client" } }]);
  assert.ok(plan);
  const analyse = analyserProcedureEcrite(ETAPES_RECHERCHER_CLIENT_MYEASY, { plan, testReussiSansIA: true });
  assert.equal(analyse[0]?.statut, "maitrisee");
  assert.equal(analyse[2]?.statut, "maitrisee");
  assert.equal(analyse[4]?.statut, "intervention_humaine");
  assert.equal(analyse[6]?.statut, "mini_tache_protegee");
});

test("planifierTestTache : jamais de basculement automatique vers une IA payante et débloque le test progressif sans proposition préalable", () => {
  assert.equal(planifierTestTache({ pilote: true, iaAutoriseeExplicitement: false, planPublie: false, aProcedureEcrite: true }), "progressif");
  assert.equal(planifierTestTache({ pilote: true, iaAutoriseeExplicitement: false, planPublie: true, aProcedureEcrite: true }), "supervise");
  assert.equal(planifierTestTache({ pilote: false, iaAutoriseeExplicitement: false, planPublie: false, aProcedureEcrite: true }), "indisponible");
  assert.equal(planifierTestTache({ pilote: true, iaAutoriseeExplicitement: true, planPublie: false, aProcedureEcrite: true }), "assiste_ia");
});

test("configurationEntrainement supprime les champs techniques manuels tout en conservant le contrôle HTTPS et domaine racine", () => {
  const config = configurationEntrainement("https://portail.myeasyoptique.fr/accueil", "Look Optique");
  assert.deepEqual(config, {
    origine: "https://portail.myeasyoptique.fr",
    chemin: "/accueil",
    compte: "Look Optique",
  });
  assert.equal(configurationEntrainement("http://portail.myeasyoptique.fr/accueil"), null);
  assert.equal(memeDomaineRacine("https://app.myeasyoptique.fr", "https://cdn.myeasyoptique.fr"), true);
  assert.equal(memeDomaineRacine("https://app.myeasyoptique.fr", "https://evil.example.com"), false);
  const session = sessionEntrainement("https://portail.myeasyoptique.fr/clients", {
    compte: COMPTE_AUTO, bouton: "Rechercher", resultat: "Liste des clients", resultatRole: "table",
  });
  assert.ok(session);
  assert.equal(verifierOrigineAcces("https://portail.myeasyoptique.fr/accueil", session), true);
  assert.equal(verifierOrigineAcces("https://autre-site.fr/accueil", session), false);
});

test("creerPlanRecherche protège strictement contre les clics sensibles (créer, valider, supprimer, payer)", () => {
  const session = sessionEntrainement("https://app.myeasyoptique.fr/clients", {
    compte: COMPTE_AUTO, bouton: "Rechercher", resultat: "Liste des clients", resultatRole: "table",
  });
  assert.ok(session);
  assert.equal(creerPlanRecherche("demo-bad", "Nom", session, [{ type: "cliquer", cible: { role: "button", nom: "Créer un client" } }]), null);
  assert.equal(creerPlanRecherche("demo-bad-2", "Nom", session, [{ type: "cliquer", cible: { role: "link", nom: "Valider la facture" } }]), null);
  const planOk = creerPlanRecherche("demo-ok", "Nom", session, [{ type: "cliquer", cible: { role: "tab", nom: "Client" } }]);
  assert.ok(planOk);
  assert.equal(planOk.etapes.length, 3);
  assert.equal(planOk.etapes[0]?.type, "cliquer");
  assert.ok(lireEntrainement({ accesId: "00000000-0000-4000-8000-000000000001", session, plan: planOk }));
});

test("reprise au point de blocage et apprentissage cumulatif : ne rejoue pas l'étape 1 déjà validée", async () => {
  const planInitial: PlanProcedure = {
    format: 1, revision: "p-1", entree: ["reference"],
    etapes: [
      { type: "cliquer", cible: { role: "tab", nom: "Client" } },
      { type: "saisir", cible: { role: "textbox", nom: "Ancien champ introuvable" }, variable: "reference" },
      { type: "rechercher", cible: { role: "button", nom: "Rechercher" }, resultat: { role: "table", nom: "Liste des clients" } },
    ],
  };
  const appels: string[] = [];
  const bilanBlocage = await executerProcedure(planInitial, { reference: "ESSAI-01" }, async () => ({
    verifierSession: async () => true,
    unique: async (c) => c.nom !== "Ancien champ introuvable",
    cliquer: async (c) => { appels.push(`clic:${c.nom}`); },
    saisir: async (c, v) => { appels.push(`saisir:${c.nom}=${v}`); },
    rechercher: async (c) => { appels.push(`rechercher:${c.nom}`); return "unique"; },
  }));
  assert.equal(bilanBlocage.issue, "interface_modifiee");
  assert.equal(bilanBlocage.pointBlocageIndex, 1);
  assert.equal(bilanBlocage.etapesResultats?.[0]?.statut, "reussie");
  assert.equal(bilanBlocage.etapesResultats?.[1]?.statut, "non_maitrisee");

  // Correction ciblée uniquement sur l'étape bloquée (index 1), cumulée dans l'état d'apprentissage
  const correction: ActionProcedure = { type: "saisir", cible: { role: "textbox", nom: "Nom ou n° client" }, variable: "reference" };
  const etatCumule = fusionnerCorrectionEtape(null, {
    etapeIndex: 1,
    action: correction,
    horodatage: "2026-12-07T12:00:00.000Z",
    source: "correction_ciblee",
  });
  assert.equal(etatCumule.testReussiSansIA, false);
  assert.equal(etatCumule.corrections[1]?.action.cible.nom, "Nom ou n° client");
  const planCorrige: PlanProcedure = {
    ...planInitial,
    etapes: [planInitial.etapes[0], correction, planInitial.etapes[2]],
  };

  // Reprise exactement au point de blocage (departIndex = 1) sans re-cliquer sur l'onglet Client
  appels.length = 0;
  const bilanReprise = await executerProcedure(planCorrige, { reference: "ESSAI-01" }, async () => ({
    verifierSession: async () => true,
    unique: async () => true,
    cliquer: async (c) => { appels.push(`clic:${c.nom}`); },
    saisir: async (c, v) => { appels.push(`saisir:${c.nom}=${v}`); },
    rechercher: async (c) => { appels.push(`rechercher:${c.nom}`); return "unique"; },
  }), undefined, { departIndex: bilanBlocage.pointBlocageIndex });
  assert.equal(bilanReprise.issue, "terminee");
  assert.equal(bilanReprise.resultat, "unique");
  assert.deepEqual(appels, ["saisir:Nom ou n° client=ESSAI-01", "rechercher:Rechercher"]);
});

test("requêtes autorisées anti-page blanche : autorise les assets passifs du même domaine racine et bloque tout le reste", () => {
  const origine = "https://app.myeasyoptique.fr";
  assert.equal(requeteDemonstrationAutorisee(origine, {
    url: "https://static.myeasyoptique.fr/app.js", methode: "GET", type: "script", documentPrincipal: false,
  }), true);
  assert.equal(requeteDemonstrationAutorisee(origine, {
    url: "https://autre-site.fr/phishing", methode: "GET", type: "document", documentPrincipal: true,
  }), false);
  // Redirections SSO, APIs techniques, blob et autres sites du magasin ne doivent jamais provoquer une boucle « Veuillez Patienter ... »
  assert.equal(requeteDemonstrationAutorisee(origine, {
    url: "https://sso.easy-optic.fr/oauth/authorize", methode: "GET", type: "document", documentPrincipal: true,
  }), true);
  assert.equal(requeteDemonstrationAutorisee(origine, {
    url: "https://api.partenaire-optique.fr/session", methode: "POST", type: "fetch", documentPrincipal: false,
  }), true);
  assert.equal(requeteDemonstrationAutorisee(origine, {
    url: "blob:https://app.myeasyoptique.fr/1234", methode: "GET", type: "script", documentPrincipal: false,
  }), true);
  assert.equal(requeteDemonstrationAutorisee(origine, {
    url: "https://portail.viamedis.net/accueil", methode: "GET", type: "document", documentPrincipal: true,
  }, ["https://portail.viamedis.net"]), true);
  const sessionBase = sessionEntrainement("https://app.myeasyoptique.fr/clients", {
    compte: COMPTE_AUTO, bouton: "Rechercher", resultat: "Liste des clients", resultatRole: "table",
  });
  assert.ok(sessionBase);
  const session = { ...sessionBase, rechercheHttp: { chemin: "/api/clients/search", parametre: "q" } };
  assert.equal(requeteRejeuAutorisee(session, "ESSAI-01", {
    url: "https://static.myeasyoptique.fr/theme.css", methode: "GET", type: "stylesheet", documentPrincipal: false,
  }), true);
  assert.equal(requeteRejeuAutorisee(session, "ESSAI-01", {
    url: "https://app.myeasyoptique.fr/api/clients/search?q=ESSAI-01", methode: "GET", type: "fetch", documentPrincipal: false,
  }), true);
  assert.equal(requeteRejeuAutorisee(session, "ESSAI-01", {
    url: "https://app.myeasyoptique.fr/api/clients/create", methode: "POST", type: "fetch", documentPrincipal: false,
  }), false);
  assert.ok(messageBlocageOpticien("page_blanche").includes("blanche"));
});

test("Chromium bout-en-bout : démonstration sans champs techniques sur un faux MyEasy SPA (onglet Client + /clients + XHR + table) puis rejeu sans IA", async (t) => {
  const executablePath = process.env.MIYA_CHROMIUM;
  if (!executablePath) {
    t.skip("MIYA_CHROMIUM non défini");
    return;
  }
  const fauxClients = [
    { nom: "ESSAI-DUPONT Marie", naissance: "12/04/1982", tel: "0600000001" },
    { nom: "ESSAI-MARTIN Paul", naissance: "03/09/1975", tel: "0600000002" },
  ];
  const htmlAccueil = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Faux MyEasy</title></head><body>
    <header><strong>Look Optique</strong></header>
    <nav role="tablist">
      <a role="tab" href="/accueil">Accueil</a>
      <a role="tab" href="/clients">Client</a>
    </nav>
    <main><h1>Tableau de bord magasin</h1><p>Bienvenue dans le portail fictif MyEasy.</p></main>
  </body></html>`;
  const htmlClients = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Faux MyEasy — Clients</title></head><body>
    <header><strong>Look Optique</strong></header>
    <nav role="tablist">
      <a role="tab" href="/accueil">Accueil</a>
      <a role="tab" href="/clients" aria-selected="true">Client</a>
    </nav>
    <main>
      <h1>Recherche client</h1>
      <label for="q">Nom ou n° client</label>
      <input id="q" type="search" />
      <button id="btn-search" type="button">Rechercher</button>
      <table aria-label="Liste des clients">
        <thead><tr><th>Client</th><th>Naissance</th></tr></thead>
        <tbody id="tbody"></tbody>
      </table>
      <p id="etat" hidden></p>
    </main>
    <script>
      document.getElementById("btn-search").addEventListener("click", async () => {
        const q = document.getElementById("q").value.trim();
        const res = await fetch("/api/clients/search?q=" + encodeURIComponent(q));
        const items = await res.json();
        const tbody = document.getElementById("tbody");
        const table = document.querySelector("table");
        if (items.length) {
          tbody.innerHTML = items.map((c) => "<tr><td>" + c.nom + "</td><td>" + c.naissance + "</td></tr>").join("");
        } else {
          tbody.innerHTML = "";
          const cap = table.querySelector("caption") || table.appendChild(document.createElement("caption"));
          cap.textContent = "Aucun client";
        }
      });
    </script>
  </body></html>`;
  const htmlBlanc = `<!doctype html><html><body><div id="root"></div></body></html>`;

  const serveur = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/blanc") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(htmlBlanc);
      return;
    }
    if (url.pathname === "/clients") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(htmlClients);
      return;
    }
    if (url.pathname === "/api/clients/search") {
      const q = (url.searchParams.get("q") ?? "").toUpperCase();
      const trouve = fauxClients.filter((c) => c.nom.toUpperCase().includes(q));
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(trouve));
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(htmlAccueil);
  });

  await new Promise<void>((resolve) => serveur.listen(0, "127.0.0.1", resolve));
  const adresse = serveur.address();
  assert.ok(adresse && typeof adresse === "object");
  const origine = `http://127.0.0.1:${adresse.port}`;
  const browser = await chromium.launch({ executablePath, headless: true });

  try {
    // 1. Vérification de la détection page blanche
    const pageBlanche = await browser.newPage();
    await pageBlanche.goto(`${origine}/blanc`);
    assert.equal(await estPageBlanche(pageBlanche), true);
    await pageBlanche.goto(`${origine}/accueil`);
    assert.equal(await estPageBlanche(pageBlanche), false);
    await pageBlanche.close();

    // 2. Démonstration automatique sans aucun champ technique saisi par l'opticienne
    const contexteDemo = await browser.newContext();
    const pageDemo = await contexteDemo.newPage();
    await pageDemo.goto(`${origine}/accueil`);
    const configAuto = { origine, chemin: "/accueil", compte: COMPTE_AUTO };

    // Détection automatique du clic sur l'onglet Client
    const tabClient = pageDemo.getByRole("tab", { name: "Client" });
    const boxTab = await tabClient.boundingBox();
    assert.ok(boxTab);
    const pointTab = { x: boxTab.x + boxTab.width / 2, y: boxTab.y + boxTab.height / 2 };
    const navDetectee = await detecterClicNavigation(pageDemo, configAuto, pointTab);
    assert.deepEqual(navDetectee, { type: "cliquer", cible: { role: "tab", nom: "Client" } });
    await pageDemo.mouse.click(pointTab.x, pointTab.y);
    await pageDemo.waitForURL(`${origine}/clients`);

    // Saisie référence fictive dans <input type="search"> et capture automatique du champ (sans conserver la valeur)
    const champInput = pageDemo.getByRole("searchbox", { name: "Nom ou n° client" });
    await champInput.focus();
    const champCapture = await champDemontre(pageDemo, configAuto);
    assert.equal(champCapture, "Nom ou n° client");
    await champInput.fill("ESSAI-DUPONT");

    // Clic sur Rechercher (détecté automatiquement sans configuration manuelle)
    const btn = pageDemo.getByRole("button", { name: "Rechercher" });
    const boxBtn = await btn.boundingBox();
    assert.ok(boxBtn);
    const pointBtn = { x: boxBtn.x + boxBtn.width / 2, y: boxBtn.y + boxBtn.height / 2 };
    const obs = await observerRechercheAutomatique(pageDemo, configAuto, champCapture, pointBtn, () => pageDemo.mouse.click(pointBtn.x, pointBtn.y));

    assert.equal(obs.bouton, "Rechercher");
    assert.equal(obs.chemin, "/clients");
    assert.deepEqual(obs.transport, { chemin: "/api/clients/search", parametre: "q" });

    const zone = await detecterZoneResultats(pageDemo);
    assert.deepEqual(zone, { role: "table", nom: "Liste des clients" });
    const compte = await detecterCompteVisible(pageDemo, "Look Optique");
    assert.equal(compte, "Look Optique");

    const sessionApprise = {
      origine,
      chemin: obs.chemin,
      compte,
      bouton: obs.bouton,
      resultat: zone.nom,
      resultatRole: zone.role,
      rechercheHttp: obs.transport,
    };
    const plan = creerPlanRecherche("demo-spa", champCapture, sessionApprise, [navDetectee]);
    assert.ok(plan);
    await contexteDemo.close();

    // 3. Rejeu supervisé déterministe sans IA sur 2 nouvelles références fictives (unique + absent)
    for (const [refTest, resultatAttendu] of [["ESSAI-MARTIN", "unique"], ["ESSAI-INCONNU", "absent"]] as const) {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto(`${origine}/accueil`);
      await protegerRejeu(page, sessionApprise, refTest);
      const bilan = await executerProcedure(plan, { reference: refTest }, async () => navigateurSurveille(page, sessionApprise));
      assert.equal(bilan.issue, "terminee", `Rejeu échoué pour ${refTest}: ${bilan.issue}`);
      assert.equal(bilan.resultat, resultatAttendu);
      await ctx.close();
    }
  } finally {
    await browser.close();
    await new Promise<void>((resolve) => serveur.close(() => resolve()));
  }
});

test("Chromium essai autonome dès le 1er test (sans avoir montré avant) : réussit seule, gère une correction ciblée avec reprise, et s'arrête sur homonymes", async (t) => {
  const executablePath = process.env.MIYA_CHROMIUM;
  if (!executablePath) {
    t.skip("MIYA_CHROMIUM non défini");
    return;
  }
  const fauxClients = [
    { nom: "ESSAI-DUPONT Marie", naissance: "12/04/1982" },
    { nom: "ESSAI-DUPONT Marc", naissance: "09/11/1979" },
    { nom: "ESSAI-MARTIN Paul", naissance: "03/09/1975" },
  ];
  const htmlAccueil = (dest: string) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Faux MyEasy</title></head><body>
    <header><strong>Look Optique</strong></header>
    <nav role="tablist">
      <a role="tab" href="/accueil">Accueil</a>
      <a role="tab" href="${dest}">Client</a>
    </nav>
    <main><h1>Accueil</h1></main>
  </body></html>`;
  const htmlClients = (ambigu: boolean) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Clients</title></head><body>
    <header><strong>Look Optique</strong></header>
    <nav role="tablist">
      <a role="tab" href="/accueil">Accueil</a>
      <a role="tab" href="/clients" aria-selected="true">Client</a>
    </nav>
    <main>
      <h1>Recherche client</h1>
      ${ambigu ? `<label for="q1">Rechercher par nom client</label><input id="q1" type="text" />
        <label for="q2">Rechercher par dossier client</label><input id="q2" type="text" />`
        : `<label for="q1">Nom ou n° client</label><input id="q1" type="search" />`}
      <button id="btn-search" type="button">Rechercher</button>
      <table aria-label="Liste des clients">
        <thead><tr><th>Client</th><th>Naissance</th></tr></thead>
        <tbody id="tbody"></tbody>
      </table>
    </main>
    <script>
      document.getElementById("btn-search").addEventListener("click", async () => {
        const q = document.getElementById("q1").value.trim();
        const res = await fetch("/api/clients/search?q=" + encodeURIComponent(q));
        const items = await res.json();
        const tbody = document.getElementById("tbody");
        tbody.innerHTML = items.map((c) => "<tr><td>" + c.nom + "</td><td>" + c.naissance + "</td></tr>").join("");
      });
    </script>
  </body></html>`;

  const serveur = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/clients") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(htmlClients(false));
      return;
    }
    if (url.pathname === "/clients-ambigu") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(htmlClients(true));
      return;
    }
    if (url.pathname === "/accueil-ambigu") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(htmlAccueil("/clients-ambigu"));
      return;
    }
    if (url.pathname === "/api/clients/search") {
      const q = (url.searchParams.get("q") ?? "").toUpperCase();
      const trouve = fauxClients.filter((c) => c.nom.toUpperCase().includes(q));
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(trouve));
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(htmlAccueil("/clients"));
  });

  await new Promise<void>((resolve) => serveur.listen(0, "127.0.0.1", resolve));
  const adresse = serveur.address();
  assert.ok(adresse && typeof adresse === "object");
  const origine = `http://127.0.0.1:${adresse.port}`;
  const browser = await chromium.launch({ executablePath, headless: true });

  try {
    // Scénario 1 : 1er test SANS aucune démonstration préalable → Miya réussit seule (0 correction, 0 IA)
    const page1 = await browser.newPage();
    await page1.goto(`${origine}/accueil`);
    let correctionsAppelees = 0;
    const bilanAuto = await executerEssaiProgressifSansIA(page1, {
      revision: "auto-1",
      origine,
      etapesEcrites: ETAPES_RECHERCHER_CLIENT_MYEASY,
      reference: "ESSAI-MARTIN",
      comptePrefere: "Look Optique",
      demanderCorrection: async () => { correctionsAppelees += 1; return { annule: true }; },
    });
    assert.equal(correctionsAppelees, 0);
    assert.equal(bilanAuto.statut, "terminee");
    assert.equal(bilanAuto.resultat, "unique");
    assert.ok(bilanAuto.plan, "Un plan validable doit être produit automatiquement");
    assert.equal(bilanAuto.plan.etapes.length, 3);
    assert.equal(bilanAuto.plan.etapes[0]?.cible.nom, "Client");
    assert.equal(bilanAuto.plan.etapes[1]?.cible.nom, "Nom ou n° client");
    assert.equal(bilanAuto.plan.etapes[2]?.cible.nom, "Rechercher");
    await page1.close();

    // Scénario 2 : 1er test sur écran ambigu (2 champs) → Miya réussit l'onglet Client seule,
    // s'arrête UNIQUEMENT sur le champ ambigu, l'humain montre le bon champ, Miya reprend seule le clic Rechercher !
    const page2 = await browser.newPage();
    await page2.goto(`${origine}/accueil-ambigu`);
    const demandes: string[] = [];
    const bilanCorrige = await executerEssaiProgressifSansIA(page2, {
      revision: "auto-2",
      origine,
      etapesEcrites: ETAPES_RECHERCHER_CLIENT_MYEASY,
      reference: "ESSAI-MARTIN",
      comptePrefere: "Look Optique",
      demanderCorrection: async (d) => {
        demandes.push(d.etape);
        await page2.getByRole("textbox", { name: "Rechercher par nom client" }).fill("ESSAI-MARTIN");
        return { champ: "Rechercher par nom client" };
      },
    });
    assert.deepEqual(demandes, ["champ"], "Miya ne doit demander correction que sur le champ ambigu");
    assert.equal(bilanCorrige.statut, "terminee");
    assert.equal(bilanCorrige.correctionsHumaines, 1);
    assert.equal(bilanCorrige.resultat, "unique");
    assert.ok(bilanCorrige.plan);
    assert.equal(bilanCorrige.plan.etapes[0]?.cible.nom, "Client");
    assert.equal(bilanCorrige.plan.etapes[1]?.cible.nom, "Rechercher par nom client");
    assert.equal(bilanCorrige.plan.etapes[2]?.cible.nom, "Rechercher");
    await page2.close();

    // Scénario 3 : Homonymes détectés dès le 1er test → arrêt obligatoire sur règle métier (jamais au hasard)
    const page3 = await browser.newPage();
    await page3.goto(`${origine}/accueil`);
    const bilanHomonymes = await executerEssaiProgressifSansIA(page3, {
      revision: "auto-3",
      origine,
      etapesEcrites: ETAPES_RECHERCHER_CLIENT_MYEASY,
      reference: "ESSAI-DUPONT",
      comptePrefere: "Look Optique",
      demanderCorrection: async () => ({ annule: true }),
    });
    assert.equal(bilanHomonymes.statut, "besoin_humain");
    assert.equal(bilanHomonymes.issue, "resultat_ambigu");
    assert.equal(bilanHomonymes.resultat, "multiple");
    assert.ok(bilanHomonymes.raison.includes("Plusieurs clients"));
    await page3.close();
  } finally {
    await browser.close();
    await new Promise<void>((resolve) => serveur.close(() => resolve()));
  }
});
