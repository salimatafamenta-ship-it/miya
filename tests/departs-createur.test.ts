import test from "node:test";
import assert from "node:assert/strict";
import { BROUILLONS, CHOIX_DEPART, PARCOURS, choixDepart, consigneApresAccord } from "../lib/departs";
import { conditionsManquantes, consigneDepartParcours, departDansParcours } from "../lib/points-depart";
import { suiteDeVente } from "../lib/vente";
import {
  actionsAFormer, bilanAction, bilanParcours, composerDejaRealise, conditionInformation, consignesRobot, etapesRetenues, etatDepart,
  lectureTolerante, lireReglages, obstacleLancement, reglagesSchema, repartirReglages, repereDepart, resoudreCible, resumeEtapes,
  texteLibre, texteRobot, variantesDuChoix, venteDeVariante, venteType,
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
  assert.deepEqual(CHOIX_DEPART.map((c) => variantesDuChoix(c).length), [1, 4, 1, 1, 3, 1, 1]);
  // Les trois réponses de « Nouvelle vente » : oui, non, je ne sais pas (suivi d'abord, comme cibleDuChoix).
  const [passee, aPasser, doute] = variantesDuChoix(choixDepart("commande")!);
  assert.deepEqual([passee.commandePartie, aPasser.commandePartie, doute.commandePartie], [true, false, null]);
  assert.equal(aPasser.cible.point, BROUILLONS.commande_a_passer);
  assert.equal(passee.cible.point, BROUILLONS.commande_passee);
  assert.equal(doute.cible.point, BROUILLONS.commande_passee);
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
  // Dans le magasin de la créatrice, comme regleDeVente : son parcours le plus récent, même pas encore en service.
  assert.equal(resoudreCible({ depart: "pec" }, deux, [], { proprietaire: true }).parcours?.id, "a");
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
  // Un brouillon relié : la nouvelle vente lance une mission avec son parcours (les anciens « points » seuls préparent).
  const brouillon = etatDepart(resoudreCible({ point: BROUILLONS.pec_envoyee }, parcours, points), suite("lunettes", false));
  assert.equal(brouillon.etat, "mission");
  assert.match(brouillon.raison, /Suivi des PEC.*l’action où Miya commence/);
  // Pour un magasin, un obstacle au lancement (accès manquant) exige une intervention.
  assert.equal(etatDepart(resoudreCible({ point: BROUILLONS.pec_envoyee }, parcours, points), "mission", { obstacle: "Il manque l’accès" }).etat, "intervention");
  // Parcours relié pas mis en service : refusé chez les opticiens, essayable dans le magasin de la créatrice.
  const brouillonParcours = parcours.map((x) => (x.id === PARCOURS.suivi_pec ? { ...x, publie: false } : x));
  const rp = resoudreCible({ point: BROUILLONS.pec_envoyee }, brouillonParcours, points);
  assert.equal(etatDepart(rp, "mission").etat, "intervention");
  assert.equal(etatDepart(rp, "mission", { proprietaire: true }).etat, "mission");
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
  assert.deepEqual(conditionInformation(existant, null, undefined, true), { autre: 1, reglages: existant.reglages });
  assert.deepEqual(conditionInformation(existant, { champ: "plateforme", valeur: "Y" }, { facultatifs: [], requis_si: {} }), { autre: 1, champ: "plateforme", valeur: "Y" });
  assert.equal(conditionInformation(null, null, { facultatifs: [], requis_si: {} }), null);
  assert.equal(conditionInformation({ champ: "", valeur: "" }, undefined, undefined), null);
  assert.deepEqual(conditionInformation(null, undefined, { facultatifs: ["doc:Autre"], requis_si: {} }, true), { reglages: { facultatifs: ["doc:Autre"], requis_si: {} } });
});

