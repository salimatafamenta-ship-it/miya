import type { Page } from "playwright";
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
