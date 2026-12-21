// « Dossier existant » et « Tâche du magasin » réglés par la créatrice (Former Miya › Formulaires), sur le modèle de
// Nouvelle vente : sans réglage rien ne change ; une question ajoutée, publiée, remplie, est enregistrée dans la
// mission (et dans le dossier sous une clé à part), affichée dans la mission et écrite dans les instructions du robot.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  FORMULAIRES, ajouterBloc, ajouterChamp, changerDeBloc, definitionFormulaire, deplacer, differences, estVerrouille, etatVide, masquer,
  pourOpticien, problemesPublication, publier, reglagesVides, reglerBloc, reglerChamp, renommerGroupe, supprimer, validerReglages, type Reglages,
} from "../lib/formulaires";
import {
  CLES_TACHES, CLE_DOSSIER_QUESTIONS, GROUPES_TACHES, baseTache, blocDeLEtape, cleDuGenre, fusionnerReponsesDossier, habillageTache, introEtape,
  lignesQuestionsTache, lireReponsesTache, nomQuestion, ordonner, questionsAjouteesDeMission, questionsTacheSansReponse, tacheReglee, titreEtape,
  type CleTache,
} from "../lib/formulaire-taches";
import { blocDemande, lirePerimetre } from "../lib/tache-confier";
import { ligneMissionTache, type DemandeTache } from "../lib/tache-mission";

const DATE = "2026-12-21T09:00:00.000Z";
const ecran = readFileSync(join(process.cwd(), "app/espace/confier/FormulaireConfier.tsx"), "utf8");
const form = (o: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
};
function gestes(...f: ((r: Reglages) => { reglages: Reglages; erreur?: string; id?: string })[]): Reglages {
  return f.reduce((r, g) => { const x = g(r); assert.equal(x.erreur, undefined, x.erreur); return x.reglages; }, reglagesVides());
}
const ligne = (demande: Partial<DemandeTache>) => ligneMissionTache({
  ownerId: "o1", demande: { genre: "magasin", savoirFaireId: "s1", dossierId: null, reponses: {}, mode: "confier", ...demande },
  titre: "Prises en charge en attente", signature: "sig", accesId: "a1", autresAcces: [], documentIds: [], savoirFaireId: "s1",
  procedure: "1. Ouvrir le logiciel", autorisations: ["- Relancer : autorisé"], statutGarde: "en_attente", lancement: null,
  maintenant: { date: "2026-12-21", heure: "10:00" }, instant: DATE,
}).ligne;

/** Les textes de l'écran avant l'éditeur (étape 1 du lot) : sans réglage, ils doivent rester les mêmes. */
const ORIGINE: Record<CleTache, { titres: string[]; intros: string[]; champs: Record<string, string> }> = {
  dossier_existant: {
    titres: ["Quelle tâche ?", "Que manque-t-il ?", "Quand et jusqu’où ?"],
    intros: [
      "Les tâches qui s’appliquent à ce dossier, par rubrique. Celles « à former » ne peuvent pas encore être confiées à Miya.",
      "Miya récupère d’abord ce que le dossier, votre logiciel et la plateforme savent déjà. Seules les questions sans réponse sont posées ; laissez vide ce que vous ne savez pas.",
      "",
    ],
    champs: { "tache.libre": "Votre demande", "lancement.quand": "Quand", "lancement.priorite": "Priorité", "lancement.consigne": "Consignes complémentaires" },
  },
  tache_magasin: {
    titres: ["Mission", "Périmètre", "Planification", "Résultat attendu"],
    intros: [
      "Une tâche pour tout le magasin, sans client : aucun dossier ni aucune vente n’est créé. Seules les tâches disponibles dans votre magasin peuvent être confiées.",
      "Ce que Miya regarde, pour votre magasin seulement. Une demande globale ne demande aucune sélection de clients : Miya cherche elle-même dans votre logiciel, toutes les pages comprises.",
      "", "",
    ],
    champs: {
      "tache.libre": "Votre demande", "perimetre.periode": "Période", "perimetre.sources": "Sources", "perimetre.plateforme": "Plateforme",
      "perimetre.mutuelle": "Mutuelle", "perimetre.fournisseur": "Fournisseur", "perimetre.type": "Type de dossier", "perimetre.etat": "État",
      "perimetre.montant": "Montant à partir de (€)", "perimetre.anciennete": "Plus anciens que (jours)", "perimetre.quantite": "Quantité éventuelle",
      "perimetre.documents": "Documents", "perimetre.consigne": "Consigne", "lancement.quand": "Quand",
    },
  },
};