test("réglages : retirer la condition d'un départ ne laisse rien qui bloquerait ses ventes", () => {
  const existant = { champ: "plateforme", valeur: "Almerys", autre: 1, reglages: { facultatifs: ["info:notes"], requis_si: {} } };
  // Nouvelle vente ne sait pas lire une valeur sans condition : la colonne est vidée, et le départ n'est plus refusé.
  const vide = conditionInformation(existant, null, undefined, lectureTolerante(conditionsManquantes));
  assert.deepEqual(conditionsManquantes([{ nom: "X", condition_information: vide as never }], {}), []);
  assert.equal(conditionInformation(existant, null, undefined, false), null);
  assert.equal(conditionInformation(null, undefined, { facultatifs: ["doc:Autre"], requis_si: {} }, false), null);
  assert.equal(conditionInformation({ autre: 1 }, undefined, undefined, false), null);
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

const L = { magasin: "m", acces, lancement: true } as const;

test("vue opticien : étapes retenues pour le cas, actions imbriquées comprises, numérotées comme pour le robot", () => {
  const r = etapesRetenues(leParcours, catalogue, liens, { ...L, plateforme: "Almerys" }, { vente: venteType("Lunettes") });
  assert.deepEqual(r.etapes.map((e) => e.texte), ["Créer la visite", "Complément métier validé : règles", "Vérifier le devis", "Demander la prise en charge", "Saisir l’accord"]);
  assert.equal(r.ecartees, 1);
  // L'action « Créer la visite » appelle « Chercher le client » entre deux gestes : tout est là, dans l'ordre.
  assert.deepEqual(r.etapes[0].enfants.map((e) => [e.rang, e.texte, Boolean(e.geste)]), [["1.1", "ouvrir", true], ["1.2", "Chercher le client", false], ["1.3", "saisir", true]]);
  assert.equal(r.etapes[0].gestes, 2);
  // La version Almerys est suivie : écrite, essayée, accès présent.
  const pec = r.etapes[3].action!;
  assert.deepEqual(pec.lieux.map((l) => [l.methodeId, l.site, l.plateforme, l.ecrite, l.essayee, l.disponible]), [["pec-almerys", "Almerys", "Almerys", true, true, true]]);
  assert.equal(r.etapes[3].gestes, 2);
  // « Saisir l’accord » n'a aucune étape écrite : ce n'est pas caché.
  assert.equal(r.etapes[4].action!.ecrite, false);
  const resume = resumeEtapes(r.etapes);
  assert.deepEqual([resume.actions, resume.directes, resume.imbriquees], [4, 3, 1]);
  assert.deepEqual(resume.sansEtapes.map((a) => a.id), ["accord"]);
});

test("vue opticien : chaque action porte le numéro que le robot lit dans sa mission", () => {
  const ctx = { ...L, plateforme: "Almerys" };
  const r = etapesRetenues(leParcours, catalogue, liens, ctx, { vente: venteType("Lunettes") });
  const texte = texteRobot(leParcours, catalogue, liens, ctx, { vente: venteType("Lunettes") });
  const aplatir = (l: typeof r.etapes): typeof r.etapes => l.flatMap((e) => [e, ...aplatir(e.enfants)]);
  for (const e of aplatir(r.etapes).filter((x) => x.action)) assert.match(texte, new RegExp(`^\\s*${e.rang.replace(/\./g, "\\.")}\\. ▶ ${e.action!.titre}`, "m"));
  // La version suivie est nommée comme dans la mission, et ses gestes remplacent ceux de l'action.
  assert.match(texte, /4\. ▶ Demander la prise en charge \(version Almerys\) :\n {3}4\.1\. a\n {3}4\.2\. b/);
  // L'étape « seulement si » qui ne concerne pas cette vente n'est pas envoyée.
  assert.doesNotMatch(texte, /Lentilles : autre circuit/);
});

test("vue opticien : la version suivie est celle que choisit la mission", () => {
  const lentilles = etapesRetenues(leParcours, catalogue, liens, { ...L, plateforme: "Almerys" }, { vente: venteType("Lentilles") });
  assert.deepEqual(lentilles.etapes.map((e) => e.texte), ["Créer la visite", "Complément métier validé : règles", "Vérifier le devis", "Lentilles : autre circuit", "Saisir l’accord"]);
  // Viamedis : sa version existe mais n'est pas écrite. La mission garde l'action telle qu'elle est écrite et le dit.
  const v = etapesRetenues(leParcours, catalogue, liens, { ...L, plateforme: "Viamedis" }, { vente: venteType("Lunettes") }).etapes[3].action!;
  assert.deepEqual(v.lieux.map((l) => [l.methodeId, l.version, l.ecrite]), [["pec", false, false]]);
  assert.deepEqual(v.lieux[0].ecartees?.map((e) => [e.plateforme, e.methodeId]), [["Viamedis", "pec-viamedis"]]);
  assert.match(v.lieux[0].ecartees![0].motif, /pas encore d'étapes/);
  // Une plateforme sans version : jamais la version d'un autre site, l'action telle qu'elle est écrite.
  const autre = etapesRetenues(leParcours, catalogue, liens, { ...L, plateforme: "Itelis" }, { vente: venteType("Lunettes") }).etapes[3].action!;
  assert.deepEqual(autre.lieux.map((l) => [l.methodeId, l.version]), [["pec", false]]);
  // Le magasin a répondu qu'il n'utilise pas Almerys : la version n'est pas suivie.
  const nonUtilisee = bilanAction(catalogue.get("pec")!, catalogue, liens, { ...L, plateforme: "Almerys", reponses: { "plateforme-almerys.canal": "Je ne l'utilise pas" } });
  assert.deepEqual(nonUtilisee.lieux.map((l) => [l.methodeId, l.ecartees?.[0]?.plateforme]), [["pec", "Almerys"]]);
  // Sans plateforme nommée : la version du logiciel du magasin, s'il en a une écrite.
  const cat = new Map(catalogue).set("pec-myeasy", A("pec-myeasy", "Demander la prise en charge", { site: "MyEasy" }));
  const parLogiciel = bilanAction(catalogue.get("pec")!, cat, [...liens, { competence_id: "pec", methode_id: "pec-myeasy", magasin_id: null, plateforme: "MyEasy", fiche: "f:9" }],
    { ...L, acces: [{ ...acces[0], type: "logiciel" }, acces[1]] });
  assert.deepEqual(parLogiciel.lieux.map((l) => [l.methodeId, l.parLogiciel, l.disponible]), [["pec-myeasy", true, true]]);
});

test("vue opticien : l'accès d'un site que le magasin n'utilise pas n'est pas pris", () => {
  const cat = new Map(catalogue).set("suivi", A("suivi", "Suivre la demande", { site: "Almerys" }));
  const b = bilanAction(cat.get("suivi")!, cat, liens, { ...L, reponses: { "plateforme-almerys.canal": "Je ne l'utilise pas" } });
  assert.deepEqual(b.lieux.map((l) => [l.disponible, l.nonUtilise]), [[false, true]]);
  const p = bilanParcours({ id: "s", titre: "Suivi", publie: true, etapes: [{ texte: "", brique: "suivi" }] }, cat, liens, { ...L, reponses: { "plateforme-almerys.canal": "Je ne l'utilise pas" } });
  assert.equal(p.obstacle?.genre, "acces");
  assert.match(p.obstacle!.texte, /n’utilise pas « Almerys »/);
});

test("vue opticien : un point de départ repère les actions déjà faites, que le robot reçoit quand même", () => {
  const dejaRealise = "Déjà fait : Créer la visite ; Vérifier le devis. Miya commence à : Demander la prise en charge.";
  const ctx = { ...L, plateforme: "Almerys" };
  const r = etapesRetenues(leParcours, catalogue, liens, ctx, { vente: venteType("Lunettes"), dejaRealise });
  assert.deepEqual(r.dejaFaites, ["Créer la visite", "Vérifier le devis"]);
  // La mission reçoit tout le parcours (procedureComplete) : les actions faites restent, repérées, numérotées pareil.
  assert.deepEqual(r.etapes.map((e) => [e.rang, e.texte, Boolean(e.faite)]), [
    ["1", "Créer la visite", true], ["2", "Complément métier validé : règles", false], ["3", "Vérifier le devis", true],
    ["4", "Demander la prise en charge", false], ["5", "Saisir l’accord", false]]);
  assert.match(texteRobot(leParcours, catalogue, liens, ctx, { vente: venteType("Lunettes"), dejaRealise }), /^1\. ▶ Créer la visite/m);
  // Et la consigne « Point de départ » que la nouvelle vente écrit au-dessus, mot pour mot.
  const titres = new Map([...catalogue].map(([id, a]) => [id, a.titre]));
  const lignes = consignesRobot("pec_envoyee", { dejaRealise, brouillon: true, parcours: leParcours, titres });
  assert.equal(lignes[0], "Où en est le dossier : 3. PEC envoyée, réponse attendue.");
  assert.match(lignes[1], /^Garde-fous \(à respecter strictement\) :\n- La demande a déjà été envoyée/);
  // (le point final du texte enregistré n'est pas doublé)
  assert.equal(lignes[2], `Déjà réalisé par le magasin : ${dejaRealise.slice(0, -1)}. Vérifie-le dans le logiciel sans le refaire, puis reprends à l’étape suivante.`);
  assert.equal(lignes[3], consigneDepartParcours(departDansParcours(leParcours.etapes, titres, dejaRealise)));
  assert.match(lignes[3], /commence directement à l'action « Demander la prise en charge »/);
  assert.equal(lignes.length, 4);
  // Choix 5 : les garde-fous et « Où en est le dossier » changent avec la réponse sur la commande.
  const doute = consignesRobot("commande", { commandePartie: null, brouillon: false });
  assert.match(doute[1], /ne sait pas si la commande est partie/);
  assert.match(consignesRobot("commande", { commandePartie: true, brouillon: false })[0], / · commande déjà partie\.$/);
  // Le réglage du magasin « Après l'accord » arrive au robot pour les choix 2 à 4, comme dans creerVente.
  const arret = consignesRobot("accord_recu", { brouillon: false, apresAccord: "Il s’arrête" });
  assert.equal(arret.at(-1), consigneApresAccord("accord_recu", "Il s’arrête"));
  assert.match(arret.at(-1)!, /arrête-toi et préviens l'opticien/);
  assert.equal(consignesRobot("facture", { brouillon: false, apresAccord: "Il s’arrête" }).length, 2);
});

test("paramétrage : « Miya commence à » s'écrit en choisissant l'action, sans effacer le texte de la créatrice", () => {
  const actions = ["Créer la visite", "Vérifier le devis", "Demander la prise en charge"];
  const texte = composerDejaRealise("La demande est partie du logiciel.", actions, 2);
  assert.equal(texte, "La demande est partie du logiciel. Déjà fait : Créer la visite ; Vérifier le devis. Miya commence à : Demander la prise en charge.");
  // Le lancement retrouve l'action, avec la même règle que departDansParcours.
  assert.deepEqual(repereDepart(texte, actions), { debut: 2, orpheline: false });
  assert.equal(texteLibre(texte), "La demande est partie du logiciel.");
  // Changer d'action garde le texte libre ; changer le texte garde l'action.
  assert.equal(composerDejaRealise(texteLibre(texte), actions, 0), "La demande est partie du logiciel. Miya commence à : Créer la visite.");
  assert.equal(texteLibre(composerDejaRealise("abc ", actions, 1)), "abc ");
  // Un ancien texte sans phrase est gardé tel quel ; une phrase qui ne cite aucune action est signalée.
  assert.equal(composerDejaRealise("Ancien texte", actions, null), "Ancien texte");
  assert.deepEqual(repereDepart("Miya commence à : Action renommée.", actions), { debut: null, orpheline: true });
  assert.equal(texteLibre("Miya commence à : Action renommée."), "");
  // Jamais plus de 1500 caractères, la phrase toujours entière.
  assert.ok(composerDejaRealise("x".repeat(2000), actions, 2).length <= 1500);
  assert.match(composerDejaRealise("x".repeat(2000), actions, 2), /Miya commence à : Demander la prise en charge\.$/);
});

test("lancement : un brouillon qui ne vaut pas pour le magasin, ou un accès manquant, fait refuser la vente", () => {
  const b = { id: BROUILLONS.pec_envoyee, nom: "x", processus_id: PARCOURS.suivi_pec, deja_realise: null, actif: true, magasin_id: null, magasins_ids: ["autre"] };
  const base = { magasin: "m", genre: "point" as const, site: null, acces: [{ ...acces[0], type: "logiciel" }, ...acces.slice(1)], reponses: {}, logiciel: "MyEasy" };
  assert.match(obstacleLancement({ ...base, brouillon: b })!, /ne vaut pas pour ce magasin/);
  assert.equal(obstacleLancement({ ...base, brouillon: { ...b, magasins_ids: null } }), null);
  assert.match(obstacleLancement({ ...base, brouillon: { ...b, magasins_ids: null }, site: "Itelis" })!, /l’accès « Itelis »/);
  // Sans site, l'accès au logiciel : rangé comme logiciel, sinon le seul accès non rangé d'un ancien compte.
  assert.match(obstacleLancement({ ...base, genre: "depart", acces })!, /l’accès au logiciel/);
  assert.equal(obstacleLancement({ ...base, genre: "depart", acces: [acces[0]] }), null);
  // Un site que le magasin dit ne pas utiliser n'est pas pris.
  assert.match(obstacleLancement({ ...base, genre: "depart", site: "Almerys", reponses: { "plateforme-almerys.canal": "Je ne l'utilise pas" } })!, /Almerys/);
});

test("vue opticien : action introuvable ou qui s'appelle elle-même, sans boucle infinie", () => {
  const r = etapesRetenues({ id: "x", etapes: [{ texte: "Ancienne action", brique: "disparue" }, { texte: "", brique: "boucle" }] }, catalogue, liens, { magasin: "m", acces });
  assert.equal(r.etapes[0].introuvable, true);
  assert.equal(r.etapes[1].enfants[0].arret, "Cette action s’appelle elle-même : elle n’est pas reprise ici, ni pour le robot.");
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
  // Le magasin s'occupe lui-même de l'opération principale : aucune mission ne serait créée, c'est dit d'abord.
  assert.deepEqual([bilanParcours(leParcours, catalogue, liens, { magasin: "m", acces }, "Je ne lance pas…").obstacle?.genre], ["autorisation"]);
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
