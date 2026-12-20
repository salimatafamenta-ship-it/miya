import test from "node:test";
import assert from "node:assert/strict";
import { BROUILLONS, CHOIX_DEPART, PARCOURS, choixDepart } from "../lib/departs";
import { conditionsManquantes } from "../lib/points-depart";
import { suiteDeVente } from "../lib/vente";
import {
  actionsAFormer, bilanAction, bilanParcours, conditionInformation, etapesRetenues, etatDepart, lectureTolerante, lireReglages,
  reglagesSchema, repartirReglages, resoudreCible, variantesDuChoix, venteDeVariante, venteType,
  type ActionCatalogue, type LienVersion, type ParcoursRef, type PointRef,
} from "../lib/departs-createur";

const P = (id: string, titre: string, o: Partial<ParcoursRef> = {}): ParcoursRef => ({ id, titre, publie: true, declencheur: "manuel", nbActions: 3, ...o });
const parcours: ParcoursRef[] = [
  P(PARCOURS.devis, "Devis", { declencheur: "devis" }), P(PARCOURS.vente_pec, "Vente avec PEC", { declencheur: "pec" }),
  P(PARCOURS.suivi_pec, "Suivi des PEC"), P(PARCOURS.lentilles, "Lentilles seules"), P(PARCOURS.derogation, "Dérogation"),
  P(PARCOURS.commander, "Commander les verres"), P(PARCOURS.suivi_commandes, "Commandes à recevoir", { nbActions: 0 }),
];
const points: PointRef[] = [
  { id: BROUILLONS.pec_envoyee, nom: "PEC envoyée · suivre la réponse", actif: true, publie: false, processus_id: PARCOURS.suivi_pec },
  { id: BROUILLONS.commande_a_passer, nom: "Commande à passer", actif: false, publie: false, processus_id: PARCOURS.commander },
  { id: BROUILLONS.commande_passee, nom: "Commande déjà passée", actif: true, publie: false, processus_id: PARCOURS.suivi_commandes },
];

test("créateur : chaque choix a ses cas, reliés par identifiant", () => {
  assert.deepEqual(CHOIX_DEPART.map((c) => variantesDuChoix(c).length), [1, 4, 1, 1, 2, 1, 1]);
  const [aPasser, passee] = variantesDuChoix(choixDepart("commande")!);
  assert.equal(aPasser.cible.point, BROUILLONS.commande_a_passer);
  assert.equal(passee.cible.point, BROUILLONS.commande_passee);
  const pec = variantesDuChoix(choixDepart("pec")!);
  assert.deepEqual(pec.map((v) => v.cle), ["lunettes", "lentilles", "ra", "derogation"]);
  assert.equal(pec[1].cible.parcours, PARCOURS.lentilles);
  assert.equal(pec[3].cible.avant, PARCOURS.derogation);
});

test("créateur : le brouillon et son parcours sont retrouvés par identifiant, pas par nom", () => {
  const renommes = points.map((p) => ({ ...p, nom: "Autre nom" }));
  const r = resoudreCible({ point: BROUILLONS.pec_envoyee }, parcours, renommes);
  assert.equal(r.genre, "point");
  assert.equal(r.point?.id, BROUILLONS.pec_envoyee);
  assert.equal(r.parcours?.id, PARCOURS.suivi_pec);
  assert.equal(resoudreCible({ point: "inconnu" }, parcours, points).point, null);
});

test("créateur : un départ d'origine suit le parcours qui porte son déclencheur, celui en service d'abord", () => {
  const deux = [P("a", "Essai", { declencheur: "pec", publie: false, updated_at: "2026-12-19" }), P("b", "En service", { declencheur: "pec", updated_at: "2026-12-01" })];
  assert.equal(resoudreCible({ depart: "pec" }, deux, []).parcours?.id, "b");
  assert.equal(resoudreCible({ depart: "facturer" }, deux, []).parcours, null);
  assert.equal(resoudreCible({ depart: "pec", avant: PARCOURS.derogation }, parcours, []).avant?.titre, "Dérogation");
});

