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
import { estLibelleSensible, type ActionProcedure, type CibleProcedure, type NavigateurProcedure, type PlanProcedure, type ResultatRecherche } from "./moteur";
import { analyserProcedureEcrite, messageBlocageOpticien } from "./apprentissage";
import { creerPlanRecherche } from "./entrainement";
import type { Etape } from "../taches-miya";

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

/** Détecte un écran transitoire de chargement (ex. « Veuillez Patienter ... » sans aucun contrôle interactif). */
export async function estPageEnChargement(page: Page): Promise<boolean> {
  try {
    return await page.evaluate(() => {
      if (!document.body) return true;
      const interactifs = document.querySelectorAll("input, button, a, select, textarea, table, [role='button'], [role='textbox'], [role='tab']");
      if (interactifs.length > 0) return false;
      const texte = (document.body.innerText ?? "").replace(/\s+/g, " ").trim();
      if (!texte) return true;
      return texte.length <= 120 && /^(veuillez\s+patienter|patientez|chargement|loading|redirection|connexion\s+en\s+cours|initialisation)[\s.…!]*$/i.test(texte);
    });
  } catch {
    return true;
  }
}

/** Laisse à une SPA ou redirection SSO (« Veuillez Patienter ... ») le temps d'afficher son premier écran utile (borné, jamais bloquant). */
export async function attendreStabilisationPage(page: Page, delaiMaxMs = 15_000): Promise<void> {
  const fin = Date.now() + delaiMaxMs;
  await page.waitForLoadState("load", { timeout: Math.min(3_000, delaiMaxMs) }).catch(() => {});
  while (Date.now() < fin) {
    if (!await estPageBlanche(page) && !await estPageEnChargement(page)) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

const ASSETS_PASSIFS = new Set(["stylesheet", "image", "font", "script", "media"]);
const PROTOCOLES_LOCAUX_NAVIGATEUR = new Set(["data:", "blob:", "about:"]);
const DOMAINES_AUTH_CONNUS = [
  "accounts.google.com",
  "login.microsoftonline.com",
  "login.live.com",
  "auth0.com",
  "okta.com",
  "b2clogin.com",
  "franceconnect.gouv.fr",
  "pro.sante.gouv.fr",
  "esante.gouv.fr",
];
const techniques: Record<string, RegExp> = {
  stylesheet: /\.css$/i,
  image: /\.(?:avif|gif|ico|jpe?g|png|svg|webp)$/i,
  font: /\.(?:woff2?|ttf|otf)$/i,
  script: /\.(?:mjs|js)$/i,
  media: /\.(?:mp3|mp4|ogg|webm)$/i,
};

/**
 * Pendant la démonstration et la préparation humaine (avant verrouillage du rejeu),
 * autorise les origines de la tâche/du magasin, les flux techniques/API nécessaires au chargement des SPA
 * (CSS/JS/polices/images/XHR/fetch/iframes/blob/data/wss) et les redirections d'authentification SSO,
 * tout en bloquant les navigations du document principal vers des sites inconnus.
 */
export function requeteDemonstrationAutorisee(
  origine: string,
  requete: { url: string; methode: string; type: string; documentPrincipal: boolean },
  originesAutorisees: readonly string[] = [],
): boolean {
  let url: URL;
  try { url = new URL(requete.url); } catch { return false; }
  if (PROTOCOLES_LOCAUX_NAVIGATEUR.has(url.protocol)) return true;
  if (url.protocol !== "https:" && url.protocol !== "wss:") return false;
  const toutesOrigines = [origine, ...originesAutorisees];
  const memePerimetre = toutesOrigines.some((o) => {
    if (!o) return false;
    try { return url.origin === new URL(o).origin || memeDomaineRacine(requete.url, o); } catch { return false; }
  });
  if (requete.documentPrincipal) {
    if (memePerimetre) return true;
    const hote = url.hostname.toLowerCase();
    const estAuthConnue = DOMAINES_AUTH_CONNUS.some((d) => hote === d || hote.endsWith(`.${d}`));
    const estSousDomaineSso = /(?:^|\.)(sso|auth|login|signin|oauth|keycloak|identity|connect|portail)\./i.test(hote)
      || /\/(oauth|openid|saml|sso|login|signin|auth|cas)\b/i.test(url.pathname);
    return estAuthConnue || estSousDomaineSso;
  }
  // Hors document principal (API/XHR/fetch/iframes/scripts/styles/CDN/WebSocket) :
  // nécessaire au chargement des logiciels opticiens (ex. MyEasyOptic) sans boucle « Veuillez Patienter ... ».
  return true;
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

const CHAMP_RECHERCHE_RE = /recherch|cherch|client|patient|nom|pr[ée]nom|dossier|r[ée]f[ée]rence|num[ée]ro|n°|t[ée]l[ée]phone|s[ée]cu|search/i;
const CHAMP_INTERDIT_RE = /mot\s*de\s*passe|password|code\s*secret|iban|carte\s*bancaire|cvv|montant|prix|tarif/i;

/** Recherche une cible de navigation sûre et strictement unique à partir d’un libellé mentionné dans la procédure écrite. */
export async function trouverNavigationDepuisTexte(
  page: Page,
  nomCible: string,
): Promise<Extract<ActionProcedure, { type: "cliquer" }> | null> {
  const propre = nomCible.trim();
  if (!propre || estLibelleSensible(propre)) return null;
  for (const role of ["tab", "link", "button"] as const) {
    const exact = page.getByRole(role, { name: propre, exact: true });
    if (await exact.count() === 1 && await exact.first().isVisible().catch(() => false)) {
      return { type: "cliquer", cible: { role, nom: propre } };
    }
  }
  for (const role of ["tab", "link", "button"] as const) {
    const approx = page.getByRole(role, { name: propre, exact: false });
    if (await approx.count() === 1 && await approx.first().isVisible().catch(() => false)) {
      const nomReel = await approx.first().evaluate((el) =>
        (el.getAttribute("aria-label") || (el as HTMLElement).innerText || el.getAttribute("title") || "").replace(/\s+/g, " ").trim(),
      ).catch(() => "");
      if (nomReel && nomReel.length <= 100 && !estLibelleSensible(nomReel)) {
        return { type: "cliquer", cible: { role, nom: nomReel } };
      }
    }
  }
  return null;
}

/** Repère un champ de recherche visible et strictement unique sans jamais deviner en cas d’ambiguïté. */
export async function trouverChampRechercheUnique(page: Page, nomPrefere?: string): Promise<string | null> {
  if (nomPrefere) {
    const loc = locateur(page, { role: "textbox", nom: nomPrefere });
    if (await loc.count() === 1 && await loc.isVisible().catch(() => false)) return nomPrefere;
  }
  const candidats = await page.evaluate(() => {
    const inputs = Array.from(document.querySelectorAll("input"))
      .filter((el): el is HTMLInputElement => el instanceof HTMLInputElement && ["text", "search"].includes(el.type));
    const visibles: { nom: string; estSearch: boolean }[] = [];
    for (const el of inputs) {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || el.disabled || el.readOnly) continue;
      const parIds = (el.getAttribute("aria-labelledby") ?? "").split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent?.trim()).filter(Boolean).join(" ");
      const nom = (el.getAttribute("aria-label") ?? (parIds || el.labels?.[0]?.textContent || el.placeholder))?.replace(/\s+/g, " ").trim() || "";
      if (!nom || nom.length > 100) continue;
      visibles.push({ nom, estSearch: el.type === "search" || el.getAttribute("role") === "searchbox" });
    }
    return visibles;
  }).catch(() => []);

  const filtres = candidats.filter((c) => !CHAMP_INTERDIT_RE.test(c.nom));
  const searchBoxes = filtres.filter((c) => c.estSearch);
  if (searchBoxes.length === 1) {
    const loc = locateur(page, { role: "textbox", nom: searchBoxes[0].nom });
    if (await loc.count() === 1 && await loc.isVisible().catch(() => false)) return searchBoxes[0].nom;
  }
  const pertinents = filtres.filter((c) => CHAMP_RECHERCHE_RE.test(c.nom));
  if (pertinents.length === 1) {
    const loc = locateur(page, { role: "textbox", nom: pertinents[0].nom });
    if (await loc.count() === 1 && await loc.isVisible().catch(() => false)) return pertinents[0].nom;
  }
  return null;
}

/** Repère un bouton de recherche visible, non sensible et strictement unique. */
export async function trouverBoutonRechercheUnique(page: Page, nomPrefere?: string): Promise<string | null> {
  if (nomPrefere && !estLibelleSensible(nomPrefere)) {
    const loc = page.getByRole("button", { name: nomPrefere, exact: true });
    if (await loc.count() === 1 && await loc.isVisible().catch(() => false)) return nomPrefere;
  }
  const boutons = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll("button, input[type='submit'], [role='button']")) as HTMLElement[];
    const noms: string[] = [];
    for (const el of els) {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const valeur = el instanceof HTMLInputElement ? el.value : "";
      const nom = (el.getAttribute("aria-label") || el.innerText || valeur || el.getAttribute("title") || "").replace(/\s+/g, " ").trim();
      if (nom && nom.length <= 100) noms.push(nom);
    }
    return noms;
  }).catch(() => []);

  const pertinents = [...new Set(boutons)].filter((nom) => BOUTON_RECHERCHE_RE.test(nom) && !estLibelleSensible(nom));
  if (pertinents.length !== 1) return null;
  const loc = page.getByRole("button", { name: pertinents[0], exact: true });
  return await loc.count() === 1 && await loc.isVisible().catch(() => false) ? pertinents[0] : null;
}

