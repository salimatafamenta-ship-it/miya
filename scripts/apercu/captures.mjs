#!/usr/bin/env node
// Captures et contrôle de navigation sur l'application LOCALE branchée au faux Supabase (données fictives).
//
//   1. node scripts/apercu/faux-supabase.mjs &
//   2. NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=faux-public \
//      SUPABASE_SECRET_KEY=faux-secret npx next dev -p 3100 &
//   3. node scripts/apercu/captures.mjs <dossier> [--theme=clair,sombre] [--pages=motif]
//
// Pour chaque page : capture PC (1440) et téléphone (390), code HTTP, erreurs de la console,
// débordement horizontal. Rapport : <dossier>/rapport.json
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { UTILISATEURS } from "./donnees.mjs";

const BASE = process.env.APERCU_URL ?? "http://localhost:3100";
const sortie = process.argv[2] ?? "captures";
const themes = (process.argv.find((a) => a.startsWith("--theme="))?.slice(8) ?? "clair").split(",");
const motifs = process.argv.find((a) => a.startsWith("--pages="))?.slice(8).split("|");
const largeurs = (process.argv.find((a) => a.startsWith("--largeurs="))?.slice(11) ?? "pc,mobile").split(",");
mkdirSync(sortie, { recursive: true });

const ID = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PAGES = {
  public: ["/", "/login", "/inscription", "/mentions-legales", "/confidentialite"],
  opticien: ["/espace/assistant", "/espace/a-traiter", "/espace/finance", "/espace/competences", "/espace/agents/ordonnance", "/espace/agents/prise_en_charge", "/espace/agents/facturation", "/bienvenue", "/espace/dossiers", `/espace/dossiers/${ID("d", 1)}`, "/espace/vente", "/espace/missions", `/espace/missions/${ID("f", 1)}`,
    "/espace/emails", "/espace/factures", "/espace/tableau", "/espace/stock", "/espace/historique", "/espace/robot",
    "/espace/connaissances", "/espace/documentation", "/espace/support", "/espace/reglages", "/espace/acces", "/espace/magasin", "/espace"],
  admin: ["/espace/admin/intelligence", "/espace/admin/intelligence?espace=former", "/espace/admin/intelligence?espace=tester", "/espace/admin/intelligence?espace=ameliorer", "/espace/admin/intelligence?espace=automatiser", "/espace/admin/magasin-pilote", "/espace/admin/magasin-pilote?vue=outils", "/espace/admin/assistant", "/espace/admin/pilotage", "/espace/admin/tickets", `/espace/admin/tickets/${ID("7", 1)}`,
    "/espace/admin/clients", `/espace/admin/clients/b0000000-0000-4000-8000-000000000002`, "/espace/admin/facturation",
    "/espace/admin/marketing", "/espace/admin/taches", "/espace/admin/taches/points-de-depart", `/espace/admin/taches/${ID("9", 10)}`, `/espace/admin/taches/${ID("9", 1)}`,
    "/espace/admin", "/espace/admin?vue=propositions", "/espace/admin?vue=regles", "/espace/admin?vue=corrections", "/espace/admin/automatisations", "/espace/admin/automatisations?vue=planifier", "/espace/admin/taches?action=montrer", "/espace/admin/taches?action=creer", "/espace/apprendre", "/espace/admin/parametres", "/espace/admin/consommation", "/espace/admin/robots"],
};

function cookieSession(qui) {
  const u = UTILISATEURS[qui];
  const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const jeton = `${b({ alg: "HS256", typ: "JWT" })}.${b({ sub: u.id, role: "authenticated", exp: 4102444800, aud: "authenticated" })}.signature`;
  const session = { access_token: jeton, token_type: "bearer", expires_in: 3600, expires_at: 4102444800, refresh_token: "faux", user: u };
  return { name: "sb-localhost-auth-token", value: "base64-" + Buffer.from(JSON.stringify(session)).toString("base64url"), url: BASE };
}

const nomFichier = (p) => (p === "/" ? "accueil" : p.replace(/^\//, "").replace(/\//g, "_").replace(/[^a-z0-9_-]/gi, "").slice(0, 80));
const rapport = [];
// Navigateur préinstallé de l'environnement si indiqué (version différente de celle du projet)
const navigateur = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
for (const [qui, pages] of Object.entries(PAGES)) {
  for (const theme of themes) for (const largeur of largeurs) {
    const ctx = await navigateur.newContext({
      viewport: largeur === "pc" ? { width: 1440, height: 900 } : { width: 390, height: 844 },
      isMobile: largeur === "mobile", hasTouch: largeur === "mobile", deviceScaleFactor: largeur === "pc" ? 1 : 2,
      colorScheme: theme === "sombre" ? "dark" : "light", locale: "fr-FR",
    });
    if (qui !== "public") await ctx.addCookies([cookieSession(qui)]);
    const page = await ctx.newPage();
    for (const chemin of pages) {
      if (motifs && !motifs.some((motif) => chemin.includes(motif))) continue;
      const erreurs = [];
      page.removeAllListeners("console"); page.removeAllListeners("pageerror");
      page.on("console", (m) => { if (m.type() === "error") erreurs.push(m.text().slice(0, 300)); });
      page.on("pageerror", (e) => erreurs.push(String(e).slice(0, 300)));
      let statut = 0;
      try {
        const rep = await page.goto(BASE + chemin, { waitUntil: "networkidle", timeout: 90_000 });
        statut = rep?.status() ?? 0;
      } catch (e) { erreurs.push("navigation : " + String(e).slice(0, 200)); }
      await page.waitForTimeout(300);
      await page.evaluate(() => document.fonts.ready).catch(() => {});
      const debordement = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth).catch(() => -1);
      const final = page.url().replace(BASE, "");
      const fichier = `${qui}-${nomFichier(chemin)}-${largeur}-${theme}.png`;
      await page.screenshot({ path: join(sortie, fichier), fullPage: largeur === "mobile" ? false : true }).catch(() => {});
      const police = await page.evaluate(() => getComputedStyle(document.body).fontFamily).catch(() => "");
      rapport.push({ qui, chemin, largeur, theme, statut, final, debordement, erreurs, fichier, police });
      console.log(`${statut} ${qui} ${largeur} ${theme} ${chemin}${final !== chemin ? ` → ${final}` : ""}${debordement > 0 ? ` DÉBORDE ${debordement}px` : ""}${erreurs.length ? ` (${erreurs.length} erreur(s))` : ""}`);
    }
    await ctx.close();
  }
}
await navigateur.close();
writeFileSync(join(sortie, "rapport.json"), JSON.stringify(rapport, null, 2));
const ko = rapport.filter((r) => r.statut === 0 || r.statut >= 400 || r.erreurs.length || r.debordement > 0 || r.debordement < 0 || (r.qui !== "public" && /^\/login(?:[?]|$)/.test(r.final)) || !r.police.includes("DM Sans"));
console.log(`\n${rapport.length} vues, ${ko.length} avec un problème (voir rapport.json).`);

if (process.argv.includes("--strict") && ko.length) process.exitCode = 1;
