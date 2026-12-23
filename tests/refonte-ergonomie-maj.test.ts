import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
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

test("build:robot génère un manifeste robot.json cohérent et vérifié en SHA-256 ; version = empreinte du code, pas le commit", () => {
  // Construit dans un dossier temporaire (public/robot du dépôt n'est jamais touché), deux fois, avec deux commits
  // différents : même robot.mjs, même version, et cette version n'est pas le commit. Une mise en ligne du site qui ne
  // change pas le robot ne le fait donc pas redémarrer (le Chrome du magasin reste ouvert, MyEasy reste connecté).
  const dossier = mkdtempSync(join(tmpdir(), "miya-robot-"));
  const lien = join(dossier, "worker");
  type Manifeste = { version: string; commit: string; sha256: string; taille: number; url: string };
  const constructions: { commit: string; octets: Buffer; manifeste: Manifeste }[] = [];
  try {
    symlinkSync(join(RACINE, "worker"), lien, "junction");
    for (const commit of ["a".repeat(40), "0123456789abcdef0123456789abcdef01234567"]) {
      execFileSync(process.execPath, [join(RACINE, "scripts", "build-robot.mjs")], {
        cwd: dossier, env: { ...process.env, VERCEL_GIT_COMMIT_SHA: commit }, stdio: "pipe",
      });
      constructions.push({
        commit,
        octets: readFileSync(join(dossier, "public", "robot", "robot.mjs")),
        manifeste: JSON.parse(readFileSync(join(dossier, "public", "robot", "robot.json"), "utf8")) as Manifeste,
      });
    }
  } finally {
    // Le lien d'abord (jamais le dossier worker du dépôt), puis le dossier temporaire
    try { unlinkSync(lien); } catch { /* déjà retiré */ }
    rmSync(dossier, { recursive: true, force: true });
  }
  assert.equal(constructions.length, 2);

  for (const { commit, octets, manifeste } of constructions) {
    assert.match(manifeste.sha256, /^[0-9a-f]{64}$/);
    assert.equal(manifeste.sha256, createHash("sha256").update(octets).digest("hex"));
    assert.equal(manifeste.taille, octets.length);
    assert.equal(manifeste.url, "/robot/robot.mjs");
    // Version = empreinte du code du robot (ni commit ni heure) : le robot ne redémarre que s'il change vraiment
    assert.match(manifeste.version, /^[0-9a-f]{40}$/);
    assert.equal(manifeste.commit, commit, "le commit reste noté dans le manifeste, pour s'y retrouver");
    assert.notEqual(manifeste.version, commit, "la version n'est pas le commit");
    const texte = octets.toString("utf8");
    assert.ok(texte.includes(manifeste.version), "robot.mjs annonce sa propre version");
    assert.ok(!texte.includes(commit), "aucun commit dans le code du robot");
    assert.ok(!texte.includes("__MIYA_VERSION_ROBOT_A_REMPLACER__"), "plus aucune marque de version dans robot.mjs");
  }
  const [premiere, seconde] = constructions;
  assert.ok(premiere.octets.equals(seconde.octets), "deux commits, même code : même robot.mjs");
  assert.equal(premiere.manifeste.version, seconde.manifeste.version);
  assert.equal(premiere.manifeste.sha256, seconde.manifeste.sha256);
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
