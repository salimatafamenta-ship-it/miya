import { test } from "node:test";
import assert from "node:assert/strict";
import { etapesPerdues, etapesSuivies, parcoursInchange, prochaineEtape } from "../lib/processus/suivi";
import { modeLancementEtape, planRecalcule } from "../lib/lancement-etape";
import { combinerPlans, type PlanProcessus } from "../lib/points-depart";
import { formulaireEtape, refusDuMagasin } from "../lib/formulaire-etape";
import { AUTONOMIE } from "../lib/inscription";
import { PARCOURS } from "../lib/departs";

const DOSSIER = "22222222-2222-4222-8222-222222222222";
const AUCUNE = new Set<string>();

// Action « Demander la prise en charge » version Almerys : trois étapes écrites, jamais montrée
const ecrite: PlanProcessus = { id: "act-pec-almerys", titre: "Demander la prise en charge", version: "v1", site: "Almerys", etapes: [
  { texte: "Ouvrir Almerys", mode: "obligatoire" }, { texte: "Saisir la demande", mode: "obligatoire" }, { texte: "Envoyer", mode: "obligatoire" },
] };
const montree: PlanProcessus = { ...ecrite, id: "act-pec-montree", formation: "demo-1" };
const parcours = (action: PlanProcessus): PlanProcessus => ({ id: PARCOURS.vente_pec, titre: "Lunettes avec PEC", version: "2026-12-19", site: null, etapes: [
  { texte: "Préparer le dossier", mode: "obligatoire" },
  { texte: "Demander la prise en charge", mode: "obligatoire", enfant: action },
  { texte: "Suivre la demande", mode: "attente" },
] });

// ---------------------------------------------------------------- 6. Étape écrite mais jamais montrée
test("dossier neuf hors pilote : l'action jamais montrée reste UNE étape, lancée en mission ordinaire", () => {
  const etapes = etapesSuivies(DOSSIER, parcours(ecrite), { pilote: false, confirmees: AUCUNE });
  assert.deepEqual(etapes.map((e) => e.libelle), ["Préparer le dossier", "Demander la prise en charge", "Suivre la demande"]);
  const pec = etapes[1];
  assert.equal(pec.methode?.formation, undefined);
  assert.deepEqual(pec.methode, { id: "act-pec-almerys", titre: "Demander la prise en charge", site: "Almerys", version: "v1" });
  assert.equal(modeLancementEtape(pec, false), "ordinaire");
  // L'identifiant de l'étape ne reprend celui d'aucune ancienne sous-étape
  const anciennes = etapesSuivies(DOSSIER, parcours(ecrite)).map((e) => e.id);
  assert.ok(!anciennes.includes(pec.id));
  // Identifiants stables d'un affichage à l'autre
  assert.deepEqual(etapes, etapesSuivies(DOSSIER, structuredClone(parcours(ecrite)), { pilote: false, confirmees: AUCUNE }));
});

test("dossier dont une sous-étape est déjà confirmée : l'ancien découpage est gardé, le suivi n'est pas perdu", () => {
  const avant = etapesSuivies(DOSSIER, parcours(ecrite));
  assert.deepEqual(avant.map((e) => e.libelle), ["Préparer le dossier", "Ouvrir Almerys", "Saisir la demande", "Envoyer", "Suivre la demande"]);
  const confirmees = new Set([avant[0].id, avant[1].id]);
  const etapes = etapesSuivies(DOSSIER, parcours(ecrite), { pilote: false, confirmees });
  assert.deepEqual(etapes, avant);
  assert.equal(prochaineEtape(etapes, new Map(), confirmees)?.libelle, "Saisir la demande");
  // Seule l'étape « Préparer le dossier » confirmée (hors de l'action) : l'action devient une seule étape
  const seule = etapesSuivies(DOSSIER, parcours(ecrite), { pilote: false, confirmees: new Set([avant[0].id]) });
  assert.equal(seule.length, 3);
  assert.equal(prochaineEtape(seule, new Map(), new Set([avant[0].id]))?.libelle, "Demander la prise en charge");
});

