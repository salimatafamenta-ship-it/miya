// Les factures que Miya doit envoyer elle-même (lib/envoi-par-miya.ts) : état, panne passagère, relance unique,
// accès manquant, consigne d'envoi seul. Noms et numéros inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  accesDuPortail, accesPourPortail, causePassagere, consigneDepot, detailsAvecPasDeposee, donneesAvecRelance, ENTETE_ENVOI_SEUL, etatEnvoi,
  factureHorsPortail, factureLaisseeAMiya, instructionsAvecDepot, relanceAutomatique, titreAccesManquant, titreVerification, venteGardeLEnvoi,
  type ContexteEtat, type MissionEnvoi,
} from "../lib/envoi-par-miya";
import { decisionClassement, type FactureAClasser } from "../lib/classement-portail";
import { BLOC_REPRISE } from "../lib/reprise-mission";
import { PARCOURS } from "../lib/departs";

const facture = (details: Record<string, unknown> = {}, autre: Partial<FactureAClasser> = {}): FactureAClasser => ({
  id: "f1", owner_id: "o1", dossier_id: "d1", numero: "F-900", statut: "emise", date_emission: "2026-12-01",
  details: { source: "logiciel", envoi_mutuelle: "a_faire", mission_id: "m1", ...details }, ...autre,
});
const mission = (autre: Partial<MissionEnvoi> = {}): MissionEnvoi => ({
  id: "m1", owner_id: "o1", dossier_id: "d1", statut: "echec", type: "executer_savoir_faire", savoir_faire_id: PARCOURS.facturer, titre: "Facturation",
  created_at: "2026-12-01T08:00:00Z", updated_at: "2026-12-01T09:00:00Z", ...autre,
});
const ctx = (autre: Partial<ContexteEtat> = {}): ContexteEtat => ({
  missions: [mission({ erreur: "Le site Plateforme Alpha est indisponible (erreur 503)." })],
  organisme: { nom: "Plateforme Alpha", fiche: "p:pa", genre: "plateforme" }, regle: null, acces: true, ...autre,
});

test("facture laissée à Miya : émise, envoi à faire, pas à déposer par l'opticien", () => {
  assert.equal(factureLaisseeAMiya(facture()), true);
  assert.equal(factureLaisseeAMiya(facture({ envoi_mutuelle: "envoyee" })), false);
  assert.equal(factureLaisseeAMiya(facture({ transmission: "portail_opticien" })), false);
  assert.equal(factureLaisseeAMiya(facture({}, { statut: "brouillon" })), false);
  assert.equal(factureLaisseeAMiya(facture({}, { statut: "payee" })), false);
  assert.equal(factureLaisseeAMiya(facture({}, { dossier_id: null })), false);
});

test("mission en échec : « À envoyer par Miya sur X » avec « Relancer l'envoi », jamais dans votre liste", () => {
  const e = etatEnvoi(facture(), ctx());
  assert.equal(e?.cas, "a_envoyer");
  assert.equal(e?.libelle, "À envoyer par Miya sur Plateforme Alpha");
  assert.equal(e?.bouton, "relancer");
  assert.equal(e?.action, "Miya doit envoyer la facture n° F-900 sur Plateforme Alpha.");
  // Une facture sans mission (faite à la main dans le logiciel) aussi
  assert.equal(etatEnvoi(facture({ mission_id: undefined }), ctx({ missions: [] }))?.cas, "a_envoyer");
});

