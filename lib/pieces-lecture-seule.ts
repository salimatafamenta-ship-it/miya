// Recherche de pièces (mission « Récupérer les pièces pour le dépôt sur X ») : LECTURE SEULE dans le logiciel du magasin.
// Le robot n'y fait que naviguer et lire : ouvrir, aperçu, télécharger, rechercher, fermer, changer d'onglet. Tout
// geste qui écrit est refusé AVANT d'être fait, quels que soient les réglages du magasin : un bouton qui enregistre,
// valide, supprime, modifie, crée, envoie, transmet, facture ou commande ; « OK » / « Oui » / « Continuer » sur un
// écran qui parle d'écrire ; une case cochée ; une saisie ou la touche Entrée hors d'un champ de recherche (ou de
// connexion) ; une touche qui peut effacer ou enregistrer ; un glisser-déposer ; toute action sur une page qui n'est pas
// un site de la mission (portail de la plateforme ouvert par un lien, connexion unique…).
// Décisions pures (tests/pieces-lecture-seule.test.ts, banc robot) ; relevés à l'écran faits par worker/robot.ts.
import type { ElementHandle, Frame, Locator, Page } from "playwright";

/** Le champ (ou l'élément) visé par une saisie, une touche ou un clic, tel que la page le décrit. */
export type ChampVise = {
  /** Un champ de recherche (nom du client, filtre d'une liste) : y écrire ne change rien dans le logiciel. */
  recherche: boolean;
  /** Un champ ou un formulaire de connexion (identifiant, mot de passe, code). */
  connexion: boolean;
  /** Une case à cocher, un bouton radio ou un interrupteur : cliquer change une valeur. */
  bascule: boolean;
};
const AUCUN: ChampVise = { recherche: false, connexion: false, bascule: false };

/**
 * Exécutée DANS la page (evaluate) : aucune variable extérieure, aucune fonction interne nommée. Décrit le champ
 * visé : de recherche (type « search », rôle « searchbox », zone de recherche, ou nom / libellé / formulaire qui parle
 * de recherche ou de filtre), de connexion (mot de passe visible dans son formulaire, ou champ d'identifiant), ou case
 * à cocher.
 */
export const decrireChampVise = (n: Element | null): ChampVise => {
  const depart = n as HTMLElement | null;
  if (!depart || !depart.closest) return { recherche: false, connexion: false, bascule: false };
  const el = (depart.closest("input, textarea, select, [contenteditable=true], [contenteditable=''], [role=searchbox], [role=combobox], [role=textbox], [role=checkbox], [role=radio], [role=switch]") as HTMLElement | null) ?? depart;
  const type = (el.getAttribute("type") || "").toLowerCase();
  const role = (el.getAttribute("role") || "").toLowerCase();
  const auto = (el.getAttribute("autocomplete") || "").toLowerCase();
  const form = el.closest("form");
  const zone: ParentNode = form ?? document;
  const motDePasse = Array.from(zone.querySelectorAll("input[type=password]")).some((i) => (i as HTMLElement).offsetParent !== null);
  const connexion = type === "password" || /username|current-password|one-time-code/.test(auto) || motDePasse;
  const bascule = ["checkbox", "radio"].includes(type) || ["checkbox", "radio", "switch"].includes(role);
  const etiquette = (el as HTMLInputElement).labels?.[0]?.innerText || "";
  // Ce qui nomme le champ et ce qui l'entoure (zone de recherche, formulaire, trois parents au plus)
  let entourage = "";
  let p: HTMLElement | null = el.parentElement;
  for (let i = 0; p && i < 3; i++, p = p.parentElement) entourage += ` ${p.id || ""} ${typeof p.className === "string" ? p.className : ""}`;
  // Le formulaire ne compte que s'il est petit (une barre de recherche) : une page entière dans un seul formulaire
  // (fiche client avec un bouton « Rechercher » en haut) ne fait pas de chaque champ un champ de recherche
  const champsDuForm = form ? Array.from(form.querySelectorAll("input:not([type=hidden]):not([type=submit]):not([type=button]), textarea, select"))
    .filter((i) => (i as HTMLElement).offsetParent !== null).length : 0;
  const petitForm = !!form && champsDuForm <= 3;
  const boutonsDuForm = petitForm ? Array.from(form!.querySelectorAll("button, input[type=submit], input[type=button]"))
    .map((b) => (b as HTMLElement).innerText || (b as HTMLInputElement).value || b.getAttribute("aria-label") || "").join(" ") : "";
  // (normalisé ici, sans fonction interne nommée : le code est envoyé tel quel à la page)
  const indices = ([
    el.getAttribute("name"), el.id, el.getAttribute("placeholder"), el.getAttribute("aria-label"), el.getAttribute("title"), etiquette,
    petitForm ? form!.getAttribute("action") : "", petitForm ? form!.getAttribute("aria-label") : "", petitForm ? form!.id : "", boutonsDuForm, entourage,
  ].join(" ")).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const recherche = !bascule && (type === "search" || role === "searchbox" || !!el.closest("[role=search]")
    || /recherch|search|cherch|filtr|trouver|\bfind\b|\bquery\b|\bq\b/.test(indices));
  return { recherche, connexion, bascule };
};

