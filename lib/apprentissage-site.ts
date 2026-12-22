// Apprendre en faisant : sur un site pas encore appris (lib/robot-confirmation.ts), Miya fait l'opération elle-même,
// envoi compris quand les réglages du magasin le permettent, et les gestes qu'elle y fait pendant une mission réussie
// deviennent une proposition d'étapes pour la version de ce site, gardée dans missions.resultat.apprentissage_site. La créatrice la relit sur la page de la version (« Ce que Miya a retenu en faisant
// le dossier … ») et la valide (« Valider l'apprentissage ») : rien n'est jamais publié ni écrit tout seul.
// Aucune donnée du client : les valeurs saisies ne sont jamais notées (« l'information du dossier »), le nom du client,
// les numéros, les dates et les montants sont masqués. Fonctions pures, utilisées par le robot et par le site.
import { memePlateforme } from "./facturation-portail";
import { siteAApprendreSous, type SiteAApprendre } from "./robot-confirmation";

export type EtapeApprise = { plateforme: string; texte: string };
export type ApprentissageSite = {
  plateforme: string; action_id: string | null; action: string | null; version_id: string | null; fiche: string | null;
  etapes: string[]; le: string;
  /** Miya a fait elle-même l'envoi (clic qui engage, permis par les réglages du magasin) sur ce site pendant la mission. */
  envoi_fait?: boolean;
  /** Anciennes missions : un « Je valide ? » avait servi (« Valider », puis le dernier clic fait). Lu, plus jamais écrit. */
  envoi_valide?: boolean;
  /** Validée par la créatrice : la proposition est devenue les étapes de la version. */
  valide_le?: string;
};

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const MAX_ETAPES = 60;

/** Ajoute un geste à la liste, sans le répéter deux fois de suite (un clic redoublé n'est pas une étape). */
export function ajouterEtape(liste: EtapeApprise[], e: EtapeApprise): void {
  const t = e.texte.replace(/\s+/g, " ").trim().slice(0, 200);
  if (!t || liste.length >= MAX_ETAPES) return;
  const der = liste[liste.length - 1];
  if (der && der.plateforme === e.plateforme && der.texte === t) return;
  liste.push({ plateforme: e.plateforme, texte: t });
}

/** Les gestes gardés le temps d'une pause de la mission (missions.donnees.etapes_apprises), relus à la reprise. */
export function etapesApprisesDe(brut: unknown): EtapeApprise[] {
  const liste: EtapeApprise[] = [];
  for (const x of Array.isArray(brut) ? brut : []) {
    const o = objet(x);
    if (texte(o.plateforme) && texte(o.texte)) ajouterEtape(liste, { plateforme: texte(o.plateforme), texte: texte(o.texte) });
  }
  return liste;
}

