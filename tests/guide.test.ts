import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { ECRANS } from "../lib/guide";
import { couvre, releverChamps } from "../lib/guide/releve";
import { HORS_GUIDE } from "../lib/guide/hors-guide";

const lister = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? lister(`${d}/${e.name}`) : [`${d}/${e.name}`]));
const fichiers = [...lister("app/espace"), ...lister("app/bienvenue"), ...lister("components")].filter((f) => f.endsWith(".tsx"));
const AIDE = "Ajoutez son explication dans lib/guide/ecrans/ (mode d'emploi : docs/guide-miya.md).";

test("chaque écran de l'espace a sa partie dans le guide", () => {
  const couverts = new Set(ECRANS.flatMap((e) => e.chemins));
  const manquants = fichiers.filter((f) => f.endsWith("/page.tsx") && !(f in HORS_GUIDE))
    .map((f) => f.replace(/^app/, "").replace(/\/page\.tsx$/, "").replace(/\[[^\]]+\]/g, "[x]"))
    .filter((c) => ![...couverts].some((x) => x.replace(/\[[^\]]+\]/g, "[x]") === c));
  assert.deepEqual(manquants, [], `Écrans sans guide. ${AIDE}`);
});

test("chaque champ de chaque écran est expliqué", () => {
  const manques: string[] = [];
  for (const f of fichiers) {
    const r = releverChamps(readFileSync(f, "utf8"));
    if ((!r.noms.length && !r.sansNom) || f in HORS_GUIDE) continue;
    const parties = ECRANS.filter((e) => e.fichiers.includes(f));
    if (!parties.length) { manques.push(`${f} : aucun écran du guide ne le couvre`); continue; }
    const adresses = parties.flatMap((e) => e.parametres.flatMap((p) => p.champ));
    for (const n of r.noms) if (!adresses.some((a) => couvre(a, n))) manques.push(`${f} : champ « ${n} »`);
    const relus = Math.max(0, ...parties.map((e) => e.sansNom?.[f] ?? 0));
    if (relus !== r.sansNom) manques.push(`${f} : ${r.sansNom} champs sans nom, ${relus} relus (sansNom)`);
  }
  assert.deepEqual(manques, [], `Champs sans explication. ${AIDE}`);
});

test("le guide est complet et ne pointe vers rien d'absent", () => {
  assert.equal(new Set(ECRANS.map((e) => e.id)).size, ECRANS.length, "deux parties ont le même id");
  for (const e of ECRANS) {
    for (const f of e.fichiers) assert.ok(existsSync(f), `${e.id} : ${f} n'existe plus`);
    if (e.capture) assert.ok(existsSync(`guide-captures/${e.capture}.webp`), `${e.id} : capture ${e.capture} absente`);
    assert.ok(e.etapes.length && e.suite.length && e.exemple.faire.length && e.exemple.voir.length, `${e.id} : partie incomplète`);
    for (const p of e.parametres) assert.ok(p.champ.length && p.nom && p.role && p.effet, `${e.id} : « ${p.nom} » incomplet`);
  }
});

test("le guide de l'opticien ne montre rien de l'espace créateur", () => {
  for (const e of ECRANS.filter((x) => x.espace === "opticien")) {
    assert.ok(!JSON.stringify([e.chemins, e.lien, e.capture]).match(/\/admin|createur-/), `${e.id} mène à l'espace créateur`);
  }
});
