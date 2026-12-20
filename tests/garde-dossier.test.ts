import test from "node:test";
import assert from "node:assert/strict";
import { bilanRecalcul, informationsDuMoment, modeLancementEtape, operationsDeLEtape, planRecalcule } from "../lib/lancement-etape";
import { etapesSuivies } from "../lib/processus/suivi";
import type { PlanProcessus } from "../lib/points-depart";
import { gardeMission, messageDejaEnCours, messagePecDejaEnvoyee, missionMemeOperation, pecDejaEnvoyee } from "../lib/garde-mission";
import { combinerPlans } from "../lib/points-depart";
import { PARCOURS } from "../lib/departs";
import { etapeCommandee, ligneAccord, preuveDeCommande } from "../lib/accord-pec";
import { BLOC_REPRISE, ENTETE_REPRISE, estUneReprise, instructionsDeReprise } from "../lib/reprise-mission";
import { decouperAdresse, identiteDansParametres } from "../lib/identite-magasin";
import { reglagesEnClair, reponsesDepuis } from "../lib/inscription";
import { detailsApresEnvoi } from "../lib/envoi-pec";
import { etatEnvoi } from "../lib/statut-demande";
import { preuveDeDepot } from "../lib/etat-dossier";
import {
  AGENT_CONFIRMATION, confirmationValide, messageConfirmation, operationSensible, questionSuiviPec, reponseSuiviPec, sensibleDeLaDecision,
} from "../lib/conversation-garde";

const DOSSIER = "11111111-1111-4111-8111-111111111111";

// ---------------------------------------------------------------- 5. Une étape se lance aussi hors magasin pilote
test("étape de parcours : rejeu surveillé au pilote, mission ordinaire ailleurs, confirmation sans action, rien si bloquée", () => {
  const methode = { id: "a", titre: "Demander la PEC", site: "Almerys", version: "v1", formation: "m1" };
  assert.equal(modeLancementEtape({ methode }, true), "surveille");
  assert.equal(modeLancementEtape({ methode }, false), "ordinaire");
  assert.equal(modeLancementEtape({}, false), "confirmation");
  assert.equal(modeLancementEtape({}, true), "confirmation");
  assert.equal(modeLancementEtape({ methode, blocage: "Accès à la plateforme manquant." }, false), "bloquee");
  assert.equal(modeLancementEtape({ methode, blocage: "x" }, true), "bloquee");
});
test("étape lancée seule : « Je m'en occupe » pour l'opération de son parcours, aucune mission", () => {
  const action = (id: string, titre: string): PlanProcessus => ({ id, titre, version: "1", site: null, etapes: [{ texte: "Ouvrir", mode: "obligatoire" }] });
  const vente: PlanProcessus = { id: PARCOURS.vente_pec, titre: "Lunettes avec PEC", version: "1", site: null, etapes: [
    { texte: "Devis", mode: "obligatoire", enfant: action("act-devis", "Faire le devis") },
    { texte: "PEC", mode: "obligatoire", enfant: action("act-pec", "Demander la prise en charge") },
  ] };
  const facturer: PlanProcessus = { id: PARCOURS.facturer, titre: "Facturer", version: "1", site: null, etapes: [
    { texte: "Facture", mode: "obligatoire", enfant: action("act-fact", "Facturer le dossier") },
  ] };
  // Deux points de départ réunis : l'enveloppe porte l'identifiant du premier parcours, elle ne compte pas
  const plan = combinerPlans([facturer, vente], "Parcours du dossier");
  assert.equal(operationsDeLEtape(plan, "act-pec")?.principale, "auto.pec");
  assert.equal(operationsDeLEtape(plan, "act-fact")?.principale, "auto.facture");
  assert.equal(operationsDeLEtape(plan, "inconnue"), null);
  const magasin = { inscription: { version: 2, nouveau: true }, connaissances: { "auto.pec": { valeur: "Jamais Miya", source: "opticien", date: "d" } } };
  const g = gardeMission(operationsDeLEtape(plan, "act-pec")!, magasin, "totale", "manuel", "Demander la prise en charge");
  assert.equal(g.creer, false);
  assert.match(g.message ?? "", /Je ne lance pas « Demander la prise en charge »/);
  assert.equal(gardeMission(operationsDeLEtape(plan, "act-fact")!, magasin, "totale", "manuel").creer, true);
});

