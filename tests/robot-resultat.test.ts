// Fin de mission du robot : preuve de dépôt, état de l'envoi, demande de prise en charge, étape du dossier,
// documents à ranger. Sans preuve, rien n'est déclaré fait.
import test from "node:test";
import assert from "node:assert/strict";
import {
  confirmationVisible, documentsAArchiver, etapeApresMission, etatEnvoiApres, etatEnvoiGarde, majPecApresMission,
  numeroValable, pecDuDossier, preuveDeDepot, type FinMission, type Preuve,
} from "../lib/robot-resultat";

const DATE = "2027-01-05T10:00:00.000Z";
const fin = (f: Partial<FinMission> = {}): FinMission => ({
  succes: true, resume: "Fait", numero: null, statut_pec: null, montant_accorde: null, date_validite: null, motif: null, ...f,
});
const numero: Preuve = { type: "numero", valeur: "PEC-2027-0042", date: DATE };
const base = { missionId: "m1", maintenant: DATE };

test("preuve : un vrai numéro, sinon un document du site, sinon la capture d'un écran de confirmation", () => {
  assert.equal(numeroValable("PEC-2027-0042"), "PEC-2027-0042");
  for (const n of [null, "", "inconnu", "À venir", "en attente", "Aucun numéro 0", "ok", "12"]) assert.equal(numeroValable(n), null, String(n));
  assert.deepEqual(preuveDeDepot({ numero: "PEC-2027-0042", documents: ["d1"], captureConfirmee: "c.png" }, DATE), numero);
  assert.deepEqual(preuveDeDepot({ numero: "inconnu", documents: ["d1"] }, DATE), { type: "document", valeur: "d1", date: DATE });
  assert.deepEqual(preuveDeDepot({ captureConfirmee: "missions/m1.png" }, DATE), { type: "capture", valeur: "missions/m1.png", date: DATE });
  assert.equal(preuveDeDepot({ numero: null, documents: [], captureConfirmee: null }, DATE), null);
});

test("preuve : la capture ne vaut que si l'écran dit que le site a bien reçu", () => {
  assert.ok(confirmationVisible("Votre demande a bien été enregistrée."));
  assert.ok(confirmationVisible("Demande de prise en charge transmise le 05/01/2027"));
  assert.ok(confirmationVisible("Accusé de réception n° 12"));
  assert.ok(confirmationVisible("La commande est confirmée"));
  assert.ok(!confirmationVisible("Vérifiez la demande avant de l'envoyer"));
  assert.ok(!confirmationVisible("Nouvelle demande de prise en charge"));
  // Une négation, une promesse ou une question ne confirme rien
  for (const t of ["Une erreur est survenue. Demande non transmise ?", "La demande n'a pas été envoyée", "Demande pas encore transmise",
    "Votre demande sera envoyée après validation", "La demande n'a pas pu être enregistrée", "La commande est-elle confirmée ?"]) {
    assert.ok(!confirmationVisible(t), t);
  }
  // La confirmation peut suivre une autre phrase
  assert.ok(confirmationVisible("Merci.\nVotre demande a bien été transmise. Numéro de suivi à venir."));
  assert.ok(!confirmationVisible(""));
  assert.ok(!confirmationVisible(null));
});

test("état : sans preuve, un envoi n'est jamais « Envoyé »", () => {
  assert.equal(etatEnvoiApres({ prepare: false, tente: true, preuve: numero }), "envoye");
  assert.equal(etatEnvoiApres({ prepare: false, tente: true, preuve: null }), "envoi_a_verifier");
  assert.equal(etatEnvoiApres({ prepare: true, tente: false, preuve: null }), "prepare");
  assert.equal(etatEnvoiApres({ prepare: false, tente: false, preuve: numero }), null);
});

test("état : il ne recule jamais", () => {
  assert.equal(etatEnvoiGarde("envoye", "envoi_a_verifier"), "envoye");
  assert.equal(etatEnvoiGarde("envoi_a_verifier", "prepare"), "envoi_a_verifier");
  assert.equal(etatEnvoiGarde("prepare", "envoye"), "envoye");
  assert.equal(etatEnvoiGarde(undefined, "prepare"), "prepare");
  assert.equal(etatEnvoiGarde("n'importe quoi", null), null);
  assert.equal(etatEnvoiGarde("attente_verification", null), "attente_verification");
});

