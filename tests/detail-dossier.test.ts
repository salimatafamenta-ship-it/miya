// Le détail visible de la fiche (lib/detail-dossier.ts) et « Où en est le dossier » qui s'en sert (lib/fiche-dossier.ts).
// Données 100 % fictives : aucun vrai client, aucun vrai numéro.
import test from "node:test";
import assert from "node:assert/strict";
import {
  accordConnu, actionDesChamps, complementsChamps, demandePrincipale, envoiDeLaFacture, faitCommande, faitDesChamps, lignesDemande,
} from "../lib/detail-dossier";
import { A_COMPLETER } from "../lib/champs-dossier";
import { etatDuDossier, lignesCommande, lignesPaires, prochaineAction, vuesEquipement } from "../lib/fiche-dossier";

const valeur = (l: { label: string; valeur: string }[], label: string) => l.find((x) => x.label === label)?.valeur;

test("détail : la demande principale est la plus récente qui n'est pas annulée", () => {
  const pecs = [
    { id: "a", statut: "annulee", created_at: "2026-12-20T10:00:00Z" },
    { id: "b", statut: "accordee", created_at: "2026-12-18T10:00:00Z" },
    { id: "c", statut: "refusee", created_at: "2026-12-10T10:00:00Z" },
  ];
  assert.equal(demandePrincipale(pecs)?.id, "b");
  assert.equal(demandePrincipale([{ id: "a", statut: "annulee" }])?.id, "a");
  assert.equal(demandePrincipale([]), null);
});

test("détail : un champ vide prend la valeur de la demande, de la facture ou du suivi de la vente, avec sa source ; un champ rempli jamais", () => {
  const c = complementsChamps({
    champs: { numero_pec: "PEC-0009", vente: { plateforme: "Plateforme Vente" }, vente_suivi: { commandes: { p1: { reference: "REF-0001" } } } },
    pecs: [{ statut: "accordee", organisme: "Mutuelle Exemple", plateforme: "Plateforme Exemple", numero_pec: "PEC-0001", montant_accorde: 450.5, date_validite: "2027-02-18" }],
    factures: [{ numero: "F-0001", statut: "emise", date_emission: "2026-12-21" }, { numero: "F-0000", statut: "brouillon" }],
  });
  assert.equal(c.numero_pec, undefined, "la valeur notée dans la fiche prime");
  assert.deepEqual(c.montant_accorde, { valeur: "450,5", source: "d’après la demande Mutuelle Exemple" });
  assert.equal(c.date_validite?.valeur, "2027-02-18");
  assert.equal(c.plateforme?.valeur, "Plateforme Exemple", "la demande passe avant la vente");
  assert.equal(c.mutuelle?.valeur, "Mutuelle Exemple");
  assert.deepEqual(c.numero_facture, { valeur: "F-0001", source: "d’après la facture enregistrée" });
  assert.equal(c.date_facture?.valeur, "2026-12-21");
  assert.equal(c.numero_commande?.valeur, "REF-0001");
  assert.equal(c.statut_commande?.valeur, "Commandée");
  // Demande seulement envoyée : ni montant accordé, ni validité
  const envoyee = complementsChamps({ champs: {}, pecs: [{ statut: "envoyee", montant_accorde: 100, date_validite: "2027-01-01" }] });
  assert.equal(envoyee.montant_accorde, undefined);
  assert.equal(envoyee.date_validite, undefined);
  // Facture préparée ou annulée : rien
  assert.equal(complementsChamps({ champs: {}, factures: [{ numero: "F-1", statut: "annulee" }] }).numero_facture, undefined);
});

