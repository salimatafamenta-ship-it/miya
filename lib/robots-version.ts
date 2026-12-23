// Version en ligne (commit déployé, fourni par Vercel) et état d'un robot par rapport à elle. Module pur.
export const VERSION_SITE = process.env.VERSION_SITE || process.env.VERCEL_GIT_COMMIT_SHA || "inconnue";

export type EtatVersion = "a_jour" | "en_retard" | "inconnue";

export function etatVersion(version: string | null | undefined, site: string = VERSION_SITE): EtatVersion {
  if (!version || version === "inconnue" || site === "inconnue") return "inconnue";
  return version === site ? "a_jour" : "en_retard";
}

/**
 * Version qu'un robot doit annoncer, selon sa clé dans robots_actifs. Un robot de magasin (« robot:… ») tourne sur le
 * moteur téléchargé (public/robot/robot.mjs) : sa version est l'empreinte de ce moteur. Le robot cloud (« cloud ») et
 * l'ancien robot local (« local:… ») tournent depuis le code : leur version est le commit déployé.
 */
export function versionAttendue(cle: string, enLigne: { moteur: string; commit: string }): string {
  return cle.startsWith("robot:") ? enLigne.moteur : enLigne.commit;
}
