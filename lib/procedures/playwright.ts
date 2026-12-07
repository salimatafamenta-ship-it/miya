import type { Page, Request } from "playwright";
import {
  BOUTON_RECHERCHE_RE,
  CIBLE_UNIQUE,
  COMPTE_AUTO,
  correspondRecherche,
  memeDomaineRacine,
  transportDemontre,
  type ConfigurationEntrainement,
  type RechercheHttp,
  type SessionEntrainement,
} from "./entrainement";
import { estLibelleSensible, type ActionProcedure, type CibleProcedure, type NavigateurProcedure, type ResultatRecherche } from "./moteur";

function locateur(page: Page, cible: CibleProcedure) {
  if ((cible.role === "region" || cible.role === "table") && cible.nom === CIBLE_UNIQUE) return page.getByRole(cible.role);
  if (cible.role === "textbox") {
    return page.getByRole("textbox", { name: cible.nom, exact: true }).or(page.getByRole("searchbox", { name: cible.nom, exact: true }));
  }
  return page.getByRole(cible.role, { name: cible.nom, exact: true });
}

/** L’identité est vérifiée sans exposer la valeur du compte dans les résultats. */
export function navigateurProcedure(page: Page, origineAutorisee: string, session: () => Promise<boolean>): NavigateurProcedure {
  const verifierSession = async () => new URL(page.url()).origin === origineAutorisee && await session();
  const cibleUnique = async (c: CibleProcedure) => {
    if (!await verifierSession()) throw new Error("session_invalide");
    const el = locateur(page, c);
    if (await el.count() !== 1 || !await el.isVisible()) throw new Error("cible_invalide");
    return el;
  };
  return {
    verifierSession,
    async unique(c) {
      const el = locateur(page, c);
      return await el.count() === 1 && await el.isVisible();
    },
    async cliquer(c) {
      if (!["tab", "link", "button"].includes(c.role) || estLibelleSensible(c.nom)) throw new Error("clic_non_autorise");
      const el = await cibleUnique(c);
      const urlAvant = page.url();
      const navigation = page.waitForEvent("framenavigated", { predicate: (f) => f === page.mainFrame(), timeout: 1_500 }).catch(() => null);
      await el.click({ timeout: 2_000 });
      await navigation;
      if (page.url() !== urlAvant) await page.waitForLoadState("domcontentloaded").catch(() => {});
      await page.waitForLoadState("domcontentloaded").catch(() => {});
    },
    async saisir(c, valeur) {
      const el = await cibleUnique(c);
      if (c.role !== "textbox" || !await el.evaluate((n) => n instanceof HTMLInputElement && ["text", "search"].includes(n.type))) {
        throw new Error("champ_non_autorise");
      }
      await el.fill(valeur, { timeout: 2_000 });
    },
    async rechercher(c, resultat) {
      if (c.role !== "button" || resultat.role !== "status") throw new Error("recherche_non_autorisee");
      const el = await cibleUnique(c);
      if (await locateur(page, resultat).count()) throw new Error("resultat_preexistant");
      await el.click({ timeout: 2_000 });
      await locateur(page, resultat).waitFor({ state: "visible", timeout: 2_000 });
      const sortie = await cibleUnique(resultat);
      const etat = await sortie.getAttribute("data-resultat");
      if (etat !== "unique" && etat !== "absent" && etat !== "multiple") throw new Error("resultat_inconnu");
      return etat satisfies ResultatRecherche;
    },
  };
}

