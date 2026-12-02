// Construit le Robot Miya en un seul fichier (public/robot/robot.mjs), téléchargé par l'installateur
// et à chaque démarrage du PC (mises à jour automatiques). Ne contient aucune clé.
import { build } from "esbuild";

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
  logLevel: "warning",
});
console.log("Robot Miya construit : public/robot/robot.mjs");
