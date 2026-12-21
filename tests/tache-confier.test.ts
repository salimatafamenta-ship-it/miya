import test from "node:test";
import assert from "node:assert/strict";
import { PARCOURS } from "../lib/departs";
import {
  CONSIGNE_PERIMETRE_MAGASIN, RUBRIQUES_DOSSIER, decisionsDuMagasin, TACHES_DOSSIER, blocDemande, enTete, erreurPerimetre, etatDuParcours, lignesPerimetre,
  lirePerimetre, parcoursConseilles, recapitulatif, signatureDemande, tachesPourDossier, tachesPourMagasin, type EtatTache,
} from "../lib/tache-confier";
import { QUESTIONS_TACHES, lignesReponses, questionsUtiles, reponsesRetenues } from "../lib/tache-questions";
import {
  aLancer, departVenteEnClair, estPrevue, lancementDeDebut, jourSuivant, libellePrevue, lireLancement, maintenantParis, momentAtteint, premierJour, statutDeCreation,
} from "../lib/tache-lancement";
import { CONSIGNE_SANS_ENVOI, MODE_SANS_ENVOI } from "../lib/vente";
import { dossierDeDemande, ligneMissionTache, missionIdentique, type DemandeTache } from "../lib/tache-mission";

const prete: EtatTache = { etat: "prete", raison: "" };
const tous = (e: EtatTache | null) => new Map<string, EtatTache | null>(Object.values(PARCOURS).map((id) => [id, e]));

test("dossier existant : les quinze parcours sont rangés dans les quatre rubriques, une seule fois", () => {
  assert.equal(new Set(TACHES_DOSSIER.map((t) => t.parcours)).size, TACHES_DOSSIER.length);
  assert.equal(TACHES_DOSSIER.length, Object.keys(PARCOURS).length);
  const groupes = tachesPourDossier(tous(prete), new Map(), { etape: "devis" });
  assert.deepEqual(groupes.map((g) => g.titre), RUBRIQUES_DOSSIER.map((r) => r.titre));
  assert.equal(groupes.flatMap((g) => g.taches).length, 15);
});

test("dossier existant : un parcours non publié n'est pas proposé ; une tâche à former vient après les prêtes", () => {
  const etats = tous(prete);
  etats.set(PARCOURS.annuler_pec, null);
  etats.set(PARCOURS.refus, { etat: "a_former", raison: "x" });
  const pec = tachesPourDossier(etats, new Map([[PARCOURS.suivi_pec, "Suivre ma PEC"]]), { pec: "refusee" })[0];
  assert.ok(!pec.taches.some((t) => t.cle === "annuler_pec"));
  assert.equal(pec.taches.at(-1)?.cle, "refus");
  // Le nom donné par la créatrice l'emporte
  assert.ok(pec.taches.some((t) => t.titre === "Suivre ma PEC"));
  // Un refus conseille de le résoudre
  assert.equal(pec.taches.find((t) => t.cle === "derogation")?.conseillee, true);
});

test("prête ou à former : d'après le premier obstacle du parcours pour ce magasin", () => {
  assert.equal(etatDuParcours(false, null), null);
  assert.deepEqual(etatDuParcours(true, null), prete);
  assert.equal(etatDuParcours(true, { genre: "essayer" })?.etat, "prete");
  assert.equal(etatDuParcours(true, { genre: "ecrire" })?.etat, "a_former");
  assert.equal(etatDuParcours(true, { genre: "vide" })?.etat, "a_former");
  assert.equal(etatDuParcours(true, { genre: "acces", site: "Almerys" })?.etat, "a_former");
  assert.match(etatDuParcours(true, { genre: "acces", site: "Almerys" })!.raison, /Almerys/);
  assert.equal(etatDuParcours(true, { genre: "autorisation" })?.etat, "a_vous");
});

test("parcours conseillés selon l'état du dossier", () => {
  assert.deepEqual(parcoursConseilles({ pec: "envoyee" }), ["suivi_pec"]);
  assert.ok(parcoursConseilles({ etape: "a_facturer" }).includes("facturer"));
  assert.deepEqual(parcoursConseilles({ etape: "clos" }), []);
});

