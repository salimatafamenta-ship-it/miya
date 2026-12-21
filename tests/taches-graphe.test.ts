// Tests des dépendances entre tâches (mini-tâches) — `npm test`
import { accesAUtiliser, accesDeLaFiche, versionPourDossier } from "../lib/versions-action";
import { test } from "node:test";
import assert from "node:assert/strict";
import { briquesRetirees, messageGardeFou, parentsDe, PROFONDEUR_MAX, verifierEtapes, type Noeud } from "../lib/taches-graphe";
import { procedureDepuisEtapes } from "../lib/taches-miya";

const n = (id: string, ...briques: string[]): Noeud => ({
  id, titre: `Tâche ${id}`, etapes: briques.length ? briques.map((b) => ({ texte: "", brique: b })) : [{ texte: `geste ${id}` }],
});

test("chaîne valide et mini-tâche partagée par deux parents", () => {
  const g = [n("a", "b"), n("x", "b"), n("b", "c"), n("c")];
  assert.deepEqual(verifierEtapes(g, "a", g[0].etapes), []);
  assert.deepEqual(parentsDe(g, "c").map((p) => [p.id, p.niveau, p.direct]), [["b", 1, true], ["a", 2, false], ["x", 2, false]]);
});

test("auto-référence refusée", () => {
  const g = [n("a")];
  assert.match(verifierEtapes(g, "a", [{ texte: "", brique: "a" }]).join(), /elle-même/);
});

test("boucle indirecte refusée (c → a alors que a → b → c)", () => {
  const g = [n("a", "b"), n("b", "c"), n("c")];
  const e = verifierEtapes(g, "c", [{ texte: "", brique: "a" }]);
  assert.match(e.join(), /Boucle interdite : « Tâche a »/);
});

