// « Où en est le dossier ? » lit les points de départ créés dans Miya : une seule liste pour « Nouvelle vente »,
// son contrôle serveur et l'espace créateur, et ce que la mission d'une vente dit au robot.
import test from "node:test";
import assert from "node:assert/strict";
import {
  BROUILLONS, CONSIGNE_VALIDATION, PARCOURS, autorisationsDuChoix, autorisationsSansEnvoi, blocAutorisationsVente, choixPourMagasin, choixPourOpticien, consignesDuDepart,
  etapeDuChoix, etapeDuDepart, lireChoix, nomDuChoix, operationsDuChoix, optionsMissionVente, reglagesDuChoix, refusAcces, type LignePoint,
} from "../lib/departs";
import { conditionsManquantes, departDansParcours, exigencesPoints, facultativesPoints, niveauxDemandes, sansActionsFaites } from "../lib/points-depart";
import { consignesRobot, lectureTolerante, texteRobot, type ActionCatalogue } from "../lib/departs-createur";
import { gardeMission, operationsDuParcours } from "../lib/garde-mission";
import { COUVERTURES, RESPONSABLES_VERRES, TYPES_OPTIQUES, type ChoixVente } from "../lib/vente";
import type { Etape } from "../lib/taches-miya";

const MOI = "11111111-1111-4111-8111-111111111111";
const AUTRE = "22222222-2222-4222-8222-222222222222";
const ligne = (id: string, o: Partial<LignePoint> = {}): LignePoint => ({
  id, nom: "Brouillon", description: null, processus_id: "p", deja_realise: null, actif: true, publie: false,
  magasin_id: null, magasins_ids: null, requis: [], documents: [], condition_information: null, contexte: "tous", position: 0, etape_entree: null, ...o,
});
const brouillons = (o: Partial<Record<keyof typeof BROUILLONS, Partial<LignePoint>>> = {}) =>
  (Object.keys(BROUILLONS) as (keyof typeof BROUILLONS)[]).map((cle) => ligne(BROUILLONS[cle], { nom: cle, ...o[cle] }));
const parId = (l: ReturnType<typeof choixPourMagasin>) => Object.fromEntries(l.map((c) => [c.id, c]));

test("choix : sans réglage, les sept choix gardent le texte du code ; un nom ou une aide vidés reviennent au code", () => {
  const vides = parId(choixPourMagasin(brouillons({ accord_recu: { nom: "  ", description: "" } }), MOI));
  assert.deepEqual(Object.keys(vides), ["devis", "pec", "pec_envoyee", "accord_recu", "commande", "facturer", "facture"]);
  assert.equal(vides.accord_recu.label, "Accord déjà reçu");
  assert.equal(vides.accord_recu.aide, "Accord, visite correspondante, montants, date et validité.");
  // Aucune ligne (lecture impossible) : seuls les choix d'origine restent proposés, rien n'est deviné
  const rien = choixPourMagasin([], MOI);
  assert.deepEqual(rien.filter((c) => c.disponible).map((c) => c.id), ["devis", "pec", "facturer"]);
});