test("les quatre formulaires de l'éditeur ; « Dossier existant » et « Tâche du magasin » : leurs étapes et les champs que l'écran affiche", () => {
  assert.deepEqual(FORMULAIRES.map((f) => f.cle), ["inscription", "vente", "dossier_existant", "tache_magasin"]);
  assert.equal(cleDuGenre("dossier"), "dossier_existant");
  assert.equal(cleDuGenre("magasin"), "tache_magasin");
  for (const cle of CLES_TACHES) {
    const def = definitionFormulaire(cle)!;
    const base = baseTache(cle);
    assert.deepEqual(base.groupes, GROUPES_TACHES[cle]);
    assert.deepEqual(base.groupes.map((g) => g.titre), ORIGINE[cle].titres);
    assert.deepEqual(base.verrouilles, def.verrouilles);
    // Une page par étape, au titre fixe (on renomme l'étape), avec une note sur ce qui ne se règle pas
    assert.equal(base.blocs.length, base.groupes.length);
    base.blocs.forEach((b, i) => { assert.equal(b.onglet, i + 1); assert.ok(b.titreFixe); assert.equal((b.blocs ?? []).length, 1); assert.equal(blocDeLEtape(cle, i + 1), b.id); });
    const champs = base.blocs.flatMap((b) => b.questions);
    assert.deepEqual(Object.fromEntries(champs.map((c) => [c.id, c.label])), ORIGINE[cle].champs);
    for (const c of champs) {
      assert.ok(ecran.includes(`"${c.id}"`), `champ réglable absent de l'écran : ${c.id}`);
      assert.ok(c.partie, c.id);
      // Tout champ masquable est facultatif ; chaque verrou vise un champ
      if (!estVerrouille(c.id, def.verrouilles)) assert.ok(c.facultatif, c.id);
    }
    for (const v of def.verrouilles) assert.ok(champs.some((c) => estVerrouille(c.id, [v])), v);
    assert.deepEqual(problemesPublication(base, reglagesVides()), []);
  }
  // Ce que le serveur lit par son nom ne se masque pas
  assert.ok(estVerrouille("perimetre.periode", definitionFormulaire("tache_magasin")!.verrouilles));
  assert.ok(!estVerrouille("perimetre.plateforme", definitionFormulaire("tache_magasin")!.verrouilles));
});

test("sans réglage publié, les deux formulaires sont identiques : mêmes titres, textes, libellés et ordre, aucune question lue, rien d'écrit", () => {
  for (const cle of CLES_TACHES) {
    const base = baseTache(cle);
    assert.equal(tacheReglee(cle, null), null);
    assert.equal(tacheReglee(cle, reglagesVides()), null);
    assert.equal(tacheReglee(cle, validerReglages(base, {}).reglages), null);
    ORIGINE[cle].titres.forEach((t, i) => assert.equal(titreEtape(null, cle, i + 1), t));
    ORIGINE[cle].intros.forEach((t, i) => assert.equal(introEtape(null, cle, i + 1), t));
    for (const [id, label] of Object.entries(ORIGINE[cle].champs)) assert.deepEqual(habillageTache(null, cle, id), { titre: label, aide: "", masque: false });
    const ids = Object.keys(ORIGINE[cle].champs);
    assert.deepEqual(ordonner(null, ids), ids);
    // Mêmes champs envoyés : aucune réponse ajoutée lue, rien dans le dossier ni dans les instructions
    assert.deepEqual(lireReponsesTache(form({ tache: "libre", libre: "x", "ajout:perso.x": "y" }), cle, null), { reponses: [] });
    assert.deepEqual(questionsTacheSansReponse(null, {}), []);
  }
  assert.equal(lignesQuestionsTache([]), null);
  assert.equal(lignesQuestionsTache(undefined), null);
  // La mission et ses instructions, exactement comme avant : aucune clé ni ligne en plus
  const avant = ligne({ perimetre: lirePerimetre({ periode: "mois_dernier" }), resultat: "analyser" });
  assert.ok(!("questionsAjoutees" in avant.donnees));
  assert.ok(!avant.instructions.includes("Informations ajoutées"));
  const bloc = { genre: "magasin" as const, reponses: [], resultat: "analyser" as const };
  assert.equal(blocDemande(bloc), blocDemande({ ...bloc, ajoutees: null }));
  assert.deepEqual(questionsAjouteesDeMission(avant.donnees), []);
});

