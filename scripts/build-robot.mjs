// Construit le Robot Miya en un seul fichier (public/robot/robot.mjs), téléchargé par l'installateur
// et à chaque démarrage du PC (mises à jour automatiques). Ne contient aucune clé.
import { build } from "esbuild";
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

// Version du robot = commit du déploiement (Vercel la fournit au moment de la construction)
const version = (() => {
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA;
  try { return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return "inconnue"; }
})();
const construitLe = new Date().toISOString();

// Résout playwright-core depuis le dossier de travail (payload Miya Desktop) ou à côté du script,
// pour que robot.mjs fonctionne aussi depuis %LOCALAPPDATA%\Miya\Desktop\robot-maj\ après mise à jour auto.
const pluginPlaywrightPortable = {
  name: "playwright-portable",
  setup(b) {
    b.onResolve({ filter: /^(playwright|playwright-core)$/ }, () => ({
      path: "playwright-core",
      namespace: "playwright-portable",
    }));
    b.onLoad({ filter: /.*/, namespace: "playwright-portable" }, () => ({
      contents: `
        import { createRequire as __pcr } from 'node:module';
        import { join as __pjn } from 'node:path';
        const __charger = () => {
          for (const base of [__pjn(process.cwd(), 'package.json'), import.meta.url]) {
            try { return __pcr(base)('playwright-core'); } catch {}
          }
          return __pcr(import.meta.url)('playwright-core');
        };
        const __pw = __charger();
        export const chromium = __pw.chromium;
        export const firefox = __pw.firefox;
        export const webkit = __pw.webkit;
        export const devices = __pw.devices;
        export const errors = __pw.errors;
        export default __pw;
      `,
      loader: "js",
    }));
  },
};

await build({
  entryPoints: ["worker/robot.ts"],
  outfile: "public/robot/robot.mjs",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  minify: true,
  plugins: [pluginPlaywrightPortable],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  define: { __VERSION_ROBOT__: JSON.stringify(version), __CONSTRUIT_LE__: JSON.stringify(construitLe) },
  logLevel: "warning",
});

const contenu = readFileSync("public/robot/robot.mjs");
const sha256 = createHash("sha256").update(contenu).digest("hex");
const manifeste = {
  version,
  sha256,
  taille: contenu.length,
  construit_le: construitLe,
  url: "/robot/robot.mjs",
};
writeFileSync("public/robot/robot.json", JSON.stringify(manifeste, null, 2) + "\n", "utf8");
console.log(`Robot Miya construit : public/robot/robot.mjs (version ${version.slice(0, 7)}, sha256 ${sha256.slice(0, 12)})`);