/** Descend dans les cadres (iframes) jusqu'à l'élément réellement visé (comme lib/robot-ecran.ts). */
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
/** Le champ sous un point de l'écran (clic par coordonnées). Illisible : aucun champ particulier. */
export async function champAuPoint(page: Page, x: number, y: number): Promise<ChampVise> {
  try {
    const el = await descendre(page, async (cadre, px, py) =>
      (await cadre.evaluateHandle(([a, b]) => document.elementFromPoint(a, b), [px, py] as [number, number])).asElement(), x, y);
    return el ? await el.evaluate(decrireChampVise) : AUCUN;
  } catch { return AUCUN; }
}
/** Le champ actif (où partent la frappe et les touches). */
export async function champActif(page: Page): Promise<ChampVise> {
  try {
    const el = await descendre(page, async (cadre) => (await cadre.evaluateHandle(() => document.activeElement)).asElement());
    return el ? await el.evaluate(decrireChampVise) : AUCUN;
  } catch { return AUCUN; }
}
/** Le champ désigné par sa référence (outils « cliquer », « remplir », « choisir »). */
export async function champDeLaReference(el: Locator): Promise<ChampVise> {
  try { return await el.evaluate(decrireChampVise, undefined, { timeout: 3000 }); } catch { return AUCUN; }
}

// ---------------------------------------------------------------------------
// Les décisions
// ---------------------------------------------------------------------------
const net = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’'`]/g, " ").replace(/\s+/g, " ").trim();

/** Les verbes qui écrivent dans le logiciel (infinitif ou impératif) : refusés sur tout ce qui se clique. */
const VERBES_ECRITURE = new RegExp("\\b(re)?(" + [
  "enregistr(er|ez)", "sauvegard(er|ez)", "supprim(er|ez)", "effac(er|ez)", "modifi(er|ez)", "cre(er|ez)", "ajout(er|ez)", "valid(er|ez)",
  "confirm(er|ez)", "envoy(er|ez)", "transmet(tre|tez)", "teletransmet(tre|tez)", "factur(er|ez)", "command(er|ez)", "sign(er|ez)",
  "depos(er|ez)", "import(er|ez)", "joindre", "joignez", "attach(er|ez)", "renomm(er|ez)", "archiv(er|ez)", "clotur(er|ez)", "soumet(tre|tez)",
  "accept(er|ez)", "regl(er|ez)", "encaiss(er|ez)", "dupliqu(er|ez)", "edit(er|ez)", "gener(er|ez)", "imprim(er|ez)", "publi(er|ez)",
  "scann(er|ez)", "associ(er|ez)", "deplac(er|ez)", "transform(e|er|ez)", "actualis(er|ez)", "(de)?coch(er|ez)",
  // Formes courtes des boutons de logiciel (« Transforme le devis en vente », « Enregistre ») ; jamais « Validé » ni « Modifié »
  "enregistre", "supprime", "ajoute", "envoie", "imprime",
  "mettre a jour", "passer (la )?commande", "save", "delete", "submit", "send", "edit", "remove", "upload",
].join("|") + ")\\b");
/** Les noms des boutons qui écrivent (« Nouvelle facture », « Suppression », la corbeille) : refusés hors d'une ligne de liste. */
const NOMS_ECRITURE = /\b(nouve(au|lle|aux|lles)|suppression|enregistrement|sauvegarde|validation|teletransmission|transmission|envoi|creation|ajout|modification|corbeille|poubelle)\b/;
/** Les réponses génériques d'une fenêtre (« OK », « Oui », « Continuer ») : refusées sur un écran qui parle d'écrire. */
const GENERIQUES = /^(ok|oui|o\.k\.?|d accord|continuer|suivant|terminer|fin|appliquer|go|yes|apply|next)\b/;
/** Un écran qui parle d'écrire : la fenêtre ou le formulaire où le bouton se trouve. */
const ECRAN_ECRITURE = /enregistr|sauvegard|supprim|effac|modifi|\bcre(e|er|ez|ation)\b|ajout|valid(er|ez|ation)|confirm|envo[iy]|transm|factur|command|sign(er|ez|ature)|depos|import|archiv|clotur|regl(er|ez|ement)|encaiss|annul|\bfse\b|\bpec\b|devis|vente|visite/;
/** Un écran qui parle d'écrire, pour un clic sans libellé (icône) : seulement des verbes, pas « Facture » ni « Commandes ». */
const ECRAN_ECRITURE_FORT = /enregistr|sauvegard|supprim|effac|telet|transmet|confirm(er|ez|ation)|valid(er|ez|ation)|envoy(er|ez)|sign(er|ez)|factur(er|ez)|command(er|ez)|annul(er|ez)/;
/** Un écran de connexion (identifiant, mot de passe, code reçu, double authentification). */
const ECRAN_CONNEXION = /connexion|se connecter|identifi|authentif|mot de passe|code (de )?(verification|confirmation|securite|recu)|sms/;
const BOUTON_CONNEXION = /^(se connecter|connexion|connecter|log ?in|sign ?in|valider|ok|continuer|suivant|envoyer( le)? code|recevoir( le)? code|renvoyer( le)? code|confirmer)\b/;
/** Les touches permises hors d'un champ de recherche : se déplacer, fermer, copier, chercher dans la page. */
const TOUCHES_NAVIGATION = /^((shift\+)?tab|escape|esc|up|down|left|right|arrow(up|down|left|right)|page_?up|page_?down|prior|next|home|end|f5|(ctrl|control|cmd|super)\+(c|f|a|tab|shift\+tab|page_?up|page_?down|home|end))$/i;
/** Une touche qui enregistre où qu'on soit (Ctrl+S, Ctrl+Entrée…). */
const TOUCHE_ENREGISTRE = /(ctrl|control|cmd|super|alt)\+(s|return|enter|kp_enter|p|d)$/i;