test("détail : onglet Prise en charge, la demande (état, envoi, montant demandé) et le refus ; « à compléter » sinon", () => {
  const vide = lignesDemande({ champs: {}, pecs: [] });
  assert.equal(valeur(vide.avant, "Demande"), "aucune demande enregistrée");
  assert.deepEqual(vide.apres, []);

  const envoyee = lignesDemande({ champs: { vente: { couverture: "Mutuelle avec tiers payant" } }, pecs: [{
    statut: "envoyee", organisme: "Mutuelle Exemple", montant_demande: 300,
    details: { etat_envoi: "envoye", preuve: { type: "numero", valeur: "D-1", date: "2026-12-19T09:00:00Z" } },
  }] });
  assert.equal(valeur(envoyee.avant, "Couverture"), "Mutuelle avec tiers payant");
  assert.equal(valeur(envoyee.avant, "Demande"), "Envoyée · Mutuelle Exemple");
  assert.equal(valeur(envoyee.avant, "Demandée le"), "19/12/2026");
  assert.match(valeur(envoyee.avant, "Montant demandé") ?? "", /^300,00\s€$/);

  const sansPreuve = lignesDemande({ champs: {}, pecs: [{ statut: "envoyee" }] });
  assert.equal(valeur(sansPreuve.avant, "Demandée le"), A_COMPLETER);
  assert.equal(valeur(sansPreuve.avant, "Montant demandé"), A_COMPLETER);
  assert.equal(sansPreuve.avant.find((l) => l.label === "Montant demandé")?.absent, true);
  assert.equal(valeur(lignesDemande({ champs: {}, pecs: [{ statut: "a_envoyer" }] }).avant, "Demandée le"), "pas encore envoyée");

  const refus = lignesDemande({ champs: {}, pecs: [{ statut: "refusee", motif: "Garanties épuisées" }] });
  assert.equal(valeur(refus.apres, "Motif du refus"), "Garanties épuisées");
  assert.equal(valeur(lignesDemande({ champs: {}, pecs: [{ statut: "refusee" }] }).apres, "Motif du refus"), A_COMPLETER);
});

test("détail : envoi de la facture d'après la facture enregistrée", () => {
  assert.equal(envoiDeLaFacture([]).valeur, A_COMPLETER);
  assert.equal(envoiDeLaFacture([{ numero: "F-1", statut: "emise", details: { envoi_mutuelle: "envoyee", envoyee_le: "2026-12-20" } }]).valeur, "Envoyée à la mutuelle le 20/12/2026");
  assert.equal(envoiDeLaFacture([{ numero: "F-1", statut: "emise", details: { envoi_mutuelle: "a_faire" } }]).valeur, "Pas encore envoyée à la mutuelle");
  assert.equal(envoiDeLaFacture([{ numero: "F-1", statut: "payee" }]).valeur, "Envoyée et payée");
  assert.equal(envoiDeLaFacture([{ numero: "F-1", statut: "emise" }]).valeur, A_COMPLETER, "facture ancienne : l'envoi n'est pas connu");
  assert.equal(envoiDeLaFacture([{ numero: "F-1", statut: "brouillon" }]).valeur, A_COMPLETER);
});

test("détail : la commande d'après les champs (à commander, passée, reçue, annulée)", () => {
  assert.deepEqual(faitCommande({ statut_commande: "À commander" }, "Lentilles"), { etat: "a_commander", texte: "lentilles à commander" });
  assert.equal(faitCommande({ statut_commande: "À commander" }, "Lunettes")?.texte, "verres à commander");
  assert.equal(faitCommande({ numero_commande: "CMD-0001", fournisseur: "Verrier Exemple", date_commande: "2026-12-19", date_livraison: "2026-12-28" }, "Lunettes")?.texte,
    "commande n° CMD-0001 chez Verrier Exemple passée le 19/12/2026, livraison prévue le 28/12/2026");
  assert.equal(faitCommande({ statut_commande: "Reçue", numero_commande: "CMD-0001", date_livraison: "2026-12-28" })?.texte, "commande n° CMD-0001 reçue le 28/12/2026");
  assert.equal(faitCommande({ statut_commande: "Annulée" })?.etat, "annulee");
  assert.equal(faitCommande({ vente_suivi: { commandes: { p1: { reference: "REF-0001" } } } })?.texte, "commande n° REF-0001 passée");
  assert.equal(faitCommande({}), null);
});

