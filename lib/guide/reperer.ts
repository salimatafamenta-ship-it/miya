/** Retrouve sur l'écran affiché les réglages expliqués par le guide. Ne fait que lire la page. */
import type { Parametre } from "./types";

type Controle = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
export type Etape = {
  cle: string; param: Parametre | null; nom: string;
  /** Les champs ou boutons du réglage (plusieurs pour des cases ou des choix). */
  elements: HTMLElement[];
  /** Ce qu'on entoure : le libellé avec son champ. */
  cadre: HTMLElement;
  /** Pas encore affiché : elements est le bouton qui l'ouvre. */
  ferme?: boolean;
};

const plat = (t: string | null | undefined) => (t ?? "").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
export const estControle = (e: Element): e is Controle => /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName);
const visible = (e: HTMLElement) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
const hors = (e: Element) => !!e.closest("[data-guide]");
/** Un champ fichier ou une case dessinée peut être masqué : son libellé, lui, se voit. */
const montrable = (e: HTMLElement): HTMLElement | null => {
  if (visible(e)) return e;
  const l = estControle(e) ? [...(e.labels ?? [])].find(visible) : undefined;
  return l ?? null;
};

/** Le texte du libellé d'un champ, sans le contenu du champ. */
export function libelle(e: HTMLElement): string {
  const aria = e.getAttribute("aria-label");
  if (aria) return aria.trim();
  const par = e.getAttribute("aria-labelledby");
  if (par) {
    const t = par.split(/\s+/).map((i) => document.getElementById(i)?.textContent ?? "").join(" ").trim();
    if (t) return t;
  }
  const l = estControle(e) ? e.labels?.[0] : null;
  if (l) {
    const c = l.cloneNode(true) as HTMLElement;
    c.querySelectorAll("select, textarea, input, button, small").forEach((x) => x.remove());
    const t = c.textContent?.replace(/\s+/g, " ").trim();
    if (t) return t;
  }
  if (!estControle(e)) return e.textContent?.replace(/\s+/g, " ").trim() ?? "";
  return e.getAttribute("placeholder") || e.closest("fieldset")?.querySelector("legend")?.textContent?.trim() || "Réglage";
}

export function trouver(racine: ParentNode, adresses: string[]): HTMLElement[] {
  const tous = (s: string) => [...racine.querySelectorAll<HTMLElement>(s)];
  for (const a of adresses) {
    const i = a.indexOf(":"), genre = a.slice(0, i), quoi = a.slice(i + 1);
    let l: HTMLElement[] = [];
    if (genre === "nom") {
      const debut = quoi.endsWith("*") ? quoi.slice(0, -1) : null;
      l = tous("input[name]:not([type=hidden]),select[name],textarea[name]").filter((e) => {
        const n = e.getAttribute("name") ?? "";
        return debut != null ? n.startsWith(debut) : n === quoi;
      });
    } else if (genre === "libelle") {
      l = tous("input:not([type=hidden]),select,textarea,[role=radiogroup],[role=group],fieldset")
        .filter((e) => plat(e.tagName === "FIELDSET" ? e.querySelector("legend")?.textContent : libelle(e)).startsWith(plat(quoi)));
    } else if (genre === "bouton") {
      l = tous("button,a,summary,[role=button],[role=tab]")
        .filter((e) => [e.textContent, e.getAttribute("aria-label")].some((t) => plat(t).startsWith(plat(quoi))));
    } else if (genre === "css") {
      try { l = tous(quoi); } catch { l = []; }
    }
    l = l.filter((e) => !hors(e) && montrable(e));
    if (l.length) return l;
  }
  return [];
}

function cadreDe(elements: HTMLElement[]): HTMLElement {
  const vus = elements.map((e) => montrable(e)).filter((e): e is HTMLElement => !!e);
  const a = vus[0];
  if (vus.length > 1) {
    // Cases ou choix d'un même réglage : le plus petit bloc qui les contient tous, s'il reste raisonnable
    let p: HTMLElement | null = a;
    while (p && !vus.every((x) => p!.contains(x))) p = p.parentElement;
    if (p && p.id !== "contenu" && p.getBoundingClientRect().height < 520) return p;
  }
  return (estControle(a) ? a.closest("label") : null) ?? a;
}