test("choix : bout en bout, ce que la créatrice change dans « Points de départ » change la liste de l'opticien", () => {
  const lignes = [
    ...brouillons({
      pec_envoyee: { nom: "Demande déjà envoyée", description: "Miya retrouve la demande sur la plateforme." },
      accord_recu: { actif: false }, // retiré
      facture_emise: { contexte: "existant" }, // réservé aux dossiers existants
      commande_a_passer: { magasins_ids: [AUTRE] }, // réservé à un autre magasin
    }),
    ligne("aaaaaaaa-0000-4000-8000-000000000001", { nom: "Lentilles à renouveler", description: "Suivi du renouvellement.", publie: true, position: 2 }),
    ligne("aaaaaaaa-0000-4000-8000-000000000002", { nom: "B · copie pas encore publiée", publie: false }),
    ligne("aaaaaaaa-0000-4000-8000-000000000003", { nom: "Autre magasin", publie: true, magasin_id: AUTRE }),
    ligne("aaaaaaaa-0000-4000-8000-000000000004", { nom: "Dossier existant seulement", publie: true, contexte: "existant" }),
    ligne("aaaaaaaa-0000-4000-8000-000000000005", { nom: "Annulation retirée", publie: true, actif: false }),
    ligne("aaaaaaaa-0000-4000-8000-000000000006", { nom: "A · réservé à mon magasin", publie: true, position: 2, magasins_ids: [MOI] }),
  ];
  const liste = choixPourMagasin(lignes, MOI);
  const c = parId(liste);
  // Texte modifié dans Miya : libellé et aide du choix 3
  assert.equal(c.pec_envoyee.label, "Demande déjà envoyée");
  assert.equal(c.pec_envoyee.aide, "Miya retrouve la demande sur la plateforme.");
  assert.equal(c.pec_envoyee.numero, 3);
  // Ligne retirée, ligne « Dossier existant » : le choix n'est plus proposé
  assert.equal(c.accord_recu.disponible, false);
  assert.equal(c.facture.disponible, false);
  // Choix 5 : chaque réponse suit sa ligne ; « Non » réservé à un autre magasin
  assert.deepEqual(c.commande.commandePartie, { oui: true, non: false });
  assert.equal(c.commande.label, "À commander ou commande en cours");
  // Départs publiés de plus : sous « J'ai déjà commencé », par position puis par nom, numérotés après les sept choix
  const publies = liste.filter((x) => x.point);
  assert.deepEqual(publies.map((x) => x.label), ["A · réservé à mon magasin", "Lentilles à renouveler"]);
  assert.deepEqual(publies.map((x) => x.numero), [8, 9]);
  assert.ok(publies.every((x) => x.groupe === "deja_commence" && x.disponible && x.id === `point:${x.point}`));
  assert.equal(publies[1].aide, "Suivi du renouvellement.");
  // Jamais : la copie non publiée, le départ d'un autre magasin, le départ « Dossier existant », le départ retiré
  for (const nom of ["B · copie pas encore publiée", "Autre magasin", "Dossier existant seulement", "Annulation retirée"]) {
    assert.ok(!liste.some((x) => x.label === nom), nom);
  }
  // L'autre magasin ne voit pas « réservé à mon magasin », mais voit le choix 5 « Non »
  const autre = parId(choixPourMagasin(lignes, AUTRE));
  assert.ok(!Object.values(autre).some((x) => x.label === "A · réservé à mon magasin"));
  assert.ok(Object.values(autre).some((x) => x.label === "Autre magasin"));
  assert.deepEqual(autre.commande.commandePartie, { oui: true, non: true });
});

test("choix : un brouillon publié par erreur n'ajoute pas de bouton, il reste le choix qu'il règle", () => {
  const liste = choixPourMagasin(brouillons({ accord_recu: { publie: true } }), MOI);
  assert.equal(liste.length, 7);
  assert.equal(parId(liste).accord_recu.disponible, true);
});

test("choix : la ligne qui règle chaque choix, et la valeur envoyée par le formulaire", () => {
  const c = parId(choixPourMagasin(brouillons(), MOI));
  assert.equal(reglagesDuChoix(c.accord_recu)?.id, BROUILLONS.accord_recu);
  assert.equal(reglagesDuChoix(c.commande, "oui")?.id, BROUILLONS.commande_passee);
  assert.equal(reglagesDuChoix(c.commande, "")?.id, BROUILLONS.commande_passee); // « Je ne sais pas » suit « Oui »
  assert.equal(reglagesDuChoix(c.commande, "non")?.id, BROUILLONS.commande_a_passer);
  assert.equal(reglagesDuChoix(c.devis), null);
  assert.deepEqual(lireChoix("accord_recu"), { choix: "accord_recu", point: null });
  assert.deepEqual(lireChoix("point:abc"), { choix: "", point: "abc" });
});