test("tâche du magasin : seulement des parcours sans client, plus les autres tâches publiées", () => {
  const groupes = tachesPourMagasin(tous(prete), new Map(), [{ id: "x1", titre: "Relevé" }, { id: PARCOURS.suivi_pec, titre: "doublon" }]);
  const cles = groupes.flatMap((g) => g.taches.map((t) => t.cle));
  assert.ok(!cles.includes("vente_pec") && !cles.includes("annuler_pec"));
  assert.deepEqual(groupes.find((g) => g.rubrique === "autres")?.taches.map((t) => t.id), ["x1"]);
  // Documents et messagerie : aucun parcours, la rubrique est vide (signalée « à former » par l'écran)
  assert.equal(groupes.find((g) => g.rubrique === "messagerie")?.taches.length, 0);
});

test("périmètre : relu sans rien inventer, période obligatoire, dates dans l'ordre", () => {
  const p = lirePerimetre({ periode: "dates", du: "2026-11-01", au: "2026-11-30", sources: ["Logiciel du magasin", "Inventée"], montantMin: "12,5", type: "Tous", consigne: "  impayés   de novembre " });
  assert.deepEqual(p.sources, ["Logiciel du magasin"]);
  assert.equal(p.montantMin, "12.5");
  assert.equal(p.type, undefined);
  assert.equal(p.consigne, "impayés de novembre");
  assert.equal(erreurPerimetre(p), null);
  assert.ok(lignesPerimetre(p).includes("Période : du 01/11/2026 au 30/11/2026"));
  assert.match(erreurPerimetre(lirePerimetre({}))!, /période/);
  assert.match(erreurPerimetre(lirePerimetre({ periode: "dates", du: "2026-12-01", au: "2026-11-01" }))!, /précéder/);
});

test("récapitulatif : consulter, modifier, envoyer d'après les autorisations du magasin", () => {
  const rep = (valeur: string) => ({ valeur, source: "opticien", date: "2026-12-21" });
  const parametres = { inscription: { version: 2, nouveau: true }, connaissances: { "auto.relance": rep("Miya le fait seule"), "auto.lettrage": rep("Jamais Miya") } };
  const ops = ["auto.relance", "auto.lettrage", "auto.facture"];
  const decisions = decisionsDuMagasin(parametres, null);
  const exec = recapitulatif({ operations: ops, decisions, resultat: "executer", consulter: ["Logiciel"] });
  assert.deepEqual(exec.consulter, ["Logiciel"]);
  assert.ok(exec.envoyer.some((l) => /Relancer.*seule/.test(l)));
  assert.ok(exec.modifier.some((l) => /Facturer.*vous validez/.test(l)));
  assert.ok(exec.jamais.some((l) => /paiements/.test(l)));
  const analyse = recapitulatif({ operations: ops, decisions, resultat: "analyser", consulter: [] });
  assert.deepEqual([analyse.modifier, analyse.envoyer], [[], []]);
  const prepa = recapitulatif({ operations: ops, decisions, resultat: "preparer", consulter: [] });
  assert.ok(prepa.envoyer.every((l) => /rien n’est validé ni envoyé/.test(l)));
  // Sans décision connue : jamais plus permissif que « Miya prépare, vous validez »
  assert.ok(recapitulatif({ operations: ["auto.pec"], decisions: {}, resultat: "executer", consulter: [] }).envoyer[0].endsWith("vous validez"));
});

test("doublons : même tâche, même périmètre, même répétition = même signature", () => {
  const p = lirePerimetre({ periode: "mois_dernier", sources: ["Logiciel du magasin"] });
  const a = signatureDemande({ savoirFaireId: "s", dossierId: null, perimetre: p, resultat: "analyser", frequence: "hebdomadaire" });
  const b = signatureDemande({ savoirFaireId: "s", dossierId: null, perimetre: { ...p }, resultat: "analyser", frequence: "hebdomadaire" });
  assert.equal(a, b);
  assert.notEqual(a, signatureDemande({ savoirFaireId: "s", dossierId: null, perimetre: p, resultat: "analyser", frequence: null }));
  assert.notEqual(a, signatureDemande({ savoirFaireId: "s", dossierId: null, perimetre: p, resultat: "executer", frequence: "hebdomadaire" }));
  assert.equal(signatureDemande({ savoirFaireId: null, texteLibre: " Vérifie ", dossierId: "d" }), signatureDemande({ savoirFaireId: null, texteLibre: "vérifie", dossierId: "d" }));
});