/** Tous les réglages visibles, dans l'ordre de la page. Un champ sans explication apparaît quand même. */
export function releverEtapes(racine: ParentNode, params: Parametre[]): Etape[] {
  const pris = new Set<HTMLElement>(), etapes: Etape[] = [];
  const faits = new Set<string>();
  params.forEach((param) => {
    const cle = `${param.nom}|${param.champ[0]}`;
    if (faits.has(cle)) return;
    const elements = trouver(racine, param.champ).filter((e) => !pris.has(e));
    if (!elements.length) {
      const ouvrir = param.ouvrir && trouver(racine, param.ouvrir)[0];
      if (ouvrir) { faits.add(cle); etapes.push({ cle, param, nom: param.nom, elements: [ouvrir], cadre: ouvrir, ferme: true }); }
      return;
    }
    faits.add(cle);
    elements.forEach((e) => { pris.add(e); e.querySelectorAll<HTMLElement>("input,select,textarea").forEach((x) => pris.add(x)); });
    etapes.push({ cle, param, nom: param.nom, elements, cadre: cadreDe(elements) });
  });
  const groupes = new Map<string, HTMLElement[]>();
  racine.querySelectorAll<HTMLElement>("input:not([type=hidden]),select,textarea").forEach((e, i) => {
    if (pris.has(e) || hors(e) || !montrable(e)) return;
    const n = e.getAttribute("name");
    const cle = n && /radio|checkbox/.test(e.getAttribute("type") ?? "") ? `n:${n}` : `x:${n ?? ""}:${i}`;
    groupes.set(cle, [...(groupes.get(cle) ?? []), e]);
  });
  groupes.forEach((elements, cle) => etapes.push({
    cle, param: null, elements, cadre: cadreDe(elements),
    nom: (elements.length > 1 && elements[0].closest("fieldset")?.querySelector("legend")?.textContent?.trim()) || libelle(elements[0]).slice(0, 90),
  }));
  // Un réglage à ouvrir se range à la place de son bouton ; une fois ouvert, il y reste
  const place = (e: Etape) => (e.param?.ouvrir && trouver(racine, e.param.ouvrir)[0]) || e.cadre;
  const places = new Map(etapes.map((e) => [e, place(e)]));
  return etapes.sort((a, b) => { const x = { cadre: places.get(a)! }, y = { cadre: places.get(b)! }; return (x.cadre === y.cadre ? 0 : x.cadre.compareDocumentPosition(y.cadre) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1); });
}

/** La réponse actuelle, en clair. Un mot de passe n'est jamais lu. */
export function reponse(e: Etape): string {
  const champs = e.elements.filter(estControle);
  if (!champs.length) {
    return e.elements.filter((x) => ["aria-pressed", "aria-checked", "aria-selected"].some((a) => x.getAttribute(a) === "true"))
      .map((x) => libelle(x)).join(", ").slice(0, 160);
  }
  if (champs.some((c) => c.type === "password")) return "Caché";
  const coches = champs.filter((c): c is HTMLInputElement => c.type === "checkbox" || c.type === "radio");
  if (coches.length === 1 && coches[0].type === "checkbox") return coches[0].checked ? "Oui" : "Non";
  if (coches.length) return coches.filter((c) => c.checked).map((c) => libelle(c)).join(", ").slice(0, 160);
  const c = champs[0];
  if (c.tagName === "SELECT") return [...(c as HTMLSelectElement).selectedOptions].filter((o) => o.value).map((o) => o.textContent?.trim()).join(", ");
  if (c.type === "file") return [...((c as HTMLInputElement).files ?? [])].map((f) => f.name).join(", ");
  return c.value.trim().slice(0, 160);
}
