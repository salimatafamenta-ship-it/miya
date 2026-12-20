import test from "node:test";
import assert from "node:assert/strict";
import { AUTONOMIE, OPERATIONS, type CatalogueInscription, type FicheInscription } from "../lib/inscription";
import { catalogueDuMagasin, ordreSuivi, signalDuRobot, suiviInscription, type AccesSuivi, type MagasinSuivi, type SignalRobot } from "../lib/suivi-inscriptions";

const fiche = (genre: FicheInscription["genre"], nom: string, plus: Partial<FicheInscription> = {}): FicheInscription =>
  ({ id: `${genre[0]}:${nom}`, genre, nom, norme: {}, acces: "aucun", methode: false, ...plus });
const COMMUN: CatalogueInscription = {
  logiciels: [fiche("logiciel", "MyEasy")],
  plateformes: [fiche("plateforme", "Almerys", { methode: true, essayee: true }), fiche("plateforme", "Viamedis"), fiche("plateforme", "Actil", { methode: true })],
  mutuelles: [fiche("mutuelle", "APGIS")],
  verriers: [fiche("verrier", "Hephilens")],
  champs: [],
};
const MAINTENANT = Date.parse("2026-12-20T15:00:00Z");
const acces = (nom: string, compte: boolean, plus: Partial<AccesSuivi> = {}): AccesSuivi => ({ id: `a-${nom}`, nom, url: null, compte, ...plus });
const magasin = (plus: Partial<MagasinSuivi> = {}): MagasinSuivi => ({ owner_id: "m1", nom: "Look Optique Paris", email: "contact@exemple.fr", mode_demo: false, robot: "cloud", parametres: {}, ...plus });
const CLOUD_VU: SignalRobot = { cle: "cloud", mode: "cloud", owner_id: null, vu_le: "2026-12-20T14:59:30Z" };

test("Suivi : un magasin qui n'a pas ouvert le formulaire n'a ni onglet ni rubrique, et doit commencer", () => {
  const s = suiviInscription(COMMUN, magasin({ mode_demo: true }), [], [CLOUD_VU], MAINTENANT);
  assert.equal(s.etat, "pas_commencee");
  assert.equal(s.onglet, null);
  assert.deepEqual(s.rubriques, []);
  assert.equal(s.questionsSansReponse, 0);
  assert.ok(s.etapes.some((e) => e.texte.startsWith("Commencer l’inscription")));
  assert.ok(s.etapes.some((e) => e.texte.startsWith("Passer en mode réel")), "le mode démo est une étape avant un lancement réel");
  assert.equal(s.robot.enLigne, true);
});

test("Suivi : une inscription en cours donne l'onglet atteint, les rubriques incomplètes et les étapes manuelles", () => {
  const parametres = {
    logiciel: "MyEasy", plateformes: ["Almerys", "Viamedis", "Actil", "Kalivia"],
    inscription: { version: 2, nouveau: true, position: "2A2", commence_le: "2026-12-19T09:00:00Z", maj_le: "2026-12-20T10:00:00Z", plus_tard: [] },
  };
  const s = suiviInscription(COMMUN, magasin({ parametres }), [
    acces("Almerys", true, { plateforme_id: "Almerys" }),
    acces("Viamedis", false),
    acces("Messagerie", true),
  ], [], MAINTENANT);
  assert.equal(s.etat, "commencee");
  assert.equal(s.onglet, 2);
  assert.equal(s.commenceLe, "2026-12-19T09:00:00Z");
  assert.deepEqual(s.acces, { total: 3, comptes: 2 });
  assert.deepEqual(s.logiciel, { nom: "MyEasy", acces: "aucun" });
  const almerys = s.organismes.find((o) => o.nom === "Almerys")!, viamedis = s.organismes.find((o) => o.nom === "Viamedis")!;
  assert.deepEqual([almerys.acces, almerys.methode], ["compte", "essayee"]);
  assert.deepEqual([viamedis.acces, viamedis.methode], ["favori", "a_montrer"]);
  assert.equal(s.organismes.find((o) => o.nom === "Kalivia")!.fiche, false);
  assert.ok(s.rubriques.some((r) => r.page === "1A"), "l'identité est une rubrique incomplète");
  assert.ok(s.questionsSansReponse > 0);
  const textes = s.etapes.map((e) => e.texte);
  assert.ok(textes.some((t) => t.startsWith("Terminer l’inscription (arrivé à l’onglet « Mes outils »)")));
  assert.ok(textes.includes("Enregistrer l’identifiant du logiciel MyEasy dans « Sites et accès »."));
  assert.ok(textes.includes("Enregistrer ses accès : Viamedis, Actil, Kalivia."), textes.join(" | "));
  assert.ok(textes.includes("Montrer à Miya comment faire sur : Viamedis."));
  assert.ok(textes.some((t) => t.startsWith("Essayer la méthode écrite, jamais essayée, sur : Actil.")));
  assert.ok(textes.some((t) => t.startsWith("Créer la fiche de : Kalivia")));
  assert.ok(textes.some((t) => t.startsWith(`Répondre aux autorisations (${OPERATIONS.length} opérations sans réponse`)));
  assert.ok(textes.includes("Vérifier le robot de Miya : il ne donne pas signe de vie."));
  assert.equal(s.etapes.find((e) => e.texte.startsWith("Montrer"))!.qui, "equipe");
});