test("action montrée : inchangée, avec ou sans les options, pilote ou non", () => {
  const avant = etapesSuivies(DOSSIER, parcours(montree));
  assert.equal(avant[1].methode?.formation, "demo-1");
  assert.deepEqual(etapesSuivies(DOSSIER, parcours(montree), { pilote: false, confirmees: AUCUNE }), avant);
  assert.deepEqual(etapesSuivies(DOSSIER, parcours(montree), { pilote: true, confirmees: AUCUNE }), avant);
});

test("magasin pilote : découpage d'avant, sous-étape par sous-étape", () => {
  const avant = etapesSuivies(DOSSIER, parcours(ecrite));
  assert.deepEqual(etapesSuivies(DOSSIER, parcours(ecrite), { pilote: true, confirmees: AUCUNE }), avant);
  assert.equal(modeLancementEtape(avant[1], true), "confirmation");
});

test("ce qui n'est pas une action écrite garde son découpage", () => {
  const options = { pilote: false, confirmees: AUCUNE };
  // Une sous-étape bloquée (condition sans information) reste visible avec son motif
  const bloquee: PlanProcessus = { ...ecrite, etapes: [...ecrite.etapes, { texte: "Si tiers payant", mode: "obligatoire", blocage: "Information manquante pour évaluer la condition · mutuelle." }] };
  assert.deepEqual(etapesSuivies(DOSSIER, parcours(bloquee), options), etapesSuivies(DOSSIER, parcours(bloquee)));
  // Un sous-parcours qui contient lui-même des actions
  const sousParcours: PlanProcessus = { id: "sous", titre: "Sous-parcours", version: "1", site: null, etapes: [{ texte: "PEC", mode: "obligatoire", enfant: ecrite }] };
  const imbrique = etapesSuivies(DOSSIER, parcours(sousParcours), options);
  assert.equal(imbrique.length, 3);
  assert.equal(imbrique[1].methode?.id, "act-pec-almerys", "l'action au fond du sous-parcours est une étape");
  // Un des 15 parcours publiés n'est jamais pris pour une action
  const publie: PlanProcessus = { id: PARCOURS.facturer, titre: "Facturer", version: "1", site: null, etapes: [{ texte: "Facturer dans le logiciel", mode: "obligatoire" }] };
  assert.deepEqual(etapesSuivies(DOSSIER, parcours(publie), options), etapesSuivies(DOSSIER, parcours(publie)));
  // Étape facultative ou d'attente : inchangée
  const facultative: PlanProcessus = { ...parcours(ecrite), etapes: [{ texte: "Demander la prise en charge", mode: "facultative", enfant: ecrite }] };
  assert.deepEqual(etapesSuivies(DOSSIER, facultative, options), etapesSuivies(DOSSIER, facultative));
});

test("deux points de départ réunis : les parcours de l'enveloppe ne deviennent pas des actions", () => {
  const options = { pilote: false, confirmees: AUCUNE };
  const textes: PlanProcessus = { id: "tache-magasin", titre: "Tâche du magasin", version: "1", site: null, etapes: [{ texte: "Appeler le client", mode: "obligatoire" }] };
  const plan = combinerPlans([parcours(ecrite), textes], "Parcours du dossier");
  const etapes = etapesSuivies(DOSSIER, plan, options);
  assert.deepEqual(etapes.map((e) => e.libelle), ["Préparer le dossier", "Demander la prise en charge", "Suivre la demande", "Appeler le client"]);
  assert.equal(etapes[1].methode?.id, "act-pec-almerys");
  assert.equal(etapes[3].methode, undefined);
});