test("mission au travail : « Miya s'en occupe », pas de bouton (pas de double mission)", () => {
  const e = etatEnvoi(facture(), ctx({ missions: [mission({ statut: "en_cours" })] }));
  assert.equal(e?.cas, "en_route");
  assert.equal(e?.bouton, null);
  assert.match(e?.detail ?? "", /Miya s'en occupe/);
  // Une nouvelle mission de facturation du dossier, relancée pour la déposer, compte aussi
  const relancee = mission({ id: "m2", statut: "en_attente", created_at: "2026-12-02T08:00:00Z", updated_at: "2026-12-02T08:00:00Z" });
  assert.equal(etatEnvoi(facture(), ctx({ missions: [mission({ statut: "terminee" }), relancee] }))?.cas, "en_route");
});

test("mission arrêtée qui attend l'opticien : « Miya attend votre réponse sur le dossier »", () => {
  for (const statut of ["besoin_humain", "attente_document", "en_pause", "pause_budget", "prise_en_main", "a_valider"]) {
    const e = etatEnvoi(facture(), ctx({ missions: [mission({ statut })] }));
    assert.equal(e?.cas, "attend_opticien", statut);
    assert.equal(e?.mission?.id, "m1");
    assert.match(e?.detail ?? "", /Miya attend votre réponse sur le dossier/);
  }
  // Réglée par l'opticien (« C'est réglé ») : elle n'attend plus, la facture redevient à envoyer
  const reglee = mission({ statut: "besoin_humain", reglee: { par: "opticien", le: "2026-12-02T10:00:00Z" } });
  assert.equal(etatEnvoi(facture(), ctx({ missions: [reglee] }))?.cas, "a_envoyer");
});

test("portail où l'opticien facture lui-même : rien ici, sauf la mission arrêtée qui bloque le classement", () => {
  const regle = { plateforme: "Plateforme Alpha", noms: ["Plateforme Alpha"], qui: "opticien" } as unknown as ContexteEtat["regle"];
  assert.equal(etatEnvoi(facture(), ctx({ regle })), null);
  assert.equal(etatEnvoi(facture(), ctx({ regle, missions: [mission({ statut: "en_cours" })] })), null);
  const e = etatEnvoi(facture(), ctx({ regle, missions: [mission({ statut: "besoin_humain" })] }));
  assert.equal(e?.cas, "attend_opticien");
  assert.equal(e?.libelle, "Miya attend votre réponse sur le dossier");
  // « Je m'en occupe » pour l'envoi des factures : la facture n'est pas à Miya
  assert.equal(etatEnvoi(facture(), ctx({ envoiParOpticien: true })), null);
});

test("mission qui dit avoir déposé : « à vérifier », jamais de relance ni de redépôt", () => {
  for (const etat_envoi of ["envoye", "envoi_a_verifier", "attente_verification"]) {
    const e = etatEnvoi(facture(), ctx({ missions: [mission({ statut: "terminee", etat_envoi })] }));
    assert.equal(e?.cas, "a_verifier", etat_envoi);
    assert.equal(e?.libelle, "Miya dit l'avoir déposée sur Plateforme Alpha : à vérifier");
    assert.equal(e?.bouton, null);
    assert.equal(relanceAutomatique(facture(), e, { acces: true }).relancer, false);
  }
  // Même en échec, même sur un portail où l'opticien facture lui-même
  const regle = { plateforme: "Plateforme Alpha", noms: [] } as unknown as ContexteEtat["regle"];
  assert.equal(etatEnvoi(facture(), ctx({ regle, missions: [mission({ etat_envoi: "envoi_a_verifier" })] }))?.cas, "a_verifier");
  assert.equal(titreVerification("F-900", "Plateforme Alpha"), "Vérifier sur Plateforme Alpha que la facture n° F-900 est bien déposée");
});

test("« Pas déposée » : la mission qui disait avoir déposé ne compte plus, la facture redevient à envoyer", () => {
  const f = facture({ envoi_miya: { verification: { resultat: "pas_deposee", le: "2026-12-03T10:00:00Z", mission: "m1" } } });
  const m = mission({ statut: "terminee", etat_envoi: "envoye" });
  assert.equal(etatEnvoi(f, ctx({ missions: [m] }))?.cas, "a_envoyer");
  // Une autre mission qui dit avoir déposé ensuite redevient à vérifier
  const autre = mission({ id: "m2", statut: "terminee", etat_envoi: "envoye", created_at: "2026-12-04T08:00:00Z", updated_at: "2026-12-04T09:00:00Z" });
  assert.equal(etatEnvoi(f, ctx({ missions: [m, autre] }))?.cas, "a_verifier");
  // Le classement aussi : la mission démentie ne bloque plus
  const regle = { plateforme: "Plateforme Alpha", noms: ["Plateforme Alpha"], qui: "opticien" } as never;
  assert.equal(decisionClassement(facture(), { missions: [m], regle }).classer, false);
  assert.equal(decisionClassement(f, { missions: [m], regle }).classer, true);
});

test("accès manquant : « accès à ajouter », pas de relance automatique", () => {
  const e = etatEnvoi(facture(), ctx({ acces: false }));
  assert.equal(e?.cas, "acces_manquant");
  assert.equal(e?.libelle, "À envoyer par Miya sur Plateforme Alpha : accès à ajouter");
  assert.equal(relanceAutomatique(facture(), e, { acces: false }).relancer, false);
  assert.equal(titreAccesManquant("Plateforme Alpha"), "Ajouter l'accès Plateforme Alpha dans Sites & accès");
  // L'accès ajouté : l'état redevient normal et la relance automatique est permise (une fois)
  const apres = etatEnvoi(facture(), ctx({ acces: true }));
  assert.equal(apres?.cas, "a_envoyer");
  assert.equal(relanceAutomatique(facture(), apres, { acces: true }).relancer, true);
});

test("accès au portail : par la fiche, le nom ou l'adresse ; « Je ne l'utilise pas », e-mail et télétransmission", () => {
  const org = { nom: "Plateforme Alpha", fiche: "p:pa", genre: "plateforme" as const };
  assert.equal(accesPourPortail([], org), false);
  assert.equal(accesPourPortail([{ id: "a1", nom: "Plateforme Alpha", type: "plateforme" }], org), true);
  assert.equal(accesPourPortail([{ id: "a1", nom: "Mon compte", url: "https://plateforme-alpha.example/connexion", type: "plateforme" }], org), true);
  assert.equal(accesPourPortail([{ id: "a1", nom: "Plateforme Alpha", type: "plateforme", indisponible: true }], org), false);
  assert.equal(accesPourPortail([{ id: "a1", nom: "Plateforme Alpha", type: "logiciel" }], org), false);
  assert.equal(accesPourPortail(null, org), null);
  // Pas besoin d'accès : facture envoyée par e-mail ou par télétransmission
  assert.equal(accesPourPortail([], org, { "plateforme-plateforme-alpha.reglement": "Par e-mail" }), true);
  assert.equal(accesPourPortail([], org, { "plateforme-plateforme-alpha.reglement": "Télétransmission depuis mon logiciel" }), true);
  // Portail inconnu : rien n'est affirmé ni réclamé (pas de relance d'office)
  assert.equal(accesPourPortail([], null), null);
  assert.equal(accesPourPortail([], { nom: "Je ne sais pas", fiche: null, genre: "mutuelle" }), null);
  // « Je ne l'utilise pas » : l'accès existe, le motif le dit
  assert.deepEqual(accesDuPortail([{ id: "a1", nom: "Plateforme Alpha", type: "plateforme", indisponible: true }], org), { acces: false, motif: "non_utilise" });
  assert.deepEqual(accesDuPortail([], org), { acces: false, motif: "absent" });
});

test("accès d'une mutuelle : réclamé seulement si elle passe « Par son site, en direct » (comme les sites du dossier)", () => {
  const mut = { nom: "Mutuelle Une", fiche: "m:ma", genre: "mutuelle" as const };
  // Pas de réponse, ou « Par une plateforme » / « Selon la carte du client » : elle passe peut-être par une plateforme
  assert.equal(accesPourPortail([], mut), null);
  assert.equal(accesPourPortail([], mut, { "plateforme-mutuelle-une.passage": "Par une plateforme" }), null);
  assert.equal(accesPourPortail([], mut, { "plateforme-mutuelle-une.passage": "Selon la carte du client" }), null);
  // « Par son site, en direct » sans accès : à ajouter ; avec son accès : oui
  assert.equal(accesPourPortail([], mut, { "plateforme-mutuelle-une.passage": "Par son site, en direct" }), false);
  assert.equal(accesPourPortail([{ id: "a1", nom: "Mutuelle Une", type: "mutuelle" }], mut), true);
  // Rien d'affirmé : ni « accès à ajouter », ni relance d'office ; le bouton reste
  const e = etatEnvoi(facture(), ctx({ organisme: mut, acces: null }));
  assert.equal(e?.cas, "a_envoyer");
  assert.equal(relanceAutomatique(facture(), e, { acces: null }).relancer, false);
});

test("facture de ce site envoyée par télétransmission ou par e-mail : pas « À envoyer par Miya sur X », pas de relance", () => {
  const org = { nom: "Plateforme Alpha", fiche: "p:pa", genre: "plateforme" as const };
  const tele = { "plateforme-plateforme-alpha.reglement": "Par télétransmission depuis mon logiciel" };
  assert.equal(factureHorsPortail(org, tele), true);
  assert.equal(factureHorsPortail(org, { "plateforme-plateforme-alpha.reglement": "Par e-mail" }), true);
  assert.equal(factureHorsPortail(org, {}), false);
  assert.equal(factureHorsPortail(null, tele), false);
  const e = etatEnvoi(facture(), ctx({ horsPortail: true, missions: [mission({ erreur: "Timeout" })] }));
  assert.equal(e, null);
  assert.equal(relanceAutomatique(facture(), e, { acces: true }).relancer, false);
});

test("« Je m'en occupe » pour la transmission à la mutuelle, choisi pour cette vente : la facture n'est pas à Miya", () => {
  const jamais = { autorisations: [{ operation: "auto.envoi_facture", decision: "jamais" }] };
  assert.equal(venteGardeLEnvoi(jamais, []), true);
  assert.equal(venteGardeLEnvoi({ autorisations: [{ operation: "auto.envoi_facture", decision: "seule" }] }, []), false);
  assert.equal(venteGardeLEnvoi(undefined, [mission({ vente_autorisations: jamais.autorisations })]), true);
  // Une autre mission (pas une facturation) ne compte pas
  assert.equal(venteGardeLEnvoi(undefined, [mission({ savoir_faire_id: PARCOURS.vente_pec, titre: "Demande de prise en charge", vente_autorisations: jamais.autorisations })]), false);
  assert.equal(etatEnvoi(facture(), ctx({ envoiParOpticien: venteGardeLEnvoi(jamais, []) })), null);
});

test("« Je ne l'utilise pas » pour le portail : la réponse à changer, pas un accès à ajouter", () => {
  const e = etatEnvoi(facture(), ctx({ acces: false, accesMotif: "non_utilise" }));
  assert.equal(e?.cas, "acces_manquant");
  assert.equal(e?.libelle, "À envoyer par Miya sur Plateforme Alpha : accès indiqué non utilisé");
  assert.match(e?.detail ?? "", /« Je ne l'utilise pas » : changez cette réponse dans « Mes outils »/);
  assert.doesNotMatch(e?.detail ?? "", /Ajoutez l'accès/);
});

test("préparée sans envoyer : « Préparée par Miya, pas encore envoyée » avec « Envoyer », pas de relance", () => {
  const m = mission({ statut: "terminee", sans_envoi: true, etat_envoi: "prepare" });
  const e = etatEnvoi(facture(), ctx({ missions: [m] }));
  assert.equal(e?.cas, "preparee");
  assert.equal(e?.libelle, "Préparée par Miya, pas encore envoyée");
  assert.equal(e?.bouton, "envoyer");
  assert.equal(relanceAutomatique(facture(), e, { acces: true }).relancer, false);
  // « Envoyer » déjà cliqué : plus de bouton « Envoyer », la facture reste à envoyer par Miya
  const accorde = mission({ statut: "terminee", sans_envoi: true, envoi_accorde: { le: "2026-12-02" } });
  assert.equal(etatEnvoi(facture(), ctx({ missions: [accorde] }))?.cas, "a_envoyer");
});

test("cause passagère : site indisponible, délai, réseau, robot redémarré ; jamais CAPTCHA, accès, budget, refus", () => {
  const passe = (erreur: string, statut = "echec") => causePassagere({ statut, erreur });
  assert.equal(passe("Le site est indisponible pour maintenance"), true);
  assert.equal(passe("page.goto: Timeout 30000ms exceeded"), true);
  assert.equal(passe("net::ERR_CONNECTION_RESET at https://portail.example"), true);
  assert.equal(passe("Erreur 503 Service Unavailable"), true);
  assert.equal(passe("Target page, context or browser has been closed"), true);
  assert.equal(passe("Le robot a redémarré pendant la mission"), true);
  assert.equal(passe("Coupure réseau pendant l'envoi"), true);
  assert.equal(passe("Le site demande un CAPTCHA"), false);
  assert.equal(passe("Le site ne répond pas : mot de passe refusé"), false);
  assert.equal(passe("Ajoutez l'accès Plateforme Alpha dans « Sites & accès »"), false);
  assert.equal(passe("Service Miya momentanément indisponible"), false);
  assert.equal(passe("Budget de la mission atteint, délai dépassé"), false);
  assert.equal(passe("Facture déjà déposée, timeout ensuite"), false);
  assert.equal(passe("Le numéro d'adhérent est faux"), false);
  assert.equal(passe(""), false);
  // Jamais une mission annulée (arrêtée par l'opticien) ou qui attend quelqu'un
  assert.equal(passe("Le site est indisponible", "annulee"), false);
  assert.equal(passe("Le site est indisponible", "besoin_humain"), false);
  assert.equal(causePassagere({ statut: "echec", raison: "Délai dépassé sur le portail" }), true);
});

test("relance automatique : une seule fois, mission en échec pour une panne passagère seulement", () => {
  const f = facture();
  const e = etatEnvoi(f, ctx());
  const d = relanceAutomatique(f, e, { acces: true });
  assert.equal(d.relancer, true);
  // Déjà relancée une fois (trace sur la facture, ou sur la mission)
  const deja = facture({ envoi_miya: { relance_auto: { le: "2026-12-02T10:00:00Z", mission: "m1" } } });
  assert.equal(relanceAutomatique(deja, etatEnvoi(deja, ctx()), { acces: true }).relancer, false);
  const tracee = ctx({ missions: [mission({ erreur: "Timeout", relance_envoi: { auto: true } })] });
  assert.equal(relanceAutomatique(f, etatEnvoi(f, tracee), { acces: true }).relancer, false);
  // Arrêtée par l'opticien, ou réglée par lui
  const annulee = ctx({ missions: [mission({ statut: "annulee", erreur: "Timeout" })] });
  assert.equal(relanceAutomatique(f, etatEnvoi(f, annulee), { acces: true }).relancer, false);
  const reglee = ctx({ missions: [mission({ erreur: "Timeout", reglee: { par: "opticien", le: "2026-12-02T10:00:00Z" } })] });
  assert.equal(relanceAutomatique(f, etatEnvoi(f, reglee), { acces: true }).relancer, false);
  // Un envoi peut-être parti : vérification demandée, ou geste d'envoi déjà fait
  const verif = ctx({ missions: [mission({ erreur: "Timeout", reprise: { attente_verification: true } })] });
  assert.equal(relanceAutomatique(f, etatEnvoi(f, verif), { acces: true }).relancer, false);
  const geste = ctx({ missions: [mission({ erreur: "Timeout", gestes_faits: [{ operations: ["auto.envoi_facture"], le: "x" }] })] });
  assert.equal(relanceAutomatique(f, etatEnvoi(f, geste), { acces: true }).relancer, false);
  // Arrêt qui n'est pas une panne, mission terminée, accès illisible, facture plus à envoyer
  const captcha = ctx({ missions: [mission({ erreur: "CAPTCHA demandé par le site" })] });
  assert.equal(relanceAutomatique(f, etatEnvoi(f, captcha), { acces: true }).relancer, false);
  const terminee = ctx({ missions: [mission({ statut: "terminee" })] });
  assert.equal(relanceAutomatique(f, etatEnvoi(f, terminee), { acces: true }).relancer, false);
  assert.equal(relanceAutomatique(f, e, { acces: null }).relancer, false);
  const envoyee = facture({ envoi_mutuelle: "envoyee" });
  assert.equal(relanceAutomatique(envoyee, etatEnvoi(envoyee, ctx()), { acces: true }).relancer, false);
});

test("consigne pour le robot : la facture existe déjà, il reste à la déposer, une seule fois, après la reprise", () => {
  const c = consigneDepot("F-900", "Plateforme Alpha");
  assert.match(c, /ne refais jamais de facture/);
  assert.match(c, /La facture n° F-900 existe déjà : il reste à la déposer sur Plateforme Alpha/);
  const une = instructionsAvecDepot("Procédure de facturation", "F-900", "Plateforme Alpha");
  const deux = instructionsAvecDepot(une, "F-900", "Plateforme Alpha");
  assert.equal(deux, une);
  assert.equal(deux.split(ENTETE_ENVOI_SEUL).length, 2);
  assert.match(deux, /Procédure de facturation$/);
  // Le bloc de reprise prudente reste en tête
  const reprise = instructionsAvecDepot(`${BLOC_REPRISE}\n\nProcédure de facturation`, "F-900", "Plateforme Alpha");
  assert.ok(reprise.startsWith(BLOC_REPRISE));
  assert.equal(reprise.split(ENTETE_ENVOI_SEUL).length, 2);
  assert.match(reprise, /Procédure de facturation$/);
});

test("trace de relance sur la mission : fusionnée, la relance automatique reste marquée", () => {
  const d = donneesAvecRelance({ vente: { mode: "x" } }, { le: "2026-12-02T10:00:00Z", par: "miya", facture: "f1", portail: "Plateforme Alpha" });
  assert.deepEqual(d.vente, { mode: "x" });
  assert.deepEqual(d.relance_envoi, { le: "2026-12-02T10:00:00Z", par: "miya", facture: "f1", portail: "Plateforme Alpha", auto: true });
  const ensuite = donneesAvecRelance(d, { le: "2026-12-03T10:00:00Z", par: "opticien", facture: "f1", portail: null });
  assert.equal((ensuite.relance_envoi as { auto?: boolean }).auto, true);
  assert.equal((ensuite.relance_envoi as { par?: string }).par, "opticien");
});

test("« Envoyer » d'une facture préparée déjà faite dans le logiciel : la mission repart pour la déposer seulement", async () => {
  const { evaluerEnvoi, traceDEnvoi } = await import("../lib/envoi-apres-preparation");
  const parametres = { connaissances: { "auto.facture": { valeur: "Miya prépare, je valide" }, "auto.envoi_facture": { valeur: "Miya prépare, je valide" } } };
  const m = { id: "m1", statut: "terminee", type: "executer_savoir_faire", titre: "Facturation", dossier_id: "d1", updated_at: "2026-12-20T10:00:00Z",
    instructions: "Procédure", donnees: { savoir_faire_id: PARCOURS.facturer, sans_envoi: true }, resultat: { succes: true, numero: "F-900", etat_envoi: "prepare" } };
  const c = { parametres, autonomie: null, pecs: [], facturesEmises: 1, facturesBrouillon: [], missionsDossier: [] };
  // Sans le n° de la facture à envoyer : refusé comme avant (une facture est émise, le n° noté passe pour un dépôt)
  assert.equal(evaluerEnvoi(m, c).cas, "bloque");
  // La facture déjà faite que Miya doit envoyer : la mission peut repartir, son n° n'est pas pris pour un dépôt
  const pret = evaluerEnvoi(m, { ...c, envoiSeul: "F-900" });
  assert.equal(pret.cas, "pret");
  // La facture et la vente sont déjà faites : ni affichées dans « Ce que Miya fera », ni validées par le clic
  const ops = pret.cas === "pret" ? pret.lignes.map((l) => l.operation) : [];
  assert.ok(!ops.includes("auto.facture") && !ops.includes("auto.vente"));
  assert.ok(ops.includes("auto.envoi_facture"));
  assert.ok(pret.cas === "pret" && !pret.accordees.includes("auto.facture"));
  // « Je m'en occupe » pour l'envoi : Miya n'envoie pas (la facture faite ne masque pas ce choix)
  const moi = { connaissances: { ...parametres.connaissances, "auto.envoi_facture": { valeur: "Jamais Miya" } } };
  assert.equal(evaluerEnvoi(m, { ...c, parametres: moi, envoiSeul: "F-900" }).cas, "bloque");
  assert.equal(traceDEnvoi({ numero: "F-900" }, {}, "F-900"), null);
  assert.match(traceDEnvoi({ numero: "PEC-12" }, {}, "F-900") ?? "", /numéro de dépôt/);
  assert.equal(traceDEnvoi({}, { gestes_faits: [{ operations: ["auto.facture"], le: "x" }] }, "F-900"), null);
  assert.match(traceDEnvoi({}, { gestes_faits: [{ operations: ["auto.envoi_facture"], le: "x" }] }, "F-900") ?? "", /bouton d'envoi/);
  // Un envoi noté reste un envoi : jamais de redépôt
  assert.equal(evaluerEnvoi({ ...m, resultat: { etat_envoi: "envoye" } }, { ...c, envoiSeul: "F-900" }).cas, "bloque");
});

test("« Prochaine action » du dossier : « Miya doit envoyer la facture n° … sur X », après une question ou un arrêt", async () => {
  const { prochaineAction } = await import("../lib/fiche-dossier");
  const e = etatEnvoi(facture(), ctx());
  const a = prochaineAction({ envoiMiya: e?.action, etape: "facture", factures: [facture()] as never });
  assert.deepEqual(a, { texte: "Miya doit envoyer la facture n° F-900 sur Plateforme Alpha.", cible: "facturation" });
  assert.equal(prochaineAction({ question: "Quel verre ?", envoiMiya: e?.action }).cible, "conversation");
  // Sans état d'envoi : comme avant
  assert.equal(prochaineAction({ etape: "facture", factures: [facture()] as never }).texte, "Envoyer la facture n° F-900 à la mutuelle.");
  const acces = etatEnvoi(facture(), ctx({ acces: false }));
  assert.equal(prochaineAction({ envoiMiya: acces?.action }).texte, "Ajouter l'accès Plateforme Alpha dans « Sites & accès » pour la facture n° F-900.");
  const verif = etatEnvoi(facture(), ctx({ missions: [mission({ statut: "terminee", etat_envoi: "envoye" })] }));
  assert.equal(prochaineAction({ envoiMiya: verif?.action }).texte, "Vérifier sur Plateforme Alpha que la facture n° F-900 est bien déposée.");
});

test("« Pas déposée » puis relancée : si elle dit de nouveau avoir déposé, c'est de nouveau à vérifier (jamais de double dépôt)", () => {
  // Vérifiée « Pas déposée » le 2 décembre pour m1, qui disait avoir déposé le 1er
  const f = facture(detailsAvecPasDeposee({ source: "logiciel", envoi_mutuelle: "a_faire", mission_id: "m1" }, "m1", "2026-12-02T10:00:00Z"));
  const avant = mission({ statut: "echec", etat_envoi: "envoi_a_verifier", erreur: "Timeout 30000ms exceeded" });
  const e = etatEnvoi(f, ctx({ missions: [avant] }));
  assert.equal(e?.cas, "a_envoyer");
  // Jamais de relance d'office après « Pas déposée » : seulement à la demande de l'opticien
  assert.equal(relanceAutomatique(f, e, { acces: true }).relancer, false);
  // Relancée (même mission, même id) : elle a tourné depuis la vérification et dit de nouveau avoir déposé
  const termine = mission({ statut: "terminee", etat_envoi: "envoye", updated_at: "2026-12-05T09:00:00Z", relance_envoi: { par: "opticien", le: "2026-12-03T10:00:00Z" } });
  const apres = etatEnvoi(f, ctx({ missions: [termine] }));
  assert.equal(apres?.cas, "a_verifier");
  assert.equal(apres?.bouton, null);
  const echec = mission({ statut: "echec", etat_envoi: "envoi_a_verifier", resume: "Délai dépassé sur la page de confirmation", updated_at: "2026-12-05T09:00:00Z" });
  const e2 = etatEnvoi(f, ctx({ missions: [echec] }));
  assert.equal(e2?.cas, "a_verifier");
  assert.equal(relanceAutomatique(f, e2, { acces: true }).relancer, false);
  // Le classement aussi : ce nouveau dépôt annoncé bloque l'entrée dans la liste de l'opticien
  const regle = { plateforme: "Plateforme Alpha", noms: ["Plateforme Alpha"], qui: "opticien" } as never;
  assert.equal(decisionClassement(f, { missions: [avant], regle }).classer, true);
  assert.equal(decisionClassement(f, { missions: [termine], regle }).classer, false);
  // Deux missions démenties : chacune garde sa vérification (la seconde n'efface pas la première)
  const deux = detailsAvecPasDeposee(f.details, "m2", "2026-12-06T10:00:00Z");
  const m2 = mission({ id: "m2", statut: "terminee", etat_envoi: "envoye", created_at: "2026-12-04T08:00:00Z", updated_at: "2026-12-04T09:00:00Z" });
  const vieille = mission({ statut: "terminee", etat_envoi: "envoye", updated_at: "2026-12-01T09:00:00Z" });
  assert.equal(etatEnvoi(facture(deux), ctx({ missions: [vieille, m2] }))?.cas, "a_envoyer");
});

test("la sienne dit avoir déposé, une facturation lancée depuis échoue : toujours à vérifier, jamais relancée", () => {
  const m1 = mission({ statut: "terminee", etat_envoi: "envoye", updated_at: "2026-12-01T09:00:00Z" });
  const m2 = mission({ id: "m2", statut: "echec", erreur: "Timeout", created_at: "2026-12-02T08:00:00Z", updated_at: "2026-12-02T09:00:00Z" });
  const e = etatEnvoi(facture(), ctx({ missions: [m1, m2] }));
  assert.equal(e?.cas, "a_verifier");
  assert.equal(e?.mission?.id, "m1");
  assert.equal(relanceAutomatique(facture(), e, { acces: true }).relancer, false);
  // Une facturation plus récente qui dit avoir déposé, la sienne qui n'a rien dit : à vérifier aussi
  const m1Rien = mission({ statut: "terminee", updated_at: "2026-12-01T09:00:00Z" });
  const m2Dit = mission({ id: "m2", statut: "echec", etat_envoi: "envoi_a_verifier", created_at: "2026-12-02T08:00:00Z", updated_at: "2026-12-02T09:00:00Z" });
  assert.equal(etatEnvoi(facture(), ctx({ missions: [m1Rien, m2Dit] }))?.mission?.id, "m2");
  // Une facturation plus ancienne que la sienne (une autre vente) ne compte pas
  const ancienne = mission({ id: "m0", statut: "terminee", etat_envoi: "envoye", created_at: "2026-11-01T08:00:00Z", updated_at: "2026-11-01T09:00:00Z" });
  assert.equal(etatEnvoi(facture(), ctx({ missions: [ancienne, m1Rien] }))?.cas, "a_envoyer");
  // Le classement suit la même règle
  const regle = { plateforme: "Plateforme Alpha", noms: ["Plateforme Alpha"], qui: "opticien" } as never;
  assert.equal(decisionClassement(facture(), { missions: [m1Rien, m2Dit], regle }).classer, false);
});

test("cause passagère : une facture peut-être déjà sur le portail, ou un motif du dossier, n'en est jamais une", () => {
  const passe = (erreur: string) => causePassagere({ statut: "echec", erreur });
  for (const t of [
    "La facture a déjà été déposée sur le portail ; la page de confirmation n'a pas répondu (timeout).",
    "La facture existe déjà sur Plateforme Alpha. Délai dépassé à la fermeture.",
    "Doublon : facture déjà transmise. Erreur 503.",
    "La facture a déjà été envoyée, timeout",
    "Facture déjà présente sur le portail, puis coupure",
    "L'opticien n'est pas adhérent au réseau de soins pour ce bénéficiaire.",
    "Tiers payant indisponible pour ce bénéficiaire.",
    "Droits du bénéficiaire indisponibles sur ce contrat.",
    "La demande ne répond pas aux conditions de prise en charge.",
    "Réseau de soins non reconnu",
    "Robot arrêté : l'opticien a demandé l'arrêt.",
    "Délai d'attente de la réponse de l'opticien dépassé.",
    "Le patient est inconnu de la mutuelle ; navigation interrompue",
  ]) assert.equal(passe(t), false, t);
  // Les vraies pannes restent passagères
  for (const t of [
    "Le site est temporairement indisponible",
    "Le portail Plateforme Alpha est indisponible",
    "Le site ne répond pas",
    "Erreur réseau pendant le chargement",
    "Coupure réseau pendant l'envoi",
    "net::ERR_NETWORK_CHANGED",
  ]) assert.equal(passe(t), true, t);
});

test("préparée sans envoyer : « Prochaine action » courte, avec le libellé exact du bouton", async () => {
  const { prochaineAction } = await import("../lib/fiche-dossier");
  const e = etatEnvoi(facture({}, { numero: "F-949" }), ctx({ missions: [mission({ statut: "terminee", sans_envoi: true })], organisme: { nom: "Plateforme au nom assez long", fiche: null, genre: "plateforme" } }));
  assert.equal(e?.cas, "preparee");
  assert.ok((e?.action ?? "").length <= 90, e?.action);
  assert.equal(prochaineAction({ envoiMiya: e?.action }).texte, "Facture n° F-949 préparée par Miya : cliquez sur « C’est bon, envoyer ».");
  assert.match(e?.detail ?? "", /« C’est bon, envoyer »/);
});

test("« Envoyer » après « Préparer sans envoyer » : bloqué si une autre facturation du dossier dit avoir déposé", async () => {
  const { evaluerEnvoi } = await import("../lib/envoi-apres-preparation");
  const parametres = { connaissances: { "auto.facture": { valeur: "Miya prépare, je valide" }, "auto.envoi_facture": { valeur: "Miya prépare, je valide" } } };
  const m = { id: "m1", statut: "terminee", type: "executer_savoir_faire", titre: "Facturation", dossier_id: "d1", updated_at: "2026-12-20T10:00:00Z",
    instructions: "Procédure", donnees: { savoir_faire_id: PARCOURS.facturer, sans_envoi: true }, resultat: { succes: true, numero: "F-900", etat_envoi: "prepare" } };
  const autre = (statut: string, etat_envoi: string) => ({ id: "m2", type: "executer_savoir_faire", statut, titre: "Facturation", donnees: { savoir_faire_id: PARCOURS.facturer }, resultat: { etat_envoi } });
  const c = { parametres, autonomie: null, pecs: [], facturesEmises: 1, facturesBrouillon: [], envoiSeul: "F-900" };
  assert.equal(evaluerEnvoi(m, { ...c, missionsDossier: [] }).cas, "pret");
  for (const [statut, etat] of [["terminee", "envoi_a_verifier"], ["echec", "envoi_a_verifier"], ["terminee", "attente_verification"], ["echec", "envoye"]]) {
    const r = evaluerEnvoi(m, { ...c, missionsDossier: [autre(statut, etat)] });
    assert.equal(r.cas, "bloque", `${statut} ${etat}`);
    assert.match(r.cas === "bloque" ? r.raison : "", /dit avoir déjà déposé la facture/);
  }
  // Démentie par l'opticien (« Pas déposée ») : elle ne bloque plus
  assert.equal(evaluerEnvoi(m, { ...c, missionsDossier: [autre("echec", "envoi_a_verifier")], dementies: ["m2"] }).cas, "pret");
  // Une demande de prise en charge envoyée ne compte pas
  const pec = { id: "m3", type: "executer_savoir_faire", statut: "terminee", titre: "Demande de prise en charge", donnees: { savoir_faire_id: PARCOURS.vente_pec }, resultat: { etat_envoi: "envoye" } };
  assert.equal(evaluerEnvoi(m, { ...c, missionsDossier: [pec] }).cas, "pret");
});
