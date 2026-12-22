// Ce que le robot lit sur l'écran juste avant un clic ou une touche Entrée : le bouton réellement visé et son
// entourage (fenêtre, formulaire, titre de page). Sert aux garde-fous de lib/robot-garde.ts.
// Utilisé par worker/robot.ts et par le banc (scripts/banc/robot.ts), sur un vrai navigateur.
import type { ElementHandle, Frame, Locator, Page } from "playwright";

export type CibleEcran = {
  libelle: string; ecran: string; connexion: boolean;
  /** Le clic vise une ligne de liste ou de tableau (un résultat de recherche, un bénéficiaire…), pas un bouton ni un menu. */
  ligne?: boolean;
};
const VIDE: CibleEcran = { libelle: "", ecran: "", connexion: false };

/**
 * Exécutée DANS la page (evaluate) : aucune variable extérieure, aucune fonction interne nommée.
 * « entree » : la touche Entrée part de cet élément ; dans un champ, c'est le bouton d'envoi du formulaire qui joue.
 */
export const decrireCible = (n: Element | null, entree?: boolean): CibleEcran => {
  let el = n as HTMLElement | null;
  if (!el || !el.closest) return { libelle: "", ecran: "", connexion: false };
  const cliquable = "button, a[href], input[type=submit], input[type=button], input[type=image], [role=button], [role=menuitem], [role=link], [role=tab], summary, [onclick]";
  let bouton = el.closest(cliquable) as HTMLElement | null;
  if (entree && !bouton) {
    const form = (el as HTMLInputElement).form ?? el.closest("form");
    // Entrée dans une zone de texte : simple retour à la ligne ; hors formulaire : rien à envoyer
    if (el.tagName === "TEXTAREA" || !form) return { libelle: "", ecran: "", connexion: false };
    bouton = form.querySelector("button[type=submit], input[type=submit], button:not([type])") as HTMLElement | null;
    if (!bouton) return { libelle: "", ecran: "", connexion: false };
  }
  if (bouton) el = bouton;
  let libelle = el.getAttribute("aria-label") || el.innerText || "";
  if (!libelle && bouton && el.tagName === "INPUT") libelle = (el as HTMLInputElement).value || "";
  if (!libelle) libelle = el.getAttribute("title") || el.getAttribute("alt") || "";
  libelle = libelle.replace(/\s+/g, " ").trim();
  // Un long texte qui n'est pas un bouton est un bloc de page, pas une commande
  if (!bouton && libelle.length > 60) libelle = "";
  // Entourage, du plus proche au plus lointain : la fenêtre ouverte, sinon le formulaire et le titre de la page
  let ecran = "";
  const boite = el.closest("[role=dialog], [role=alertdialog], dialog, .modal, .modal-dialog, .popup") as HTMLElement | null;
  const form = el.closest("form, fieldset") as HTMLElement | null;
  if (boite) {
    // Le texte de la fenêtre sans ses boutons : « Annuler » à côté de « Oui » ne dit rien de l'opération
    const copie = boite.cloneNode(true) as HTMLElement;
    copie.querySelectorAll("button, a, input, select, textarea, [role=button], script, style").forEach((b) => b.remove());
    ecran = (copie.textContent || "").slice(0, 300);
  }
  else {
    if (form) {
      const titre = form.querySelector("legend, h1, h2, h3, [role=heading]") as HTMLElement | null;
      ecran = `${form.getAttribute("aria-label") || ""} ${titre ? titre.innerText || "" : ""}`;
    }
    const h1 = document.querySelector("h1, [role=heading][aria-level='1']") as HTMLElement | null;
    ecran = `${ecran} ${h1 ? (h1.innerText || "").slice(0, 160) : ""}`;
    if (!ecran.trim()) ecran = document.title.slice(0, 160);
  }
  const zone: ParentNode = el.closest("form") ?? document;
  const connexion = Array.from(zone.querySelectorAll("input[type=password]")).some((i) => (i as HTMLElement).offsetParent !== null);
  // Ligne d'un tableau ou d'une liste de résultats (hors menus, onglets et barres de navigation) : son texte est une donnée
  const enMenu = !!el.closest("nav, [role=menu], [role=menubar], [role=tablist], [role=navigation], header");
  const vraiBouton = el.matches("button, input, select, [role=button], [role=tab], [role=menuitem], summary");
  const ligne = !enMenu && !vraiBouton && !!el.closest("tr, td, [role=row], [role=gridcell], [role=option], [role=listitem], li");
  return { libelle: libelle.slice(0, 80), ecran: ecran.replace(/\s+/g, " ").trim().slice(0, 400), connexion, ligne };
};

/** Descend dans les cadres (iframes) jusqu'à l'élément réellement visé. */
async function descendre(page: Page, trouver: (cadre: Frame, x: number, y: number) => Promise<ElementHandle<Element> | null>, x = 0, y = 0) {
  let cadre: Frame = page.mainFrame();
  let px = x, py = y;
  for (let niveau = 0; niveau < 4; niveau++) {
    const el = await trouver(cadre, px, py);
    if (!el) return null;
    const interne = await el.contentFrame();
    if (!interne) return el;
    const boite = await el.boundingBox();
    if (boite) { px = x - boite.x; py = y - boite.y; }
    cadre = interne;
  }
  return null;
}

/** Le bouton sous un point de l'écran (clic par coordonnées), y compris dans un cadre. */
export async function cibleDuClic(page: Page, x: number, y: number): Promise<CibleEcran> {
  try {
    const el = await descendre(page, async (cadre, px, py) =>
      (await cadre.evaluateHandle(([a, b]) => document.elementFromPoint(a, b), [px, py] as [number, number])).asElement(), x, y);
    return el ? await el.evaluate(decrireCible, false) : VIDE;
  } catch { return VIDE; }
}

/** Ce que déclenche la touche Entrée : l'élément actif, ou le bouton d'envoi de son formulaire. */
export async function cibleEntree(page: Page): Promise<CibleEcran> {
  try {
    const el = await descendre(page, async (cadre) => (await cadre.evaluateHandle(() => document.activeElement)).asElement());
    return el ? await el.evaluate(decrireCible, true) : VIDE;
  } catch { return VIDE; }
}

/** Le bouton désigné par sa référence (outil « cliquer »). */
export async function cibleElement(el: Locator): Promise<CibleEcran> {
  try { return await el.evaluate(decrireCible, false, { timeout: 3000 }); } catch { return VIDE; }
}