test("demande du dossier : même numéro, sinon la demande ouverte la plus récente, sinon aucune", () => {
  const lignes = [
    { id: "a", statut: "accordee", numero_pec: "PEC-1", details: null, created_at: "2027-01-01" },
    { id: "b", statut: "a_envoyer", numero_pec: null, details: null, created_at: "2027-01-02" },
    { id: "c", statut: "envoyee", numero_pec: null, details: null, created_at: "2027-01-03" },
  ];
  assert.equal(pecDuDossier(lignes, "PEC-1"), "a");
  assert.equal(pecDuDossier(lignes, null), "c");
  assert.equal(pecDuDossier(lignes, "PEC-9"), "c");
  assert.equal(pecDuDossier([lignes[0]], null), null);
  // Une demande ouverte qui porte déjà un autre numéro n'est pas la bonne
  assert.equal(pecDuDossier([{ id: "d", statut: "envoyee", numero_pec: "PEC-7", details: null }], "PEC-9"), null);
  assert.equal(pecDuDossier([], "PEC-1"), null);
});

test("demande : avec preuve, le statut, le numéro et la preuve sont enregistrés", () => {
  const maj = majPecApresMission({
    ...base, typeMission: "envoyer_pec", gesteFait: true, prepare: false, preuve: numero,
    fin: fin({ numero: "PEC-2027-0042", statut_pec: "accordee", montant_accorde: 180, date_validite: "2027-03-31" }),
    actuel: { statut: "a_envoyer", numero_pec: null, details: { verres: "unifocaux" } },
  });
  assert.ok(maj);
  assert.deepEqual(maj.colonnes, { statut: "accordee", numero_pec: "PEC-2027-0042", montant_accorde: 180, date_validite: "2027-03-31" });
  assert.equal(maj.details.etat_envoi, "envoye");
  assert.deepEqual(maj.details.preuve, numero);
  // Ce qui était déjà noté sur la demande est conservé
  assert.equal(maj.details.verres, "unifocaux");
  assert.equal(maj.aVerifier, false);
});

test("demande : sans preuve, le statut ne bouge pas et l'envoi est « à vérifier »", () => {
  const maj = majPecApresMission({
    ...base, typeMission: "envoyer_pec", gesteFait: true, prepare: false, preuve: null,
    fin: fin({ statut_pec: "accordee", montant_accorde: 180 }),
    actuel: { statut: "a_envoyer", numero_pec: null, details: {} },
  });
  assert.ok(maj);
  assert.deepEqual(maj.colonnes, {});
  assert.equal(maj.details.etat_envoi, "envoi_a_verifier");
  assert.equal(maj.details.preuve, undefined);
  assert.deepEqual(maj.details.a_verifier, { mission: "m1", date: DATE, statut_annonce: "accordee", montant_accorde: 180 });
  assert.equal(maj.aVerifier, true);
});

test("demande : l'IA annonce un envoi sans que le code ait vu de geste ni de preuve → à vérifier, pas « envoyée »", () => {
  const maj = majPecApresMission({
    ...base, typeMission: "envoyer_pec", gesteFait: false, prepare: false, preuve: null, fin: fin(), actuel: null,
  });
  assert.ok(maj);
  assert.deepEqual(maj.colonnes, {});
  assert.equal(maj.etat, "envoi_a_verifier");
});

test("demande : mission interrompue après un geste d'envoi → à vérifier, même si un numéro traîne", () => {
  const maj = majPecApresMission({
    ...base, typeMission: "robot", gesteFait: true, prepare: false, preuve: numero, fin: null,
    actuel: { statut: "a_envoyer", numero_pec: null, details: {} },
  });
  assert.ok(maj);
  assert.deepEqual(maj.colonnes, {});
  assert.equal(maj.etat, "envoi_a_verifier");
  assert.equal(maj.details.preuve, undefined);
});

test("demande : « préparer sans envoyer » ne change aucun statut", () => {
  const maj = majPecApresMission({
    ...base, typeMission: "envoyer_pec", gesteFait: false, prepare: true, preuve: numero,
    fin: fin({ statut_pec: "envoyee", numero: "PEC-2027-0042" }),
    actuel: { statut: "a_envoyer", numero_pec: null, details: {} },
  });
  assert.ok(maj);
  assert.deepEqual(maj.colonnes, {});
  assert.equal(maj.etat, "prepare");
  assert.equal(maj.details.preuve, undefined);
  assert.equal(maj.aVerifier, false);
});

