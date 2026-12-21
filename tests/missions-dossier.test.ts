import test from "node:test";
import assert from "node:assert/strict";
import { contexteDossier, lignePec, nomsDuDossier, venteDuDossier } from "../lib/contexte-dossier";
import { choisirAcces, choisirVersion, marquerNonUtilises, messageAccesManquant, reponsesDesFiches, siteNomme } from "../lib/versions-action";
import { gardeMission, instructionsSavoir, operationDuType, operationsDuSavoir } from "../lib/garde-mission";
import { PARCOURS } from "../lib/departs";
import { COUVERTURES, EQUIPEMENTS_VENTE, RESPONSABLES_VERRES } from "../lib/vente";
import { fusionnerReponsesDossier, reponsesTacheEnregistrees } from "../lib/formulaire-taches";

const rep = (valeur: string) => ({ valeur, source: "opticien", date: "2026-12-20" });

// ---------------------------------------------------------------- 1. Le dossier emporté par la mission
const vente = {
  equipement: EQUIPEMENTS_VENTE[0], couverture: COUVERTURES[1], plateforme: "Almerys",
  commande: { responsable: RESPONSABLES_VERRES[1] },
};
const dossier = {
  titre: "DUPONT Marie", type: "Lunettes", etape: "devis",
  champs: { mutuelle: "Harmonie Mutuelle", numero_pec: "PEC-778", monture: "Ray-Ban 5154", couleur: "", vente },
};

test("mission depuis un dossier : le robot reçoit le client, les champs, la mutuelle, la plateforme, la vente, la PEC et les pièces", () => {
  const t = contexteDossier({
    dossier,
    pec: { statut: "envoyee", numero_pec: "PEC-778", organisme: "Harmonie Mutuelle", plateforme: "Almerys", montant_demande: 320, updated_at: "2026-12-18T10:00:00Z" },
    pieces: [{ id: "d1", nom: "ordonnance.pdf" }, { id: "d2", nom: "carte-mutuelle.jpg" }],
  });
  assert.match(t, /^Client : DUPONT Marie/);
  assert.match(t, /Type de dossier : Lunettes/);
  assert.match(t, /Étape du dossier dans Miya : /);
  assert.match(t, /Mutuelle : Harmonie Mutuelle/);
  assert.match(t, /Plateforme de tiers payant : Almerys/);
  assert.match(t, /- N° PEC : PEC-778/);
  assert.match(t, /- Monture : Ray-Ban 5154/);
  assert.doesNotMatch(t, /Couleur/, "un champ vide n'est pas écrit");
  assert.match(t, /Choix de la vente : équipement Lunettes ; couverture Mutuelle avec tiers payant/);
  assert.match(t, /statut « envoyée », n° PEC-778/);
  assert.match(t, /montant demandé 320 €/);
  assert.match(t, /Ne refais pas cette demande/);
  assert.match(t, /ordonnance\.pdf ; carte-mutuelle\.jpg/);
});

test("mission depuis un dossier : un dossier sans vente ni pièce ne plante pas et rien n'est inventé", () => {
  const t = contexteDossier({ dossier: { titre: "MARTIN Paul", champs: null } });
  assert.match(t, /Client : MARTIN Paul/);
  assert.match(t, /Mutuelle : non indiquée dans le dossier/);
  assert.match(t, /Plateforme de tiers payant : non indiquée dans le dossier \(à lire sur la carte du client, sans en choisir une au hasard\)/);
  assert.match(t, /aucune pièce enregistrée/);
  assert.doesNotMatch(t, /Choix de la vente|Dernière demande/);
  assert.equal(venteDuDossier(null), undefined);
  assert.equal(lignePec(null), null);
});

test("mission depuis un dossier : les choix de la vente partent dans donnees.vente avec la mutuelle du dossier", () => {
  assert.deepEqual(venteDuDossier(dossier.champs), { ...vente, mutuelle: "Harmonie Mutuelle" });
});

test("noms du dossier : « Je ne sais pas » ne nomme rien, la mutuelle mise à la place de la plateforme non plus", () => {
  assert.deepEqual(nomsDuDossier({ mutuelle: "MCA", vente: { plateforme: "Je ne sais pas" } }), { plateformes: [], mutuelles: ["MCA"] });
  assert.deepEqual(nomsDuDossier({ mutuelle: "Groupama" }, { organisme: "Groupama", plateforme: "Groupama" }), { plateformes: [], mutuelles: ["Groupama"] });
  assert.deepEqual(nomsDuDossier({}, { organisme: "AXA", plateforme: "Almerys" }), { plateformes: ["Almerys"], mutuelles: ["AXA"] });
});