test("Tâche du magasin : de la question ajoutée par la créatrice à la mission et aux instructions du robot", () => {
  const cle = "tache_magasin" as const;
  const BASE = baseTache(cle);
  const perimetre = blocDeLEtape(cle, 2);
  let id = "";
  const r = gestes(
    (x) => { const g = ajouterChamp(BASE, x, perimetre, "Numéro de lot du décompte", "texte", "t1"); id = g.id!; return g; },
    (x) => reglerChamp(BASE, x, id, { consigne: "Ne regarder que ce lot", aide: "Inscrit en haut du décompte" }),
    (x) => renommerGroupe(BASE, x, 2, "Ce que Miya regarde"),
    (x) => reglerBloc(BASE, x, perimetre, { intro: "Pour votre magasin seulement." }),
    (x) => reglerChamp(BASE, x, "perimetre.etat", { label: "État du dossier" }),
    (x) => masquer(BASE, x, "perimetre.quantite", true),
    (x) => deplacer(BASE, x, "perimetre.mutuelle", -1),
  );
  assert.match(id, /^perso\./);
  const lignes = differences(BASE, reglagesVides(), r);
  assert.ok(lignes.some((l) => l.startsWith("Titre de la rubrique modifié") && l.includes("Périmètre") && l.includes("Ce que Miya regarde")), lignes.join("\n"));
  assert.ok(lignes.some((l) => l.startsWith("Question ajoutée")));
  assert.deepEqual(problemesPublication(BASE, r), []);
  const etat = publier({ ...etatVide(), brouillon: r }, DATE);

  // L'écran de l'opticien : sans la consigne
  const ecranOpticien = tacheReglee(cle, pourOpticien(etat.publie))!;
  assert.equal(titreEtape(ecranOpticien, cle, 2), "Ce que Miya regarde");
  assert.equal(titreEtape(ecranOpticien, cle, 1), "Mission");
  assert.equal(introEtape(ecranOpticien, cle, 2), "Pour votre magasin seulement.");
  assert.equal(habillageTache(ecranOpticien, cle, "perimetre.etat").titre, "État du dossier");
  assert.equal(habillageTache(ecranOpticien, cle, "perimetre.quantite").masque, true);
  const filtres = ["perimetre.plateforme", "perimetre.mutuelle", "perimetre.fournisseur"];
  assert.deepEqual(ordonner(ecranOpticien, filtres), ["perimetre.mutuelle", "perimetre.plateforme", "perimetre.fournisseur"]);
  assert.deepEqual(ecranOpticien.questions.map((q) => [q.id, q.etape, q.consigne, q.aide]), [[id, 2, undefined, "Inscrit en haut du décompte"]]);

  // Le serveur, consigne comprise : une question requise bloque l'envoi
  const serveur = tacheReglee(cle, etat.publie)!;
  const sans = lireReponsesTache(form({ tache: "libre" }), cle, serveur);
  assert.ok("erreur" in sans && sans.erreur.includes("Numéro de lot du décompte") && sans.erreur.includes("Ce que Miya regarde"), JSON.stringify(sans));
  assert.equal(questionsTacheSansReponse(serveur, {}, 2)[0]?.id, id);
  assert.deepEqual(questionsTacheSansReponse(serveur, {}, 1), []);
  const lue = lireReponsesTache(form({ tache: "libre", [nomQuestion(id)]: "  L-2026-11\u0007 " }), cle, serveur);
  assert.ok("reponses" in lue);
  assert.deepEqual(lue.reponses, [{ id, libelle: "Numéro de lot du décompte", valeur: "L-2026-11", etape: "Ce que Miya regarde", consigne: "Ne regarder que ce lot" }]);

  // La mission : enregistrée dans donnees (et dans la demande, reprise pour la suivante d'une tâche répétée), écrite pour le robot
  const l = ligne({ perimetre: lirePerimetre({ periode: "mois_dernier" }), resultat: "analyser", questionsAjoutees: lue.reponses });
  assert.deepEqual(l.donnees.questionsAjoutees, lue.reponses);
  assert.deepEqual((l.donnees.tache.demande as DemandeTache).questionsAjoutees, lue.reponses);
  assert.ok(l.instructions.includes("Informations ajoutées par l'opticien :\n- Numéro de lot du décompte : L-2026-11. Ce que Miya doit en faire : Ne regarder que ce lot"), l.instructions);
  assert.equal(l.dossier_id, null);
  // Affichée dans la mission, sans la consigne
  assert.deepEqual(questionsAjouteesDeMission(l.donnees), [{ label: "Numéro de lot du décompte", valeur: "L-2026-11" }]);

  // Masquée ou supprimée après coup : la mission déjà créée garde sa réponse
  assert.equal(tacheReglee(cle, gestes(() => masquer(BASE, r, id, true)))?.questions.length ?? 0, 0);
  assert.equal(supprimer(BASE, r, id).erreur, undefined);
  assert.deepEqual(questionsAjouteesDeMission(l.donnees), [{ label: "Numéro de lot du décompte", valeur: "L-2026-11" }]);
});