// ---------------------------------------------------------------- Parcours bloqué : recalcul
const ancien: PlanProcessus = {
  id: "p", titre: "Lunettes avec PEC", version: "2026-12-01", site: null,
  etapes: [
    { texte: "Préparer le dossier", mode: "obligatoire" },
    { texte: "Demander la prise en charge", mode: "obligatoire", blocage: "Méthode compatible ou accès manquant." },
    { texte: "Suivre la demande", mode: "obligatoire" },
  ],
};
test("recalcul du parcours : l'étape déjà confirmée garde son identifiant, le blocage levé disparaît", () => {
  const [premiere] = etapesSuivies(DOSSIER, ancien);
  const faites = new Set([premiere.id]);
  // La créatrice a modifié le parcours depuis : nouvelle version, plus de blocage
  const nouveau: PlanProcessus = { ...ancien, version: "2026-12-19", etapes: ancien.etapes.map((e) => ({ texte: e.texte, mode: e.mode })) };
  const r = planRecalcule(ancien, nouveau, DOSSIER, faites);
  assert.ok(r.plan);
  assert.equal(r.plan.version, ancien.version, "la version de l'ancien plan est gardée");
  const etapes = etapesSuivies(DOSSIER, r.plan);
  assert.equal(etapes[0].id, premiere.id, "l'étape confirmée reste confirmée");
  assert.ok(!etapes.some((e) => e.blocage));
  assert.match(bilanRecalcul(DOSSIER, r.plan, faites), /plus aucun blocage/);
  assert.match(bilanRecalcul(DOSSIER, ancien, faites), /reste bloqué à « Demander la prise en charge » : Méthode compatible/);
});
test("recalcul du parcours : rien n'est remplacé si une étape déjà faite disparaîtrait", () => {
  const [premiere] = etapesSuivies(DOSSIER, ancien);
  const nouveau: PlanProcessus = { ...ancien, etapes: [{ texte: "Autre chose", mode: "obligatoire" }] };
  const r = planRecalcule(ancien, nouveau, DOSSIER, new Set([premiere.id]));
  assert.deepEqual(r.perdues, ["Préparer le dossier"]);
  assert.equal(r.plan, undefined);
});
test("informations du moment : celles du départ d'abord, complétées par les champs du dossier remplis depuis", () => {
  const infos = informationsDuMoment({ mutuelle: "Harmonie", plateforme: "" }, { plateforme: "Almerys", mutuelle: "Autre", vente: { x: 1 }, vide: " " });
  assert.deepEqual(infos, { mutuelle: "Harmonie", plateforme: "Almerys" });
  assert.deepEqual(informationsDuMoment(null, null), {});
});

