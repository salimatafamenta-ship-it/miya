// Mesure des pubs (Meta, Google) côté navigateur. Rien ne part tant que le visiteur n'a pas accepté.

type Fenetre = Window & { fbq?: (...a: unknown[]) => void; gtag?: (...a: unknown[]) => void };
const CLE_UTM = "miya_utm";
const CLE_CONSENTEMENT = "miya_consentement";

export type Evenement = "Lead" | "CompleteRegistration";

/** Signale une conversion aux outils de pub chargés (après consentement uniquement). */
export function suivre(evenement: Evenement) {
  const w = window as Fenetre;
  w.fbq?.("track", evenement);
  w.gtag?.("event", evenement === "Lead" ? "generate_lead" : "sign_up");
}

export const consentement = () => (typeof window === "undefined" ? null : localStorage.getItem(CLE_CONSENTEMENT));
export const enregistrerConsentement = (v: "oui" | "non") => localStorage.setItem(CLE_CONSENTEMENT, v);

/** Garde la provenance de la première visite venue d'une pub (utm_source, utm_campaign…, gclid, fbclid). */
export function memoriserUtm() {
  const p = new URLSearchParams(window.location.search);
  const cles = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "gclid", "fbclid"];
  const utm = Object.fromEntries(cles.filter((k) => p.get(k)).map((k) => [k, p.get(k)!.slice(0, 200)]));
  if (Object.keys(utm).length) localStorage.setItem(CLE_UTM, JSON.stringify({ ...utm, page: window.location.pathname }));
}

export function lireUtm(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(CLE_UTM) ?? "{}"); } catch { return {}; }
}