test("demande : une mission qui n'envoie rien (contrôle, devis) n'écrit rien", () => {
  assert.equal(majPecApresMission({ ...base, typeMission: "robot", gesteFait: false, prepare: false, preuve: null, fin: fin(), actuel: null }), null);
  // Échec sans geste : rien non plus
  assert.equal(majPecApresMission({
    ...base, typeMission: "envoyer_pec", gesteFait: false, prepare: false, preuve: null, fin: fin({ succes: false }), actuel: null,
  }), null);
});

test("demande : un accord déjà enregistré n'est pas remplacé par « envoyée », et l'état ne recule pas", () => {
  const maj = majPecApresMission({
    ...base, typeMission: "envoyer_pec", gesteFait: true, prepare: false, preuve: numero, fin: fin({ numero: "PEC-2027-0042" }),
    actuel: { statut: "accordee", numero_pec: "PEC-2027-0042", details: { etat_envoi: "envoye" } },
  });
  assert.ok(maj);
  assert.equal(maj.colonnes.statut, undefined);
  const sansPreuve = majPecApresMission({
    ...base, typeMission: "envoyer_pec", gesteFait: true, prepare: false, preuve: null, fin: fin(),
    actuel: { statut: "accordee", numero_pec: "PEC-2027-0042", details: { etat_envoi: "envoye", preuve: numero } },
  });
  assert.ok(sansPreuve);
  assert.equal(sansPreuve.etat, "envoye");
  assert.deepEqual(sansPreuve.details.preuve, numero);
  assert.deepEqual(sansPreuve.colonnes, {});
});

test("demande : une annulation réussie avec preuve passe à « annulée », un refus est enregistré avec son motif", () => {
  const annule = majPecApresMission({
    ...base, typeMission: "annuler_pec", gesteFait: true, prepare: false, preuve: { type: "capture", valeur: "missions/m1.png", date: DATE },
    fin: fin(), actuel: { statut: "accordee", numero_pec: "PEC-1", details: {} },
  });
  assert.equal(annule?.colonnes.statut, "annulee");
  const refus = majPecApresMission({
    ...base, typeMission: "robot", gesteFait: true, prepare: false, preuve: numero,
    fin: fin({ statut_pec: "refusee", motif: "Droits fermés", numero: "PEC-2027-0042" }), actuel: { statut: "a_envoyer", numero_pec: null, details: {} },
  });
  assert.deepEqual(refus?.colonnes, { statut: "refusee", numero_pec: "PEC-2027-0042", motif: "Droits fermés" });
});

test("étape : un accord ne vaut pas commande", () => {
  // Accord de la mutuelle reçu par une mission de prise en charge : le dossier reste en « Devis »
  assert.equal(etapeApresMission({ etapeActuelle: "devis", commande: false, preuve: numero }), null);
  // Mission de commande sans numéro ni accusé du fournisseur : rien ne bouge
  assert.equal(etapeApresMission({ etapeActuelle: "devis", commande: true, preuve: null }), null);
  assert.equal(etapeApresMission({ etapeActuelle: "devis", commande: true, preuve: { type: "capture", valeur: "c.png", date: DATE } }), null);
  // Commande prouvée : « Commandé »
  assert.equal(etapeApresMission({ etapeActuelle: "devis", commande: true, preuve: numero }), "commande");
  assert.equal(etapeApresMission({ etapeActuelle: "devis", commande: true, preuve: { type: "document", valeur: "d1", date: DATE } }), "commande");
  // Un dossier déjà plus loin ne revient pas en arrière
  for (const etape of ["commande", "livraison", "facture", "paiement", null]) {
    assert.equal(etapeApresMission({ etapeActuelle: etape, commande: true, preuve: numero }), null);
  }
});

test("documents : un document produit par le logiciel n'est jamais renvoyé dans le logiciel", () => {
  assert.deepEqual(documentsAArchiver(["accord", "facture-logiciel", "accuse"], ["facture-logiciel"]), ["accord", "accuse"]);
  assert.deepEqual(documentsAArchiver(["facture-logiciel"], ["facture-logiciel"]), []);
  assert.deepEqual(documentsAArchiver(["accord"]), ["accord"]);
  assert.deepEqual(documentsAArchiver([], ["x"]), []);
});