export type DemandeCorrectionProgressive = {
  etape: "navigation" | "champ" | "recherche" | "resultats";
  message: string;
};

export type RetourCorrectionProgressive = {
  navigations?: Extract<ActionProcedure, { type: "cliquer" }>[];
  champ?: string | null;
  recherche?: { native: boolean; transport: RechercheHttp | null; bouton?: string; chemin?: string } | null;
  annule?: boolean;
};

export type BilanEssaiProgressif = {
  statut: "terminee" | "besoin_humain" | "annulee";
  issue: "terminee" | "page_blanche" | "information_manquante" | "resultat_ambigu" | "non_maitrisee" | "interrompue";
  resultat?: ResultatRecherche;
  raison: string;
  etapesReussies: string[];
  correctionsHumaines: number;
  sessionApprise: SessionEntrainement | null;
  plan: PlanProcedure | null;
};

/**
 * Exécute un essai progressif 100 % déterministe (0 appel IA) dès le premier test :
 * Miya tente chaque action sûre déduite de la procédure écrite ou d’un apprentissage partiel,
 * mémorise ce qui réussit, s’arrête exactement sur l’étape bloquante pour demander une correction ciblée,
 * puis reprend automatiquement les étapes suivantes sans refaire ce qui a déjà réussi.
 */