test("créateur : l'état d'un départ répète ce que fait Nouvelle vente", () => {
  const suite = (cle: string, parPoint: boolean) => {
    const s = suiteDeVente(venteDeVariante(cle), { lancer: true, parcours: parPoint, echecsDocuments: 0 }).suite;
    return s === "mission" ? "mission" : "preparation";
  };
  // Départ d'origine, parcours écrit : une mission part.
  assert.equal(etatDepart(resoudreCible({ depart: "pec" }, parcours, points), suite("lunettes", false)).etat, "mission");
  // Départ d'origine sans parcours écrit : l'assistant d'origine crée la mission.
  const sans = etatDepart(resoudreCible({ depart: "facturer" }, parcours, points), suite("lunettes", false));
  assert.equal(sans.etat, "mission");
  assert.match(sans.raison, /assistant d’origine/);
  // Une dérogation n'envoie rien : le dossier est préparé.
  assert.equal(etatDepart(resoudreCible({ depart: "pec", avant: PARCOURS.derogation }, parcours, points), suite("derogation", false)).etat, "preparation");
  // Un brouillon relié : aujourd'hui, Nouvelle vente prépare le dossier sans mission.
  const brouillon = etatDepart(resoudreCible({ point: BROUILLONS.pec_envoyee }, parcours, points), suite("lunettes", true));
  assert.equal(brouillon.etat, "preparation");
  assert.match(brouillon.raison, /Aucune mission/);
  // Si Nouvelle vente lance un jour ces départs, l'écran suit sans autre changement.
  assert.equal(etatDepart(resoudreCible({ point: BROUILLONS.pec_envoyee }, parcours, points), "mission").etat, "mission");
});

test("créateur : un départ retiré, sans parcours ou sans action exige une intervention", () => {
  assert.match(etatDepart(resoudreCible({ point: BROUILLONS.commande_a_passer }, parcours, points), "mission").raison, /retiré/);
  assert.equal(etatDepart(resoudreCible({ point: BROUILLONS.commande_passee }, parcours, points), "mission").etat, "intervention");
  assert.equal(etatDepart(resoudreCible({ point: BROUILLONS.accord_recu }, parcours, points), "preparation").etat, "intervention");
  assert.equal(etatDepart(resoudreCible({ parcours: "absent" }, parcours, points), "mission").etat, "intervention");
});

test("créateur : la vente type ne demande ni garanties ni dérogation", () => {
  assert.deepEqual(suiteDeVente(venteType("Lunettes"), { lancer: true, parcours: false, echecsDocuments: 0 }), { suite: "mission" });
  assert.equal(venteType("Lentilles").typeOptique, null);
  assert.equal(venteDeVariante("ra").typeOptique, "Renouvellement avec adaptation (RA)");
});

// ------------------------------------------------------------------ Réglages fins

test("réglages : quatre niveaux, lus depuis les colonnes et condition_information", () => {
  const point = { requis: ["mutuelle"], documents: ["Ordonnance"], condition_information: { champ: "mutuelle", valeur: "X",
    reglages: { facultatifs: ["info:telephone", "doc:Autre"], requis_si: { "doc:Accord PEC": "tiers_payant", "doc:Faux": "inconnue" } } } };
  assert.deepEqual(lireReglages(point), {
    "info:telephone": { niveau: "facultatif" }, "doc:Autre": { niveau: "facultatif" },
    "doc:Accord PEC": { niveau: "requis_si", si: "tiers_payant" },
    "info:mutuelle": { niveau: "requis" }, "doc:Ordonnance": { niveau: "requis" },
  });
  // Ancien départ, sans réglages fins : seuls les requis sont connus, le reste est caché.
  assert.deepEqual(lireReglages({ requis: ["notes"], documents: [], condition_information: null }), { "info:notes": { niveau: "requis" } });
});

test("réglages : un enregistrement fusionne, il n'efface pas ce qu'il ne présente pas", () => {
  const existant = { requis: ["mutuelle", "Référence de la demande"], documents: ["Ordonnance", "Accord PEC"],
    condition_information: { reglages: { facultatifs: ["info:notes"], requis_si: {} } } };
  const r = repartirReglages(existant, { "info:telephone": { niveau: "requis" }, "doc:Ordonnance": { niveau: "cache" }, "doc:Devis signé": { niveau: "requis_si", si: "lunettes" } });
  // « Référence de la demande » et « Accord PEC » n'étaient pas dans le formulaire : gardés, dans leur ordre.
  assert.deepEqual(r.requis, ["mutuelle", "Référence de la demande", "telephone"]);
  assert.deepEqual(r.documents, ["Accord PEC"]);
  assert.deepEqual(r.fins, { facultatifs: ["info:notes"], requis_si: { "doc:Devis signé": "lunettes" } });
  // Rien de saisi : rien ne change.
  assert.deepEqual(repartirReglages(existant, {}).requis, existant.requis);
  assert.deepEqual(repartirReglages(existant, {}).documents, existant.documents);
});