test("Où en est le dossier : « Commander les lentilles » quand l'accord est reçu et la commande pas passée", () => {
  const pecs = [{ statut: "accordee", numero_pec: "PEC-0002" }];
  // L'exemple de l'opticienne : dossier « À facturer », accord reçu, lentilles notées « À commander »
  assert.equal(actionDesChamps({ etape: "a_facturer", type: "Lentilles", champs: { statut_commande: "À commander" }, pecs }), "Commander les lentilles : l’accord est reçu.");
  // Accord noté dans la fiche, rien sur la commande, dossier au devis
  assert.equal(actionDesChamps({ etape: "devis", type: "Lunettes", champs: { montant_accorde: "450" } }), "Commander les verres : l’accord est reçu.");
  // … mais pas déjà « À facturer » sans rien sur la commande : on ne sait pas, l'étape décide
  assert.equal(actionDesChamps({ etape: "a_facturer", type: "Lentilles", champs: {}, pecs }), null);
  // Sans accord, « À commander » seul
  assert.equal(actionDesChamps({ etape: "pec_a_faire", type: "Lentilles", champs: { statut_commande: "À commander" } }), "Commander les lentilles.");
  // Commande passée : attendre la livraison
  assert.equal(actionDesChamps({ etape: "commande", type: "Lunettes", champs: { statut_commande: "Commandée", date_livraison: "2026-12-28" } }), "Attendre la livraison prévue le 28/12/2026.");
  // Reçue, sans facture : la faire ; avec une facture : rien
  assert.equal(actionDesChamps({ etape: "a_facturer", champs: { statut_commande: "Reçue" } }), "Faire la facture : la commande est reçue.");
  assert.equal(actionDesChamps({ etape: "a_facturer", champs: { statut_commande: "Reçue" }, factures: [{ numero: "F-1", statut: "emise" }] }), null);
  // Dossier payé, clos, sans suite, en attente de document : rien
  for (const etape of ["paye", "clos", "sans_suite", "attente_document"]) {
    assert.equal(actionDesChamps({ etape, type: "Lentilles", champs: { statut_commande: "À commander" }, pecs }), null, etape);
  }
  // Un accord ne vaut pas commande
  assert.equal(accordConnu({}, pecs), true);
  assert.equal(faitCommande({}, "Lentilles"), null);
});

test("Où en est le dossier : la prochaine action garde son ordre (question, document, blocage, parcours, puis les champs)", () => {
  const selonChamps = "Commander les lentilles : l’accord est reçu.";
  assert.equal(prochaineAction({ question: "Quel verrier ?", selonChamps }).cible, "conversation");
  assert.equal(prochaineAction({ etapeSuivante: "Commander", selonChamps }).cible, "parcours");
  assert.deepEqual(prochaineAction({ selonChamps, premiereTache: "Rappeler le client", etape: "a_facturer" }), { texte: selonChamps, cible: null });
  // Sans valeur dans les champs : exactement comme avant
  assert.deepEqual(prochaineAction({ etape: "paye" }), { texte: "Rien à faire.", cible: null });
});

