// Page Admin « Robots et versions » : chaque robot comparé à la bonne version en ligne. Tests GRATUITS.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { etatVersion, versionAttendue } from "../lib/robots-version";

test("robots : un robot de magasin est comparé au moteur en ligne, le robot cloud et l'ancien robot local au commit", () => {
  const enLigne = { moteur: "a".repeat(40), commit: "b".repeat(40) };
  // Robot de magasin (moteur téléchargé) : l'empreinte du moteur
  assert.equal(versionAttendue("robot:3f2c", enLigne), enLigne.moteur);
  assert.equal(etatVersion(enLigne.moteur, versionAttendue("robot:3f2c", enLigne)), "a_jour");
  assert.equal(etatVersion(enLigne.commit, versionAttendue("robot:3f2c", enLigne)), "en_retard");
  // Robot cloud (lancé depuis le code, version = commit déployé) : « À jour » juste après le déploiement du même commit
  assert.equal(versionAttendue("cloud", enLigne), enLigne.commit);
  assert.equal(etatVersion(enLigne.commit, versionAttendue("cloud", enLigne)), "a_jour");
  assert.equal(etatVersion(enLigne.moteur, versionAttendue("cloud", enLigne)), "en_retard");
  // Ancien robot local
  assert.equal(versionAttendue("local:tous", enLigne), enLigne.commit);
  assert.equal(etatVersion("c".repeat(40), versionAttendue("local:tous", enLigne)), "en_retard");
  // Commit inconnu : version inconnue, jamais « À mettre à jour » à tort
  assert.equal(etatVersion(enLigne.commit, versionAttendue("cloud", { moteur: enLigne.moteur, commit: "inconnue" })), "inconnue");

  const page = readFileSync(new URL("../app/espace/admin/robots/page.tsx", import.meta.url), "utf8");
  assert.match(page, /etatVersion\([^\n]*versionAttendue\(a\.cle as string, \{ moteur: versionMoteur, commit \}\)\)/);
  assert.match(page, /const commit = commitEnLigne\(\);/);
});