test("recalcul : une étape déjà faite qui changerait de nom n'est pas perdue en silence", () => {
  const avant = etapesSuivies(DOSSIER, parcours(ecrite));
  const faites = new Set([avant[1].id]); // « Ouvrir Almerys » confirmée (ancien découpage)
  const renommee: PlanProcessus = { ...ecrite, etapes: [{ texte: "Se connecter à Almerys", mode: "obligatoire" }, ...ecrite.etapes.slice(1)] };
  assert.deepEqual(planRecalcule(parcours(ecrite), parcours(renommee), DOSSIER, faites).perdues, ["Ouvrir Almerys"]);
  assert.deepEqual(etapesPerdues(DOSSIER, parcours(ecrite), parcours(renommee), faites, { pilote: false, confirmees: faites }), ["Ouvrir Almerys"]);
  // Même parcours recalculé à l'identique : rien n'est perdu
  assert.deepEqual(etapesPerdues(DOSSIER, parcours(ecrite), parcours(ecrite), faites, { pilote: false, confirmees: faites }), []);
  // L'étape unique déjà réalisée par une mission, puis renommée par la créatrice : l'ancien contrôle ne la voit pas,
  // le contrôle avec le découpage de la fiche la signale
  const etape = etapesSuivies(DOSSIER, parcours(ecrite), { pilote: false, confirmees: AUCUNE })[1];
  const mission = new Set([etape.id]);
  const autreNom: PlanProcessus = { ...parcours(ecrite), etapes: parcours(ecrite).etapes.map((e, i) => (i === 1 ? { ...e, texte: "Faire la demande" } : e)) };
  assert.ok(planRecalcule(parcours(ecrite), autreNom, DOSSIER, mission).plan);
  assert.deepEqual(etapesPerdues(DOSSIER, parcours(ecrite), autreNom, mission, { pilote: false, confirmees: mission }), ["Demander la prise en charge"]);
  // L'étape unique réalisée par une mission, puis l'action est montrée : même étape, même nom, rien n'est perdu
  const unique = etapesSuivies(DOSSIER, parcours(ecrite), { pilote: false, confirmees: AUCUNE })[1];
  const realisee = new Set([unique.id]);
  assert.deepEqual(etapesPerdues(DOSSIER, parcours(ecrite), parcours({ ...ecrite, formation: "demo-2" }), realisee, { pilote: false, confirmees: realisee }), []);
});

test("recalcul sans changement : rien n'est réécrit, aucun bilan en double dans la conversation", () => {
  const bloque: PlanProcessus = { ...parcours(ecrite), etapes: [...parcours(ecrite).etapes, { texte: "Commander les verres", mode: "obligatoire", blocage: "méthode manquante" }] };
  const faites = new Set<string>();
  // Le plan recalculé à l'identique reçoit la version de l'ancien : les clés n'arrivent pas dans le même ordre
  const recalcule = planRecalcule(bloque, structuredClone(bloque), DOSSIER, faites).plan!;
  // La base rend aussi les clés dans son propre ordre
  const relu = JSON.parse(JSON.stringify({ version: bloque.version, etapes: bloque.etapes, site: bloque.site, titre: bloque.titre, id: bloque.id })) as PlanProcessus;
  assert.equal(parcoursInchange({ plan: relu, indisponibles: [] }, { plan: recalcule, indisponibles: [] }), true);
  // Ancien enregistrement sans la liste des indisponibles
  assert.equal(parcoursInchange({ plan: relu }, { plan: recalcule, indisponibles: [] }), true);
  // Le blocage disparaît : changement, le bilan est écrit
  const debloque: PlanProcessus = { ...bloque, etapes: bloque.etapes.map((e) => ({ ...e, blocage: undefined })) };
  assert.equal(parcoursInchange({ plan: relu, indisponibles: [] }, { plan: debloque, indisponibles: [] }), false);
  // Un processus devenu indisponible, ou une étape renommée : changement
  assert.equal(parcoursInchange({ plan: relu, indisponibles: [] }, { plan: recalcule, indisponibles: ["Lunettes avec PEC"] }), false);
  const renomme: PlanProcessus = { ...bloque, etapes: bloque.etapes.map((e, i) => (i === 0 ? { ...e, texte: "Préparer le dossier client" } : e)) };
  assert.equal(parcoursInchange({ plan: relu, indisponibles: [] }, { plan: renomme, indisponibles: [] }), false);
});