test("réglages : condition_information garde la condition, les autres clés et les réglages non touchés", () => {
  const existant = { champ: "mutuelle", valeur: "X", autre: 1, reglages: { facultatifs: ["info:notes"], requis_si: {} } };
  assert.deepEqual(conditionInformation(existant, undefined, undefined), existant);
  assert.deepEqual(conditionInformation(existant, null, undefined), { autre: 1, reglages: existant.reglages });
  assert.deepEqual(conditionInformation(existant, { champ: "plateforme", valeur: "Y" }, { facultatifs: [], requis_si: {} }), { autre: 1, champ: "plateforme", valeur: "Y" });
  assert.equal(conditionInformation(null, null, { facultatifs: [], requis_si: {} }), null);
  assert.equal(conditionInformation({ champ: "", valeur: "" }, undefined, undefined), null);
  assert.deepEqual(conditionInformation(null, undefined, { facultatifs: ["doc:Autre"], requis_si: {} }), { reglages: { facultatifs: ["doc:Autre"], requis_si: {} } });
});

test("réglages : le formulaire ne fait passer que des niveaux connus", () => {
  assert.ok(reglagesSchema.safeParse({ "info:telephone": { niveau: "facultatif" }, "doc:Accord PEC": { niveau: "requis_si", si: "tiers_payant" } }).success);
  assert.ok(!reglagesSchema.safeParse({ "doc:Accord PEC": { niveau: "requis_si" } }).success);
  assert.ok(!reglagesSchema.safeParse({ "doc:Accord PEC": { niveau: "requis_si", si: "inventee" } }).success);
  assert.ok(!reglagesSchema.safeParse({ telephone: { niveau: "requis" } }).success);
  assert.ok(!reglagesSchema.safeParse({ "info:telephone": { niveau: "obligatoire" } }).success);
});

test("réglages : on n'écrit les réglages fins que si Nouvelle vente les laisse passer", () => {
  // Un contrôle qui ignore un départ sans condition : les réglages fins peuvent être enregistrés.
  assert.equal(lectureTolerante(() => []), true);
  // Un contrôle qui le refuserait : on ne les écrit pas, pour ne bloquer aucune vente.
  assert.equal(lectureTolerante((pts) => pts.map((p) => p.nom)), false);
  assert.equal(lectureTolerante(() => { throw new Error("x"); }), false);
  // La réponse suit le code réellement en place (aujourd'hui : refus tant que le contrôle n'est pas assoupli).
  const reel = lectureTolerante(conditionsManquantes);
  const refuse = conditionsManquantes([{ nom: "essai", condition_information: { reglages: {} } as never }], {}).length > 0;
  assert.equal(reel, !refuse);
});

// ------------------------------------------------------------------ Étapes retenues et « Prêt ou pas »

const A = (id: string, titre: string, o: Partial<ActionCatalogue> = {}): ActionCatalogue => ({ id, titre, site: null, etapes: [{ texte: "geste" }], essayee: false, ...o });
const catalogue = new Map<string, ActionCatalogue>([
  A("visite", "Créer la visite", { site: "MyEasy", essayee: true, etapes: [{ texte: "ouvrir" }, { texte: "", brique: "client" }, { texte: "saisir" }] }),
  A("client", "Chercher le client", { site: "MyEasy", essayee: true }),
  A("pec", "Demander la prise en charge", { etapes: [] }),
  A("pec-almerys", "Demander la prise en charge", { site: "Almerys", essayee: true, etapes: [{ texte: "a" }, { texte: "b" }] }),
  A("pec-viamedis", "Demander la prise en charge", { site: "Viamedis", etapes: [] }),
  A("accord", "Saisir l’accord", { etapes: [] }),
  A("boucle", "Boucle", { etapes: [{ texte: "", brique: "boucle" }] }),
].map((a) => [a.id, a]));
const liens: LienVersion[] = [
  { competence_id: "pec", methode_id: "pec-almerys", magasin_id: null, plateforme: "Almerys", fiche: "p:1" },
  { competence_id: "pec", methode_id: "pec-viamedis", magasin_id: null, plateforme: "Viamedis", fiche: "p:2" },
];
const acces = [{ id: "1", nom: "MyEasy", compte: true }, { id: "2", nom: "Almerys", plateforme_id: "1", compte: true }, { id: "3", nom: "viamedis.net", compte: false }];
const leParcours = { id: "p", titre: "Vente avec PEC", publie: true, etapes: [
  { texte: "", brique: "visite" }, { texte: "Complément métier validé : règles" }, { texte: "Vérifier le devis" },
  { texte: "", brique: "pec", mode: "si" as const, condition: "lunettes" as const },
  { texte: "Lentilles : autre circuit", mode: "sinon" as const, condition: "lunettes" as const },
  { texte: "", brique: "accord" },
] };

