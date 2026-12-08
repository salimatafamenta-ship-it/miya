// Mutuelles et règles : héritage commun → magasin. Tests GRATUITS, données fictives.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aComparer, cleNom, correspond, reglesEffectives, reglesEnTexte, suggererLiens, type Regle } from "../lib/mutuelles";
import { MUTUELLES_PREREMPLIES, PLATEFORMES_PREREMPLIES } from "../lib/mutuelles-preremplissage";

const R = (x: Partial<Regle> & { id: string }): Regle => ({
  owner_id: null, origine_id: null, titre: x.id, texte: "t", categorie: "general", version: 1, base_version: null, desactivee: false, ...x,
});
const communes = [R({ id: "c1", texte: "Ordonnance de moins de 3 ans", version: 2 }), R({ id: "c2", texte: "Devis normalisé" }), R({ id: "c3", texte: "Joindre la carte" })];
const cibles = [
  { regle_id: "c1", mutuelle_id: "mA", plateforme_id: null }, { regle_id: "c1", mutuelle_id: "mB", plateforme_id: null },
  { regle_id: "c2", mutuelle_id: null, plateforme_id: "pV" },
  { regle_id: "l9", mutuelle_id: "mC", plateforme_id: null },
];

test("héritage : commune telle quelle, adaptée (gagne), désactivée, propre", () => {
  const locales = [
    R({ id: "l1", owner_id: "M", origine_id: "c1", texte: "Ordonnance de moins de 2 ans", base_version: 1 }),
    R({ id: "l2", owner_id: "M", origine_id: "c2", desactivee: true, base_version: 1 }),
    R({ id: "l9", owner_id: "M", texte: "Appeler avant" }),
  ];
  const e = reglesEffectives(communes, locales, cibles);
  const par = new Map(e.map((x) => [x.communeId ?? x.id, x]));
  assert.equal(par.get("c1")!.texte, "Ordonnance de moins de 2 ans");
  assert.equal(par.get("c1")!.source, "adaptee");
  assert.deepEqual(par.get("c1")!.mutuelles, ["mA", "mB"], "les cibles restent celles de la règle commune");
  assert.equal(par.get("c1")!.communeModifiee, true, "le créateur a changé la règle depuis (v2 > v1) : le magasin est prévenu");
  assert.equal(par.get("c2")!.active, false);
  assert.equal(par.get("c3")!.source, "commune");
  assert.equal(par.get("l9")!.source, "propre");
  assert.equal(aComparer(e), 1);
});

test("texte pour Miya : seulement les règles actives qui concernent la mission", () => {
  const e = reglesEffectives(communes, [R({ id: "l2", owner_id: "M", origine_id: "c2", desactivee: true, base_version: 1 })], cibles);
  const noms = new Map([["mA", "Mutuelle A"], ["mB", "Mutuelle B"], ["pV", "Viamedis"]]);
  const t = reglesEnTexte(e, noms, ["mA"], []);
  assert.match(t, /moins de 3 ans \(|Ordonnance/);
  assert.match(t, /Mutuelle A, Mutuelle B/);
  assert.doesNotMatch(t, /Devis normalisé/, "règle désactivée par le magasin");
  assert.match(t, /Joindre la carte/, "règle sans cible = toutes les mutuelles");
  assert.doesNotMatch(reglesEnTexte(e, noms, ["mZ"], []), /Ordonnance/);
  assert.equal(reglesEnTexte([], noms), "");
});

test("rapprochement des accès : domaines et sous-domaines, jamais de remplacement d'un lien choisi", () => {
  assert.ok(correspond("https://www.viamedis.net/x", ["viamedis.net"]));
  assert.ok(correspond("https://viamedisb2c.b2clogin.com/a", ["viamedisb2c.b2clogin.com"]));
  assert.ok(!correspond("https://notviamedis.net/", ["viamedis.net"]));
  assert.ok(!correspond("pas une url", ["viamedis.net"]));
  const s = suggererLiens(
    [{ id: "a1", url: "https://www.viamedis.net/" }, { id: "a2", url: "https://espace-ps.ccmo.fr/" }, { id: "a3", url: "https://www.viamedis.net/", plateforme_id: "autre" }, { id: "a4", url: "https://adobe.com" }],
    [{ id: "pV", nom: "Viamedis", domaines: ["viamedis.net"] }], [{ id: "mC", nom: "CCMO", domaines: ["ccmo.fr"] }],
  );
  assert.deepEqual(s, [{ accesId: "a1", plateformeId: "pV" }, { accesId: "a2", mutuelleId: "mC" }]);
});

test("préremplissage : aucun doublon de nom ni de domaine, plateformes déjà déclarées présentes", () => {
  const tous = [...PLATEFORMES_PREREMPLIES, ...MUTUELLES_PREREMPLIES];
  const cles = tous.map((x) => cleNom(x.nom));
  assert.equal(new Set(cles).size, cles.length);
  const dom = tous.flatMap((x) => x.domaines);
  assert.equal(new Set(dom).size, dom.length);
  for (const p of ["SP Santé", "Almerys", "Viamedis", "iSanté", "Actil"]) assert.ok(PLATEFORMES_PREREMPLIES.some((x) => x.nom === p), p);
  for (const m of MUTUELLES_PREREMPLIES) for (const p of m.plateformes ?? []) assert.ok(PLATEFORMES_PREREMPLIES.some((x) => x.nom === p), p);
  assert.equal(cleNom("  Santéclair "), "santeclair");
});
