import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleSiteNormalisee, dedoublonnerSites } from "../components/SelecteurSite";
import { sitesComplementairesDe } from "../lib/taches-miya";

const RACINE = process.cwd();

test("cleSiteNormalisee regroupe les variantes de casse, espaces et sous-domaines Chrome", () => {
  assert.equal(cleSiteNormalisee("My Easy"), "myeasy");
  assert.equal(cleSiteNormalisee("myeasy"), "myeasy");
  assert.equal(cleSiteNormalisee("https://login.myeasy.fr/auth"), "myeasy");
  assert.equal(cleSiteNormalisee("login.cosium.com"), "cosium");
  assert.equal(cleSiteNormalisee("Cosium"), "cosium");
  assert.notEqual(cleSiteNormalisee("MyEasy"), cleSiteNormalisee("Cosium"));
});

test("dedoublonnerSites masque les doublons en privilégiant le nom lisible ou la sélection courante", () => {
  const sites = [
    { id: "1", nom: "login.cosium.com", url: "https://login.cosium.com" },
    { id: "2", nom: "Cosium", url: "https://cosium.com" },
    { id: "3", nom: "myeasy", url: "https://myeasy.fr" },
    { id: "4", nom: "My Easy", url: "https://myeasy.fr" },
    { id: "5", nom: "Optimum", url: "https://optimum.fr" },
  ];

  const dedoub = dedoublonnerSites(sites);
  assert.equal(dedoub.length, 3);
  assert.deepEqual(dedoub.map((s) => s.nom), ["Cosium", "My Easy", "Optimum"]);

  // Si un doublon est déjà sélectionné dans une ancienne tâche, il reste sélectionné sans casse.
  const avecSelection = dedoublonnerSites(sites, "1");
  assert.equal(avecSelection.find((s) => s.id === "1")?.nom, "login.cosium.com");
});

test("build:robot génère un manifeste public/robot/robot.json cohérent et vérifié en SHA-256", () => {
  const cheminScript = join(RACINE, "public", "robot", "robot.mjs");
  const cheminManifeste = join(RACINE, "public", "robot", "robot.json");
  if (!existsSync(cheminScript) || !existsSync(cheminManifeste)) {
    execFileSync(process.execPath, [join(RACINE, "scripts", "build-robot.mjs")], { cwd: RACINE });
  }
  assert.equal(existsSync(cheminScript), true, "public/robot/robot.mjs doit exister");
  assert.equal(existsSync(cheminManifeste), true, "public/robot/robot.json doit exister");

  const octets = readFileSync(cheminScript);
  const shaReel = createHash("sha256").update(octets).digest("hex");
  const manifeste = JSON.parse(readFileSync(cheminManifeste, "utf8")) as {
    version: string;
    sha256: string;
    taille: number;
    url: string;
  };

  assert.match(manifeste.sha256, /^[0-9a-f]{64}$/);
  assert.equal(manifeste.sha256, shaReel);
  assert.equal(manifeste.taille, octets.length);
  assert.equal(manifeste.url, "/robot/robot.mjs");
  assert.ok(manifeste.version.length >= 7);
  // Version = empreinte du code du robot (ni commit ni heure) : le robot ne redémarre que s'il change vraiment
  assert.match(manifeste.version, /^[0-9a-f]{40}$/);
  const texte = octets.toString("utf8");
  assert.ok(texte.includes(manifeste.version), "robot.mjs annonce sa propre version");
  assert.ok(!texte.includes("__MIYA_VERSION_ROBOT_A_REMPLACER__"), "plus aucune marque de version dans robot.mjs");
  const script = readFileSync(join(RACINE, "scripts", "build-robot.mjs"), "utf8");
  assert.match(script, /__CONSTRUIT_LE__: "null"/);
  assert.doesNotMatch(script, /__VERSION_ROBOT__: JSON\.stringify\(commit\)/);
});

test("Miya Desktop (Windows) impose SHA-256, même origine et redémarrage uniquement entre deux missions", () => {
  const robotCs = readFileSync(join(RACINE, "desktop", "Miya.Desktop", "Robot.cs"), "utf8");
  const fenetreCs = readFileSync(join(RACINE, "desktop", "Miya.Desktop", "Fenetre.cs"), "utf8");

  assert.match(robotCs, /SynchroniserMoteurAsync/);
  assert.match(robotCs, /SHA256\.HashData/);
  assert.match(robotCs, /uriScript\.Authority,\s*Program\.Site\.Authority/);
  assert.match(robotCs, /FichierAtomique\.Ecrire\(CheminMoteurMaj/);
  assert.match(robotCs, /majValide is not null \? CheminMoteurMaj : Path\.Combine\(payload, "robot\.mjs"\)/);

  assert.match(fenetreCs, /SynchroniserMoteurSilencieuse/);
  assert.match(fenetreCs, /robot\.Lire\(\)\?\.Etat == "occupe"/);
});

test("Refonte ergonomique : bloc fixe bas de barre supprimé et composants unifiés présents", () => {
  const nav = readFileSync(join(RACINE, "components", "Navigation.tsx"), "utf8");
  const layout = readFileSync(join(RACINE, "app", "espace", "layout.tsx"), "utf8");
  const conso = readFileSync(join(RACINE, "app", "espace", "admin", "consommation", "page.tsx"), "utf8");

  assert.equal(nav.includes("nav-pied"), false, "L'ancien bloc fixe .nav-pied doit être supprimé");
  assert.match(nav, /MenuCompte/);
  assert.match(nav, /bascule-espace/);
  assert.match(layout, /Gestion Sola Santé/);
  assert.match(layout, /replieParDefaut/);
  assert.match(conso, /vue === "budgets"/);
  assert.match(conso, /vue === "modeles"/);
  assert.match(conso, /enregistrerBudget/);
  assert.match(conso, /accorderSupplement/);
});

test("Multi-sites, Chrome persistant local, questions variables et reprise après échec", () => {
  const ids = sitesComplementairesDe([
    { texte: "Ouvrir le client", autres_acces_ids: ["myeasy", "viamedis", "almerys"] },
    { texte: "Faire la PEC", acces_id: "itelis" },
    { texte: "Vérifier", acces_id: "viamedis" },
  ], "myeasy");
  assert.deepEqual(ids, ["viamedis", "almerys", "itelis"]);

  const robotTs = readFileSync(join(RACINE, "worker", "robot.ts"), "utf8");
  assert.ok(robotTs.includes("contexteLocalPersistant"), "Chrome local doit rester ouvert entre les missions");
  assert.ok(robotTs.includes("derniereReponseVariable"), "Les réponses variables pendant un essai doivent être capturées");
  assert.ok(robotTs.includes("repriseFin"), "Un échec doit mémoriser la reprise pour continuer sans recommencer");
  assert.ok(robotTs.includes("tousCandidats"), "ouvrir_site doit pouvoir basculer intuitivement sur tous les sites du magasin");

  const directTsx = readFileSync(join(RACINE, "components", "MissionDirect.tsx"), "utf8");
  assert.ok(directTsx.includes("Reprendre d’où on s’est arrêté"), "Le bouton de reprise directe après échec doit être affiché");
});
