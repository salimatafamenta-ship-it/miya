// Protections du lot 1 : preuve du scan avant de supprimer une ordonnance, email non analysé gardé, case de réglage
// vide = ancienne valeur, confirmation avant les actions immédiates. Données inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { scanProuve } from "../lib/scan-ordonnance";
import { CATEGORIE_NON_LU, emailNonLu, tacheEmailNonLu } from "../lib/email-non-lu";
import { nombreSaisi } from "../lib/saisie-nombre";

const lire = (chemin: string) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

test("ordonnance : supprimée seulement si le compte rendu dit que le scan est fait", () => {
  assert.equal(scanProuve("Devis créé. Ordonnance ajoutée dans les scans de la fiche client."), true);
  assert.equal(scanProuve("Ordonnance numérisée et facture émise."), true);
  // Aucun mot sur le scan : pas de preuve
  assert.equal(scanProuve("Devis créé et prise en charge envoyée."), false);
  assert.equal(scanProuve(""), false);
  assert.equal(scanProuve(undefined), false);
  assert.equal(scanProuve(null), false);
  // Le compte rendu dit que le scan a échoué
  assert.equal(scanProuve("Vente saisie. Je n'ai pas pu scanner l'ordonnance."), false);
  assert.equal(scanProuve("Scan de l'ordonnance impossible : bouton introuvable."), false);
  const jobs = lire("lib/jobs.ts");
  assert.match(jobs, /venteFinie\(x\) && scanProuve\(/);
});

test("email : une analyse en échec range l'email « à traiter » avec une tâche", () => {
  const e = emailNonLu({ ownerId: "o1", messageId: "<m1@exemple.test>", expediteur: "Fournisseur Exemple <contact@exemple.test>", sujet: "Votre commande", recuLe: null, contenu: "Bonjour" });
  assert.equal(e.statut, "a_traiter");
  assert.equal(e.categorie, CATEGORIE_NON_LU);
  assert.equal(e.contenu, "Bonjour");
  assert.equal(e.reponse, "");
  const t = tacheEmailNonLu({ expediteur: "", sujet: "", emailId: "e1" });
  assert.equal(t.titre, "Email que Miya n'a pas pu lire : (sans objet)");
  assert.deepEqual(t.lien, { email_id: "e1" });
  assert.ok(tacheEmailNonLu({ expediteur: "a", sujet: "x".repeat(400), emailId: "e1" }).titre.length <= 200);
  // Branché avant le « continue », sans écraser un email déjà rangé ; une analyse qui plante n'arrête pas la relève
  const mail = lire("lib/mail.ts");
  assert.match(mail, /if \(!res\.ok\) \{[\s\S]{0,700}emailNonLu\([\s\S]{0,400}ignoreDuplicates: true[\s\S]{0,300}continue;/);
  assert.match(mail, /\.catch\(\(\) => \(\{ ok: false as const \}\)\)/);
});

test("réglages : une case vide garde l'ancienne valeur, un 0 tapé reste 0", () => {
  assert.equal(nombreSaisi(""), null);
  assert.equal(nombreSaisi("   "), null);
  assert.equal(nombreSaisi("abc"), null);
  assert.equal(nombreSaisi("0"), 0);
  assert.equal(nombreSaisi("0,00"), 0);
  assert.equal(nombreSaisi("1 290,50"), 1290.5);
  assert.match(lire("app/espace/admin/actions.ts"), /nombreSaisi as nombre/);
  assert.match(lire("app/espace/admin/consommation/actions.ts"), /const n = nombreSaisi\(/);
});

test("confirmation avant : arrêter ou supprimer une mission, supprimer les sites cochés, déconnecter un PC, retirer un départ ou une plateforme", () => {
  const missions = lire("app/espace/missions/page.tsx");
  assert.equal((missions.match(/<BoutonConfirmer action=\{annulerMission\.bind/g) ?? []).length, 2);
  assert.doesNotMatch(missions, /<form action=\{annulerMission/);
  assert.match(lire("app/espace/acces/page.tsx"), /<BoutonConfirmer formulaire="suppression-groupee"/);
  const robot = lire("app/espace/robot/page.tsx");
  assert.match(robot, /<BoutonConfirmer action=\{deconnecterPoste\.bind/);
  assert.doesNotMatch(robot, /<form action=\{deconnecterPoste/);
  const depart = lire("app/espace/admin/taches/points-de-depart/PointsDepart.tsx");
  assert.match(depart, /point\.actif \? setConfirmerRetrait\(true\)/);
  assert.match(depart, /retirerPointDepart\(point\.id, true\)[\s\S]{0,40}>Oui, retirer</);
  const catalogue = lire("app/espace/admin/mutuelles/page.tsx");
  assert.match(catalogue, /<BoutonConfirmer action=\{publierEntreeCommune\.bind\(null, genre, e\.id, false\)\}/);
  // Le bouton de confirmation sait envoyer un formulaire de la page
  assert.match(lire("components/BoutonConfirmer.tsx"), /requestSubmit\(\)/);
});
