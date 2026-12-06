import type { Page } from "playwright";
import type { SessionEntrainement } from "./entrainement";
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

/** Recherche réelle supervisée : seul un formulaire de consultation GET sur la page approuvée est rejouable. */
export function navigateurSurveille(page: Page, session: SessionEntrainement): NavigateurProcedure {
  const verifierSession = sessionSurveillee(page, session);
  const navigateur = navigateurProcedure(page, session.origine, verifierSession);
  return {
    ...navigateur,
    async saisir(cible, valeur) {
      const champ = page.getByRole("textbox", { name: cible.nom, exact: true });
      const conforme = await champ.evaluate((element, cibleUrl) => {
        if (!(element instanceof HTMLInputElement) || !element.form || !element.name) return false;
        const form = element.form;
        const url = new URL(form.action);
        return form.method.toLowerCase() === "get" && (!form.target || form.target === "_self")
          && url.origin + url.pathname === cibleUrl;
      }, session.origine + session.chemin, { timeout: 1_000 });
      if (!conforme) throw new Error("formulaire_non_autorise");
      await navigateur.saisir(cible, valeur);
    },
    async rechercher(cible, resultat) {
      if (!await verifierSession() || cible.nom !== session.bouton || resultat.nom !== session.resultat) throw new Error("cible_non_autorisee");
      const bouton = page.getByRole("button", { name: cible.nom, exact: true });
      const autorise = await bouton.evaluate((e, cibleUrl) => {
        if (!(e instanceof HTMLButtonElement || e instanceof HTMLInputElement) || !e.form || e.type !== "submit"
          || e.hasAttribute("formaction") || e.hasAttribute("formmethod") || e.hasAttribute("formtarget")) return false;
        const url = new URL(e.form.action);
        return e.form.method.toLowerCase() === "get" && (!e.form.target || e.form.target === "_self") && url.origin + url.pathname === cibleUrl;
      }, session.origine + session.chemin, { timeout: 1_000 });
      if (!autorise) throw new Error("recherche_non_autorisee");
      // Une navigation fraîche évite d'accepter un résultat déjà affiché avant le clic.
      await Promise.all([
        page.waitForEvent("framenavigated", { predicate: (f) => f === page.mainFrame(), timeout: 3_000 }),
        bouton.click({ timeout: 1_000 }),
      ]);
      if (!await verifierSession()) throw new Error("session_invalide");
      const region = page.getByRole("region", { name: resultat.nom, exact: true });
      await region.waitFor({ state: "visible", timeout: 2_000 });
      if (await region.count() !== 1) throw new Error("resultat_ambigu");
      const lignes = region.getByRole("row").filter({ has: page.getByRole("cell") });
      const nombre = await lignes.count();
      if (!nombre && !await region.getByText(/^(aucun résultat|no results)$/i).count()) throw new Error("resultat_inconnu");
      return nombre > 1 ? "multiple" : nombre === 1 ? "unique" : "absent";
    },
  };
}

export async function champDemontre(page: Page, session: SessionEntrainement): Promise<string | null> {
  if (!await sessionSurveillee(page, session)()) return null;
  return page.evaluate(() => {
    const e = document.activeElement;
    if (!(e instanceof HTMLInputElement) || !["text", "search"].includes(e.type) || !e.form || e.form.method !== "get") return null;
    return (e.getAttribute("aria-label") ?? e.labels?.[0]?.textContent)?.trim() || null;
  });
}