test("informations du départ : elles partent au robot, et la plateforme saisie choisit la version", () => {
  const champs = { parcours_points: { informations: { plateforme: "Almerys", "N° adhérent": "123", notes: "" } }, vente: { informations: { mutuelle: "MCA" } } };
  assert.deepEqual(nomsDuDossier(champs), { plateformes: ["Almerys"], mutuelles: ["MCA"] });
  const t = contexteDossier({ dossier: { titre: "DURAND Léa", champs } });
  assert.match(t, /Plateforme de tiers payant : Almerys/);
  assert.match(t, /Informations données au départ du parcours :\n- Plateforme : Almerys\n- N° adhérent : 123\n- Mutuelle : MCA/);
  assert.doesNotMatch(t, /Notes/, "une information vide n'est pas écrite");
  assert.doesNotMatch(contexteDossier({ dossier: { titre: "X", champs: {} } }), /Informations données au départ/);
  assert.deepEqual(nomsDuDossier({ parcours_points: { informations: { plateforme: "Je ne sais pas" } } }).plateformes, []);
});

test("dernière PEC : notée envoyée sans preuve, le robot lit « Envoi à vérifier », comme l'écran", () => {
  assert.match(lignePec({ statut: "envoyee", details: { etat_envoi: "envoye" } }) ?? "", /envoi « Envoi à vérifier »/);
  assert.match(lignePec({ statut: "envoyee", details: { etat_envoi: "envoye", preuve: { type: "numero", valeur: "D1", date: "2026-12-20" } } }) ?? "", /envoi « Envoyé »/);
});

test("dernière PEC : l'état de l'envoi est dit, un envoi à vérifier ne se refait pas", () => {
  const l = lignePec({ statut: "a_envoyer", details: { etat_envoi: "envoi_a_verifier" } }) ?? "";
  assert.match(l, /envoi « Envoi à vérifier »/);
  assert.match(l, /Ne refais pas cette demande/);
  assert.doesNotMatch(lignePec({ statut: "a_envoyer", details: { etat_envoi: "prepare" } }) ?? "", /Ne refais pas/);
});

// ---------------------------------------------------------------- 2. Une seule recherche d'accès
const acces = [
  { id: "a1", nom: "Almerys", type: "portail_mutuelle" },
  { id: "a2", nom: "Myeasy optic", type: "logiciel" },
  { id: "a3", nom: "Viamedis", type: "portail_mutuelle" },
  { id: "a4", nom: "Essilor", type: "verrier" },
];

test("accès : le site nommé est trouvé par son nom, sans tenir compte de l'écriture", () => {
  assert.equal(choisirAcces(acces, { site: "MyEasy" }).acces?.id, "a2");
  assert.equal(choisirAcces(acces, { site: "almerys.com" }).acces?.id, "a1");
  assert.equal(choisirAcces(acces, { type: "portail_mutuelle", site: "Viamedis" }).acces?.id, "a3");
});

test("accès : sans site, le logiciel du magasin, jamais un portail ni un fournisseur au hasard", () => {
  assert.deepEqual(choisirAcces(acces, { site: "" }), { acces: acces[1], motif: "logiciel" });
  assert.deepEqual(choisirAcces(acces, { site: "Je ne sais pas" }), { acces: acces[1], motif: "logiciel" });
  const sansLogiciel = acces.filter((a) => a.type !== "logiciel");
  assert.deepEqual(choisirAcces(sansLogiciel, { site: null }), { acces: null, motif: "absent" });
  // Un seul portail enregistré et une plateforme inconnue : il n'est pas pris
  assert.deepEqual(choisirAcces([acces[0]], { type: "portail_mutuelle", site: "tiers payant" }), { acces: null, motif: "absent" });
  assert.deepEqual(choisirAcces([acces[3]], { type: "verrier", site: "" }), { acces: null, motif: "absent" });
  // Un site nommé absent ne retombe pas sur un autre site
  assert.deepEqual(choisirAcces(acces, { type: "portail_mutuelle", site: "SP Santé" }), { acces: null, motif: "absent" });
});

test("accès : un site que le magasin dit ne pas utiliser n'est jamais pris, le logiciel reste disponible", () => {
  const reponses = reponsesDesFiches({ "plateforme-almerys.canal": rep("Je ne l'utilise pas"), "auto.pec": rep("Miya le fait seule"), "verrier-essilor.canal": rep("Je ne commande pas chez eux") });
  assert.deepEqual(Object.keys(reponses), ["plateforme-almerys.canal", "verrier-essilor.canal"]);
  const liste = marquerNonUtilises(acces, reponses);
  assert.deepEqual(choisirAcces(liste, { site: "Almerys" }), { acces: null, motif: "indisponible" });
  assert.deepEqual(choisirAcces(liste, { type: "verrier", site: "Essilor" }), { acces: null, motif: "indisponible" });
  assert.equal(choisirAcces(liste, { site: "" }).acces?.id, "a2");
  assert.equal(choisirAcces(liste, { site: "Viamedis" }).acces?.id, "a3");
});

