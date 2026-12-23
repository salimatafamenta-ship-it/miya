import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Version du moteur du robot en ligne (public/robot/robot.json, construit avec le site) : celle qu'un robot de magasin
 * doit avoir. C'est l'empreinte du code du robot, pas le commit : elle ne change que si le robot change.
 */
export function versionMoteurEnLigne(): string {
  try {
    const v = (JSON.parse(readFileSync(join(process.cwd(), "public", "robot", "robot.json"), "utf8")) as { version?: unknown }).version;
    return typeof v === "string" && v.trim() ? v : "inconnue";
  } catch { return "inconnue"; }
}