test("Dossier existant : la réponse est gardée dans le dossier sous une clé à part, fusionnée, sans toucher aux autres champs", () => {
  const cle = "dossier_existant" as const;
  const BASE = baseTache(cle);
  let id = "";
  const r = gestes(
    (x) => { const g = ajouterChamp(BASE, x, blocDeLEtape(cle, 3), "Le client est-il prévenu ?", "oui_non", "t2"); id = g.id!; return g; },
    (x) => reglerChamp(BASE, x, id, { consigne: "Sinon, l’appeler avant d’envoyer" }),
  );
  const reglee = tacheReglee(cle, r)!;
  const lue = lireReponsesTache(form({ [nomQuestion(id)]: "Non" }), cle, reglee);
  assert.ok("reponses" in lue);
  assert.equal(lue.reponses[0].etape, "Quand et jusqu’où ?");
  assert.ok("erreur" in lireReponsesTache(form({ [nomQuestion(id)]: "Peut-être" }), cle, reglee));
  const champs = { mutuelle: "MGEN", reponses_taches: { a: { valeur: "1" } }, [CLE_DOSSIER_QUESTIONS]: { "perso.ancienne": { libelle: "Ancienne", valeur: "x" } } };
  const fusion = fusionnerReponsesDossier(champs[CLE_DOSSIER_QUESTIONS], lue.reponses, "Commander les verres", "2026-12-21");
  assert.deepEqual(Object.keys(fusion), ["perso.ancienne", id]);
  assert.deepEqual(fusion[id], { libelle: "Le client est-il prévenu ?", valeur: "Non", etape: "Quand et jusqu’où ?", tache: "Commander les verres", date: "2026-12-21", consigne: "Sinon, l’appeler avant d’envoyer" });
  // Une seconde réponse à la même question remplace la première, les autres restent
  const encore = fusionnerReponsesDossier(fusion, [{ ...lue.reponses[0], valeur: "Oui" }], "Commander les verres", "2026-12-22");
  assert.equal((encore[id] as { valeur: string }).valeur, "Oui");
  assert.ok("perso.ancienne" in encore);
  // La clé à part n'est aucun des noms des champs du dossier ni des réponses du parcours
  assert.notEqual(CLE_DOSSIER_QUESTIONS, "reponses_taches");
  assert.notEqual(CLE_DOSSIER_QUESTIONS, "vente");
  // Écrit pour le robot sur la mission du dossier
  const l = ligne({ genre: "dossier", dossierId: "d1", questionsAjoutees: lue.reponses });
  assert.equal(l.dossier_id, "d1");
  assert.match(l.instructions, /- Le client est-il prévenu \? : Non\. Ce que Miya doit en faire : Sinon, l’appeler avant d’envoyer/);
});