test("étape du dossier : celle réglée sur le départ si elle est valable, sinon celle du choix", () => {
  assert.equal(etapeDuDepart({ etape_entree: "a_facturer" }, etapeDuChoix("accord_recu")), "a_facturer");
  assert.equal(etapeDuDepart({ etape_entree: null }, etapeDuChoix("accord_recu")), "devis");
  assert.equal(etapeDuDepart({ etape_entree: "inventee" }, etapeDuChoix("facture")), "facture");
  assert.equal(etapeDuDepart(null, etapeDuChoix("commande", { commandePartie: true })), "commande");
  assert.equal(etapeDuDepart({ etape_entree: "paye" }, "processus"), "processus"); // hors des étapes proposées à la création
});

const vente = (o: Partial<ChoixVente> = {}): ChoixVente => ({
  equipement: "Lunettes", typeOptique: TYPES_OPTIQUES[0], avecLentilles: false, couverture: COUVERTURES[1], garanties: null,
  commande: { responsable: RESPONSABLES_VERRES[3], paires: [], correctionAutorisee: false }, ...o,
} as ChoixVente);

test("niveaux : requis, requis si… selon la vente, facultatif ; sans réglage fin, les colonnes comme avant", () => {
  const point = { requis: ["mutuelle"], documents: ["Accord PEC"], condition_information: { reglages: {
    facultatifs: ["info:notes", "doc:Devis signé"], requis_si: { "info:telephone": "lentilles", "doc:Ordonnance": "lunettes", "info:x": "inconnue" },
  } } };
  assert.deepEqual(exigencesPoints([point], vente()), { informations: ["mutuelle"], documents: ["Accord PEC", "Ordonnance"] });
  assert.deepEqual(facultativesPoints([point], vente()), { informations: ["telephone", "notes"], documents: ["Devis signé"] });
  assert.deepEqual(exigencesPoints([point], vente({ equipement: "Lentilles" })), { informations: ["mutuelle", "telephone"], documents: ["Accord PEC"] });
  // Sans vente connue, « Requis si… » n'exige rien
  assert.deepEqual(exigencesPoints([point]), { informations: ["mutuelle"], documents: ["Accord PEC"] });
  // Le niveau le plus fort l'emporte entre deux départs
  const n = niveauxDemandes([{ condition_information: { reglages: { facultatifs: ["info:mutuelle"] } } }, { requis: ["mutuelle"] }]);
  assert.deepEqual(n, [{ genre: "information", nom: "mutuelle", niveau: "requis", requis: true }]);
  // Ancien départ : seulement ses colonnes
  assert.deepEqual(exigencesPoints([{ requis: ["mutuelle", "plateforme"], documents: ["Accord PEC"] }], vente()), { informations: ["mutuelle", "plateforme"], documents: ["Accord PEC"] });
});

test("conditions : un départ qui n'a que des réglages fins ne bloque plus la vente, l'écran créateur les réactive", () => {
  assert.deepEqual(conditionsManquantes([{ nom: "Fin", condition_information: { reglages: { facultatifs: ["info:notes"] } } as never }], {}), []);
  assert.deepEqual(conditionsManquantes([{ nom: "Cond", condition_information: { champ: "Paiement", valeur: "Reçu" } }], {}), ["Cond"]);
  assert.equal(lectureTolerante(conditionsManquantes), true);
});

// Un parcours de trois actions : « Miya commence à : Envoyer. » coupe la première
const etapes: Etape[] = [{ texte: "", brique: "a1" }, { texte: "Complément métier : règles" }, { texte: "", brique: "a2" }, { texte: "", brique: "a3" }];
const titres = new Map([["a1", "Se connecter"], ["a2", "Envoyer"], ["a3", "Suivre"]]);