/** Les mots qui désignent le client dans le dossier (son nom, celui du dossier) : masqués dans les étapes. */
export function motsDuClient(...noms: (string | null | undefined)[]): string[] {
  return [...new Set(noms.flatMap((n) => texte(n).split(/[^\p{L}\p{N}'-]+/u)).filter((m) => m.replace(/[^\p{L}]/gu, "").length >= 2)
    .map((m) => m.toLowerCase()))];
}

/**
 * L'étape notée pour un clic : le libellé d'un bouton, d'un menu ou d'un onglet. Jamais celui d'une ligne de liste ou de
 * tableau (résultat de recherche, bénéficiaire), ni un libellé qui ressemble à un nom de personne (« Dr Lefebvre Paul »,
 * « BERNARD Lucas ») : il devient « l'élément qui correspond au dossier ». « noms » : les noms du site, jamais masqués.
 */
export function texteDuClic(libelle: string, o: { ligne?: boolean; noms?: readonly string[] } = {}): string {
  const l = libelle.replace(/\s+/g, " ").trim().slice(0, 60);
  if (!l) return "Cliquer";
  if (o.ligne) return "Cliquer sur la ligne qui correspond au dossier (dans la liste)";
  let sansSite = l;
  for (const n of o.noms ?? []) if (n.trim()) sansSite = sansSite.replace(new RegExp(echapper(n.trim()), "giu"), " ");
  const personne = /(^|\s)(m\.|mme|mlle|mr|dr|pr|docteur|madame|monsieur|professeur)(\s|$)/iu.test(sansSite)
    || /\p{Lu}{2,}[\s-]+\p{Lu}\p{Ll}+/u.test(sansSite) || /\p{Lu}\p{Ll}+[\s-]+\p{Lu}{2,}(\s|$|[^\p{L}])/u.test(sansSite);
  return personne ? "Cliquer sur le nom qui correspond au dossier" : `Cliquer sur « ${l} »`;
}

/** Les noms de personnes écrits dans les champs du dossier (bénéficiaire, assuré, prescripteur…) : masqués dans les étapes. */
export function nomsDesChamps(champs: unknown, profondeur = 0): string[] {
  const o = objet(champs);
  const r: string[] = [];
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === "string" && /nom|prenom|beneficiaire|assure|prescri|patient|client|medecin|ophtalmo|porteur|titulaire/i.test(k)) r.push(v);
    else if (v && typeof v === "object" && !Array.isArray(v) && profondeur < 2) r.push(...nomsDesChamps(v, profondeur + 1));
  }
  return r;
}

const echapper = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Le texte sans donnée du client : son nom, les numéros (4 chiffres ou plus), les dates et les montants deviennent « … ». */
export function masquer(t: string, mots: readonly string[]): string {
  let r = t
    .replace(/\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/g, "…")
    .replace(/\b\d+[.,]\d{2}\s?€?/g, "…")
    .replace(/\d(?:[\s-]?\d){3,}/g, "…");
  for (const mot of mots) {
    if (!mot) continue;
    r = r.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${echapper(mot)}(?=$|[^\\p{L}\\p{N}])`, "giu"), "$1…");
  }
  return r.replace(/…(\s*…)+/g, "…");
}

/**
 * Les propositions d'une mission réussie : une par site pas encore appris où Miya a fait au moins un geste, avec les
 * étapes dans l'ordre, masquées. Le site, l'action et la version viennent de la règle écrite par le site.
 * Plusieurs actions de la mission sans étapes sur le même site (« Demander la prise en charge » et « Suivre la
 * demande ») : les gestes ne disent pas à quelle action ils appartiennent, aucune proposition n'est faite pour ce site
 * (sinon une version recevrait les gestes d'une autre action).
 */
export function apprentissagesDeMission(sites: readonly SiteAApprendre[], etapes: readonly EtapeApprise[], mots: readonly string[], le: string,
  o: { /** Les sites (noms) où Miya a fait un envoi qui engage pendant la mission. */ envoisSur?: readonly string[] } = {}): ApprentissageSite[] {
  const vus = new Set<string>();
  const r: ApprentissageSite[] = [];
  for (const s of sites) {
    if (vus.has(s.plateforme)) continue;
    vus.add(s.plateforme);
    const actions = new Set(sites.filter((x) => x.plateforme === s.plateforme).map((x) => x.action_id ?? x.action ?? ""));
    if (actions.size > 1) continue;
    const liste = etapes.filter((e) => e.plateforme === s.plateforme).map((e) => masquer(e.texte, mots)).filter((x) => x.replace(/[…\s]/g, ""));
    if (!liste.length) continue;
    const envoi = (o.envoisSur ?? []).some((nom) => !!siteAApprendreSous([s], { nom }, null));
    r.push({ plateforme: s.plateforme, action_id: s.action_id ?? null, action: s.action ?? null, version_id: s.version_id ?? null, fiche: s.fiche ?? null,
      etapes: liste, le, ...(envoi ? { envoi_fait: true } : {}) });
  }
  return r;
}

/**
 * Les sites où Miya a fait un envoi pendant la mission (option envoisSur de apprentissagesDeMission). Un bouton qui
 * nomme l'opération (« Envoyer la demande ») suffit ; un bouton général (« Valider », « Envoyer », « Confirmer »)
 * compte seulement si le dépôt est prouvé (numéro, document ou écran de confirmation). Sinon, rien n'est affirmé.
 */
export function sitesDEnvoi(gestes: readonly { site: string; sur?: boolean }[], depotProuve: boolean): string[] {
  return [...new Set(gestes.filter((g) => g.sur || depotProuve).map((g) => g.site))];
}

/** Les genres de sites dont une proposition devient la version d'une fiche de La norme : plateformes et mutuelles. */
const GENRES_FICHE = new Set(["portail_mutuelle", "plateforme", "mutuelle"]);

/**
 * Tâche « à former » (donnees.a_former, lancée par la créatrice sur son dossier) : Miya la fait seule, et son site
 * principal, quand c'est une plateforme ou une mutuelle pas déjà « à apprendre », l'est aussi pour cette tâche : les
 * gestes qu'elle y fait deviennent une proposition d'étapes sur la page de la tâche. null : rien à ajouter.
 */
export function siteAFormer(o: {
  aFormer: boolean; connus: readonly SiteAApprendre[];
  site: { nom?: string | null; url?: string | null; type?: string | null }; tache: { id: string | null; titre?: string | null };
}): SiteAApprendre | null {
  const nom = texte(o.site.nom);
  if (!o.aFormer || !nom || !GENRES_FICHE.has(texte(o.site.type))) return null;
  if (siteAApprendreSous(o.connus, o.site, o.site.url)) return null;
  return { plateforme: nom, noms: [nom], action_id: o.tache.id, action: texte(o.tache.titre) || null };
}

/** Les propositions gardées dans le résultat d'une mission (missions.resultat.apprentissage_site). */
export function apprentissagesDe(resultat: unknown): ApprentissageSite[] {
  const brut = objet(resultat).apprentissage_site;
  return (Array.isArray(brut) ? brut : []).flatMap((x) => {
    const o = objet(x);
    const etapes = Array.isArray(o.etapes) ? o.etapes.map(texte).filter(Boolean) : [];
    if (!texte(o.plateforme) || !etapes.length) return [];
    return [{
      plateforme: texte(o.plateforme), action_id: texte(o.action_id) || null, action: texte(o.action) || null,
      version_id: texte(o.version_id) || null, fiche: texte(o.fiche) || null, etapes, le: texte(o.le),
      ...(o.envoi_fait === true ? { envoi_fait: true } : {}),
      ...(o.envoi_valide === true ? { envoi_valide: true } : {}),
      ...(texte(o.valide_le) ? { valide_le: texte(o.valide_le) } : {}),
    }];
  });
}

/**
 * La proposition concerne-t-elle cette page ? La version elle-même (son identifiant), ou, sur la page de l'action, une
 * proposition dont la version n'existe pas encore. Une proposition déjà validée ne se montre plus.
 */
export function pourLaPage(a: ApprentissageSite, page: { id: string; version: { actionId: string; nom: string; fiche?: string | null } | null }): boolean {
  if (a.valide_le) return false;
  if (page.version) {
    if (a.version_id) return a.version_id === page.id;
    return a.action_id === page.version.actionId && ((!!a.fiche && a.fiche === page.version.fiche) || memePlateforme(a.plateforme, page.version.nom));
  }
  return !a.version_id && a.action_id === page.id;
}

/** Les étapes écrites dans la version quand la créatrice valide : une consigne par geste, dans l'ordre. */
export const etapesAEcrire = (a: ApprentissageSite) => a.etapes.map((t) => ({ texte: t }));

/** missions.resultat avec la proposition de ce site marquée validée (elle ne se montre plus), le reste gardé. */
export function resultatValide(resultat: unknown, plateforme: string, le: string): Record<string, unknown> {
  const r = objet(resultat);
  const liste = Array.isArray(r.apprentissage_site) ? r.apprentissage_site : [];
  return { ...r, apprentissage_site: liste.map((x) => (objet(x).plateforme === plateforme ? { ...objet(x), valide_le: le } : x)) };
}
