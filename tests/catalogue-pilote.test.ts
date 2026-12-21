import { test } from "node:test";
import assert from "node:assert/strict";
import { NOTE_REPRISE, adressePublique, entreesAReprendre } from "../lib/catalogue-pilote";
import { MUTUELLES_PREREMPLIES, PLATEFORMES_PREREMPLIES } from "../lib/mutuelles-preremplissage";

test("adresse publique : http(s) sans identifiant, sans paramètres ni ancre", () => {
  assert.equal(adressePublique("https://www.almerys.com/site/Login.do"), "https://www.almerys.com/site/Login.do");
  assert.equal(adressePublique("https://portail.exemple.fr/connexion?token=abc123&user=look#x"), "https://portail.exemple.fr/connexion");
  assert.equal(adressePublique("https://look:secret@portail.exemple.fr/"), "");
  assert.equal(adressePublique("javascript:alert(1)"), "");
  assert.equal(adressePublique(""), "");
  assert.equal(adressePublique(null), "");
});

test("reprise du magasin pilote : nom, type et adresse publique seulement, en brouillon à vérifier", () => {
  const sites = [
    { nom: "Almerys", url: "https://www.almerys.com/site/Login.do", domaines: ["almerys.com", "be-ys.com"], note: "Identifiant : LOOK75 — habitude : toujours par Almerys" },
    { nom: "Nouvelle plateforme", url: "https://pro.nouvelle.fr/login?session=XYZ", domaines: ["nouvelle.fr", "pas un domaine"], note: "Classement à confirmer (plateforme ou mutuelle)." },
    { nom: "Actil", url: "", domaines: [], note: "Déclarée dans les paramètres du magasin." },
    { nom: "  ", url: "https://vide.fr" },
  ];
  const r = entreesAReprendre(sites, ["ALMERYS"]);
  // Ce qui existe déjà (même écriture simplifiée) n'est ni recréé ni modifié
  assert.deepEqual(r.map((e) => e.nom), ["Nouvelle plateforme", "Actil"]);
  for (const e of r) {
    assert.deepEqual(Object.keys(e).sort(), ["a_verifier", "domaines", "nom", "note", "publie", "url"]);
    assert.equal(e.a_verifier, true);
    assert.equal(e.publie, false);
    // Jamais une note, une habitude ou une consigne du magasin pilote
    assert.ok(e.note.startsWith(NOTE_REPRISE));
    assert.doesNotMatch(e.note, /paramètres du magasin|Identifiant|habitude/);
  }
  assert.equal(r[0].url, "https://pro.nouvelle.fr/login");
  assert.deepEqual(r[0].domaines, ["nouvelle.fr"]);
  assert.match(r[0].note, /Classement à confirmer/);
  assert.equal(r[1].url, "");
  // Un second passage sur la même liste ne crée aucun doublon
  assert.deepEqual(entreesAReprendre(sites, ["Almerys", ...r.map((e) => e.nom)]), []);
});

test("reprise de la liste réelle : aucune note du magasin pilote, aucun lien mutuelle → plateforme", () => {
  for (const liste of [PLATEFORMES_PREREMPLIES, MUTUELLES_PREREMPLIES]) {
    const r = entreesAReprendre(liste, []);
    assert.equal(r.length, liste.length);
    for (const e of r) {
      assert.ok(!("plateformes" in e));
      assert.doesNotMatch(e.note, /paramètres du magasin|Accès via|aucun accès enregistré/);
    }
  }
});