test("vue opticien : étapes retenues pour le cas, actions imbriquées comprises", () => {
  const r = etapesRetenues(leParcours, catalogue, liens, { magasin: "m", acces, plateforme: "Almerys" }, { vente: venteType("Lunettes") });
  assert.deepEqual(r.etapes.map((e) => e.texte), ["Créer la visite", "Vérifier le devis", "Demander la prise en charge", "Saisir l’accord"]);
  assert.equal(r.ecartees, 1);
  // L'action « Créer la visite » appelle « Chercher le client » : elle apparaît en dessous.
  assert.deepEqual(r.etapes[0].enfants.map((e) => [e.rang, e.texte]), [["1.1", "Chercher le client"]]);
  assert.equal(r.etapes[0].gestes, 2);
  // La version Almerys est suivie : écrite, essayée, accès présent.
  const pec = r.etapes[2].action!;
  assert.deepEqual(pec.lieux.map((l) => [l.methodeId, l.site, l.ecrite, l.essayee, l.disponible]), [["pec-almerys", "Almerys", true, true, true]]);
  assert.equal(r.etapes[2].gestes, 2);
  // « Saisir l’accord » n'a aucune étape écrite : ce n'est pas caché.
  assert.equal(r.etapes[3].action!.ecrite, false);
});

test("vue opticien : lentilles et autre plateforme changent les étapes retenues", () => {
  const lentilles = etapesRetenues(leParcours, catalogue, liens, { magasin: "m", acces, plateforme: "Almerys" }, { vente: venteType("Lentilles") });
  assert.deepEqual(lentilles.etapes.map((e) => e.texte), ["Créer la visite", "Vérifier le devis", "Lentilles : autre circuit", "Saisir l’accord"]);
  // Viamedis : la version existe mais n'est pas écrite, et l'accès n'est qu'une adresse.
  const v = etapesRetenues(leParcours, catalogue, liens, { magasin: "m", acces, plateforme: "Viamedis" }, { vente: venteType("Lunettes") }).etapes[2].action!;
  assert.deepEqual(v.lieux.map((l) => [l.methodeId, l.ecrite, l.disponible, l.sansIdentifiant]), [["pec-viamedis", false, true, true]]);
  // Une plateforme sans version : la mission prendrait la seule version dont le magasin a le site. L'écran le signale.
  const autre = etapesRetenues(leParcours, catalogue, liens, { magasin: "m", acces, plateforme: "Itelis" }, { vente: venteType("Lunettes") }).etapes[2].action!;
  assert.deepEqual(autre.lieux.map((l) => [l.methodeId, l.site, l.autreSite]), [["pec-almerys", "Almerys", true]]);
  // Sans aucune version utilisable : l'action telle qu'elle est écrite (ici, rien).
  const seule = etapesRetenues(leParcours, catalogue, [], { magasin: "m", acces, plateforme: "Itelis" }, { vente: venteType("Lunettes") }).etapes[2].action!;
  assert.deepEqual(seule.lieux.map((l) => [l.methodeId, l.version, l.ecrite]), [["pec", false, false]]);
});

test("vue opticien : un point de départ saute les actions déjà faites", () => {
  const r = etapesRetenues(leParcours, catalogue, liens, { magasin: "m", acces, plateforme: "Almerys" },
    { vente: venteType("Lunettes"), dejaRealise: "Déjà fait : Créer la visite ; Vérifier le devis. Miya commence à : Demander la prise en charge." });
  assert.deepEqual(r.dejaFaites, ["Créer la visite", "Vérifier le devis"]);
  assert.deepEqual(r.etapes.map((e) => e.texte), ["Demander la prise en charge", "Saisir l’accord"]);
});