// ---------------------------------------------------------------- 6. Jamais deux fois la même opération
test("même opération : la mission en cours du même parcours, du même type ou de la même opération est rendue", () => {
  const missions = [
    { id: "m1", type: "executer_savoir_faire", statut: "besoin_humain", donnees: { savoir_faire_id: PARCOURS.vente_pec } },
    { id: "m2", type: "archiver_document", statut: "en_attente" },
    { id: "m3", type: "facturer_logiciel", statut: "terminee" },
  ];
  assert.equal(missionMemeOperation(missions, { type: "executer_savoir_faire", savoirFaireId: PARCOURS.vente_pec }), "m1");
  // Une demande de PEC par l'assistant pendant qu'un parcours de PEC est en cours : même opération
  assert.equal(missionMemeOperation(missions, { type: "dossier_pec_complet" }), "m1");
  assert.equal(missionMemeOperation(missions, { type: "envoyer_pec" }), "m1");
  // Mission terminée : une nouvelle facture peut partir ; l'archivage n'est jamais bloqué
  assert.equal(missionMemeOperation(missions, { type: "facturer_logiciel" }), null);
  assert.equal(missionMemeOperation(missions, { type: "archiver_document" }), null);
  // Parcours différent, opération différente
  assert.equal(missionMemeOperation(missions, { type: "executer_savoir_faire", savoirFaireId: PARCOURS.facturer }), null);
  assert.equal(missionMemeOperation([{ id: "x", type: "envoyer_pec", statut: "annulee" }], { type: "envoyer_pec" }), null);
  assert.match(messageDejaEnCours("Facturer"), /« Facturer » est déjà en cours sur ce dossier/);
});
test("commande de verres : une seconde paire chez un autre verrier n'est pas un doublon, la même commande si", () => {
  const essilor = [{ id: "c1", type: "commander_verres", statut: "en_attente", donnees: { verrier: "Essilor", reference_commande: "R1" } }];
  assert.equal(missionMemeOperation(essilor, { type: "commander_verres", donnees: { verrier: "Hoya", reference_commande: "R2" } }), null);
  assert.equal(missionMemeOperation(essilor, { type: "commander_verres", donnees: { verrier: "essilor ", reference_commande: "R9" } }), null, "autre référence");
  assert.equal(missionMemeOperation(essilor, { type: "commander_verres", donnees: { verrier: "Essilor", reference_commande: "R1" } }), "c1");
  assert.equal(missionMemeOperation(essilor, { type: "commander_verres", donnees: { verrier: "Essilor" } }), "c1");
  assert.equal(missionMemeOperation(essilor, { type: "commander_verres" }), "c1", "commande inconnue : prudence, la mission en cours est rendue");
  // Le parcours « Commander les verres » en cours couvre toujours la commande
  const parcours = [{ id: "p1", type: "executer_savoir_faire", statut: "en_cours", donnees: { savoir_faire_id: PARCOURS.commander } }];
  assert.equal(missionMemeOperation(parcours, { type: "commander_verres", donnees: { verrier: "Hoya" } }), "p1");
});
test("demande déjà envoyée ou accordée : pas de nouvelle demande, et c'est dit", () => {
  assert.equal(pecDejaEnvoyee([{ statut: "refusee" }, { statut: "a_envoyer" }]), null);
  const p = pecDejaEnvoyee([{ statut: "refusee" }, { statut: "accordee", organisme: "Harmonie", numero_pec: "A12" }]);
  assert.equal(p?.statut, "accordee");
  assert.match(messagePecDejaEnvoyee(p!), /déjà accordée pour ce dossier \(Harmonie, n° A12\) : je n'en crée pas une nouvelle/);
  assert.match(messagePecDejaEnvoyee({ statut: "envoyee" }), /déjà envoyée pour ce dossier : je n'en crée pas une nouvelle/);
});

// ---------------------------------------------------------------- 7. Un accord ne vaut pas commande
test("accord sans commande : le dossier reste au devis ; avec une référence de commande, il passe à « Commandé »", () => {
  assert.equal(preuveDeCommande({}), null);
  assert.equal(etapeCommandee("devis", { vente_suivi: { commandes: {} } }), null);
  assert.equal(etapeCommandee("devis", { vente_suivi: { commandes: { 1: { reference: "  ", confirmeeLe: "x" } } } }), null);
  const champs = { vente_suivi: { commandes: { 1: { reference: "CMD-42", confirmeeLe: "2026-12-20" } } } };
  assert.equal(preuveDeCommande(champs), "CMD-42");
  assert.equal(etapeCommandee("devis", champs), "commande");
  assert.equal(etapeCommandee("facture", champs), null, "un dossier plus avancé ne recule pas");
  const ligne = ligneAccord({ organisme: "Harmonie", numero: "A12", montant: "250" }, false, "devis");
  assert.match(ligne, /^Accord reçu : prise en charge Harmonie — n° A12 — 250 € accordés\./);
  assert.match(ligne, /Un accord ne vaut pas commande : le dossier reste au devis/);
  assert.match(ligneAccord({ organisme: "Harmonie" }, true, "devis"), /le dossier passe à « Commandé »/);
  assert.equal(ligneAccord({ organisme: "Harmonie" }, false, "facture"), "Accord reçu : prise en charge Harmonie.");
});

// ---------------------------------------------------------------- 8. Reprise prudente
test("reprise : l'état réel d'abord, jamais un dépôt incertain recommencé ; le bloc n'est ajouté qu'une fois", () => {
  const i = instructionsDeReprise("Exécute la tâche « PEC ».");
  assert.ok(i.startsWith(ENTETE_REPRISE));
  assert.match(i, /consulte d'abord l'état réel sur le logiciel ou le site/);
  assert.match(i, /Ne recommence jamais un envoi, un dépôt, une commande ou une validation dont le résultat est incertain/);
  assert.ok(i.endsWith("Exécute la tâche « PEC »."));
  assert.equal(instructionsDeReprise(i), i);
  assert.equal(instructionsDeReprise(null), `${BLOC_REPRISE}\n\n`);
  assert.equal(estUneReprise({ statut: "a_valider", journal: [] }), false, "une mission à valider jamais lancée part normalement");
  assert.equal(estUneReprise({ statut: "a_valider", journal: [{ t: "x", texte: "a" }] }), true);
  assert.equal(estUneReprise({ statut: "echec" }), true);
  assert.equal(estUneReprise({ statut: "annulee", donnees: { reprise: { tours: 2 } } }), true);
  assert.equal(estUneReprise({ statut: "annulee" }), false);
});

// ---------------------------------------------------------------- 9. Identité du magasin
test("Mon magasin : seule la correction est reportée dans les réglages, tout le reste est gardé", () => {
  const parametres = {
    nom: "Look Optique Paris", siret: "111", adresse: "1 rue A", code_postal: "75001", ville: "Paris", logiciel: "MyEasy",
    connaissances: { "auto.pec": { valeur: "Miya prépare, je valide", source: "opticien", date: "2026-12-19" } },
    grilles: { Essilor: { x: 1 } }, inscription: { version: 2, nouveau: true },
  };
  const avant = { nom: "Look Optique Paris", siret: "111", adresse: "1 rue A\n75001 Paris", telephone: "", email: "a@b.fr" };
  const apres = { ...avant, siret: "222", adresse: "12 rue de la Paix, 75002 Paris", telephone: "0102030405" };
  const p = identiteDansParametres(parametres, avant, apres, "2026-12-20")!;
  assert.equal(p.siret, "222");
  assert.equal(p.telephone, "0102030405");
  assert.deepEqual([p.adresse, p.code_postal, p.ville], ["12 rue de la Paix", "75002", "Paris"]);
  assert.equal(p.nom, "Look Optique Paris");
  assert.equal(p.logiciel, "MyEasy");
  assert.deepEqual(p.connaissances, parametres.connaissances);
  assert.deepEqual(p.grilles, parametres.grilles);
  assert.deepEqual(p.inscription, parametres.inscription);
  assert.equal(identiteDansParametres(parametres, avant, { ...avant }, "2026-12-20"), null, "rien de changé : rien d'écrit");
  // Champ vidé : retiré, comme dans l'inscription ; adresse sans code postal : l'ancien code postal ne reste pas
  const vide = identiteDansParametres(parametres, avant, { ...avant, email: "", adresse: "Centre commercial" }, "2026-12-20")!;
  assert.equal("email" in vide, false);
  assert.equal(vide.adresse, "Centre commercial");
  assert.equal("code_postal" in vide || "ville" in vide, false);
  assert.deepEqual(decouperAdresse("3 bd Voltaire 75011 Paris"), { adresse: "3 bd Voltaire", code_postal: "75011", ville: "Paris" });
});
test("Mon magasin : le texte en clair lu par le robot reprend la correction, les mentions de facture n'y vont pas", () => {
  const catalogue = { logiciels: [], plateformes: [], mutuelles: [], verriers: [], champs: [] };
  const parametres = { nom: "Look Optique Paris", telephone: "0100000000", adresse: "1 rue A", code_postal: "75001", ville: "Paris" };
  // Comme dans majMagasin : toutes les valeurs du formulaire, mentions de facture comprises
  const avant: Record<string, string> = { telephone: "0100000000", mentions_facture: "" };
  const apres: Record<string, string> = { ...avant, telephone: "0611111111", mentions_facture: "IBAN FR76 0000" };
  const p = identiteDansParametres(parametres, avant, apres, "2026-12-20")!;
  // majMagasin refait « reglages_magasin » ainsi : la nouvelle valeur seulement, aucune trace de l'ancienne
  const clair = reglagesEnClair(catalogue, reponsesDepuis(p).reponses);
  assert.equal(clair["Votre magasin"]["Téléphone du magasin"], "0611111111");
  assert.equal(JSON.stringify(clair).includes("0100000000"), false);
  assert.equal("mentions_facture" in p, false, "l'IBAN ne part pas dans les réglages envoyés à chaque mission");
  const iban: Record<string, string> = { ...avant, mentions_facture: "IBAN" };
  assert.equal(identiteDansParametres(parametres, avant, iban, "d"), null);
});

// ---------------------------------------------------------------- (A) Preuve de dépôt écrite par le site
test("envoyée avec un numéro : « Envoyé », preuve de type numéro ; sans numéro : « Envoi à vérifier », aucune preuve", () => {
  const avant = { numero_adherent: "998", organisme: "Harmonie", preuve_ancienne: 1 };
  const avec = detailsApresEnvoi(avant, " DEP-77 ", "2026-12-20T10:00:00.000Z");
  assert.deepEqual(avec, { ...avant, etat_envoi: "envoye", preuve: { type: "numero", valeur: "DEP-77", date: "2026-12-20T10:00:00.000Z" } });
  assert.equal(etatEnvoi({ statut: "envoyee", details: avec }).libelle, "Envoyé");
  assert.equal(preuveDeDepot({ preuve: avec.preuve, numero_pec: null })?.valeur, "DEP-77");
  const sans = detailsApresEnvoi(avant, "", "2026-12-20T10:00:00.000Z");
  assert.deepEqual(sans, { ...avant, etat_envoi: "envoye" });
  assert.equal(etatEnvoi({ statut: "envoyee", details: sans }).libelle, "Envoi à vérifier");
  // Le même numéro renvoyé garde la date de la première preuve ; une autre preuve existante n'est jamais effacée
  assert.equal((detailsApresEnvoi(avec, "DEP-77", "2027-01-05T00:00:00.000Z").preuve as { date: string }).date, "2026-12-20T10:00:00.000Z");
  const capture = { preuve: { type: "capture", valeur: "c.png", date: "2026-12-19" } };
  assert.deepEqual(detailsApresEnvoi(capture, null, "2026-12-20").preuve, capture.preuve);
  assert.deepEqual(detailsApresEnvoi(null, null, "d"), { etat_envoi: "envoye" });
});

// ---------------------------------------------------------------- 10. Conversation
test("conversation : annuler une PEC, une commande ou modifier une facture demande « Je confirme »", () => {
  assert.equal(operationSensible("Annule la PEC de Mme Dupont"), "annuler_pec");
  assert.equal(operationSensible("il faut annuler la prise en charge"), "annuler_pec");
  assert.equal(operationSensible("annulez la commande Essilor"), "annuler_commande");
  assert.equal(operationSensible("Corrige la facture F-2026-0012"), "modifier_facture");
  assert.equal(operationSensible("Le n° adhérent est 123"), null);
  assert.equal(operationSensible("Envoie la facture au client"), null);
  const r = { action: "consigne_mission", consigne: "annule la demande de prise en charge" };
  assert.equal(sensibleDeLaDecision("vas-y", r), "annuler_pec");
  assert.equal(sensibleDeLaDecision("ok", { action: "agent", agentId: "prise_en_charge", entrees: { operation: "Annulation de prise en charge" } }), "annuler_pec");
  assert.equal(sensibleDeLaDecision("relance", { action: "relancer_mission", typeMission: "annuler_pec" }), "annuler_pec");
  assert.equal(sensibleDeLaDecision("lance", { action: "tache_miya", tacheTitre: "Annuler une PEC" }), "annuler_pec");
  assert.equal(sensibleDeLaDecision("annule la PEC", { action: "aucune" }), null, "rien n'est fait : rien à confirmer");
  assert.equal(sensibleDeLaDecision("le n° adhérent est 123", { action: "consigne_mission", consigne: "n° adhérent 123" }), null);
  assert.match(messageConfirmation("modifier_facture"), /modifier une facture déjà émise\. Je n'ai rien fait\. .*« Je confirme »/);
});
test("conversation : la confirmation ne vaut que juste après la demande de Miya, et une seule fois", () => {
  const demande = { auteur: "ia", agent_id: AGENT_CONFIRMATION };
  const moi = { auteur: "opticien", agent_id: null };
  assert.equal(confirmationValide("Je confirme", [moi, demande]), true);
  assert.equal(confirmationValide("Oui, je confirme l'annulation", [moi, demande]), true);
  assert.equal(confirmationValide("ok", [moi, demande]), false, "« ok » n'est pas une confirmation explicite");
  // Deuxième « Je confirme » : il ne suit plus la demande de Miya
  assert.equal(confirmationValide("Je confirme", [moi, moi, demande]), false);
  assert.equal(confirmationValide("Je confirme", [moi, { auteur: "ia", agent_id: "commentaire" }, demande]), false);
  assert.equal(confirmationValide("Je confirme", [moi]), false);
});
test("« Où en est ma PEC ? » : le dernier résultat, rien n'est relancé", () => {
  assert.equal(questionSuiviPec("Où en est ma PEC ?"), true);
  assert.equal(questionSuiviPec("ou en est la prise en charge de Mme Dupont"), true);
  assert.equal(questionSuiviPec("Quel est le statut de la demande ?"), true);
  assert.equal(questionSuiviPec("Relance la PEC, où en est-elle ?"), false, "un ordre n'est pas une simple question");
  assert.equal(questionSuiviPec("Le n° adhérent est 123"), false);
  assert.equal(questionSuiviPec("Des nouvelles de la mutuelle ?"), true);
  assert.equal(questionSuiviPec("Où en est l'accord ?"), true);
  // Un message qui apporte une information n'est pas une question : il est lu et enregistré normalement
  assert.equal(questionSuiviPec("Statut de la demande : accordée, n° A123, 250 € accordés"), false);
  assert.equal(questionSuiviPec("Des nouvelles de la mutuelle : l'accord est arrivé, n° 12345"), false);
  assert.equal(questionSuiviPec("Etat de la PEC : refusée, motif devis incomplet"), false);
  assert.equal(questionSuiviPec("Statut : accord reçu de la mutuelle, n° 45879, 150 €"), false);
  assert.equal(questionSuiviPec("état de la demande accordée hier"), false, "sans forme de question");
  const t = reponseSuiviPec(
    { statut: "envoyee", organisme: "Harmonie", plateforme: "Almerys", numero_pec: null, montant_demande: 320, details: {}, updated_at: "2026-12-18T10:00:00Z" },
    { statut: "terminee", resultat: { resume: "Demande déposée sur Almerys." } },
  );
  assert.match(t, /^Dernier résultat enregistré pour la demande de prise en charge Harmonie \(Almerys\) : notée envoyée · Envoi à vérifier · demandé 320 €/);
  assert.match(t, /Mission de Miya : terminée — Demande déposée sur Almerys\./);
  assert.match(t, /Je n'ai rien relancé\.$/);
  assert.match(reponseSuiviPec({ statut: "accordee", numero_pec: "A1", montant_accorde: 250 }, null), /accordée · Accord reçu · n° A1 · accordé 250 €/);
  assert.match(reponseSuiviPec(null, null), /Aucune demande de prise en charge n'est enregistrée sur ce dossier\. Je ne lance rien/);
});