test("ce qui part au robot : périmètre de la tâche du magasin, résultat, réponses, sans rapport exporté", () => {
  const p = lirePerimetre({ periode: "mois_dernier", mutuelle: "Mutuelle Exemple" });
  const bloc = blocDemande({ genre: "magasin", perimetre: p, resultat: "analyser", reponses: [{ question: "Q ?", valeur: "R" }], repetition: "chaque lundi" });
  assert.ok(bloc.includes(CONSIGNE_PERIMETRE_MAGASIN));
  assert.match(bloc, /ne crée aucun dossier/);
  assert.match(bloc, /Ne parcours pas les autres ventes/);
  assert.match(bloc, /Mutuelle : Mutuelle Exemple/);
  assert.match(bloc, /- Q \? R/);
  assert.match(bloc, /Ne modifie rien, n'envoie rien/);
  assert.match(bloc, /aucun fichier PDF ou Excel/);
  assert.match(bloc, /chaque lundi/);
  const dossier = blocDemande({ genre: "dossier", reponses: [] });
  assert.ok(!dossier.includes(CONSIGNE_PERIMETRE_MAGASIN));
  assert.ok(enTete({ sansEnvoi: true }).startsWith(CONSIGNE_SANS_ENVOI));
  assert.equal(enTete({ sansEnvoi: false }), "");
});

test("que manque-t-il : seulement les questions sans réponse dans le dossier", () => {
  assert.ok(QUESTIONS_TACHES.every((q) => q.parcours.length > 0));
  assert.equal(new Set(QUESTIONS_TACHES.map((q) => q.id)).size, QUESTIONS_TACHES.length);
  // Une seule PEC : rien à choisir ; le motif est demandé
  const une = questionsUtiles("annuler_pec", { pecs: [{ id: "p1", organisme: "Almerys", numero_pec: "42" }] });
  assert.ok(!une.aPoser.some((q) => q.id === "pec.choisie"));
  assert.ok(une.connues.some((c) => c.question.id === "pec.choisie" && /Almerys · n° 42/.test(c.valeur)));
  assert.ok(une.aPoser.some((q) => q.id === "annulation.motif"));
  // Deux PEC : il faut choisir
  const deux = questionsUtiles("refaire_pec", { pecs: [{ id: "p1" }, { id: "p2" }] });
  assert.equal(deux.aPoser[0].id, "pec.choisie");
  // La vente connaît déjà l'équipement et la couverture
  const vente = questionsUtiles("vente_pec", { vente: { equipement: "Lunettes", typeOptique: "Nouvelle ordonnance", couverture: "Mutuelle avec tiers payant" } });
  assert.deepEqual(vente.aPoser.map((q) => q.id), ["apres_accord"]);
  // Réglage du magasin : montré, pas demandé
  const mag = questionsUtiles("vente_pec", { vente: { equipement: "Lunettes", typeOptique: "Dérogation", couverture: "x" }, magasin: { apres_accord: "Préparer et attendre" } });
  assert.equal(mag.aPoser.length, 0);
  // Réponse déjà donnée pour ce dossier : reprise seulement si elle décrit le dossier (voir tache-reprise.test.ts)
  const deja = questionsUtiles("ra", { dossier: { "ra.ordonnance": { valeur: "Visite antérieure" }, "ra.corrections": { valeur: "OD -1,25" } } });
  assert.equal(deja.aPoser.length, 0);
  // Question conditionnelle
  assert.ok(!questionsUtiles("ventes_a_facturer", {}).aPoser.some((q) => q.id === "classement.jours"));
  assert.ok(questionsUtiles("ventes_a_facturer", { saisies: { "classement.quand": "Dans X jours" } }).aPoser.some((q) => q.id === "classement.jours"));
  // C2S seulement en C2S
  assert.ok(!questionsUtiles("commander", {}).aPoser.some((q) => q.id === "commande.c2s"));
  assert.ok(questionsUtiles("commander", { vente: { couverture: "CMU / Complémentaire santé solidaire (CSS)" } }).aPoser.some((q) => q.id === "commande.c2s"));
  // Une autorisation du magasin n'est jamais demandée
  assert.ok(questionsUtiles("facturer", {}).aPoser.every((q) => !q.fixe));
});

test("réponses retenues : rien hors du parcours, rien hors de la liste, une PEC de ce dossier", () => {
  const pecs = [{ id: "p1", organisme: "Viamedis" }, { id: "p2", organisme: "Almerys" }];
  const r = reponsesRetenues("annuler_pec", { "pec.choisie": "p2", "annulation.motif": "Inventé", "annulation.suite": "Arrêter ici", "devis.objectif": "Devis seul" }, pecs);
  assert.deepEqual(r, { "pec.choisie": "Almerys", "annulation.suite": "Arrêter ici" });
  assert.deepEqual(reponsesRetenues("annuler_pec", { "pec.choisie": "autre" }, pecs), {});
  assert.deepEqual(reponsesRetenues("facturer", { "facture.qui": "Miya le fait seule" }), {});
  assert.deepEqual(lignesReponses({ "controle.echeance": "2027-01-10" }), [{ question: "Quelle est la date limite indiquée ?", valeur: "10/01/2027" }]);
});

test("lancement à une date : jamais « en attente » avant sa date", () => {
  const avant = { date: "2026-12-21", heure: "10:00" };
  const jourJ = { date: "2026-12-24", heure: "00:30" };
  const l = { le: "2026-12-24" };
  assert.equal(statutDeCreation("en_attente", l, avant), "a_valider");
  assert.equal(statutDeCreation("en_attente", l, jourJ), "en_attente");
  assert.equal(statutDeCreation("a_valider", l, jourJ), "a_valider");
  assert.equal(statutDeCreation("en_attente", null, avant), "en_attente");
  // Avec une heure : pas avant l'heure le jour même
  assert.equal(statutDeCreation("en_attente", { le: "2026-12-24", heure: "14:00" }, jourJ), "a_valider");
  assert.equal(momentAtteint({ le: "2026-12-24", heure: "14:00" }, { date: "2026-12-24", heure: "14:00" }), true);
  const donnees = { lancement: l };
  assert.equal(estPrevue(donnees, avant), true);
  assert.equal(estPrevue(donnees, jourJ), false);
  assert.equal(estPrevue({ lancement: { ...l, parti_le: "x" } }, avant), false);
});

test("passage horaire : seulement une mission prévue, jamais partie, jamais commencée, à sa date", () => {
  const jourJ = { date: "2026-12-24", heure: "01:00" };
  const m = { statut: "a_valider", donnees: { lancement: { le: "2026-12-24" } }, journal: [] };
  assert.equal(aLancer(m, jourJ), true);
  assert.equal(aLancer(m, { date: "2026-12-23", heure: "23:59" }), false);
  assert.equal(aLancer({ ...m, statut: "en_attente" }, jourJ), false);
  assert.equal(aLancer({ ...m, donnees: {} }, jourJ), false);
  assert.equal(aLancer({ ...m, donnees: { lancement: { le: "2026-12-24", parti_le: "x" } } }, jourJ), false);
  assert.equal(aLancer({ ...m, journal: [{ texte: "étape" }] }, jourJ), false);
  assert.equal(aLancer({ ...m, donnees: { ...m.donnees, validation_geste: { etat: "demandee" } } }, jourJ), false);
  assert.equal(aLancer({ ...m, donnees: { lancement: { le: "2026-02-30" } } }, jourJ), false);
});

test("répétition : premier jour et jour suivant, libellé en clair", () => {
  assert.equal(premierJour("quotidien", "2026-12-21"), "2026-12-21");
  assert.equal(premierJour("hebdomadaire", "2026-12-21", { jourSemaine: 1 }), "2026-12-21"); // lundi
  assert.equal(premierJour("hebdomadaire", "2026-12-22", { jourSemaine: 1 }), "2026-12-28");
  assert.equal(premierJour("mensuel", "2026-12-21", { jourMois: 5 }), "2027-01-05");
  assert.equal(premierJour("mensuel", "2026-12-02", { jourMois: 5 }), "2026-12-05");
  assert.equal(jourSuivant({ le: "2026-12-31", frequence: "quotidien" }), "2027-01-01");
  assert.equal(jourSuivant({ le: "2026-12-21", frequence: "hebdomadaire" }), "2026-12-28");
  assert.equal(jourSuivant({ le: "2026-12-05", frequence: "mensuel", jour_mois: 5 }), "2027-01-05");
  assert.equal(jourSuivant({ le: "2026-12-05" }), null);
  assert.equal(libellePrevue({ le: "2026-12-21", frequence: "hebdomadaire", jour_semaine: 1 }), "Prévue le lundi 21 décembre 2026, puis chaque lundi");
  assert.equal(lireLancement({ lancement: { le: "2026-12-21", heure: "25:00", frequence: "jamais" } })?.heure, undefined);
  assert.match(maintenantParis(new Date("2026-12-21T23:30:00Z")).date, /^2026-12-22$/);
});

// ------------------------------------------------------------------ La ligne écrite en base (lib/tache-mission.ts)

const base = (demande: Partial<DemandeTache>, plus: Partial<Parameters<typeof ligneMissionTache>[0]> = {}) => ligneMissionTache({
  ownerId: "o1", demande: { genre: "magasin", savoirFaireId: "s1", dossierId: null, reponses: {}, mode: "confier", ...demande },
  titre: "Prises en charge en attente", signature: "sig", accesId: "a1", autresAcces: [], documentIds: [], savoirFaireId: "s1",
  procedure: "1. Ouvrir le logiciel", autorisations: ["- Relancer : autorisé"], statutGarde: "en_attente", lancement: null,
  maintenant: { date: "2026-12-21", heure: "10:00" }, instant: "2026-12-21T09:00:00.000Z", ...plus,
});

test("une tâche du magasin ne crée aucun dossier, même si le formulaire en envoie un", () => {
  assert.equal(dossierDeDemande({ genre: "magasin", dossierId: "d1" }), null);
  assert.equal(dossierDeDemande({ genre: "dossier", dossierId: "d1" }), "d1");
  const { ligne } = base({ dossierId: "d1", perimetre: lirePerimetre({ periode: "mois_dernier" }), resultat: "analyser" });
  assert.equal(ligne.dossier_id, null);
  assert.ok(ligne.instructions.includes(CONSIGNE_PERIMETRE_MAGASIN));
  // « Analyser » : rien n'est envoyé, comme « Préparer sans envoyer » de Nouvelle vente
  assert.ok(ligne.instructions.startsWith(CONSIGNE_SANS_ENVOI));
  assert.equal(ligne.donnees.mode, MODE_SANS_ENVOI);
  assert.equal(ligne.donnees.sans_envoi, true);
  // Le bloc d'autorisations est celui de gardeMission, écrit une seule fois
  assert.equal(ligne.instructions.split("Autorisations du magasin pour cette mission").length, 2);
});

test("ligne de mission : une mission prévue n'est jamais « en attente » avant sa date", () => {
  const prevue = base({}, { lancement: { le: "2026-12-24" } });
  assert.equal(prevue.ligne.statut, "a_valider");
  assert.deepEqual(prevue.ligne.donnees.lancement, { le: "2026-12-24", apres: "en_attente" });
  assert.match(prevue.ligne.instructions, /^DATE DE DÉPART/);
  assert.ok(prevue.prevue);
  // Le jour même : elle part, marquée partie
  const jourJ = base({}, { lancement: { le: "2026-12-21" } });
  assert.equal(jourJ.ligne.statut, "en_attente");
  assert.equal(jourJ.lancement?.parti_le, "2026-12-21T09:00:00.000Z");
  // « Enregistrer en attente » : à valider, sans départ automatique
  const attente = base({ mode: "attente" }, { lancement: { le: "2026-12-24" } });
  assert.equal(attente.ligne.statut, "a_valider");
  assert.equal(attente.ligne.donnees.lancement, undefined);
  assert.equal(attente.ligne.donnees.tache.en_attente, true);
  // Le magasin valide d'abord : reste à valider même le jour venu
  assert.equal(base({}, { statutGarde: "a_valider" }).ligne.statut, "a_valider");
});

test("ligne de mission : « Préparer sans envoyer » sur un dossier, réponses et consigne transmises", () => {
  const { ligne } = base({ genre: "dossier", dossierId: "d1", mode: "preparer", reponses: { "annulation.motif": "Doublon" }, consigne: "Appeler avant", priorite: "urgente" },
    { contexteDossier: "Client : MARTIN Claire" });
  assert.equal(ligne.dossier_id, "d1");
  assert.ok(ligne.instructions.startsWith(CONSIGNE_SANS_ENVOI));
  assert.match(ligne.instructions, /Pourquoi faut-il l’annuler \? Doublon/);
  assert.match(ligne.instructions, /Consigne complémentaire de l'opticien : Appeler avant/);
  assert.match(ligne.instructions, /Priorité : urgente/);
  assert.match(ligne.instructions, /Client : MARTIN Claire/);
  assert.ok(!ligne.instructions.includes(CONSIGNE_PERIMETRE_MAGASIN));
  assert.equal(ligne.donnees.savoir_faire_id, "s1");
  assert.deepEqual(ligne.donnees.tache.demande.reponses, { "annulation.motif": "Doublon" });
});

test("demande identique : renvoie la mission existante ; la suite d'une répétition ne compte que les missions encore prévues", () => {
  const missions = [
    { id: "m1", statut: "en_attente", donnees: { tache: { signature: "sig" }, lancement: { le: "2026-12-21", parti_le: "x" } } },
    { id: "m2", statut: "a_valider", donnees: { tache: { signature: "autre" }, lancement: { le: "2026-12-28" } } },
  ];
  assert.equal(missionIdentique(missions, "sig", false), "m1");
  assert.equal(missionIdentique(missions, "sig", true), null);
  assert.equal(missionIdentique([...missions, { id: "m3", statut: "a_valider", donnees: { tache: { signature: "sig" }, lancement: { le: "2026-12-28" } } }], "sig", true), "m3");
  assert.equal(missionIdentique(missions, "inconnue", false), null);
});

test("Nouvelle vente, début à une date et une heure : la mission part d'elle-même ce jour-là, jamais avant", () => {
  const ici = { date: "2026-12-21", heure: "10:00" };
  const l = lancementDeDebut({ quand: "date", valeur: "2026-12-24T14:30" }, ici);
  assert.deepEqual(l, { le: "2026-12-24", heure: "14:30", apres: "en_attente" });
  assert.equal(estPrevue({ lancement: l }, ici), true);
  assert.equal(aLancer({ statut: "a_valider", donnees: { lancement: l }, journal: [] }, { date: "2026-12-24", heure: "14:00" }), false);
  assert.equal(aLancer({ statut: "a_valider", donnees: { lancement: l }, journal: [] }, { date: "2026-12-24", heure: "14:30" }), true);
  assert.match(departVenteEnClair(l!), /jeudi 24 décembre 2026 à 14 h 30/);
  // Date passée, illisible, ou autre début : rien d'automatique, l'opticien lance lui-même comme avant
  assert.equal(lancementDeDebut({ quand: "date", valeur: "2026-12-20T09:00" }, ici), null);
  assert.equal(lancementDeDebut({ quand: "date", valeur: "demain matin" }, ici), null);
  assert.equal(lancementDeDebut({ quand: "date", valeur: "2026-02-31T09:00" }, ici), null);
  assert.equal(lancementDeDebut({ quand: "evenement", valeur: "accord reçu" }, ici), null);
  assert.equal(lancementDeDebut({ quand: "pieces", valeur: "" }, ici), null);
});