test("référence manquante refusée", () => {
  const g = [n("a")];
  assert.match(verifierEtapes(g, "a", [{ texte: "", brique: "fantome" }]).join(), /n'existe/);
});

test("profondeur : 6 niveaux acceptés, 7 refusés (par le haut et par le bas)", () => {
  // t0 → t1 → … → t6 : 6 niveaux sous t0
  const g: Noeud[] = [];
  for (let i = 0; i < 6; i++) g.push(n(`t${i}`, `t${i + 1}`));
  g.push(n("t6"));
  assert.deepEqual(verifierEtapes(g, "t0", g[0].etapes), []);
  // Un parent au-dessus de t0 ferait 7
  assert.match(verifierEtapes([...g, n("haut")], "haut", [{ texte: "", brique: "t0" }]).join(), /7 au total/);
  // Une mini-tâche sous t6 ferait 7
  assert.match(verifierEtapes([...g, n("bas")], "t6", [{ texte: "", brique: "bas" }]).join(), /7 au total/);
  assert.equal(PROFONDEUR_MAX, 6);
});

test("la procédure développée affiche exactement 6 niveaux et explique au-delà", () => {
  const g: Noeud[] = [];
  for (let i = 0; i < 7; i++) g.push(n(`t${i}`, `t${i + 1}`));
  g.push(n("t7"));
  const minis = new Map(g.map((x) => [x.id, x]));
  const p = procedureDepuisEtapes(g[0].etapes, minis);
  assert.match(p, /1\.1\.1\.1\.1\.1\. .*▶ Tâche t6/);
  assert.match(p, /trop de niveaux de mini-tâches/);
  assert.doesNotMatch(p, /introuvable/);
  assert.match(procedureDepuisEtapes([{ texte: "", brique: "zz" }], minis), /mini-tâche introuvable/);
});

test("détection des mini-tâches qui seraient retirées par une réécriture", () => {
  assert.deepEqual(briquesRetirees([{ texte: "", brique: "a" }, { texte: "x" }, { texte: "", brique: "b" }], [{ texte: "", brique: "b" }, { texte: "y" }]), ["a"]);
  assert.deepEqual(briquesRetirees([{ texte: "x" }], [{ texte: "y" }]), []);
});

test("message des garde-fous de la base", () => {
  assert.equal(messageGardeFou("MIYA_GRAPHE: boucle interdite"), "boucle interdite");
  assert.equal(messageGardeFou("autre erreur"), null);
});

test("procédure : les règles validées d'une action suivent ses étapes, sans répéter ce qui est déjà dit", () => {
  const minis = new Map([["a", { id: "a", titre: "Commander", etapes: [{ texte: "Cliquer sur Commander", attention: "Vérifier le montage" }],
    regles: ["Ne jamais faire : commander sans ordre de l’opticien", "Avant de commencer : vérifier le montage"] }]]);
  const p = procedureDepuisEtapes([{ texte: "", brique: "a" }], minis);
  assert.match(p, /Règles de cette action :\n   - Ne jamais faire : commander sans ordre de l’opticien/);
  assert.doesNotMatch(p, /Avant de commencer : vérifier le montage/);
  assert.doesNotMatch(procedureDepuisEtapes([{ texte: "", brique: "a" }], new Map([["a", { ...minis.get("a")!, regles: [] }]])), /Règles de cette action/);
});

test("Miya prend la version d’une action selon le dossier et le magasin", () => {
  const v = (methode_id: string, plateforme: string, magasin_id: string | null = null) => ({ competence_id: "pec", methode_id, magasin_id, plateforme });
  const versions = [v("alm", "Almerys"), v("via", "Viamedis"), v("cos", "Cosium"), v("vide", "Actil")];
  const pleine = (id: string) => id !== "vide";
  const d = (plateformes: string[], acces: string[], siteAction: string | null = "MyEasy") => ({ plateformes, acces, siteAction });
  assert.equal(versionPourDossier(versions, "pec", "look", d(["Almerys"], ["MyEasy"]), pleine)?.methode_id, "alm");
  assert.equal(versionPourDossier(versions, "pec", "look", d(["Actil"], ["MyEasy"]), pleine), null);
  assert.equal(versionPourDossier(versions, "pec", "look", d([], ["MyEasy", "Cosium"]), pleine), null);
  // Repli « par accès » : seulement pour le logiciel du magasin, jamais parce qu'un compte de plateforme existe
  assert.equal(versionPourDossier(versions, "pec", "look", { ...d([], ["cosium.fr"]), logiciels: ["cosium.fr"] }, pleine)?.methode_id, "cos");
  assert.equal(versionPourDossier(versions, "pec", "look", d([], ["cosium.fr"]), pleine), null);
  assert.equal(versionPourDossier(versions, "pec", "look", d([], ["Almerys"], null), pleine), null);
  assert.equal(versionPourDossier(versions, "pec", "look", d([], ["Almerys", "Viamedis"], null), pleine), null);
  assert.equal(versionPourDossier([...versions, v("alm2", "Almerys", "look")], "pec", "look", d(["Almerys"], []), pleine)?.methode_id, "alm2");
  assert.equal(versionPourDossier(versions, "autre", "look", d(["Almerys"], []), pleine), null);
});

test("une version prend l’accès du magasin qui correspond à sa fiche", () => {
  const P = "11111111-1111-4111-8111-111111111111", M = "22222222-2222-4222-8222-222222222222";
  const acces = [
    { id: "a1", nom: "Almerys", url: "https://pro.almerys.com/connexion", plateforme_id: P, mutuelle_id: null },
    { id: "a2", nom: "almerys.com", url: "https://www.almerys.com", plateforme_id: null, mutuelle_id: null },
    { id: "a3", nom: "MyEasy Optic", url: "https://login.myeasyoptic.com", plateforme_id: null, mutuelle_id: null },
    { id: "a4", nom: "Espace pro", url: "https://www.actil.com/pro", plateforme_id: null, mutuelle_id: null },
    { id: "a5", nom: "TP+", url: null, plateforme_id: null, mutuelle_id: null },
    { id: "a6", nom: "Groupama", url: null, plateforme_id: null, mutuelle_id: M },
    { id: "a7", nom: "TPG", url: null, plateforme_id: null, mutuelle_id: null },
  ];
  const ids = (fiche: { cle?: string; nom: string }) => accesDeLaFiche(acces, fiche).map((a) => a.id);
  // L'accès relié à la fiche passe avant un autre du même nom
  assert.deepEqual(ids({ cle: `p:${P}`, nom: "Almerys" }), ["a1"]);
  assert.deepEqual(ids({ cle: `m:${M}`, nom: "Mutuelle Groupama" }), ["a6"]);
  // Sans lien : par le nom, les doublons d'import d'un même site comptant pour un seul
  assert.deepEqual(ids({ cle: "p:33333333-3333-4333-8333-333333333333", nom: "Almerys" }), ["a1"]);
  assert.deepEqual(ids({ cle: "f:44444444-4444-4444-8444-444444444444", nom: "MyEasy" }), ["a3"]);
  // Un nom court ne se reconnaît que s'il est identique
  assert.deepEqual(ids({ nom: "TP+" }), ["a5"]);
  // Sinon par l'adresse du site
  assert.deepEqual(ids({ nom: "Actil" }), ["a4"]);
  // Deux sites différents possibles : Miya ne choisit pas à la place du créateur
  assert.deepEqual(ids({ nom: "TPG (Groupama)" }), ["a6", "a7"]);
  // Aucun accès : rien n'est inventé
  assert.deepEqual(ids({ nom: "Viamedis" }), []);
  assert.deepEqual(accesDeLaFiche([], { cle: `p:${P}`, nom: "Almerys" }), []);
});

test("entre plusieurs accès d'une même fiche, Miya prend le seul vrai compte et laisse le choix sinon", () => {
  const M = "22222222-2222-4222-8222-222222222222";
  // Cas réel : un compte « APGIS » et le favori importé du même site, tous deux reliés à la fiche
  const apgis = [
    { id: "favori", nom: "espaceprofessionnel.apgis.com", url: "https://espaceprofessionnel.apgis.com/", mutuelle_id: M, compte: false },
    { id: "compte", nom: "APGIS", url: "https://espaceprofessionnel.apgis.com/", mutuelle_id: M, compte: true },
  ];
  const trouves = accesDeLaFiche(apgis, { cle: `m:${M}`, nom: "APGIS" });
  assert.deepEqual(trouves.map((a) => a.id), ["compte", "favori"]);
  assert.equal(accesAUtiliser(trouves)?.id, "compte");
  // Doublons d'import d'un même site : c'est le vrai compte qui reste, pas le favori
  const korelio = [
    { id: "k1", nom: "www.korelio.com", url: "https://www.korelio.com/koreliopri/tieAccueil.do", compte: false },
    { id: "k2", nom: "KORELIO", url: "https://www.korelio.com/mot-de-passe-perdu.html", compte: true },
  ];
  assert.deepEqual(accesDeLaFiche(korelio, { nom: "Korelio" }).map((a) => a.id), ["k2"]);
  // Un seul accès, même simple favori : il est pris (le créateur se connecte pendant la démonstration)
  assert.equal(accesAUtiliser([apgis[0]])?.id, "favori");
  // Deux vrais comptes, ou plusieurs favoris sans compte : personne ne choisit à la place du créateur
  assert.equal(accesAUtiliser([{ id: "a", nom: "A", compte: true }, { id: "b", nom: "B", compte: true }]), null);
  assert.equal(accesAUtiliser([{ id: "a", nom: "A", compte: false }, { id: "b", nom: "B" }]), null);
  assert.equal(accesAUtiliser([]), null);
});