test("ce qui se règle : comme Nouvelle vente, les écrans ne suivent que les textes, l'ordre dans une partie, le masquage et les ajouts", () => {
  const cle = "tache_magasin" as const;
  const BASE = baseTache(cle);
  const vide = reglagesVides();
  // Verrouillé : ne se masque pas
  for (const v of ["tache.libre", "perimetre.periode", "perimetre.sources", "lancement.quand"]) assert.ok(masquer(BASE, vide, v, true).erreur, v);
  assert.equal(masquer(BASE, vide, "perimetre.documents", true).erreur, undefined);
  // Pas de choix retirés, pas de bloc ajouté, pas d'étape masquée ou déplacée, pas de question d'origine déplacée
  assert.ok(reglerChamp(BASE, vide, "perimetre.type", { options: ["Tous"] }).erreur);
  assert.ok(ajouterBloc(BASE, vide, 2, "Autre page").erreur);
  assert.ok(masquer(BASE, vide, blocDeLEtape(cle, 2), true).erreur);
  assert.ok(deplacer(BASE, vide, blocDeLEtape(cle, 2), 1).erreur);
  assert.ok(changerDeBloc(BASE, vide, "perimetre.etat", blocDeLEtape(cle, 4)).erreur);
  // L'ordre ne change qu'à l'intérieur d'une partie : « Documents » ne passe pas devant les filtres
  assert.ok(deplacer(BASE, vide, "perimetre.documents", -1).erreur);
  // Une question ajoutée peut aller dans une autre étape ; sa condition vise une autre question ajoutée
  let a = "", b = "";
  const r = gestes(
    (x) => { const g = ajouterChamp(BASE, x, blocDeLEtape(cle, 1), "Urgent ?", "oui_non", "u1"); a = g.id!; return g; },
    (x) => { const g = ajouterChamp(BASE, x, blocDeLEtape(cle, 1), "Pourquoi ?", "zone", "u2"); b = g.id!; return g; },
    (x) => reglerChamp(BASE, x, b, { condition: { champ: a, valeur: "Oui" } }),
    (x) => reglerChamp(BASE, x, a, { facultatif: true }),
    (x) => changerDeBloc(BASE, x, a, blocDeLEtape(cle, 4)),
  );
  assert.ok(reglerChamp(BASE, r, b, { condition: { champ: "perimetre.type", valeur: "Lunettes" } }).erreur);
  const reglee = tacheReglee(cle, r)!;
  assert.deepEqual(reglee.questions.map((q) => [q.id, q.etape]), [[b, 1], [a, 4]]);
  // Condition non remplie : la question n'est ni demandée ni lue
  assert.deepEqual(lireReponsesTache(form({ [nomQuestion(b)]: "x" }), cle, reglee), { reponses: [] });
  assert.ok("erreur" in lireReponsesTache(form({ [nomQuestion(a)]: "Oui" }), cle, reglee));
  const ok = lireReponsesTache(form({ [nomQuestion(a)]: "Oui", [nomQuestion(b)]: "Fin de mois" }), cle, reglee);
  assert.ok("reponses" in ok && ok.reponses.length === 2);
  // Nombre et date : relus, ou refusés avec un message clair
  let n = "", d = "";
  const r2 = gestes(
    (x) => { const g = ajouterChamp(BASE, x, blocDeLEtape(cle, 3), "Plafond", "nombre", "n1"); n = g.id!; return g; },
    (x) => { const g = ajouterChamp(BASE, x, blocDeLEtape(cle, 3), "Jusqu’au", "date", "d1"); d = g.id!; return g; },
  );
  const reglee2 = tacheReglee(cle, r2)!;
  assert.ok("erreur" in lireReponsesTache(form({ [nomQuestion(n)]: "beaucoup", [nomQuestion(d)]: "2026-12-31" }), cle, reglee2));
  assert.ok("erreur" in lireReponsesTache(form({ [nomQuestion(n)]: "12", [nomQuestion(d)]: "demain" }), cle, reglee2));
  const lu = lireReponsesTache(form({ [nomQuestion(n)]: "1 200,50", [nomQuestion(d)]: "2026-12-31" }), cle, reglee2);
  assert.ok("reponses" in lu);
  assert.deepEqual(lu.reponses.map((x) => x.valeur), ["1200,50", "2026-12-31"]);
  assert.match(lignesQuestionsTache(lu.reponses)!, /- Jusqu’au : 31\/12\/2026/);
});