export async function executerEssaiProgressifSansIA(
  page: Page,
  options: {
    revision: string;
    origine: string;
    etapesEcrites: readonly Etape[];
    reference: string;
    comptePrefere?: string;
    planExistant?: PlanProcedure | null;
    sessionExistante?: SessionEntrainement | null;
    demanderCorrection: (demande: DemandeCorrectionProgressive) => Promise<RetourCorrectionProgressive>;
    journaliser?: (texte: string) => Promise<void> | void;
  },
): Promise<BilanEssaiProgressif> {
  const etapesReussies: string[] = [];
  let correctionsHumaines = 0;
  const log = async (texte: string) => { if (options.journaliser) await options.journaliser(texte); };

  await attendreStabilisationPage(page);
  if (await estPageBlanche(page)) {
    const raison = messageBlocageOpticien("page_blanche");
    await log(raison);
    return { statut: "besoin_humain", issue: "page_blanche", raison, etapesReussies, correctionsHumaines, sessionApprise: null, plan: null };
  }

  const reference = options.reference.trim();
  if (!reference || reference.length > 200) {
    const raison = messageBlocageOpticien("information_manquante");
    await log(raison);
    return { statut: "besoin_humain", issue: "information_manquante", raison, etapesReussies, correctionsHumaines, sessionApprise: null, plan: null };
  }

  const analyse = analyserProcedureEcrite(options.etapesEcrites, { plan: options.planExistant ?? null });
  const navPlan = options.planExistant?.etapes.filter((e): e is Extract<ActionProcedure, { type: "cliquer" }> => e.type === "cliquer") ?? [];
  const navTexte = analyse.find((e) => e.type === "navigation_onglet" && e.candidatTexte)?.candidatTexte ?? null;
  const champPlan = options.planExistant?.etapes.find((e): e is Extract<ActionProcedure, { type: "saisir" }> => e.type === "saisir")?.cible.nom;
  const boutonPlan = options.planExistant?.etapes.find((e): e is Extract<ActionProcedure, { type: "rechercher" }> => e.type === "rechercher")?.cible.nom;

  const navigationsCapturees: Extract<ActionProcedure, { type: "cliquer" }>[] = [];
  let champCapture: string | null = null;
  let rechercheCapturee: { native: boolean; transport: RechercheHttp | null; bouton?: string; chemin?: string } | null = null;

  // 1. Étape de navigation (onglet / menu) : tente d’abord seule sans IA
  const ciblesNav = navPlan.length ? navPlan.map((n) => n.cible.nom) : navTexte ? [navTexte.nom] : [];
  for (const nomNav of ciblesNav) {
    const dejaSelectionne = await page.getByRole("tab", { name: nomNav, exact: true }).getAttribute("aria-selected").catch(() => null);
    if (dejaSelectionne === "true") {
      const action = { type: "cliquer" as const, cible: { role: "tab" as const, nom: nomNav } };
      navigationsCapturees.push(action);
      etapesReussies.push(`Onglet « ${nomNav} » déjà ouvert`);
      await log(`Onglet « ${nomNav} » déjà actif.`);
      continue;
    }
    const cibleTrouvee = await trouverNavigationDepuisTexte(page, nomNav);
    if (cibleTrouvee) {
      const urlAvant = page.url();
      const attenteNav = page.waitForEvent("framenavigated", { predicate: (f) => f === page.mainFrame(), timeout: 1_500 }).catch(() => null);
      await locateur(page, cibleTrouvee.cible).click({ timeout: 2_000 });
      await attenteNav;
      if (page.url() !== urlAvant) await page.waitForLoadState("domcontentloaded").catch(() => {});
      await attendreStabilisationPage(page, 1_500);
      navigationsCapturees.push(cibleTrouvee);
      etapesReussies.push(`Ouverture automatique de « ${cibleTrouvee.cible.nom} »`);
      await log(`Étape réussie seule (0 IA) : clic sur « ${cibleTrouvee.cible.nom} ».`);
    } else {
      correctionsHumaines += 1;
      await log(`Blocage à la navigation « ${nomNav} » : passage de la main ciblé.`);
      const corr = await options.demanderCorrection({
        etape: "navigation",
        message: `Je n’ai pas trouvé de façon certaine l’onglet « ${nomNav} ». Ouvrez uniquement cet onglet (ou montrez la recherche), puis cliquez sur « Rendre la main » pour que je continue.`,
      });
      if (corr.annule) {
        return { statut: "annulee", issue: "interrompue", raison: messageBlocageOpticien("interrompue"), etapesReussies, correctionsHumaines, sessionApprise: null, plan: null };
      }
      if (corr.navigations?.length) navigationsCapturees.push(...corr.navigations);
      if (corr.champ) champCapture = corr.champ;
      if (corr.recherche && (corr.recherche.native || corr.recherche.transport)) rechercheCapturee = corr.recherche;
      etapesReussies.push("Navigation corrigée par l’opticien");
    }
  }

  // 2. Étape de saisie de la référence fictive (uniquement si pas déjà montrée pendant la correction précédente)
  if (!champCapture) {
    const champAuto = await trouverChampRechercheUnique(page, champPlan);
    if (champAuto) {
      const el = locateur(page, { role: "textbox", nom: champAuto });
      await el.fill(reference, { timeout: 2_000 });
      champCapture = champAuto;
      etapesReussies.push(`Saisie automatique dans « ${champAuto} »`);
      await log(`Étape réussie seule (0 IA) : saisie de la référence fictive dans « ${champAuto} ».`);
    } else {
      correctionsHumaines += 1;
      await log("Blocage sur le champ de recherche (absent ou plusieurs champs possibles) : passage de la main ciblé.");
      const corr = await options.demanderCorrection({
        etape: "champ",
        message: `Plusieurs champs sont présents ou le champ de recherche n’est pas reconnu. Saisissez la référence fictive (« ${reference} ») dans le bon champ, puis cliquez sur « Rendre la main » pour que je poursuive.`,
      });
      if (corr.annule) {
        return { statut: "annulee", issue: "interrompue", raison: messageBlocageOpticien("interrompue"), etapesReussies, correctionsHumaines, sessionApprise: null, plan: null };
      }
      if (corr.champ) champCapture = corr.champ;
      if (corr.recherche && (corr.recherche.native || corr.recherche.transport)) rechercheCapturee = corr.recherche;
      if (!champCapture) {
        const raison = messageBlocageOpticien("non_maitrisee", "champ de recherche non identifié");
        return { statut: "besoin_humain", issue: "non_maitrisee", raison, etapesReussies, correctionsHumaines, sessionApprise: null, plan: null };
      }
      etapesReussies.push(`Champ « ${champCapture} » corrigé par l’opticien`);
    }
  }

  // 3. Étape de clic sur le bouton Rechercher (uniquement si pas déjà déclenché pendant la correction précédente)
  if (!rechercheCapturee) {
    const boutonAuto = await trouverBoutonRechercheUnique(page, boutonPlan ?? options.sessionExistante?.bouton);
    if (boutonAuto) {
      const locBtn = page.getByRole("button", { name: boutonAuto, exact: true });
      const box = await locBtn.boundingBox().catch(() => null);
      if (box) {
        const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const obs = await observerRechercheAutomatique(
          page,
          { origine: options.origine, chemin: new URL(page.url()).pathname, compte: COMPTE_AUTO, bouton: boutonAuto },
          champCapture,
          point,
          () => page.mouse.click(point.x, point.y),
        );
        if (obs.native || obs.transport) {
          rechercheCapturee = obs;
          etapesReussies.push(`Recherche lancée automatiquement avec « ${boutonAuto} »`);
          await log(`Étape réussie seule (0 IA) : clic sur « ${boutonAuto} » et détection du résultat.`);
        }
      }
    }
    if (!rechercheCapturee) {
      correctionsHumaines += 1;
      await log("Blocage sur le bouton de recherche : passage de la main ciblé.");
      const corr = await options.demanderCorrection({
        etape: "recherche",
        message: "Je ne suis pas certaine du bouton pour lancer la recherche. Cliquez uniquement sur le bouton de recherche puis cliquez sur « Rendre la main ».",
      });
      if (corr.annule) {
        return { statut: "annulee", issue: "interrompue", raison: messageBlocageOpticien("interrompue"), etapesReussies, correctionsHumaines, sessionApprise: null, plan: null };
      }
      if (corr.recherche && (corr.recherche.native || corr.recherche.transport)) rechercheCapturee = corr.recherche;
    }
  }

  if (!rechercheCapturee || (!rechercheCapturee.native && !rechercheCapturee.transport)) {
    const raison = messageBlocageOpticien("demonstration_incomplete");
    await log(raison);
    return { statut: "besoin_humain", issue: "non_maitrisee", raison, etapesReussies, correctionsHumaines, sessionApprise: null, plan: null };
  }

  // 4. Vérification automatique de la zone de résultats + règle métier homonymes
  await page.waitForTimeout(200);
  const zone = await detecterZoneResultats(page, options.sessionExistante?.resultat);
  if (!zone) {
    const raison = messageBlocageOpticien("non_maitrisee", "zone de résultats introuvable");
    await log(raison);
    return { statut: "besoin_humain", issue: "non_maitrisee", raison, etapesReussies, correctionsHumaines, sessionApprise: null, plan: null };
  }
  const compte = await detecterCompteVisible(page, options.comptePrefere ?? options.sessionExistante?.compte);
  const chemin = rechercheCapturee.chemin ?? new URL(page.url()).pathname;
  const bouton = rechercheCapturee.bouton ?? boutonPlan ?? "Rechercher";
  const sessionApprise: SessionEntrainement = {
    origine: options.origine,
    chemin,
    compte,
    bouton,
    resultat: zone.nom,
    resultatRole: zone.role,
    ...(rechercheCapturee.transport ? { rechercheHttp: rechercheCapturee.transport } : {}),
  };
  const plan = creerPlanRecherche(options.revision, champCapture, sessionApprise, navigationsCapturees);

  const resultat = await resultatRecherche(page, { role: zone.role, nom: zone.nom }, async () => true).catch(() => null);
  if (resultat === "multiple") {
    const raison = messageBlocageOpticien("resultat_ambigu");
    await log(raison);
    return {
      statut: "besoin_humain",
      issue: "resultat_ambigu",
      resultat: "multiple",
      raison,
      etapesReussies,
      correctionsHumaines,
      sessionApprise,
      plan,
    };
  }

  const libelleResultat = resultat === "unique" ? "1 client trouvé" : resultat === "absent" ? "aucun client trouvé" : "résultat détecté";
  const raison = correctionsHumaines === 0
    ? `Test réussi seule sans IA (${libelleResultat}). Cliquez sur « Valider l’apprentissage » dans la fiche tâche pour mémoriser cette procédure.`
    : `Test terminé sans IA après ${correctionsHumaines} correction(s) ciblée(s) (${libelleResultat}). Cliquez sur « Valider l’apprentissage » pour mémoriser.`;
  await log(raison);
  return {
    statut: plan ? "terminee" : "besoin_humain",
    issue: plan ? "terminee" : "non_maitrisee",
    resultat: resultat ?? undefined,
    raison,
    etapesReussies,
    correctionsHumaines,
    sessionApprise,
    plan,
  };
}
