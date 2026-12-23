import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { VERSION_SITE } from "./robots-version";

/** Champ texte du manifeste du robot en ligne (public/robot/robot.json, construit avec le site) ; « inconnue » sinon. */
function champDuManifeste(champ: "version" | "commit"): string {
  try {
    const v = (JSON.parse(readFileSync(join(process.cwd(), "public", "robot", "robot.json"), "utf8")) as Record<string, unknown>)[champ];
    return typeof v === "string" && v.trim() ? v : "inconnue";
  } catch { return "inconnue"; }
}

/**
 * Version du moteur du robot en ligne (public/robot/robot.json, construit avec le site) : celle qu'un robot de magasin
 * doit avoir. C'est l'empreinte du code du robot, pas le commit : elle ne change que si le robot change.
 */
export function versionMoteurEnLigne(): string {
  return champDuManifeste("version");
}

/** Commit déployé : celui qu'annoncent le robot cloud et l'ancien robot local (VERSION_SITE, sinon le manifeste). */
export function commitEnLigne(): string {
  return VERSION_SITE !== "inconnue" ? VERSION_SITE : champDuManifeste("commit");
}
