import assert from "node:assert/strict";
import { test } from "node:test";
import { formationTache, methodePourMagasin, titreFamille, urlDocumentation, type EssaiCatalogue, type TacheCatalogue } from "../lib/catalogue-miya";
import type { Methode } from "../lib/points-depart";

const tache: TacheCatalogue = {
  id: "methode", titre: "Recherche", site: "MyEasy", etapes: [{ texte: "Rechercher", proposition_surveillee: "revision-2" }],
  publie: true,
};
function essai(donnees: unknown, resultat: unknown, statut = "terminee", created_at = "2026-12-05"): EssaiCatalogue {
  return { id: created_at, type: "executer_savoir_faire", statut, donnees, resultat, created_at };
}

test("un essai ancien, fictif ou simplement textuel ne qualifie pas la méthode active", () => {
  const succes = { issue: "terminee", mesures: { appelsIA: 0 } };
  const id = { savoir_faire_id: "methode", entrainement_rejeu: "revision-2" };
  assert.equal(formationTache(tache, []).statut, "validee");
  assert.equal(formationTache(tache, [essai({ ...id, entrainement_rejeu: "revision-1" }, succes)]).statut, "validee");
  assert.equal(formationTache(tache, [essai({ ...id, entrainement_rejeu: null, plan_fictif: "plan" }, succes)]).statut, "validee");
  assert.equal(formationTache(tache, [essai(id, { resume: "Terminée" })]).statut, "a_corriger");
  assert.equal(formationTache(tache, [essai(id, succes)]).statut, "maitrisee");
  assert.equal(formationTache(tache, [essai(id, succes), essai(id, {}, "echec", "2026-12-06")]).statut, "a_corriger");
});

test("une méthode privée ou d'une autre plateforme n'est jamais proposée", () => {
  const c = { id: "competence", titre: "Recherche client", site: null };
  const liens: Methode[] = [{ competence_id: c.id, methode_id: tache.id, plateforme: "MyEasy", magasin_id: "look", variante: "" }];
  assert.equal(methodePourMagasin(c, [tache], liens, ["MyEasy"], "autre").etat, "acces");
  assert.equal(methodePourMagasin(c, [tache], liens, ["Optimum"], "look").etat, "acces");
  assert.equal(methodePourMagasin(c, [{ ...tache, site: "Optimum" }], liens, ["MyEasy"], "look").etat, "incompatible");
  assert.deepEqual(methodePourMagasin(c, [tache], liens, ["MyEasy"], "look"), { etat: "disponible", tache });
});

test("les références documentaires ne permettent ni JavaScript ni identifiants intégrés", () => {
  assert.equal(urlDocumentation("HTTPS://documentation.example/guide"), "https://documentation.example/guide");
  assert.equal(urlDocumentation("javascript:alert(1)"), null);
  assert.equal(urlDocumentation("https://user:secret@example.com"), null);
  assert.equal(titreFamille("__proto__"), "Non classée");
  assert.equal(titreFamille("connexion"), "Connexion et navigation");
});