test("vue opticien : action introuvable ou qui s'appelle elle-même, sans boucle infinie", () => {
  const r = etapesRetenues({ id: "x", etapes: [{ texte: "Ancienne action", brique: "disparue" }, { texte: "", brique: "boucle" }] }, catalogue, liens, { magasin: "m", acces });
  assert.equal(r.etapes[0].introuvable, true);
  assert.equal(r.etapes[1].enfants[0].arret, "Cette action s’appelle elle-même : elle n’est pas reprise ici.");
});

test("prêt ou pas : sans plateforme, on regarde les sites du magasin", () => {
  const b = bilanAction(catalogue.get("pec")!, catalogue, liens, { magasin: "m", acces });
  assert.deepEqual(b.lieux.map((l) => l.site), ["Almerys", "Viamedis"]);
  assert.equal(b.ecrite, false);
  // Un magasin qui n'a aucun des sites de l'action : c'est l'accès qui manque.
  const sans = bilanAction(catalogue.get("pec")!, catalogue, liens, { magasin: "m", acces: [acces[0]] });
  assert.deepEqual(sans.lieux.map((l) => [l.site, l.ecrite, l.disponible]), [["Almerys, Viamedis", true, false]]);
  // Une action sans site ni version : aucun accès à avoir.
  assert.equal(bilanAction(catalogue.get("accord")!, catalogue, liens, { magasin: "m", acces: [] }).disponible, true);
});

test("prêt ou pas : le premier obstacle suit l'ordre des étapes, le bloquant d'abord", () => {
  const b = bilanParcours(leParcours, catalogue, liens, { magasin: "m", acces });
  assert.equal(b.accessible, true);
  assert.deepEqual(b.actions.map((a) => a.id), ["visite", "client", "pec", "accord"]);
  assert.deepEqual([b.ecrites, b.essayees, b.disponibles], [2, 2, 4]);
  assert.deepEqual([b.obstacle?.genre, b.obstacle?.methodeId], ["ecrire", "pec-viamedis"]);
  // Magasin sans MyEasy : l'accès manque dès la première action.
  const sansLogiciel = bilanParcours(leParcours, catalogue, liens, { magasin: "m", acces: [acces[1]] });
  assert.deepEqual([sansLogiciel.obstacle?.genre, sansLogiciel.obstacle?.site], ["acces", "MyEasy"]);
  // Parcours pas en service : c'est le premier obstacle, avant tout le reste.
  assert.equal(bilanParcours({ ...leParcours, publie: false }, catalogue, liens, { magasin: "m", acces }).obstacle?.genre, "publication");
  assert.equal(bilanParcours({ ...leParcours, etapes: [] }, catalogue, liens, { magasin: "m", acces }).obstacle?.genre, "vide");
  assert.equal(bilanParcours({ ...leParcours, etapes: [{ texte: "x", brique: "disparue" }] }, catalogue, liens, { magasin: "m", acces }).obstacle?.genre, "introuvable");
  // Tout est écrit et accessible, mais jamais essayé : l'obstacle le dit, sans bloquer.
  const court = { id: "c", titre: "Court", publie: true, etapes: [{ texte: "", brique: "client" }, { texte: "", brique: "nouvelle" }] };
  const cat = new Map(catalogue).set("nouvelle", A("nouvelle", "Nouvelle action", { site: "MyEasy" }));
  assert.deepEqual([bilanParcours(court, cat, liens, { magasin: "m", acces }).obstacle?.genre, bilanParcours(court, cat, liens, { magasin: "m", acces }).obstacle?.methodeId], ["essayer", "nouvelle"]);
  assert.equal(bilanParcours({ ...court, etapes: [{ texte: "", brique: "client" }] }, cat, liens, { magasin: "m", acces }).obstacle, null);
});

test("actions à former : sans étape écrite, ni dans l'action ni dans une version", () => {
  const liste = actionsAFormer([...catalogue.values()], liens, [leParcours]);
  // « Demander la prise en charge » a une version écrite : elle n'est pas à former. Les versions ne sont pas listées.
  assert.deepEqual(liste.map((a) => a.id), ["accord"]);
  assert.deepEqual(liste[0].parcours, ["Vente avec PEC"]);
  const numerotees = actionsAFormer([A("b", "21. Ranger", { etapes: [] }), A("a", "20. Vérifier", { etapes: [] }), A("c", "3. Libre", { etapes: [] })], [],
    [{ id: "p", titre: "Après accord", etapes: [{ texte: "", brique: "a" }, { texte: "", brique: "b" }] }]);
  assert.deepEqual(numerotees.map((a) => a.titre), ["20. Vérifier", "21. Ranger", "3. Libre"]);
});