/** En recette, les contrôles annotés déclarent eux-mêmes les variables et postconditions à proposer. */
export async function observerGesteProcedure(
  page: Page, origine: string, compte: string,
  geste: { type: "clic"; x: number; y: number } | { type: "texte" },
): Promise<ActionProcedure | "ignorer" | null> {
  if (new URL(page.url()).origin !== origine) return null;
  return page.evaluate(({ compte, geste }) => {
    if (document.body.dataset.miyaCompte !== compte) return null;
    if (geste.type === "texte") {
      const champ = document.activeElement;
      if (!(champ instanceof HTMLInputElement) || !["text", "search"].includes(champ.type)) return null;
      const variable = champ.dataset.miyaVariable;
      const nom = champ.getAttribute("aria-label");
      return variable && nom ? { type: "saisir", cible: { role: "textbox", nom }, variable } : null;
    }
    const el = document.elementFromPoint(geste.x, geste.y);
    if (el?.closest("input[data-miya-variable], label:has(input[data-miya-variable])")) return "ignorer";
    const bouton = el?.closest("button[data-miya-resultat]") as HTMLButtonElement | null;
    const nom = (bouton?.getAttribute("aria-label") ?? bouton?.textContent)?.trim();
    const resultat = bouton?.dataset.miyaResultat;
    return nom && resultat ? { type: "rechercher", cible: { role: "button", nom }, resultat: { role: "status", nom: resultat } } : null;
  }, { compte, geste });
}

export function sessionSurveillee(
  page: Page,
  session: Pick<ConfigurationEntrainement, "origine" | "chemin" | "compte">,
  options: { cheminExact?: boolean } = {},
) {
  return async () => {
    let url: URL;
    try { url = new URL(page.url()); } catch { return false; }
    if (url.origin !== session.origine || (options.cheminExact !== false && url.pathname !== session.chemin)) return false;
    if (!session.compte || session.compte === COMPTE_AUTO) return true;
    const banniere = page.getByRole("banner").getByText(session.compte, { exact: true });
    return await banniere.count() === 1 && await banniere.isVisible();
  };
}

/** Détecte si la page est restée blanche (aucun texte ni champ/bouton visible) après chargement. */
export async function estPageBlanche(page: Page): Promise<boolean> {
  try {
    return await page.evaluate(() => {
      if (!document.body) return true;
      const texte = (document.body.innerText ?? "").trim();
      if (texte.length > 0) return false;
      const interactifs = document.querySelectorAll("input, button, a, table, [role='button'], [role='textbox'], [role='tab']");
      return interactifs.length === 0;
    });
  } catch {
    return true;
  }
}