test("Où en est le dossier : l'état utilise la commande et l'accord notés dans les champs", () => {
  assert.equal(etatDuDossier({ etape: "a_facturer", type: "Lentilles", champs: { statut_commande: "À commander" },
    pecs: [{ statut: "accordee", organisme: "Mutuelle Exemple", numero_pec: "PEC-0002" }] }),
  "À facturer · lentilles à commander, demande Mutuelle Exemple accordée (n° PEC-0002).");
  assert.equal(etatDuDossier({ etape: "commande", type: "Lunettes", champs: { numero_commande: "CMD-0001", fournisseur: "Verrier Exemple", date_commande: "2026-12-19" } }),
    "Commandé · commande n° CMD-0001 chez Verrier Exemple passée le 19/12/2026.");
  assert.match(etatDuDossier({ etape: "devis", champs: { montant_accorde: "450", numero_pec: "PEC-0003" } }), /^Devis · accord reçu \(n° PEC-0003\) pour 450,00\s€\.$/);
  // Une facture enregistrée passe toujours avant
  assert.match(etatDuDossier({ etape: "facture", champs: { statut_commande: "Reçue" }, factures: [{ numero: "F-0001", statut: "payee" }] }), /facture n° F-0001, payée/);
  // Sans champs : comme avant
  assert.equal(etatDuDossier({ etape: "devis", pecs: [{ statut: "accordee", organisme: "Mutuelle Exemple" }] }), "Devis · demande Mutuelle Exemple accordée.");
  assert.equal(faitDesChamps({ numero_facture: "F-0002", date_facture: "2026-12-21" }), "facture n° F-0002 du 21/12/2026");
});

test("Équipement : paires et commande de la vente gardées hors des vues (lignesPaires, lignesCommande), vues inchangées", () => {
  const champs = { vente: { commande: { responsable: "Miya commande", paires: [{ id: "p1", source: "ordonnance", antireflet: "Antireflet" }] } },
    vente_suivi: { commandes: { p1: { reference: "REF-0001", confirmeeLe: "2026-12-19" } } } };
  assert.deepEqual(lignesPaires(champs).map((l) => l.valeur), ["Correction de l’ordonnance · Antireflet"]);
  assert.match(lignesCommande(champs)[0].valeur, /^Commande confirmée · référence REF-0001/);
  const vues = vuesEquipement({ type: "Lunettes", champs });
  assert.deepEqual(vues.find((v) => v.id === "monture_verres")?.lignes.slice(-1).map((l) => l.valeur), lignesPaires(champs).map((l) => l.valeur));
  assert.deepEqual(vues.find((v) => v.id === "commande")?.lignes.slice(1), lignesCommande(champs));
});

test("détail : un champ vidé par l'opticien ne reprend pas la valeur de la demande", () => {
  const pecs = [{ statut: "accordee", organisme: "Mutuelle Exemple", numero_pec: "F-0001", created_at: "2026-12-20T10:00:00Z" }];
  assert.equal(complementsChamps({ champs: {}, pecs }).numero_pec?.valeur, "F-0001");
  const champs = { saisies_opticien: { numero_pec: { le: "2026-12-22T10:00:00Z", valeur: "" } } };
  assert.equal(complementsChamps({ champs, pecs }).numero_pec, undefined);
  assert.equal(complementsChamps({ champs, pecs }).mutuelle?.valeur, "Mutuelle Exemple");
});

test("« État » : commande passée et demande accordée, la demande n'est pas répétée", () => {
  const pecs = [{ statut: "accordee", organisme: "Mutuelle Exemple", numero_pec: "PEC-0001", created_at: "2026-12-17T10:00:00Z" }];
  const champs = { numero_commande: "CMD-0001", fournisseur: "Verrier Exemple", date_commande: "2026-12-19" };
  assert.equal(etatDuDossier({ etape: "commande", type: "Lunettes", champs, pecs }),
    "Commandé · commande n° CMD-0001 chez Verrier Exemple passée le 19/12/2026.");
  // Une demande encore envoyée (pas d'accord) reste citée
  assert.match(etatDuDossier({ etape: "commande", type: "Lunettes", champs, pecs: [{ ...pecs[0], statut: "envoyee" }] }), /passée le 19\/12\/2026, demande/);
  // Lentilles à commander : la demande reste citée en entier (c'est ce qui permet de commander)
  assert.match(etatDuDossier({ etape: "a_facturer", type: "Lentilles", champs: { statut_commande: "À commander" }, pecs }), /lentilles à commander, demande Mutuelle Exemple accordée/);
});
