import { z } from "zod";
import { lirePlan, proposerProcedure, type PlanProcedure } from "./moteur";

const texte = z.string().trim().min(1).max(100);
const cheminRecherche = z.string().regex(/^\/(?!\/)[a-zA-Z0-9/_-]*$/).max(200).refine(
  (path) => /(?:^|[/_-])(?:recherche|rechercher|search|lookup)(?:$|[/_-])/i.test(path),
);
const parametre = z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,40}$/);
const transportSchema = z.strictObject({
  chemin: cheminRecherche,
  parametre,
});
export type RechercheHttp = z.infer<typeof transportSchema>;

const sessionSchema = z.strictObject({
  origine: z.string().url(),
  chemin: z.string().regex(/^\/(?!\/)[a-zA-Z0-9/_-]*$/).max(200),
  compte: texte,
  bouton: texte.regex(/^(rechercher|chercher|search)$/i),
  resultat: texte,
  rechercheHttp: transportSchema.optional(),
});

export type SessionEntrainement = z.infer<typeof sessionSchema>;

export function sessionEntrainement(urlBrute: string, champs: { compte: string; bouton: string; resultat: string }) {
  try {
    const url = new URL(urlBrute);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const session = sessionSchema.safeParse({ compte: champs.compte, bouton: champs.bouton, resultat: champs.resultat, origine: url.origin, chemin: url.pathname });
    return session.success ? session.data : null;
  } catch { return null; }
}

export function lireEntrainement(brut: unknown) {
  const lu = z.strictObject({
    accesId: z.string().uuid(), session: sessionSchema, plan: z.unknown(),
  }).safeParse(brut);
  if (!lu.success) return null;
  const { accesId, session } = lu.data;
  const plan = lirePlan(lu.data.plan);
  const valide = sessionEntrainement(session.origine + session.chemin, {
    compte: session.compte, bouton: session.bouton, resultat: session.resultat,
  });
  if (!valide || valide.origine !== session.origine || valide.chemin !== session.chemin || !plan || !estRechercheEntrainement(plan, session)) return null;
  return { accesId, session, plan };
}

export function estRechercheEntrainement(plan: PlanProcedure, session: SessionEntrainement) {
  const [saisie, recherche, extra] = plan.etapes;
  return !extra && plan.entree.length === 1 && plan.entree[0] === "reference"
    && saisie?.type === "saisir" && saisie.cible.role === "textbox"
    && recherche?.type === "rechercher" && recherche.cible.role === "button"
    && recherche.cible.nom === session.bouton && recherche.resultat.role === "region"
    && recherche.resultat.nom === session.resultat;
}

export function creerPlanRecherche(revision: string, champ: string, session: SessionEntrainement) {
  return proposerProcedure(revision, [
    { type: "saisir", cible: { role: "textbox", nom: champ }, variable: "reference" },
    { type: "rechercher", cible: { role: "button", nom: session.bouton }, resultat: { role: "region", nom: session.resultat } },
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

export function modeTestEntrainement(options: {
  pilote: boolean;
  historique: boolean;
  referencePresente: boolean;
  planPublie: boolean;
}): "historique" | "supervise" | "indisponible" {
  if (options.historique || (!options.pilote && !options.referencePresente)) return "historique";
  return options.pilote && options.planPublie ? "supervise" : "indisponible";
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