/** Laisse à une SPA le temps de hydrater son premier écran avant capture (borné, jamais bloquant). */
export async function attendreStabilisationPage(page: Page, delaiMaxMs = 2_500): Promise<void> {
  const fin = Date.now() + delaiMaxMs;
  await page.waitForLoadState("load", { timeout: Math.min(1_500, delaiMaxMs) }).catch(() => {});
  while (Date.now() < fin) {
    if (!await estPageBlanche(page)) return;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

const ASSETS_PASSIFS = new Set(["stylesheet", "image", "font", "script", "media"]);
const techniques: Record<string, RegExp> = {
  stylesheet: /\.css$/i,
  image: /\.(?:avif|gif|ico|jpe?g|png|svg|webp)$/i,
  font: /\.(?:woff2?|ttf|otf)$/i,
  script: /\.(?:mjs|js)$/i,
  media: /\.(?:mp3|mp4|ogg|webm)$/i,
};

/**
 * Pendant la démonstration et la préparation humaine (avant verrouillage du rejeu),
 * autorise le même domaine racine et les ressources techniques passives GET (CSS/JS/polices/images)
 * pour éviter les pages blanches sur les SPA modernes, tout en bloquant les navigations vers d’autres sites.
 */
export function requeteDemonstrationAutorisee(
  origine: string,
  requete: { url: string; methode: string; type: string; documentPrincipal: boolean },
): boolean {
  let url: URL;
  try { url = new URL(requete.url); } catch { return false; }
  if (url.protocol !== "https:") return false;
  if (requete.documentPrincipal) {
    return url.origin === origine || memeDomaineRacine(requete.url, origine);
  }
  if (url.origin === origine || memeDomaineRacine(requete.url, origine)) return true;
  // Ressources purement visuelles/techniques GET (ex. CDN de polices ou styles) nécessaires au rendu sans page blanche.
  return requete.methode === "GET" && ASSETS_PASSIFS.has(requete.type);
}

export function requeteRejeuAutorisee(
  session: SessionEntrainement, reference: string,
  requete: { url: string; methode: string; type: string; documentPrincipal: boolean },
) {
  let url: URL;
  try { url = new URL(requete.url); } catch { return false; }
  if (requete.methode !== "GET") return false;
  const memeOrigine = url.origin === session.origine;
  const memeRacine = memeDomaineRacine(requete.url, session.origine);
  if (!memeOrigine && !(memeRacine && ASSETS_PASSIFS.has(requete.type))) return false;
  const document = requete.documentPrincipal && memeOrigine && url.pathname === session.chemin
    && (!session.rechercheHttp || !url.search);
  const assetTechnique = Object.hasOwn(techniques, requete.type) && techniques[requete.type].test(url.pathname);
  const assetDomaineSansExtension = memeRacine && ASSETS_PASSIFS.has(requete.type) && !url.pathname.startsWith("/api/");
  return document
    || assetTechnique
    || assetDomaineSansExtension
    || correspondRecherche(session, requete.url, requete.methode, requete.type, reference);
}

/** Restreint le rejeu au site et à la recherche observée. Le mode formulaire ne permet aucun XHR. */
export async function protegerRejeu(page: Page, session: SessionEntrainement, reference: string) {
  const contexte = page.context();
  await contexte.route("**/*", async (route) => {
    const requete = route.request();
    if (!requeteRejeuAutorisee(session, reference, {
      url: requete.url(), methode: requete.method(), type: requete.resourceType(),
      documentPrincipal: requete.isNavigationRequest() && requete.frame() === page.mainFrame(),
    })) {
      await route.abort();
      return;
    }
    // Une redirection ne doit pas étendre le périmètre de la règle initiale.
    try {
      const rep = await route.fetch({ maxRedirects: 0, maxRetries: 0, timeout: 5_000 });
      if (rep.status() >= 300 && rep.status() < 400) await route.abort();
      else await route.fulfill({ response: rep });
      await rep.dispose();
    } catch { await route.abort().catch(() => undefined); }
  });
}

async function signatureResultat(page: Page, cible: CibleProcedure) {
  const zone = locateur(page, cible);
  if (await zone.count() !== 1 || !await zone.isVisible()) return null;
  return zone.evaluate(async (n) => {
    const texte = new TextEncoder().encode((n as HTMLElement).innerText);
    const empreinte = await crypto.subtle.digest("SHA-256", texte);
    return Array.from(new Uint8Array(empreinte)).join(".");
  }, undefined, { timeout: 500 });
}

async function resultatRecherche(page: Page, cible: CibleProcedure, verifierSession: () => Promise<boolean>) {
  if (!await verifierSession()) throw new Error("session_invalide");
  const zone = locateur(page, cible);
  await zone.waitFor({ state: "visible", timeout: 2_000 });
  if (await zone.count() !== 1) throw new Error("resultat_ambigu");
  const lignes = zone.getByRole("row").filter({ has: page.getByRole("cell") });
  const nombre = await lignes.count();
  if (!nombre && !await zone.getByText(/^(aucun résultat|no results|aucun client)$/i).count()) throw new Error("resultat_inconnu");
  return nombre > 1 ? "multiple" : nombre === 1 ? "unique" : "absent";
}

/** Les révisions existantes utilisent le formulaire GET ; les révisions SPA attendent la réponse GET démontrée. */
export function navigateurSurveille(page: Page, session: SessionEntrainement): NavigateurProcedure {
  const verifierSession = sessionSurveillee(page, session);
  const verifierSessionOrigine = sessionSurveillee(page, session, { cheminExact: false });
  const navigateur = navigateurProcedure(page, session.origine, verifierSessionOrigine);
  const cibleUrl = session.origine + session.chemin;
  let reference: string | null = null;
  return {
    ...navigateur,
    verifierSession: verifierSessionOrigine,
    async cliquer(cible) {
      if (!await verifierSessionOrigine()) throw new Error("session_invalide");
      await navigateur.cliquer!(cible);
    },
    async saisir(cible, valeur) {
      if (!await verifierSession()) throw new Error("session_invalide");
      const champ = locateur(page, { role: "textbox", nom: cible.nom });
      const conforme = session.rechercheHttp || await champ.evaluate((element, url) => {
        if (!(element instanceof HTMLInputElement) || !element.form || !element.name) return false;
        const form = element.form;
        const destination = new URL(form.action);
        return form.method.toLowerCase() === "get" && (!form.target || form.target === "_self")
          && destination.origin + destination.pathname === url;
      }, cibleUrl, { timeout: 1_000 });
      if (!conforme) throw new Error("formulaire_non_autorise");
      await navigateur.saisir(cible, valeur);
      reference = valeur;
    },
    async rechercher(cible, resultat) {
      if (!await verifierSession() || cible.nom !== session.bouton || resultat.nom !== session.resultat) throw new Error("cible_non_autorisee");
      const bouton = page.getByRole("button", { name: cible.nom, exact: true });
      if (session.rechercheHttp) {
        if (reference === null) throw new Error("reference_absente");
        const valeur = reference;
        const avant = await signatureResultat(page, resultat);
        await Promise.all([
          page.waitForResponse((rep) => {
            const req = rep.request();
            return rep.ok() && correspondRecherche(session, req.url(), req.method(), req.resourceType(), valeur);
          }, { timeout: 3_000 }),
          bouton.click({ timeout: 1_000 }),
        ]);
        // Un résultat préexistant identique ne vaut pas preuve de la nouvelle recherche.
        const fin = Date.now() + 2_000;
        for (;;) {
          const apres = await signatureResultat(page, resultat);
          if (apres && apres !== avant) break;
          if (Date.now() >= fin) throw new Error("resultat_inchange");
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      } else {
        const autorise = await bouton.evaluate((e, url) => {
          if (!(e instanceof HTMLButtonElement || e instanceof HTMLInputElement) || !e.form || e.type !== "submit"
            || e.hasAttribute("formaction") || e.hasAttribute("formmethod") || e.hasAttribute("formtarget")) return false;
          const destination = new URL(e.form.action);
          return e.form.method.toLowerCase() === "get" && (!e.form.target || e.form.target === "_self") && destination.origin + destination.pathname === url;
        }, cibleUrl, { timeout: 1_000 });
        if (!autorise) throw new Error("recherche_non_autorisee");
        // Une navigation fraîche évite d'accepter un résultat déjà affiché avant le clic.
        await Promise.all([
          page.waitForEvent("framenavigated", { predicate: (f) => f === page.mainFrame(), timeout: 3_000 }),
          bouton.click({ timeout: 1_000 }),
        ]);
      }
      return resultatRecherche(page, resultat, verifierSession);
    },
  };
}

/** Détecte automatiquement un clic de navigation sûr (onglet ou lien, ex. « Client ») sans coordonnées figées. */
export async function detecterClicNavigation(
  page: Page,
  config: Pick<ConfigurationEntrainement, "origine" | "chemin" | "compte">,
  point: { x: number; y: number },
): Promise<Extract<ActionProcedure, { type: "cliquer" }> | null> {
  if (!await sessionSurveillee(page, config, { cheminExact: false })()) return null;
  const detecte = await page.evaluate(({ x, y }) => {
    const brut = document.elementFromPoint(x, y) as HTMLElement | null;
    const el = brut?.closest("[role='tab'], a[href], nav button, [role='navigation'] button") as HTMLElement | null;
    if (!el) return null;
    const role = el.getAttribute("role") === "tab" ? "tab"
      : el.tagName === "A" ? "link" : "button";
    const nom = (el.getAttribute("aria-label") || el.innerText || el.getAttribute("title") || "").replace(/\s+/g, " ").trim();
    if (!nom || nom.length > 100) return null;
    return { role: role as "tab" | "link" | "button", nom };
  }, point).catch(() => null);
  if (!detecte || estLibelleSensible(detecte.nom) || BOUTON_RECHERCHE_RE.test(detecte.nom)) return null;
  const loc = page.getByRole(detecte.role, { name: detecte.nom, exact: true });
  if (await loc.count() !== 1 || !await loc.isVisible()) return null;
  return { type: "cliquer", cible: detecte };
}

/** Détecte automatiquement le libellé d’un bouton de recherche cliqué, sans saisie manuelle préalable. */
export async function detecterBoutonRecherche(
  page: Page,
  point: { x: number; y: number },
): Promise<string | null> {
  const nom = await page.evaluate(({ x, y }) => {
    const brut = document.elementFromPoint(x, y) as HTMLElement | null;
    const bouton = brut?.closest("button, input[type='submit'], [role='button']") as HTMLElement | null;
    if (!bouton) return null;
    const valeur = bouton instanceof HTMLInputElement ? bouton.value : "";
    return (bouton.getAttribute("aria-label") || bouton.innerText || valeur || bouton.getAttribute("title") || "")
      .replace(/\s+/g, " ").trim() || null;
  }, point).catch(() => null);
  if (!nom || !BOUTON_RECHERCHE_RE.test(nom) || estLibelleSensible(nom)) return null;
  const loc = page.getByRole("button", { name: nom, exact: true });
  return await loc.count() === 1 && await loc.isVisible() ? nom : null;
}

/** Détecte automatiquement la zone de résultats visible (region nommée ou tableau unique), sans donnée patient. */
export async function detecterZoneResultats(
  page: Page,
  nomAttendu?: string,
): Promise<{ role: "region" | "table"; nom: string } | null> {
  if (nomAttendu) {
    const region = page.getByRole("region", { name: nomAttendu, exact: true });
    if (await region.count() === 1 && await region.isVisible()) return { role: "region", nom: nomAttendu };
  }
  const regions = page.getByRole("region");
  const nbRegions = await regions.count();
  const regionsValides: string[] = [];
  for (let i = 0; i < nbRegions; i++) {
    const r = regions.nth(i);
    if (!await r.isVisible()) continue;
    const lignes = await r.getByRole("row").filter({ has: page.getByRole("cell") }).count();
    const vide = await r.getByText(/^(aucun résultat|no results|aucun client)$/i).count();
    if (!lignes && !vide) continue;
    const nom = await r.evaluate((el) => {
      const ids = (el.getAttribute("aria-labelledby") ?? "").split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent?.trim()).filter(Boolean).join(" ");
      return (el.getAttribute("aria-label") || ids || "").trim() || null;
    }).catch(() => null);
    if (nom) regionsValides.push(nom);
  }
  if (regionsValides.length === 1) return { role: "region", nom: regionsValides[0] };

  const tables = page.getByRole("table");
  const nbTables = await tables.count();
  if (nbTables === 1 && await tables.first().isVisible()) {
    const nomTable = await tables.first().evaluate((el) => {
      const caption = el.querySelector("caption")?.textContent?.trim();
      const ids = (el.getAttribute("aria-labelledby") ?? "").split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent?.trim()).filter(Boolean).join(" ");
      return (el.getAttribute("aria-label") || ids || caption || "").trim() || null;
    }).catch(() => null);
    return { role: "table", nom: nomTable || CIBLE_UNIQUE };
  }
  return null;
}

/** Détecte le libellé visible du compte magasin dans l’en-tête si non saisi manuellement. */
export async function detecterCompteVisible(page: Page, prefere?: string): Promise<string> {
  if (prefere && prefere !== COMPTE_AUTO) {
    const banniere = page.getByRole("banner").getByText(prefere, { exact: false });
    if (await banniere.count() === 1 && await banniere.isVisible()) return prefere;
  }
  const detecte = await page.evaluate(() => {
    const banner = document.querySelector("header, [role='banner']");
    if (!banner) return null;
    const texte = (banner.textContent ?? "").replace(/\s+/g, " ").trim();
    return texte && texte.length <= 100 ? texte : null;
  }).catch(() => null);
  return detecte || prefere || COMPTE_AUTO;
}

/** Un geste de saisie n'enregistre qu'un libellé et une variable, jamais le contenu du champ. */
export async function champDemontre(
  page: Page,
  session: Pick<ConfigurationEntrainement, "origine" | "chemin" | "compte">,
): Promise<string | null> {
  if (!await sessionSurveillee(page, session, { cheminExact: false })()) return null;
  return page.evaluate(() => {
    const e = document.activeElement;
    if (!(e instanceof HTMLInputElement) || !["text", "search"].includes(e.type)) return null;
    const parIds = (e.getAttribute("aria-labelledby") ?? "").split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent?.trim()).filter(Boolean).join(" ");
    return (e.getAttribute("aria-label") ?? (parIds || e.labels?.[0]?.textContent || e.placeholder))?.trim() || null;
  });
}