test("accès : l'opticien lit ce qu'il doit ajouter ou vérifier dans « Sites et accès »", () => {
  assert.match(messageAccesManquant("Suivre la demande", "SP Santé", "absent"), /il me manque votre accès à « SP Santé »\. Ajoutez-le dans « Sites et accès »/);
  assert.match(messageAccesManquant("Contrôler les PEC", "", "absent"), /il me manque votre accès à votre logiciel/);
  assert.match(messageAccesManquant("Suivre la demande", "Almerys", "indisponible"), /non utilisé ou suspendu.*« Sites et accès »/);
  assert.equal(siteNomme("Autre"), false);
  assert.equal(siteNomme("Almerys"), true);
});

// ---------------------------------------------------------------- 3. La version d'une action
const v = (methode_id: string, plateforme: string, fiche: string | null = null) => ({ competence_id: "pec", methode_id, magasin_id: null, plateforme, fiche });
const versions = [v("alm", "Almerys", "p:1"), v("via", "Viamedis", "p:2"), v("mca", "MCA", "m:3"), v("mye", "MyEasy", "f:4"), v("vide", "Actil", "p:5")];
const pleine = (id: string) => id !== "vide";
const base = { plateformes: [] as string[], acces: ["Almerys", "Myeasy optic"], logiciels: ["Myeasy optic"], siteAction: null };

test("version : une plateforme n'est jamais choisie parce qu'un compte y existe", () => {
  const c = choisirVersion(versions, "pec", "look", { ...base, logiciels: [] }, pleine);
  assert.equal(c.version, null);
  // Seul le logiciel du magasin sert de repli quand rien n'est nommé
  assert.equal(choisirVersion(versions, "pec", "look", base, pleine).version?.methode_id, "mye");
  assert.equal(choisirVersion(versions, "pec", "look", base, pleine).raison, "logiciel");
  // Un accès « logiciel » qui porterait le nom d'une plateforme ne la fait pas choisir
  assert.equal(choisirVersion(versions, "pec", "look", { ...base, logiciels: ["Almerys"] }, pleine).version, null);
});

test("version : la plateforme nommée par la vente, le dossier ou la carte est suivie", () => {
  const c = choisirVersion(versions, "pec", "look", { ...base, plateformes: ["Almerys"] }, pleine);
  assert.equal(c.version?.methode_id, "alm");
  assert.equal(c.raison, "nommee");
});

