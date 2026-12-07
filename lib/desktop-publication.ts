import { createPublicKey, verify } from "node:crypto";

export type PublicationDesktop = { version: string; url: string; sha256: string };
const fichierPublication = "/desktop/releases/windows-x64.json";
const cheminInstallateur = /^\/desktop\/releases\/[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,100}\.exe$/i;
const base64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const versionWindows = /^\d{1,8}(?:\.\d{1,8}){1,3}$/;

function lireBase64(x: unknown) {
  return typeof x === "string" && x.length > 0 && x.length <= 16_384 && base64.test(x) ? Buffer.from(x, "base64") : null;
}

function origineSite(site: string) {
  const origine = new URL(site);
  return origine.protocol === "https:" && !origine.username && !origine.password ? origine.origin : null;
}

/** Même enveloppe RSA/SHA-256 que l’outil de mise à jour natif. */
export function verifierPublicationDesktop(enveloppe: unknown, cle: string, site: string): PublicationDesktop | null {
  try {
    if (!enveloppe || typeof enveloppe !== "object") return null;
    const { donnees, signature } = enveloppe as Record<string, unknown>;
    const contenu = lireBase64(donnees), signe = lireBase64(signature), clePublique = lireBase64(cle);
    const origine = origineSite(site);
    if (!contenu || !signe || !clePublique || !origine) return null;
    const key = createPublicKey({ key: clePublique, format: "der", type: "spki" });
    if (key.asymmetricKeyType !== "rsa" || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048
      || !verify("RSA-SHA256", contenu, key, signe)) return null;
    const p = JSON.parse(contenu.toString("utf8")) as Partial<PublicationDesktop> | null;
    if (!p || typeof p.version !== "string" || !versionWindows.test(p.version)
      || typeof p.sha256 !== "string" || !/^[a-fA-F0-9]{64}$/.test(p.sha256) || typeof p.url !== "string") return null;
    const url = new URL(p.url);
    if (url.origin !== origine || url.username || url.password || url.search || url.hash || !cheminInstallateur.test(url.pathname)) return null;
    return { version: p.version, sha256: p.sha256.toLowerCase(), url: url.href };
  } catch {
    return null;
  }
}

/** N’affiche une version installable qu’après vérification de sa publication et de son fichier public. */
export async function lirePublicationDesktop(
  configuration = { site: process.env.NEXT_PUBLIC_SITE_URL, cle: process.env.MIYA_DESKTOP_RELEASE_KEY },
  lire: typeof fetch = fetch,
): Promise<PublicationDesktop | null> {
  const { site, cle } = configuration;
  if (!site || !cle) return null;
  try {
    const origine = origineSite(site);
    if (!origine) return null;
    const options: RequestInit = { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(3500) };
    const catalogue = await lire(new URL(fichierPublication, origine), options);
    if (!catalogue.ok || !catalogue.headers.get("content-type")?.startsWith("application/json")) return null;
    const lecteur = catalogue.body?.getReader();
    if (!lecteur) return null;
    const blocs: Uint8Array[] = [];
    let taille = 0;
    for (;;) {
      const lu = await lecteur.read();
      if (lu.done) break;
      taille += lu.value.length;
      if (taille > 24_576) { await lecteur.cancel(); return null; }
      blocs.push(lu.value);
    }
    const p = verifierPublicationDesktop(JSON.parse(Buffer.concat(blocs).toString("utf8")), cle, site);
    if (!p) return null;
    const executable = await lire(p.url, { ...options, method: "HEAD" });
    if (!executable.ok || !/^(?:application\/(?:octet-stream|x-msdownload|vnd\.microsoft\.portable-executable))(?:;|$)/i.test(executable.headers.get("content-type") ?? "")) return null;
    return p;
  } catch {
    return null;
  }
}

export function desktopAActualiser(installee: string | null | undefined, disponible: string | undefined) {
  if (!installee || !disponible || !versionWindows.test(installee) || !versionWindows.test(disponible)) return false;
  const a = installee.split(".").map(Number), b = disponible.split(".").map(Number);
  for (let i = 0; i < 4; i++) {
    const ancienne = a[i] ?? -1, nouvelle = b[i] ?? -1;
    if (ancienne !== nouvelle) return ancienne < nouvelle;
  }
  return false;
}
