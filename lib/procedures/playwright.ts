import type { Page, Request } from "playwright";
import { correspondRecherche, transportDemontre, type RechercheHttp, type SessionEntrainement } from "./entrainement";
import type { CibleProcedure, NavigateurProcedure, ResultatRecherche } from "./moteur";

/** L’identité est vérifiée sans exposer la valeur du compte dans les résultats. */
export function navigateurProcedure(page: Page, origineAutorisee: string, session: () => Promise<boolean>): NavigateurProcedure {
  const locateur = (c: CibleProcedure) => page.getByRole(c.role, { name: c.nom, exact: true });
  const verifierSession = async () => new URL(page.url()).origin === origineAutorisee && await session();
  const cibleUnique = async (c: CibleProcedure) => {
    if (!await verifierSession()) throw new Error("session_invalide");
    const el = locateur(c);
    if (await el.count() !== 1 || !await el.isVisible()) throw new Error("cible_invalide");
    return el;
  };
  return {
    verifierSession,
    async unique(c) {
      const el = locateur(c);
      return await el.count() === 1 && await el.isVisible();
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
      if (await locateur(resultat).count()) throw new Error("resultat_preexistant");
      await el.click({ timeout: 2_000 });
      await locateur(resultat).waitFor({ state: "visible", timeout: 2_000 });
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
): Promise<import("./moteur").ActionProcedure | "ignorer" | null> {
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

export function sessionSurveillee(page: Page, session: SessionEntrainement) {
  return async () => {
    const url = new URL(page.url());
    if (url.origin !== session.origine || url.pathname !== session.chemin) return false;
    const compte = page.getByRole("banner").getByText(session.compte, { exact: true });
    return await compte.count() === 1 && await compte.isVisible();
  };
}

const techniques: Record<string, RegExp> = {
  stylesheet: /\.css$/i,
  image: /\.(?:avif|gif|ico|jpe?g|png|svg|webp)$/i,
  font: /\.(?:woff2?|ttf|otf)$/i,
  script: /\.(?:mjs|js)$/i,
  media: /\.(?:mp3|mp4|ogg|webm)$/i,
};

export function requeteRejeuAutorisee(
  session: SessionEntrainement, reference: string,
  requete: { url: string; methode: string; type: string; documentPrincipal: boolean },
) {
  const url = new URL(requete.url);
  if (url.origin !== session.origine || requete.methode !== "GET") return false;
  const document = !session.rechercheHttp && requete.documentPrincipal && url.pathname === session.chemin;
  return document || (Object.hasOwn(techniques, requete.type) && techniques[requete.type].test(url.pathname))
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
  const region = page.getByRole("region", { name: cible.nom, exact: true });
  if (await region.count() !== 1 || !await region.isVisible()) return null;
  return region.evaluate(async (n) => {
    const texte = new TextEncoder().encode((n as HTMLElement).innerText);
    const empreinte = await crypto.subtle.digest("SHA-256", texte);
    return Array.from(new Uint8Array(empreinte)).join(".");
  }, undefined, { timeout: 500 });
}

async function resultatRecherche(page: Page, cible: CibleProcedure, verifierSession: () => Promise<boolean>) {
  if (!await verifierSession()) throw new Error("session_invalide");
  const region = page.getByRole("region", { name: cible.nom, exact: true });
  await region.waitFor({ state: "visible", timeout: 2_000 });
  if (await region.count() !== 1) throw new Error("resultat_ambigu");
  const lignes = region.getByRole("row").filter({ has: page.getByRole("cell") });
  const nombre = await lignes.count();
  if (!nombre && !await region.getByText(/^(aucun résultat|no results)$/i).count()) throw new Error("resultat_inconnu");
  return nombre > 1 ? "multiple" : nombre === 1 ? "unique" : "absent";
}

/** Les révisions existantes utilisent le formulaire GET ; les révisions SPA attendent la réponse GET démontrée. */
export function navigateurSurveille(page: Page, session: SessionEntrainement): NavigateurProcedure {
  const verifierSession = sessionSurveillee(page, session);
  const navigateur = navigateurProcedure(page, session.origine, verifierSession);
  const cibleUrl = session.origine + session.chemin;
  let reference: string | null = null;
  return {
    ...navigateur,
    async saisir(cible, valeur) {
      const champ = page.getByRole("textbox", { name: cible.nom, exact: true });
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

/** Un geste de saisie n'enregistre qu'un libellé et une variable, jamais le contenu du champ. */
export async function champDemontre(page: Page, session: SessionEntrainement): Promise<string | null> {
  if (!await sessionSurveillee(page, session)()) return null;
  return page.evaluate(() => {
    const e = document.activeElement;
    if (!(e instanceof HTMLInputElement) || !["text", "search"].includes(e.type)) return null;
    const parIds = (e.getAttribute("aria-labelledby") ?? "").split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent?.trim()).filter(Boolean).join(" ");
    return (e.getAttribute("aria-label") ?? (parIds || e.labels?.[0]?.textContent))?.trim() || null;
  });
}

/** Observe l'envoi sans journaliser les URLs ni les valeurs du client. L'écoute cesse au prochain geste. */
export async function observerRechercheDemontree(
  page: Page, session: SessionEntrainement, champ: string, point: { x: number; y: number }, cliquer: () => Promise<void>,
): Promise<{ native: boolean; transport: RechercheHttp | null }> {
  const vide = { native: false, transport: null };
  if (!await sessionSurveillee(page, session)()) {
    await cliquer();
    return vide;
  }
  const bouton = page.getByRole("button", { name: session.bouton, exact: true });
  const entree = page.getByRole("textbox", { name: champ, exact: true });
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
  const candidatNatif = await bouton.evaluate((e, url) => {
    if (!(e instanceof HTMLButtonElement || e instanceof HTMLInputElement) || !e.form || e.type !== "submit"
      || e.hasAttribute("formaction") || e.hasAttribute("formmethod") || e.hasAttribute("formtarget")) return false;
    const destination = new URL(e.form.action);
    return e.form.method === "get" && (!e.form.target || e.form.target === "_self") && destination.origin + destination.pathname === url;
  }, session.origine + session.chemin, { timeout: 1_000 });
  let native = false;
  const trouves = new Map<string, RechercheHttp>();
  const relever = (r: Request) => {
    const t = transportDemontre(session.origine, r.url(), r.method(), r.resourceType(), reference);
    if (t) trouves.set(`${t.chemin}?${t.parametre}`, t);
    if (candidatNatif && r.isNavigationRequest() && r.method() === "GET" && r.frame() === page.mainFrame()) {
      const url = new URL(r.url());
      if (url.origin === session.origine && url.pathname === session.chemin && [...url.searchParams.values()].includes(reference)) native = true;
    }
  };
  page.on("request", relever);
  try {
    await cliquer();
    await new Promise((resolve) => setTimeout(resolve, 600));
    return { native, transport: !native && trouves.size === 1 ? [...trouves.values()][0] : null };
  } finally { page.off("request", relever); }
}
