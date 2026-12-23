import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const origine = "https://miya-desktop.invalid";
const types = {
  "/coque.html": "text/html; charset=utf-8",
  "/robot.html": "text/html; charset=utf-8",
  "/interface.js": "text/javascript; charset=utf-8",
  "/miya.css": "text/css; charset=utf-8",
  "/dm-sans.woff2": "font/woff2",
};
const interfaceLocale = new URL("../Miya.Desktop/Interface/", import.meta.url);
const sortie = process.env.MIYA_CAPTURES_DESKTOP;
if (sortie) await mkdir(sortie, { recursive: true });

const navigateur = await chromium.launch({ executablePath: process.env.MIYA_CHROMIUM || undefined });
try {
  const contexte = await navigateur.newContext({ viewport: { width: 1200, height: 800 } });
  await contexte.addInitScript(() => {
    const listeners = [];
    globalThis.retourDesktop = (data) => listeners.forEach((f) => f({ data }));
    globalThis.commandesDesktop = [];
    Object.defineProperty(globalThis, "chrome", { configurable: true, value: {
      webview: {
        addEventListener: (nom, f) => { if (nom === "message") listeners.push(f); },
        postMessage: (commande) => globalThis.commandesDesktop.push(commande),
      },
    } });
  });
  await contexte.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    const type = url.origin === origine && types[url.pathname];
    if (!type) return route.abort();
    await route.fulfill({ contentType: type, body: await readFile(new URL(url.pathname.slice(1), interfaceLocale)) });
  });
  const page = await contexte.newPage();
  const anomalies = [];
  page.on("pageerror", (e) => anomalies.push(e.message));
  const publier = async (data) => {
    await page.evaluate((s) => globalThis.retourDesktop(s), data);
    await page.evaluate(() => document.fonts.ready);
  };
  const saisir = async (titre) => {
    if (sortie) await page.screenshot({ path: path.join(sortie, titre + ".png"), fullPage: true });
  };

  const donnees = {
    page: "robot", theme: "light", etiquette: "Robot disponible",
    jumele: true, ancien: false, actif: true, etat: "disponible", statut: "Robot disponible",
    magasin: "Magasin de démonstration", nom: "Poste fictif du magasin", vuLe: "06/12/2026 15:22",
    versions: "Robot de recette · Desktop de recette", prerequis: "", navigateur: "Google Chrome détecté pour les missions.",
    demarrageWindows: true,
  };

  await page.goto(origine + "/robot.html");
  await publier({ ...donnees, jumele: false, ancien: true });
  assert.equal(await page.getByRole("heading", { name: "Bienvenue dans Miya" }).isVisible(), true);
  assert.equal(await page.getByRole("button", { name: "Récupérer mon ancienne installation" }).isVisible(), true);
  assert.equal(await page.getByRole("textbox", { name: "Code de secours" }).isVisible(), false);
  await page.getByRole("textbox", { name: "Nom de l’ordinateur", exact: true }).filter({ visible: true }).fill("Poste fictif");
  await page.getByRole("button", { name: "Connecter mon ordinateur" }).click();
  assert.deepEqual(await page.evaluate(() => globalThis.commandesDesktop.at(-1)), { action: "connecter", valeur: "Poste fictif" });
  await saisir("desktop-premiere-utilisation-chromium");

  await publier(donnees);
  assert.equal(await page.getByRole("button", { name: "Mettre en pause" }).isVisible(), true);
  assert.equal(await page.getByRole("button", { name: "Démarrer", exact: true }).isVisible(), false);
  assert.equal(await page.getByRole("button", { name: "Reprendre" }).isVisible(), false);
  await saisir("desktop-robot-disponible-chromium");

  // Robot qui ne répond plus : « Redémarrer » et « Arrêter » restent proposés, sans texte d'attente de fin de mission
  await publier({ ...donnees, etat: "hors-ligne", statut: "Robot hors ligne", retour: "Le robot redémarre mal. Redémarrez l’ordinateur ou contactez-nous." });
  assert.equal(await page.getByRole("button", { name: "Redémarrer" }).isVisible(), true);
  assert.equal(await page.getByRole("button", { name: "Arrêter" }).isVisible(), true);
  assert.equal(await page.getByRole("button", { name: "Mettre en pause" }).isVisible(), false);
  assert.equal(await page.getByText("Le robot redémarre mal. Redémarrez l’ordinateur ou contactez-nous.").isVisible(), true);
  assert.equal(await page.getByText("attend la fin de la mission").count(), 0);
  assert.equal(await page.getByText("Miya met la mission en cours de côté et la reprend ensuite.", { exact: false }).isVisible(), true);
  await saisir("desktop-robot-bloque-chromium");

  await publier({ ...donnees, etat: "occupe", statut: "Mission en cours", mission: "mission-fictive",
    retour: "Miya se met en pause au prochain geste. Ce qu’elle a déjà fait est gardé." });
  assert.equal(await page.getByRole("button", { name: "Mettre en pause" }).isVisible(), true);
  assert.equal(await page.getByRole("button", { name: "Redémarrer" }).isVisible(), true);
  assert.equal(await page.getByText("Miya se met en pause au prochain geste.", { exact: false }).isVisible(), true);
  await saisir("desktop-robot-pause-demandee-chromium");

  await publier({ ...donnees, theme: "dark", etat: "pause", statut: "Robot en pause", mission: "mission-fictive" });
  assert.equal(await page.getByRole("button", { name: "Reprendre" }).isVisible(), true);
  assert.equal(await page.getByRole("button", { name: "Ouvrir la mission dans Miya" }).isVisible(), true);
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  await page.setViewportSize({ width: 450, height: 610 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await saisir("desktop-robot-sombre-450-chromium");

  await page.setViewportSize({ width: 450, height: 54 });
  await page.goto(origine + "/coque.html");
  await publier({ ...donnees, theme: "dark" });
  assert.equal(await page.getByRole("button", { name: "Agrandir ou restaurer" }).isVisible(), true);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await saisir("desktop-coque-450-chromium");
  assert.deepEqual(anomalies, []);
  console.log("Interface Miya Desktop contrôlée sur Chromium (WebView natif simulé).");
} finally { await navigateur.close(); }
