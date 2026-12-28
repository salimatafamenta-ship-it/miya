import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MESSAGE_TACHE_A_CONFIRMER, tacheAConfirmer } from "../lib/changer-tache";

const racine = process.cwd();
const lire = (f: string) => readFileSync(join(racine, f), "utf8");
const formulaire = (champs: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.set(k, v);
  return f;
};

test("tâche choisie par Miya : préparer et confier attendent « C'est bien cette tâche », le brouillon jamais", () => {
  const miya = { choix: "facturer", choix_miya: "facturer" };
  for (const mode of ["preparer", "confier", "confier_suivant"]) {
    assert.equal(tacheAConfirmer(formulaire(miya), mode), true, mode);
    assert.equal(tacheAConfirmer(formulaire({ ...miya, tache_confirmee: "on" }), mode), false, mode);
  }
  assert.equal(tacheAConfirmer(formulaire(miya), "brouillon"), false);
  // Mode illisible : refusé plus loin par creerVente, pas ici
  assert.equal(tacheAConfirmer(formulaire(miya), null), false);
  // L'opticien a choisi lui-même (choix_miya non envoyé), ou a pris une autre tâche
  assert.equal(tacheAConfirmer(formulaire({ choix: "facturer" }), "confier"), false);
  assert.equal(tacheAConfirmer(formulaire({ choix: "pec", choix_miya: "facturer" }), "confier"), false);
  assert.match(MESSAGE_TACHE_A_CONFIRMER, /C’est bien cette tâche/);
});

test("écran : la tâche en premier, « Changer », la case et les boutons retenus", () => {
  const ecran = lire("app/espace/vente/FormulaireVente.tsx");
  const recap = ecran.slice(ecran.indexOf('section("recapitulatif.lancement"'), ecran.indexOf("<div className=\"vente-nav\">"));
  // La tâche avant la liste du récapitulatif, avec son bouton « Changer » vers « Où en est le dossier ? »
  assert.ok(recap.indexOf("vente-recap-tache") < recap.indexOf('<dl className="vente-recap vente-recap-complet">'));
  assert.doesNotMatch(recap, /<Ligne titre="Tâche"/);
  assert.match(recap, /onClick=\{\(\) => aller\("depart\.choix"\)\}><ArrowLeftRight \{\.\.\.I\} \/>Changer<\/button>/);
  assert.match(recap, /Choisie par Miya d’après votre message : vérifiez/);
  assert.match(recap, /name="tache_confirmee"/);
  assert.match(recap, /C’est bien cette tâche/);
  // Brouillon toujours possible ; préparer et confier retenus tant que la tâche n'est pas confirmée. Les boutons ne sont plus
  // grisés pour autant : le clic dit quoi faire et amène à la case, posée aussi juste au-dessus des boutons.
  // Grisés seulement le temps que la page se prépare dans le navigateur (avant, un clic ne ferait rien)
  for (const m of ["brouillon", "preparer", "confier", "confier_suivant"]) assert.match(recap, new RegExp(`value="${m}" className="btn \\w+" disabled=\\{!pret \\|\\| pending \\|\\| apercu\\} onClick=\\{verifier\\}`), m);
  assert.match(ecran, /if \(aConfirmer && mode !== "brouillon"\) \{/);
  assert.match(recap, /className="vente-garde vente-confirmer"[^>]*data-libelle="C’est bien cette tâche"/);
  assert.match(recap, /ref=\{caseConfirmer\} type="checkbox" checked=\{tacheConfirmee\} onChange=\{\(e\) => setTacheConfirmee\(e\.target\.checked\)\}/);
  // Un choix de l'opticien (même le choix déjà coché) lève la mise en avant
  assert.match(ecran, /function choisir\(id: string\) \{\s*setChoix\(id\);\s*setChoisiParOpticien\(true\);/);
  assert.match(ecran, /onChange=\{\(\) => choisir\(d\.id\)\} onClick=\{\(\) => choisir\(d\.id\)\}/);
  // Le serveur le vérifie aussi
  const actions = lire("app/espace/actions.ts");
  assert.match(actions, /if \(tacheAConfirmer\(form, modeDeVente\(form\)\)\) return \{ erreur: MESSAGE_TACHE_A_CONFIRMER \};/);
});
