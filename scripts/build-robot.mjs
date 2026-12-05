// Construit le Robot Miya en un seul fichier (public/robot/robot.mjs), téléchargé par l'installateur
// et à chaque démarrage du PC (mises à jour automatiques). Ne contient aucune clé.
import { build } from "esbuild";
import { execSync } from "node:child_process";

// Version du robot = commit du déploiement (Vercel la fournit au moment de la construction)
const version = (() => {
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA;
  try { return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return "inconnue"; }
})();

await build({
  entryPoints: ["worker/robot.ts"],
  outfile: "public/robot/robot.mjs",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  minify: true,
  // Le navigateur est le Google Chrome du PC : playwright-core suffit (aucun navigateur téléchargé)
  alias: { playwright: "playwright-core" },
  external: ["playwright-core"],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  define: { __VERSION_ROBOT__: JSON.stringify(version), __CONSTRUIT_LE__: JSON.stringify(new Date().toISOString()) },
  logLevel: "warning",
});
console.log(`Robot Miya construit : public/robot/robot.mjs (version ${version.slice(0, 7)})`);
