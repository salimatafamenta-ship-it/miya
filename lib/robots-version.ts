// Version en ligne (commit déployé, fourni par Vercel) et état d'un robot par rapport à elle. Module pur.
export const VERSION_SITE = process.env.VERSION_SITE || process.env.VERCEL_GIT_COMMIT_SHA || "inconnue";

export type EtatVersion = "a_jour" | "en_retard" | "inconnue";

export function etatVersion(version: string | null | undefined, site: string = VERSION_SITE): EtatVersion {
  if (!version || version === "inconnue" || site === "inconnue") return "inconnue";
  return version === site ? "a_jour" : "en_retard";
}