test("Suivi : un ancien compte n'a pas d'onglet et garde son fonctionnement (pas d'étape « autorisations »)", () => {
  const s = suiviInscription(COMMUN, magasin({ onboarding_termine: true, parametres: { logiciel: "MyEasy" } }), [acces("MyEasy", true)], [CLOUD_VU], MAINTENANT);
  assert.equal(s.etat, "ancien");
  assert.equal(s.onglet, null);
  assert.ok(!s.etapes.some((e) => e.texte.startsWith("Répondre aux autorisations")));
  assert.ok(!s.etapes.some((e) => e.texte.includes("logiciel MyEasy")), "l'accès au logiciel est enregistré");
});

test("Suivi : une inscription terminée avec toutes les autorisations n'a plus d'étape d'autorisation", () => {
  const connaissances = Object.fromEntries(OPERATIONS.map((o) => [o.id, { valeur: AUTONOMIE[1].valeur, source: "opticien", date: "x" }]));
  const s = suiviInscription(COMMUN, magasin({
    onboarding_termine: true,
    parametres: { connaissances, inscription: { version: 2, nouveau: true, position: "3H", commence_le: "a", maj_le: "b", termine_le: "2026-12-20T11:00:00Z" } },
  }), [], [CLOUD_VU], MAINTENANT);
  assert.equal(s.etat, "terminee");
  assert.equal(s.onglet, 3);
  assert.equal(s.termineLe, "2026-12-20T11:00:00Z");
  assert.ok(!s.etapes.some((e) => e.texte.startsWith("Répondre aux autorisations")));
  assert.ok(!s.etapes.some((e) => e.texte.startsWith("Terminer")));
});

test("Suivi : les accès d'un magasin ne changent que son propre catalogue, jamais le catalogue commun", () => {
  const avecCompte: CatalogueInscription = { ...COMMUN, plateformes: COMMUN.plateformes.map((f) => ({ ...f, acces: "compte" as const })) };
  const relu = catalogueDuMagasin(avecCompte, []);
  assert.ok(relu.plateformes.every((f) => f.acces === "aucun"), "l'état d'accès vient toujours des accès du magasin lu");
  assert.equal(avecCompte.plateformes[0].acces, "compte");
});

test("Suivi : le robot attribué est celui du magasin (cloud commun, ou robot local de ce magasin)", () => {
  const signaux: SignalRobot[] = [
    CLOUD_VU,
    { cle: "robot:1", mode: "local", owner_id: "autre", vu_le: "2026-12-20T14:59:50Z" },
    { cle: "robot:2", mode: "local", owner_id: "m1", vu_le: "2026-12-20T12:00:00Z" },
  ];
  assert.deepEqual(signalDuRobot("m1", "local", signaux, MAINTENANT), { mode: "local", dernierSignal: "2026-12-20T12:00:00Z", enLigne: false });
  assert.equal(signalDuRobot("m1", "cloud", signaux, MAINTENANT).enLigne, true);
  assert.deepEqual(signalDuRobot("m1", "local", [CLOUD_VU], MAINTENANT), { mode: "local", dernierSignal: null, enLigne: false });
});

test("Suivi : les inscriptions en cours passent en tête de liste", () => {
  const a = suiviInscription(COMMUN, magasin({ owner_id: "a", onboarding_termine: true }), [], [], MAINTENANT);
  const b = suiviInscription(COMMUN, magasin({ owner_id: "b", parametres: { inscription: { version: 2, nouveau: true, position: "1A", maj_le: "2026-12-20T10:00:00Z" } } }), [], [], MAINTENANT);
  assert.deepEqual([a, b].sort(ordreSuivi).map((s) => s.ownerId), ["b", "a"]);
});

test("Suivi : l'onglet atteint est celui où en est le formulaire, pas celui d'une réponse donnée ailleurs", () => {
  const s = suiviInscription(COMMUN, magasin({ parametres: {
    connaissances: { "auto.pec": { valeur: AUTONOMIE[1].valeur, source: "opticien", date: "x" } },
    inscription: { version: 2, nouveau: true, position: "1C", commence_le: "a", maj_le: "b" },
  } }), [], [], MAINTENANT);
  assert.equal(s.onglet, 1);
  assert.ok(s.etapes.some((e) => e.texte.startsWith(`Répondre aux autorisations (${OPERATIONS.length - 1} opérations`)));
});