// ---------------------------------------------------------------- 2. Étape suivante hors pilote
test("formulaire de l'étape suivante : « Lancer l’étape » et référence facultative hors pilote, pilote inchangé", () => {
  const methode = { id: "a", titre: "Demander la PEC", site: "Almerys", version: "v1" };
  assert.deepEqual(formulaireEtape({ methode }, false), { bouton: "Lancer l’étape", reference: { libelle: "Référence à rechercher (facultatif)", requise: false } });
  assert.deepEqual(formulaireEtape({ methode: { ...methode, formation: "demo" } }, false).bouton, "Lancer l’étape");
  assert.deepEqual(formulaireEtape({ methode: { ...methode, formation: "demo" } }, true), { bouton: "Lancer le rejeu surveillé", reference: { libelle: "Référence à rechercher", requise: true } });
  assert.deepEqual(formulaireEtape({}, false), { bouton: "Confirmer l’étape", reference: null });
  assert.deepEqual(formulaireEtape({}, true), { bouton: "Confirmer l’étape", reference: null });
});

test("étape refusée d'avance (« Je m’en occupe ») hors pilote : « Confirmer l’étape », avec la raison", () => {
  const plan = parcours(ecrite);
  const etape = etapesSuivies(DOSSIER, plan, { pilote: false, confirmees: AUCUNE })[1];
  const jamais = { connaissances: { "auto.pec": { valeur: AUTONOMIE[2].valeur } } };
  const refus = refusDuMagasin(plan, etape, jamais, null);
  assert.match(refus ?? "", /« Je m’en occupe » pour « Envoyer une demande de prise en charge »/);
  assert.match(refus ?? "", /Mes habitudes et autorisations/);
  assert.deepEqual(formulaireEtape(etape, false, refus), { bouton: "Confirmer l’étape", reference: null, refus });
  // Le pilote n'est jamais concerné, même avec une raison calculée
  assert.deepEqual(formulaireEtape(etape, true, refus), { bouton: "Lancer le rejeu surveillé", reference: { libelle: "Référence à rechercher", requise: true } });
  // « Miya prépare, je valide », « Miya le fait seule », aucune réponse : l'étape se lance
  for (const parametres of [{ connaissances: { "auto.pec": { valeur: AUTONOMIE[1].valeur } } }, { connaissances: { "auto.pec": { valeur: AUTONOMIE[0].valeur } } }, {}, null]) {
    assert.equal(refusDuMagasin(plan, etape, parametres, null), null);
    assert.equal(formulaireEtape(etape, false, refusDuMagasin(plan, etape, parametres, null)).bouton, "Lancer l’étape");
  }
  // « Je m’en occupe » sur une autre opération que celle de l'étape : l'étape se lance
  assert.equal(refusDuMagasin(plan, etape, { connaissances: { "auto.commande": { valeur: AUTONOMIE[2].valeur } } }, null), null);
  // Action hors de tout parcours publié : aucune opération connue, rien n'est refusé d'avance (comme à la création)
  const libre: PlanProcessus = { ...parcours(ecrite), id: "tache-du-magasin" };
  const etapeLibre = etapesSuivies(DOSSIER, libre, { pilote: false, confirmees: AUCUNE })[1];
  assert.equal(refusDuMagasin(libre, etapeLibre, jamais, null), null);
  // Étape sans action : rien à refuser
  assert.equal(refusDuMagasin(plan, etapesSuivies(DOSSIER, plan, { pilote: false, confirmees: AUCUNE })[0], jamais, null), null);
});
