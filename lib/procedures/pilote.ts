import { lirePlan } from "./moteur";

export const COMPTE_PILOTE_FICTIF = "magasin-essai:compte-essai";

export function origineFictive(urlBrute: string, configuree: string | undefined) {
  try {
    const url = new URL(urlBrute);
    return url.protocol === "http:" && url.hostname === "127.0.0.1" && url.origin === configuree
      && !url.username && !url.password ? url.origin : null;
  } catch { return null; }
}

/** Le pilote de recette exige une origine locale explicite et un magasin en démonstration. */
export function piloteFictif(
  contexte: { demo: boolean; mission: string; url: string; dossier: unknown; documents: readonly unknown[] },
  donnees: Record<string, unknown>, origineConfiguree: string | undefined,
) {
  if (!origineConfiguree || !contexte.demo || contexte.mission !== "executer_savoir_faire"
    || contexte.dossier || contexte.documents.length || !Object.hasOwn(donnees, "plan_fictif")) return null;
  const origine = origineFictive(contexte.url, origineConfiguree);
  if (!origine) return null;
  const plan = lirePlan(donnees.plan_fictif);
  const valeurs = donnees.entrees_fictives;
  const entrees = valeurs && typeof valeurs === "object" && !Array.isArray(valeurs)
      ? Object.fromEntries(Object.entries(valeurs).filter(([, v]) => typeof v === "string" && /^ESSAI-[0-9]{1,6}$/.test(v)))
      : {};
  return { plan, entrees, origine };
}
