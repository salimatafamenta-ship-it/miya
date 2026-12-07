import { z } from "zod";
import { estLibelleSensible, lirePlan, proposerProcedure, type ActionProcedure, type PlanProcedure } from "./moteur";

const texte = z.string().trim().min(1).max(100);
const cheminRecherche = z.string().regex(/^\/(?!\/)[a-zA-Z0-9/_-]*$/).max(200).refine(
  (path) => /(?:^|[/_-])(?:recherche|rechercher|search|lookup|client|clients|tiers)(?:$|[/_-])/i.test(path),
);
const cheminPage = z.string().regex(/^\/(?!\/)[a-zA-Z0-9/_-]*$/).max(200);
const parametre = z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,40}$/);
const transportSchema = z.strictObject({
  chemin: cheminRecherche,
  parametre,
});
export type RechercheHttp = z.infer<typeof transportSchema>;

const configurationSchema = z.strictObject({
  origine: z.string().url(),
  chemin: cheminPage,
  compte: texte.optional(),
});
export type ConfigurationEntrainement = z.infer<typeof configurationSchema>;

export const BOUTON_RECHERCHE_RE = /^(rechercher|chercher|search|filtrer|trouver|valider la recherche)$/i;

const sessionSchema = z.strictObject({
  origine: z.string().url(),
  chemin: cheminPage,
  compte: texte,
  bouton: texte.refine((b) => BOUTON_RECHERCHE_RE.test(b) && !estLibelleSensible(b)),
  resultat: texte,
  resultatRole: z.enum(["region", "table"]).optional(),
  rechercheHttp: transportSchema.optional(),
});

export type SessionEntrainement = z.infer<typeof sessionSchema>;
export const CIBLE_UNIQUE = "__unique__";
export const COMPTE_AUTO = "__auto__";

/** Domaine racine simple (ex. app.myeasyoptic.fr et cdn.myeasyoptic.fr partagent myeasyoptic.fr). */
export function domaineRacine(hote: string): string {
  const parties = hote.toLowerCase().split(".").filter(Boolean);
  return parties.length >= 2 ? parties.slice(-2).join(".") : hote.toLowerCase();
}

export function memeDomaineRacine(urlA: string, urlB: string): boolean {
  try {
    const a = new URL(urlA);
    const b = new URL(urlB);
    return a.protocol === "https:" && b.protocol === "https:" && domaineRacine(a.hostname) === domaineRacine(b.hostname);
  } catch { return false; }
}

/** Vérifie qu’un accès enregistré correspond bien au site HTTPS de la session apprise (même origine, chemin pouvant différer après navigation d’onglet). */
export function verifierOrigineAcces(urlAcces: string, session: Pick<SessionEntrainement, "origine">): boolean {
  try {
    const u = new URL(urlAcces);
    return u.protocol === "https:" && !u.username && !u.password && u.origin === session.origine;
  } catch { return false; }
}

/** La configuration de départ n’exige aucun sélecteur ni libellé technique saisi à la main. */
export function configurationEntrainement(urlBrute: string, compte?: string): ConfigurationEntrainement | null {
  try {
    const url = new URL(urlBrute);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const propre = compte?.trim() || undefined;
    const configuration = configurationSchema.safeParse({ origine: url.origin, chemin: url.pathname, ...(propre ? { compte: propre } : {}) });
    return configuration.success ? configuration.data : null;
  } catch { return null; }
}

export function sessionEntrainement(
  urlBrute: string,
  champs: { compte: string; bouton: string; resultat: string; resultatRole?: "region" | "table" },
) {
  const configuration = configurationEntrainement(urlBrute, champs.compte);
  if (!configuration || !configuration.compte) return null;
  const session = sessionSchema.safeParse({
    ...configuration,
    compte: configuration.compte,
    bouton: champs.bouton,
    resultat: champs.resultat,
    ...(champs.resultatRole ? { resultatRole: champs.resultatRole } : {}),
  });
  return session.success ? session.data : null;
}

export function lireEntrainement(brut: unknown) {
  const lu = z.strictObject({
    accesId: z.string().uuid(), session: sessionSchema, plan: z.unknown(),
  }).safeParse(brut);
  if (!lu.success) return null;
  const { accesId, session } = lu.data;
  const plan = lirePlan(lu.data.plan);
  const valide = sessionEntrainement(session.origine + session.chemin, {
    compte: session.compte, bouton: session.bouton, resultat: session.resultat, resultatRole: session.resultatRole,
  });
  if (!valide || valide.origine !== session.origine || valide.chemin !== session.chemin || !plan || !estRechercheEntrainement(plan, session)) return null;
  return { accesId, session, plan };
}