test("point de départ : la procédure envoyée commence à l'action de reprise", () => {
  const depart = departDansParcours(etapes, titres, "Déjà fait : Se connecter. Miya commence à : Envoyer.");
  assert.deepEqual(depart, { debut: "Envoyer", faites: ["Se connecter"] });
  assert.deepEqual(sansActionsFaites(etapes, 1).map((e) => e.brique ?? e.texte), ["Complément métier : règles", "a2", "a3"]);
  assert.deepEqual(sansActionsFaites(etapes, 0), etapes);
  // L'espace créateur montre le même texte que la mission : consigne en tête, puis les actions restantes
  const catalogue = new Map<string, ActionCatalogue>([...titres].map(([id, titre]) => [id, { id, titre, site: null, etapes: [{ texte: `geste de ${titre}` }], essayee: true }]));
  const ctx = { magasin: MOI, acces: [] };
  const texte = texteRobot({ id: "p", etapes }, catalogue, [], ctx, { dejaRealise: "Miya commence à : Envoyer.", brouillon: true });
  assert.match(texte, /^Point de départ \(plus fort que l'ordre de la procédure\) : commence directement à l'action « Envoyer »/);
  assert.ok(!texte.includes("Se connecter\n") && !texte.includes("geste de Se connecter"), texte);
  assert.ok(texte.includes("geste de Envoyer") && texte.includes("geste de Suivre"));
  // Hors brouillon, rien n'est coupé
  assert.ok(texteRobot({ id: "p", etapes }, catalogue, [], ctx, {}).includes("geste de Se connecter"));
  // Options de la mission : la coupe et la consigne en tête ; sans repère, la consigne générale en tête
  assert.deepEqual(optionsMissionVente({ autorisations: false, brouillon: true, depart }).pointDeDepart?.actionsFaites, 1);
  assert.match(optionsMissionVente({ autorisations: false, brouillon: true, depart: null }).pointDeDepart?.consigne ?? "", /vérifie dans le logiciel/);
  assert.equal(optionsMissionVente({ autorisations: false, brouillon: false, depart: null }).pointDeDepart, undefined);
});

test("robot : « Voir comme l'opticien » écrit exactement les consignes de départ de la vente", () => {
  const dejaRealise = "Miya commence à : Envoyer.";
  const depart = departDansParcours(etapes, titres, dejaRealise);
  const vente = consignesDuDepart({ id: "pec_envoyee", numero: 3, nom: nomDuChoix("Demande déjà envoyée"), dejaRealise, depart });
  const createur = consignesRobot("pec_envoyee", { dejaRealise, brouillon: true, parcours: { etapes }, titres, label: "Demande déjà envoyée" });
  assert.deepEqual(createur, vente);
  assert.equal(vente[0], "Où en est le dossier : 3. Demande déjà envoyée.");
  assert.equal(nomDuChoix("À commander", { commandePartie: false }), "À commander · commande à passer");
});

const magasin = (reponses: Record<string, string>) => ({
  inscription: { version: 2, nouveau: true }, connaissances: Object.fromEntries(Object.entries(reponses).map(([k, v]) => [k, { valeur: v, source: "inscription", date: "2026-12-19" }])),
});

test("autorisations : « Préparer sans envoyer » et les choix de la vente ne sont jamais contredits par celles du magasin", () => {
  const p = magasin({ "auto.pec": "Miya le fait seule", "auto.commande": "Miya le fait seule", "auto.vente": "Miya le fait seule" });
  const aut = autorisationsDuChoix("pec", { equipement: "Lunettes", commande: "miya" }, p);
  const sansEnvoi = autorisationsSansEnvoi(aut.lignes, true);
  const bloc = blocAutorisationsVente(sansEnvoi);
  assert.ok(!bloc.includes("Miya le fait seule"), bloc);
  assert.ok(bloc.includes(CONSIGNE_VALIDATION));
  // La garde du magasin n'ajoute plus de second bloc pour une vente
  const options = optionsMissionVente({ autorisations: true, brouillon: false, depart: null });
  const garde = gardeMission(options.operations!, p, null, "vente", "Vente");
  assert.equal(garde.creer, true);
  assert.deepEqual(garde.consignes, []);
  // Sans les options, la garde aurait écrit « autorisé, Miya le fait seule »
  assert.ok(gardeMission({ principale: "auto.pec", autres: ["auto.commande"] }, p, null, "vente").consignes.some((c) => c.includes("Miya le fait seule")));
  // L'opticien commande lui-même : la commande n'apparaît dans aucune autorisation de la vente
  const opticien = autorisationsDuChoix("pec", { equipement: "Lunettes", commande: "opticien" }, p);
  assert.ok(!blocAutorisationsVente(opticien.lignes).includes("Commander les verres"));
});

test("autorisations : « Accord déjà reçu » n'est jamais jugé sur l'envoi de la demande de prise en charge", () => {
  const p = magasin({ "auto.pec": "Jamais Miya", "auto.vente": "Miya le fait seule" }); // « Je m’en occupe »
  const aut = autorisationsDuChoix("accord_recu", { equipement: "Lunettes" }, p);
  assert.equal(aut.preparerSeulement, false);
  assert.ok(!aut.lignes.some((l) => l.operation === "auto.pec"));
  // Avec les options de la vente, la garde ne refuse plus la mission
  const garde = gardeMission(optionsMissionVente({ autorisations: true, brouillon: true, depart: null }).operations!, p, null, "vente", "Vente");
  assert.equal(garde.creer, true);
  // (sans elles, elle la refusait au nom de la demande de prise en charge)
  assert.equal(gardeMission({ principale: "auto.pec", autres: [] }, p, null, "vente").creer, false);
});

test("autorisations : chaque opération que le parcours lancé peut engager figure dans le bloc de la vente", () => {
  // Le parcours lancé par chaque choix (brouillons tels que créés en production), et les seuls écarts voulus
  const cas: { id: Parameters<typeof operationsDuChoix>[0]; c: Parameters<typeof operationsDuChoix>[1]; parcours: string; voulus: string[] }[] = [
    { id: "devis", c: { equipement: "Lunettes", commande: "opticien" }, parcours: PARCOURS.devis, voulus: [] },
    // Lunettes : la commande de lentilles n'est pas de cette vente ; l'opticien commande : consigneCommande l'interdit
    { id: "pec", c: { equipement: "Lunettes", commande: "miya" }, parcours: PARCOURS.vente_pec, voulus: ["auto.commande_lentilles"] },
    { id: "pec", c: { equipement: "Lunettes", commande: "opticien" }, parcours: PARCOURS.vente_pec, voulus: ["auto.commande", "auto.commande_lentilles"] },
    { id: "pec", c: { equipement: "Lentilles", commande: null }, parcours: PARCOURS.lentilles, voulus: [] },
    { id: "pec", c: { equipement: "Lunettes", commande: "miya" }, parcours: PARCOURS.ra, voulus: [] },
    { id: "pec_envoyee", c: { equipement: "Lunettes", commande: "opticien" }, parcours: PARCOURS.suivi_pec, voulus: [] },
    // L'accord est reçu : la demande de prise en charge n'est jamais rejouée (consigne du choix)
    { id: "accord_recu", c: { equipement: "Lunettes", commande: "miya" }, parcours: PARCOURS.vente_pec, voulus: ["auto.pec", "auto.commande_lentilles"] },
    { id: "accord_recu", c: { equipement: "Lentilles", commande: null }, parcours: PARCOURS.vente_pec, voulus: ["auto.pec", "auto.commande"] },
    { id: "commande", c: { equipement: "Lunettes", commandePartie: false }, parcours: PARCOURS.commander, voulus: [] },
    { id: "commande", c: { equipement: "Lunettes", commandePartie: true }, parcours: PARCOURS.suivi_commandes, voulus: [] },
    { id: "facturer", c: { equipement: "Lunettes", commande: "opticien" }, parcours: PARCOURS.facturer, voulus: [] },
    { id: "facture", c: { equipement: "Lunettes", commande: "opticien" }, parcours: PARCOURS.suivi_paiements, voulus: [] },
  ];
  for (const { id, c, parcours, voulus } of cas) {
    const p = operationsDuParcours(parcours)!;
    const vente = operationsDuChoix(id, c).operations;
    const manque = [p.principale, ...p.autres].filter((o): o is string => !!o && !vente.includes(o as never) && !voulus.includes(o));
    assert.deepEqual(manque, [], `${id} ${c.equipement} ${c.commande ?? ""}`);
  }
  // Ce que l'essai des relecteurs a montré : le bloc rappelle désormais la règle du magasin pour ces opérations
  const p = magasin({ "auto.vente": "Jamais Miya", "auto.devis": "Jamais Miya", "auto.visite": "Miya prépare, je valide", "auto.commande_lentilles": "Jamais Miya" });
  assert.match(blocAutorisationsVente(autorisationsDuChoix("facturer", { equipement: "Lunettes" }, p).lignes), /Transformer le devis en vente/);
  const accord = autorisationsDuChoix("accord_recu", { equipement: "Lunettes", commande: "opticien" }, p);
  assert.equal(accord.lignes.find((l) => l.operation === "auto.devis")?.decision, "jamais");
  assert.equal(accord.lignes.find((l) => l.operation === "auto.visite")?.decision, "valider");
  assert.ok(!accord.lignes.some((l) => l.operation === "auto.pec" || l.operation === "auto.commande"));
  const lentilles = autorisationsDuChoix("pec", { equipement: "Lentilles", commande: null }, p);
  assert.equal(lentilles.lignes.find((l) => l.operation === "auto.commande_lentilles")?.decision, "jamais");
});

test("accès : un accès déclaré non utilisé n'est pas annoncé comme manquant", () => {
  assert.match(refusAcces("Almerys", "indisponible"), /votre accès à « Almerys » est indiqué comme non utilisé ou suspendu/);
  assert.match(refusAcces("Almerys", "absent"), /il manque votre accès à « Almerys »\. Ajoutez-le dans « Sites et accès »/);
  assert.match(refusAcces(null, "absent"), /il manque votre accès à votre logiciel/);
  for (const m of ["absent", "indisponible"]) assert.ok(!refusAcces("Almerys", m).includes("Réglages › Accès"));
});

test("plusieurs dossiers : une ligne attend ce que le point de départ du lot exige", async () => {
  const { controlerLot, lignesAEnvoyer } = await import("../lib/vente-lot");
  const reglages = { id: "x", nom: "Accord déjà reçu", requis: ["mutuelle", "plateforme"], documents: ["Accord PEC"], condition_information: null, etape_entree: null };
  const exigences = () => exigencesPoints([reglages]);
  const base = { id: "33333333-3333-4333-8333-333333333333", numero: 1, beneficiaire: "DUPONT Anne", equipement: "Lunettes" as const, pieces: [{ type: "Ordonnance" }] } as never;
  const [incomplete] = controlerLot([base], exigences, ["Ordonnance lunettes", "Accord PEC"]);
  assert.equal(incomplete.etat, "a_completer");
  assert.ok(incomplete.motifs.some((m) => m.startsWith("la mutuelle")));
  assert.ok(incomplete.motifs.some((m) => m.startsWith("la plateforme")));
  assert.ok(incomplete.motifs.some((m) => m.startsWith("une pièce « Accord PEC »")));
  const complete = { ...(base as object), id: "44444444-4444-4444-8444-444444444444", numero: 2, beneficiaire: "MARTIN Paul", mutuelle: "MGEN", plateforme: "Almerys", pieces: [{ type: "Ordonnance lunettes" }, { type: "Accord PEC" }] } as never;
  assert.equal(controlerLot([complete], exigences, ["Ordonnance lunettes", "Accord PEC"])[0].etat, "pret");
  assert.equal(lignesAEnvoyer([base, complete], {}, exigences, ["Ordonnance lunettes", "Accord PEC"]).length, 1);
  // Une pièce que le lot ne sait pas porter se dépose dans « Un dossier à la fois »
  assert.ok(controlerLot([complete], () => ({ informations: [], documents: ["Mandat"] }), ["Accord PEC"])[0].motifs[0].includes("Un dossier à la fois"));
  // Sans point de départ réglé, rien ne change
  assert.equal(controlerLot([complete])[0].etat, "pret");
});

test("plusieurs dossiers : les notes et le téléphone demandés par le départ se saisissent sur la ligne et partent avec elle", async () => {
  const { controlerLot, formulaireDeLigne } = await import("../lib/vente-lot");
  // Les brouillons de production « PEC envoyée », « Commande à passer / déjà passée » et « Facture émise » demandent les notes
  const reglages = { id: "x", nom: "Facture émise · suivre le paiement", requis: ["notes", "telephone"], documents: [], condition_information: null, etape_entree: null };
  const exigences = () => exigencesPoints([reglages]);
  const base = { id: "55555555-5555-4555-8555-555555555555", numero: 1, beneficiaire: "DUPONT Anne", equipement: "Lunettes" as const, mutuelle: "MGEN", pieces: [] };
  const vide = controlerLot([base], exigences);
  assert.equal(vide[0].etat, "a_completer");
  assert.deepEqual([...vide[0].motifs].sort(), ["le téléphone (demandé par ce point de départ)", "les notes pour Miya (demandées par ce point de départ)"]);
  const remplie = { ...base, telephone: " 06 12 34 56 78 ", notes: "Facture 2026-118, relancer la mutuelle" };
  assert.equal(controlerLot([remplie], exigences)[0].etat, "pret");
  // Envoyés sous les mêmes noms que « Un dossier à la fois » : le serveur les lit sans autre changement
  const f = formulaireDeLigne({ mode: "confier", choix: "facture" }, remplie, "66666666-6666-4666-8666-666666666666");
  assert.equal(f.get("telephone"), "06 12 34 56 78");
  assert.equal(f.get("notes"), "Facture 2026-118, relancer la mutuelle");
  // Les notes d'une ligne ne passent jamais à une autre
  assert.equal(formulaireDeLigne({ mode: "confier", choix: "facture", notes: "autre" } as never, base, "66666666-6666-4666-8666-666666666666").get("notes"), null);
});

test("écran créateur : la créatrice lit pourquoi un choix n'est pas proposé à un magasin", async () => {
  const { obstacleLancement } = await import("../lib/departs-createur");
  const l = parId(choixPourMagasin(brouillons({
    accord_recu: { actif: false, nom: "Accord reçu" }, facture_emise: { contexte: "existant", nom: "Facture" },
    pec_envoyee: { magasins_ids: [AUTRE], nom: "PEC envoyée" }, commande_a_passer: { processus_id: null, nom: "À passer" },
  }), MOI));
  assert.deepEqual(l.accord_recu.raisons, ["« Accord reçu » est retiré"]);
  assert.deepEqual(l.facture.raisons, ["« Facture » est réglé sur « Dossier existant »"]);
  assert.deepEqual(l.pec_envoyee.raisons, ["« PEC envoyée » est réservé à d’autres magasins"]);
  // Choix 5 : proposé en partie, la réponse « Non » manque et la raison le dit
  assert.equal(l.commande.disponible, true);
  assert.deepEqual(l.commande.raisons, ["« Non » : « À passer » n’a pas de parcours"]);
  assert.equal(l.devis.raisons, undefined);
  assert.deepEqual(parId(choixPourMagasin([], MOI)).accord_recu.raisons, ["le brouillon relié est introuvable"]);
  // L'opticien ne reçoit jamais ces raisons (elles peuvent nommer un réglage réservé à d'autres magasins)
  const opticien = choixPourOpticien(Object.values(l));
  assert.ok(opticien.every((c) => !("raisons" in c)));
  assert.ok(!JSON.stringify(opticien).includes("réservé à d’autres magasins"));
  assert.deepEqual(opticien.map((c) => [c.id, c.disponible, c.label]), Object.values(l).map((c) => [c.id, c.disponible, c.label]));
  // Accès déclaré non utilisé : la créatrice lit la même distinction que l'opticien, avec « Sites et accès »
  const base = { magasin: MOI, genre: "parcours" as const, site: "Almerys", reponses: {}, logiciel: "" };
  assert.match(obstacleLancement({ ...base, acces: [] })!, /Il manque l’accès « Almerys » .*« Sites et accès »/);
  assert.ok(!obstacleLancement({ ...base, acces: [] })!.includes("Réglages › Accès"));
});