/** Ce qui est demandé au robot, tel que les garde-fous le voient. */
export type GesteLectureSeule =
  | { outil: "clic"; libelle: string; ecran: string; connexion: boolean; ligne?: boolean; champ?: ChampVise | null }
  | { outil: "saisie"; champ: ChampVise }
  | { outil: "entree"; champ: ChampVise }
  | { outil: "touche"; touche: string; champ: ChampVise }
  | { outil: "glisser" };

/**
 * Le refus d'un geste dans une recherche de pièces (le geste n'est PAS fait), ou null : il ne fait que naviguer ou
 * lire. Un écran de connexion laisse se connecter. Un « Annuler » seul ferme une fenêtre ; « Annuler la facture » écrit.
 */
export function refusLectureSeule(g: GesteLectureSeule): string | null {
  if (g.outil === "glisser") return MESSAGE_GLISSER_LECTURE_SEULE;
  if (g.outil === "saisie") return g.champ.recherche || g.champ.connexion ? null : MESSAGE_SAISIE_LECTURE_SEULE;
  if (g.outil === "entree") return g.champ.recherche || g.champ.connexion ? null : MESSAGE_ENTREE_LECTURE_SEULE;
  if (g.outil === "touche") {
    const t = g.touche.trim().replace(/\s+/g, "");
    if (TOUCHE_ENREGISTRE.test(t)) return MESSAGE_TOUCHE_LECTURE_SEULE;
    if (/(^|\+)(return|enter|kp_enter)$/i.test(t)) return g.champ.recherche || g.champ.connexion ? null : MESSAGE_ENTREE_LECTURE_SEULE;
    if (TOUCHES_NAVIGATION.test(t) || g.champ.recherche || g.champ.connexion) return null;
    return MESSAGE_TOUCHE_LECTURE_SEULE;
  }
  const libelle = net(g.libelle);
  const ecran = net(g.ecran);
  const connexion = g.connexion || !!g.champ?.connexion;
  // Se connecter au logiciel : permis (identifiant, mot de passe, « Se connecter », « Valider » le code)
  if (connexion || (ECRAN_CONNEXION.test(ecran) && (!libelle || BOUTON_CONNEXION.test(libelle)) && !VERBES_ECRITURE.test(libelle.replace(BOUTON_CONNEXION, "")))) return null;
  // Une case cochée change une valeur (hors filtre d'une recherche)
  if (g.champ?.bascule && !g.champ.recherche) return messageLectureSeule(g.libelle || "cette case");
  if (!libelle) return ECRAN_ECRITURE_FORT.test(ecran) ? messageLectureSeule("ce bouton") : null;
  if (VERBES_ECRITURE.test(libelle)) return messageLectureSeule(g.libelle);
  // « Annuler la facture », « Annuler la PEC » : écrit ; « Annuler » seul ferme une fenêtre
  if (/\bannul(er|ez)\b/.test(libelle) && libelle.replace(/\bannul(er|ez)\b/, "").trim().length > 0) return messageLectureSeule(g.libelle);
  // Hors d'une ligne de liste (la ligne est une donnée : « Ordonnance du 12/01 »…), les noms d'actions qui écrivent
  if (!g.ligne && NOMS_ECRITURE.test(libelle)) return messageLectureSeule(g.libelle);
  if (GENERIQUES.test(libelle) && ECRAN_ECRITURE.test(ecran)) return messageLectureSeule(g.libelle);
  return null;
}

