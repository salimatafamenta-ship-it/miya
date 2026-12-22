// Apprendre en faisant : sur un site pas encore appris (lib/robot-confirmation.ts), les gestes que Miya y fait pendant
// une mission réussie deviennent une proposition d'étapes pour la version de ce site, gardée dans
// missions.resultat.apprentissage_site. La créatrice la relit sur la page de la version (« Ce que Miya a retenu en faisant
// le dossier … ») et la valide (« Valider l'apprentissage ») : rien n'est jamais publié ni écrit tout seul.
// Aucune donnée du client : les valeurs saisies ne sont jamais notées (« l'information du dossier »), le nom du client,
// les numéros, les dates et les montants sont masqués. Fonctions pures, utilisées par le robot et par le site.
import { memePlateforme } from "./facturation-portail";
import type { SiteAApprendre } from "./robot-confirmation";

export type EtapeApprise = { plateforme: string; texte: string };
export type ApprentissageSite = {
  plateforme: string; action_id: string | null; action: string | null; version_id: string | null; fiche: string | null;
  etapes: string[]; le: string;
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

/** Les mots qui désignent le client dans le dossier (son nom, celui du dossier) : masqués dans les étapes. */
export function motsDuClient(...noms: (string | null | undefined)[]): string[] {
  return [...new Set(noms.flatMap((n) => texte(n).split(/[^\p{L}\p{N}'-]+/u)).filter((m) => m.replace(/[^\p{L}]/gu, "").length >= 2)
    .map((m) => m.toLowerCase()))];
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
 */
export function apprentissagesDeMission(sites: readonly SiteAApprendre[], etapes: readonly EtapeApprise[], mots: readonly string[], le: string): ApprentissageSite[] {
  const vus = new Set<string>();
  const r: ApprentissageSite[] = [];
  for (const s of sites) {
    if (vus.has(s.plateforme)) continue;
    vus.add(s.plateforme);
    const liste = etapes.filter((e) => e.plateforme === s.plateforme).map((e) => masquer(e.texte, mots)).filter((x) => x.replace(/[…\s]/g, ""));
    if (!liste.length) continue;
    r.push({ plateforme: s.plateforme, action_id: s.action_id ?? null, action: s.action ?? null, version_id: s.version_id ?? null, fiche: s.fiche ?? null, etapes: liste, le });
  }
  return r;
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