export function estRechercheEntrainement(plan: PlanProcedure, session: SessionEntrainement) {
  if (plan.entree.length !== 1 || plan.entree[0] !== "reference" || plan.etapes.length < 2) return false;
  const recherche = plan.etapes[plan.etapes.length - 1];
  const saisie = plan.etapes[plan.etapes.length - 2];
  const navigations = plan.etapes.slice(0, -2);
  if (navigations.length > 5) return false;
  const navValides = navigations.every((n) =>
    n.type === "cliquer" && ["tab", "link", "button"].includes(n.cible.role) && !estLibelleSensible(n.cible.nom),
  );
  return navValides
    && saisie?.type === "saisir" && saisie.cible.role === "textbox" && saisie.variable === "reference"
    && recherche?.type === "rechercher" && recherche.cible.role === "button"
    && recherche.cible.nom === session.bouton
    && (recherche.resultat.role === "region" || recherche.resultat.role === "table")
    && recherche.resultat.nom === session.resultat
    && (!session.resultatRole || recherche.resultat.role === session.resultatRole);
}

export function creerPlanRecherche(
  revision: string,
  champ: string,
  session: SessionEntrainement,
  navigations: readonly Extract<ActionProcedure, { type: "cliquer" }>[] = [],
) {
  return proposerProcedure(revision, [
    ...navigations,
    { type: "saisir", cible: { role: "textbox", nom: champ }, variable: "reference" },
    { type: "rechercher", cible: { role: "button", nom: session.bouton },
      resultat: { role: session.resultatRole ?? "region", nom: session.resultat } },
  ])?.plan ?? null;
}

export function entrainementAutorise(owner: string, pilote = process.env.MIYA_MAGASIN_ENTRAINEMENT) {
  return !!pilote && owner === pilote;
}

export function entrainementAutoriseRobot(
  owner: string,
  jumele: boolean,
  autorisationServeur: unknown,
  pilote?: string,
) {
  return jumele ? autorisationServeur === true : entrainementAutorise(owner, pilote);
}

/** Rétrocompatibilité des tests existants : ne bascule jamais vers l’IA par défaut. */
export function modeTestEntrainement(options: {
  pilote: boolean;
  historique: boolean;
  referencePresente: boolean;
  planPublie: boolean;
}): "historique" | "supervise" | "indisponible" {
  if (options.historique || (!options.pilote && !options.referencePresente)) return "historique";
  return options.pilote && options.planPublie ? "supervise" : "indisponible";
}

/**
 * Décide le mode de test sans bloquer faute de démonstration complète et sans jamais basculer
 * automatiquement vers une IA payante.
 */
export function planifierTestTache(options: {
  pilote: boolean;
  iaAutoriseeExplicitement: boolean;
  planPublie: boolean;
  aProcedureEcrite: boolean;
  modeCorrection?: boolean;
}): "supervise" | "progressif" | "assiste_ia" | "indisponible" {
  if (options.iaAutoriseeExplicitement) return "assiste_ia";
  if (options.pilote && options.modeCorrection && (options.planPublie || options.aProcedureEcrite)) return "progressif";
  if (options.pilote && options.planPublie) return "supervise";
  if (options.pilote && options.aProcedureEcrite) return "progressif";
  return "indisponible";
}

/** Une démonstration conserve le nom du paramètre, jamais la référence ni la réponse. */
export function transportDemontre(
  origine: string, urlBrute: string, methode: string, type: string, reference: string,
): RechercheHttp | null {
  if (methode !== "GET" || !["fetch", "xhr"].includes(type) || !reference.trim() || reference.length > 200) return null;
  try {
    const url = new URL(urlBrute);
    const champs = [...url.searchParams];
    if (url.origin !== origine || url.username || url.password || champs.length !== 1 || champs[0][1] !== reference) return null;
    const transport = transportSchema.safeParse({ chemin: url.pathname, parametre: champs[0][0] });
    return transport.success ? transport.data : null;
  } catch { return null; }
}

export function correspondRecherche(session: SessionEntrainement, urlBrute: string, methode: string, type: string, reference: string) {
  const attendu = session.rechercheHttp;
  if (!attendu) return false;
  const observe = transportDemontre(session.origine, urlBrute, methode, type, reference);
  return !!observe && observe.chemin === attendu.chemin && observe.parametre === attendu.parametre;
}