/**
 * La page ouverte est-elle hors des sites de la mission (`domaines` : les deux derniers éléments de l'adresse de chaque
 * site, « myeasyoptic.com ») ? Une page vide, du navigateur, ou la recherche Google qui mène au logiciel : non.
 */
export function horsDesSites(pageUrl: string | null | undefined, domaines: Iterable<string>): boolean {
  const u = String(pageUrl ?? "");
  let hote = "";
  try {
    const adresse = new URL(u.startsWith("blob:") ? u.slice(5) : u);
    if (!/^https?:$/.test(adresse.protocol)) return false;
    hote = adresse.hostname.toLowerCase();
  } catch { return false; }
  if (!hote) return false;
  if (/(^|\.)google\.[a-z.]{2,6}$/.test(hote)) return false;
  for (const d of domaines) {
    const x = String(d ?? "").toLowerCase();
    if (x && (hote === x || hote.endsWith(`.${x}`))) return false;
  }
  return true;
}

/** Les outils qui agissent sur la page ouverte (refusés hors des sites de la mission) ; « choisir_pieces » envoie un fichier. */
const AGIT_SUR_LA_PAGE = new Set([
  "left_click", "right_click", "middle_click", "double_click", "triple_click", "left_click_drag", "left_mouse_down", "left_mouse_up",
  "scroll", "type", "key", "hold_key", "cliquer", "remplir", "choisir", "saisir_identifiant", "saisir_mot_de_passe", "choisir_pieces",
]);
export const agitSurLaPageEnRecherche = (outil: string) => AGIT_SUR_LA_PAGE.has(outil);
/** Joindre un fichier, c'est l'envoyer au site : jamais dans une recherche de pièces. */
export const MESSAGE_PIECES_LECTURE_SEULE =
  "Refusé : cette mission est en LECTURE SEULE (recherche de pièces). Aucun fichier n'est joint ni envoyé au logiciel.";

/** Le refus d'un geste qui écrit (bouton, case, « OK » d'une fenêtre qui enregistre). */
export const messageLectureSeule = (libelle: string) =>
  `Geste refusé : cette mission est en LECTURE SEULE dans le logiciel (recherche de pièces). Ne clique pas sur « ${libelle} » ` +
  "et ne cherche aucun autre moyen d'enregistrer, de modifier, de supprimer, de créer, de facturer, de télétransmettre, d'envoyer ou de commander. " +
  "Seulement naviguer et lire : ouvrir, aperçu, télécharger, rechercher, fermer, onglets. Continue à chercher les pièces, " +
  "puis termine la mission en listant celles trouvées et celles introuvables.";
export const MESSAGE_SAISIE_LECTURE_SEULE =
  "Saisie refusée : cette mission est en LECTURE SEULE dans le logiciel (recherche de pièces). Tu ne peux écrire que dans un champ de " +
  "recherche (nom du client, filtre d'une liste) ou de connexion. Ne remplis aucun champ de la fiche, de la vente ou de la facture.";
export const MESSAGE_ENTREE_LECTURE_SEULE =
  "Touche Entrée refusée : cette mission est en LECTURE SEULE (recherche de pièces). Entrée seulement dans un champ de recherche ou de " +
  "connexion ; pour ouvrir un élément, clique dessus.";
export const MESSAGE_TOUCHE_LECTURE_SEULE =
  "Touche refusée : cette mission est en LECTURE SEULE (recherche de pièces). Hors d'un champ de recherche, seulement les touches pour se " +
  "déplacer (Tab, flèches, Échap, page suivante) ; jamais Suppr, Espace sur un bouton ni Ctrl+S.";
export const MESSAGE_GLISSER_LECTURE_SEULE =
  "Glisser-déposer refusé : cette mission est en LECTURE SEULE (recherche de pièces). Ne déplace aucun document ni aucun élément.";
export const MESSAGE_HORS_DES_SITES =
  "Refusé : cette recherche de pièces se fait seulement dans le logiciel du magasin. Cette page n'est pas le logiciel " +
  "(portail de la plateforme ou autre site) : n'y fais rien, reviens sur l'onglet du logiciel (outil onglets) ou termine la mission.";