/** Observe l'envoi avec détection automatique du bouton et du chemin courant, sans jamais journaliser les valeurs. */
export async function observerRechercheAutomatique(
  page: Page,
  session: Pick<ConfigurationEntrainement, "origine" | "chemin" | "compte"> & { bouton?: string },
  champ: string,
  point: { x: number; y: number },
  cliquer: () => Promise<void>,
): Promise<{ native: boolean; transport: RechercheHttp | null; bouton?: string; chemin?: string }> {
  const vide = { native: false, transport: null };
  if (!await sessionSurveillee(page, session, { cheminExact: false })()) {
    await cliquer();
    return vide;
  }
  const nomBouton = session.bouton ?? await detecterBoutonRecherche(page, point);
  if (!nomBouton) {
    await cliquer();
    return vide;
  }
  const bouton = page.getByRole("button", { name: nomBouton, exact: true });
  const entree = locateur(page, { role: "textbox", nom: champ });
  if (await bouton.count() !== 1 || await entree.count() !== 1 || !await bouton.isVisible()) {
    await cliquer();
    return vide;
  }
  const vise = await bouton.evaluate((e, position) => e.contains(document.elementFromPoint(position.x, position.y)), point, { timeout: 1_000 });
  if (!vise) {
    await cliquer();
    return vide;
  }
  const reference = await entree.inputValue({ timeout: 1_000 });
  if (!reference.trim() || reference.length > 200) {
    await cliquer();
    return vide;
  }
  const urlActuelle = new URL(page.url());
  const cheminCourant = urlActuelle.pathname;
  const candidatNatif = await bouton.evaluate((e, url) => {
    if (!(e instanceof HTMLButtonElement || e instanceof HTMLInputElement) || !e.form || e.type !== "submit"
      || e.hasAttribute("formaction") || e.hasAttribute("formmethod") || e.hasAttribute("formtarget")) return false;
    const destination = new URL(e.form.action);
    return e.form.method.toLowerCase() === "get" && (!e.form.target || e.form.target === "_self") && destination.origin + destination.pathname === url;
  }, session.origine + cheminCourant, { timeout: 1_000 });
  let native = false;
  const trouves = new Map<string, RechercheHttp>();
  const relever = (r: Request) => {
    const t = transportDemontre(session.origine, r.url(), r.method(), r.resourceType(), reference);
    if (t) trouves.set(`${t.chemin}?${t.parametre}`, t);
    if (candidatNatif && r.isNavigationRequest() && r.method() === "GET" && r.frame() === page.mainFrame()) {
      const url = new URL(r.url());
      if (url.origin === session.origine && url.pathname === cheminCourant && [...url.searchParams.values()].includes(reference)) native = true;
    }
  };
  page.on("request", relever);
  try {
    await cliquer();
    await new Promise((resolve) => setTimeout(resolve, 600));
    const transport = !native && trouves.size === 1 ? [...trouves.values()][0] : null;
    return {
      native,
      transport,
      ...(native || transport ? { bouton: nomBouton, chemin: cheminCourant } : {}),
    };
  } finally { page.off("request", relever); }
}

/** Observe l'envoi sans journaliser les URLs ni les valeurs du client. L'écoute cesse au prochain geste. */
export async function observerRechercheDemontree(
  page: Page,
  session: SessionEntrainement,
  champ: string,
  point: { x: number; y: number },
  cliquer: () => Promise<void>,
): Promise<{ native: boolean; transport: RechercheHttp | null }> {
  const { native, transport } = await observerRechercheAutomatique(page, session, champ, point, cliquer);
  return { native, transport };
}