test("version : « Je ne l'utilise pas » l'écarte, la réponse portail / logiciel / e-mail choisit la méthode", () => {
  const avec = (canal: string) => choisirVersion(versions, "pec", "look", { ...base, plateformes: ["Almerys"], reponses: { "plateforme-almerys.canal": canal } }, pleine);
  assert.equal(avec("Sur son site (portail)").version?.methode_id, "alm");
  const nonUtilise = avec("Je ne l'utilise pas");
  assert.equal(nonUtilise.version, null);
  assert.match(nonUtilise.ecartees[0].motif, /ne l'utilise pas/);
  // Depuis le logiciel : la version du logiciel du magasin
  assert.equal(avec("Depuis mon logiciel (PEC électronique)").version?.methode_id, "mye");
  // Par e-mail : l'action reste telle qu'elle est écrite, le robot sait pourquoi
  const email = avec("Par email");
  assert.equal(email.version, null);
  assert.match(email.ecartees[0].motif, /par e-mail/);
});

test("version : pas de méthode de mutuelle en direct quand la carte prévoit une plateforme", () => {
  const c = choisirVersion(versions, "pec", "look", { ...base, plateformes: ["Almerys"], mutuelles: ["MCA"] }, pleine);
  assert.equal(c.version?.methode_id, "alm");
  // Mutuelle seule : sa version, sauf si le magasin a dit qu'elle passe par une plateforme
  assert.equal(choisirVersion(versions, "pec", "look", { ...base, mutuelles: ["MCA"] }, pleine).version?.methode_id, "mca");
  const parPlateforme = choisirVersion(versions, "pec", "look", {
    ...base, mutuelles: ["MCA"], reponses: { "plateforme-mca.passage": "Par une plateforme", "plateforme-mca.passage_plateforme": "Viamedis" },
  }, pleine);
  assert.equal(parPlateforme.version?.methode_id, "via");
  const selonCarte = choisirVersion(versions, "pec", "look", { ...base, mutuelles: ["MCA"], reponses: { "plateforme-mca.passage": "Selon la carte du client" } }, pleine);
  assert.equal(selonCarte.version, null);
  assert.match(selonCarte.ecartees[0].motif, /carte du client/);
});

test("version : une version nommée pas encore montrée laisse l'action telle qu'elle est écrite", () => {
  const c = choisirVersion(versions, "pec", "look", { ...base, plateformes: ["Actil"] }, pleine);
  assert.equal(c.version, null);
  assert.match(c.ecartees[0].motif, /à montrer/);
});

// ---------------------------------------------------------------- 4. Les autorisations à la création
const pilote = { logiciel: "MyEasy", connaissances: { "plateforme-almerys.canal": rep("Sur son site (portail)") } };
const nouveau = { inscription: { version: 2, nouveau: true } };

test("autorisations : le pilote (ancien compte, autonomie totale, sans réponse) garde exactement ses missions", () => {
  for (const origine of ["manuel", "vente", "planifie"] as const) {
    for (const id of [...Object.values(PARCOURS), "action-inconnue"]) {
      const g = gardeMission(operationsDuSavoir({ id }), pilote, "totale", origine, "Tâche");
      assert.deepEqual({ creer: g.creer, statut: g.statut, consignes: g.consignes }, { creer: true, statut: "en_attente", consignes: [] }, `${origine} ${id}`);
    }
  }
  for (const type of ["envoyer_pec", "dossier_pec_complet", "commander_verres", "facturer_logiciel", "annuler_pec"]) {
    const g = gardeMission({ principale: operationDuType(type), autres: [] }, pilote, "totale", "manuel");
    assert.equal(g.creer, true);
    assert.equal(g.principale?.decision, "seule");
    assert.deepEqual(g.consignes, []);
  }
  // Ses instructions restent mot pour mot celles d'avant
  const avant = "Exécute la tâche « T » en suivant exactement cette procédure apprise par le créateur de Miya :\nP\n" +
    "\nInformations données par l'opticien pour ce dossier :\nClient : X\n" +
    "Si une étape ne correspond pas à ce que tu vois à l'écran : signaler_blocage_technique si tu as cet outil, sinon demander_prise_en_main.";
  assert.equal(instructionsSavoir({ titre: "T", procedure: "P", contexte: "Client : X", source: "opticien", autorisations: [], methodes: [] }), avant);
});

test("autorisations : « Je m'en occupe » sur l'opération principale, pas de mission et l'opticien est prévenu", () => {
  const p = { ...nouveau, connaissances: { "auto.pec": rep("Jamais Miya") } };
  const g = gardeMission(operationsDuSavoir({ id: PARCOURS.vente_pec }), p, "totale", "vente", "Lunettes avec PEC");
  assert.equal(g.creer, false);
  assert.match(g.message ?? "", /Je ne lance pas « Lunettes avec PEC » : vous avez répondu « Je m’en occupe » pour « Envoyer une demande de prise en charge »/);
  assert.match(g.message ?? "", /Rien n'est parti/);
  // Ancienne mission d'assistant : même règle
  assert.equal(gardeMission({ principale: operationDuType("envoyer_pec"), autres: [] }, p, "totale", "manuel").creer, false);
  // Une opération secondaire interdite n'empêche pas la mission : elle est écrite comme interdite
  const q = { ...nouveau, connaissances: { "auto.pec": rep("Miya le fait seule"), "auto.commande": rep("Jamais Miya") } };
  const h = gardeMission(operationsDuSavoir({ id: PARCOURS.vente_pec }), q, "totale", "vente");
  assert.equal(h.creer, true);
  assert.ok(h.consignes.some((c) => /Commander les verres : interdit/.test(c)));
  assert.ok(h.consignes.some((c) => /Envoyer une demande de prise en charge : autorisé/.test(c)));
});

test("autorisations : « Miya prépare, je valide » prépare jusqu'au dernier écran ; planifiée, la mission attend le feu vert", () => {
  const p = { ...nouveau, connaissances: { "auto.facture": rep("Miya prépare, je valide") } };
  const g = gardeMission(operationsDuSavoir({ id: PARCOURS.facturer }), p, "totale", "manuel");
  assert.equal(g.statut, "en_attente");
  assert.ok(g.consignes.some((c) => /Facturer le dossier : prépare tout jusqu'au dernier écran/.test(c)));
  assert.ok(g.consignes.some((c) => /attendre_validation_humaine/.test(c)));
  assert.equal(gardeMission(operationsDuSavoir({ id: PARCOURS.facturer }), p, "totale", "planifie").statut, "a_valider");
  // Nouveau magasin sans réponse : rien n'est autorisé d'office
  const n = gardeMission(operationsDuSavoir({ declencheur: "pec" }), nouveau, "totale", "vente");
  assert.equal(n.principale?.decision, "valider");
  assert.ok(n.consignes.length > 0);
  // Ancien compte réglé sur « validation » : ses tâches planifiées attendent toujours le feu vert
  assert.equal(gardeMission(operationsDuSavoir({ id: PARCOURS.suivi_pec }), {}, "validation", "planifie").statut, "a_valider");
  // Les instructions portent les décisions
  const texte = instructionsSavoir({ titre: "T", procedure: "P", autorisations: g.consignes });
  assert.match(texte, /Autorisations du magasin pour cette mission \(à respecter strictement\) :\n- Facturer le dossier/);
});

test("autorisations : un parcours de suivi n'a pas d'opération principale, une tâche du magasin suit son départ", () => {
  assert.equal(operationsDuSavoir({ id: PARCOURS.suivi_pec }).principale, null);
  assert.equal(operationsDuSavoir({ id: "x", declencheur: "facturer" }).principale, "auto.facture");
  assert.equal(operationsDuSavoir({ id: "x" }).principale, null);
  assert.equal(operationDuType("archiver_document"), null);
});

test("contexte : une mission lancée plus tard depuis le dossier reçoit les questions ajoutées à la vente", () => {
  const t = contexteDossier({ dossier: { titre: "DURAND", champs: { vente: { questionsAjoutees: [{ libelle: "Nom du parrain", valeur: "M. Martin", consigne: "Le noter" }] } } } });
  assert.match(t, /- Nom du parrain : M\. Martin\. Ce que Miya doit en faire : Le noter/);
  assert.doesNotMatch(contexteDossier({ dossier: { titre: "X", champs: {} } }), /parrain/);
});

test("contexte : une mission lancée plus tard depuis le dossier reçoit les réponses des formulaires de tâche", () => {
  const champs = {
    // Questions ajoutées par la créatrice dans « Dossier existant » (fusionnerReponsesDossier), avec leur consigne
    questions_ajoutees_taches: fusionnerReponsesDossier(undefined, [
      { id: "q1", libelle: "Opticien référent", valeur: "Mme Roux", etape: "Quelle tâche ?", consigne: "La citer à la mutuelle" },
      { id: "q2", libelle: "Pièces vérifiées", valeur: ["Ordonnance", "Carte mutuelle"], etape: "Que manque-t-il ?" },
    ], "Demander la prise en charge", "2026-12-21"),
    // Réponses gardées par retenirReponses : une stable (reprise), une propre à la demande et une préférence du magasin (pas reprises)
    reponses_taches: {
      "vente.couverture": { valeur: "Mutuelle avec tiers payant", date: "2026-12-21" },
      "annulation.motif": { valeur: "Doublon", date: "2026-12-21" },
      "commande.qui": { valeur: "Miya", date: "2026-12-21" },
    },
  };
  const t = contexteDossier({ dossier: { titre: "DURAND", champs } });
  assert.match(t, /Informations ajoutées par l'opticien lors de tâches précédentes sur ce dossier \(si la demande de cette mission répond autrement, c'est sa réponse qui compte\) :/);
  assert.match(t, /- Opticien référent : Mme Roux\. Ce que Miya doit en faire : La citer à la mutuelle/);
  assert.match(t, /- Pièces vérifiées : Ordonnance, Carte mutuelle/);
  assert.match(t, /Réponses déjà données pour ce dossier lors de tâches précédentes .*:\n- Quelle couverture s’applique \? : Mutuelle avec tiers payant/);
  assert.doesNotMatch(t, /Doublon/);
  assert.doesNotMatch(t, /Qui commande/);
  // Un dossier sans réponse, ou des réponses abîmées : rien n'est ajouté
  const vide = contexteDossier({ dossier: { titre: "X", champs: { questions_ajoutees_taches: "abîmé", reponses_taches: ["x"] } } });
  assert.doesNotMatch(vide, /tâches précédentes/);
  // La fiche du dossier relit les mêmes réponses : libellé et valeur, la consigne reste pour Miya
  assert.deepEqual(reponsesTacheEnregistrees(champs.questions_ajoutees_taches).map((r) => [r.libelle, r.valeur]),
    [["Opticien référent", "Mme Roux"], ["Pièces vérifiées", "Ordonnance, Carte mutuelle"]]);
});
