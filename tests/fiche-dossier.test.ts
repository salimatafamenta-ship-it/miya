import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NON_RENSEIGNE, blocageMission, classementDossier, classerDocument, documentsManquants, echeanceDossier,
  etapesFacture, etatParcours, euro, prochaineAction, resolutionBlocage, vuesEquipement, vuesPriseEnCharge,
} from "../lib/fiche-dossier";

const valeur = (lignes: { label: string; valeur: string }[], label: string) => lignes.find((l) => l.label === label)?.valeur;

test("documents : type lu dans le nom, à imprimer et à faire signer", () => {
  assert.deepEqual(classerDocument({ nom: "Ordonnance - scan.jpg", source: "scan" }), { genre: "Ordonnance", aImprimer: false, aFaireSigner: false });
  assert.deepEqual(classerDocument({ nom: "Carte mutuelle - recto.png" }), { genre: "Carte mutuelle", aImprimer: false, aFaireSigner: false });
  assert.deepEqual(classerDocument({ nom: "Devis - Martin.pdf", source: "genere" }), { genre: "Devis", aImprimer: true, aFaireSigner: true });
  assert.deepEqual(classerDocument({ nom: "Devis signé - Martin.pdf" }), { genre: "Devis signé", aImprimer: false, aFaireSigner: false });
  assert.deepEqual(classerDocument({ nom: "Accord PEC - 4521.pdf", source: "portail" }), { genre: "Accord PEC", aImprimer: true, aFaireSigner: false });
  assert.deepEqual(classerDocument({ nom: "Fiche atelier.pdf" }), { genre: "Fiche atelier", aImprimer: true, aFaireSigner: false });
  assert.deepEqual(classerDocument({ nom: "photo.jpg" }), { genre: null, aImprimer: false, aFaireSigner: false });
  assert.equal(classerDocument({ nom: "Mandat à signer.pdf" }).aFaireSigner, true);
  assert.deepEqual(documentsManquants({ documents: ["Carte mutuelle", "", 3], depuis: "2026-12-10" }), ["Carte mutuelle", "3"]);
  assert.deepEqual(documentsManquants(null), []);
});

test("parcours : « Parcours prêt » se distingue d'une mission lancée", () => {
  const etapes = [{ id: "a", libelle: "Vérifier les droits" }, { id: "b", libelle: "Envoyer la demande" }];
  const vide = { etapes, statuts: new Map<string, string>(), confirmees: new Set<string>() };
  assert.equal(etatParcours(vide).libelle, "Parcours prêt");
  assert.match(etatParcours(vide).detail, /Rien n’est encore lancé/);
  assert.equal(etatParcours({ ...vide, statuts: new Map([["a", "en_cours"]]) }).libelle, "Mission lancée");
  assert.equal(etatParcours({ ...vide, confirmees: new Set(["a"]) }).libelle, "Parcours en cours");
  const bloque = etatParcours({ ...vide, statuts: new Map([["a", "besoin_humain"]]) });
  assert.equal(bloque.cle, "bloque");
  assert.match(bloque.detail, /Vérifier les droits.*besoin de vous/);
  const aFormer = etatParcours({ ...vide, etapes: [{ id: "a", libelle: "Commander", blocage: "Méthode à former." }] });
  assert.equal(aFormer.cle, "bloque");
  assert.match(aFormer.detail, /Méthode à former/);
  assert.equal(etatParcours({ ...vide, statuts: new Map([["a", "terminee"]]), confirmees: new Set(["b"]) }).cle, "termine");
  // Vente sans parcours détaillé : seules les missions du dossier comptent
  const simple = { etapes: [], statuts: new Map<string, string>(), confirmees: new Set<string>() };
  assert.equal(etatParcours(simple).libelle, "Parcours prêt");
  assert.equal(etatParcours({ ...simple, missionsDossier: ["en_attente", "echec"] }).libelle, "Mission lancée");
  assert.equal(etatParcours({ ...simple, missionsDossier: ["attente_document"] }).cle, "bloque");
  assert.equal(etatParcours({ ...simple, missionsDossier: ["terminee"] }).cle, "termine");
  // Une mission plus ancienne qui attend l'opticien bloque le dossier, même si une plus récente est lancée
  assert.equal(etatParcours({ ...simple, missionsDossier: ["en_attente", "besoin_humain"] }).libelle, "Parcours bloqué");
  assert.equal(etatParcours({ ...simple, missionsDossier: ["terminee", "attente_document"] }).cle, "bloque");
  assert.equal(etatParcours({ ...simple, missionsDossier: ["en_cours", "annulee"] }).cle, "lancee");
});

test("blocage : motif, étape exacte et seules les commandes qui existent", () => {
  const journal = [{ t: "1", texte: "Connexion au logiciel" }, { t: "2", texte: "Recherche du bénéficiaire" },
    { t: "3", texte: "🙋 Miya vous passe la main : Quel est le numéro d'adhérent ?" }];
  const besoin = blocageMission({ id: "m1", titre: "Demande de PEC", statut: "besoin_humain", journal });
  assert.equal(besoin?.motif, "Miya a besoin de vous : Quel est le numéro d'adhérent ?");
  assert.equal(besoin?.etape, "Recherche du bénéficiaire");
  assert.deepEqual(besoin?.commandes, ["repondre", "reprendre"]);
  // Une prise en main en direct n'existe que pour une mission en cours ou passée à l'opticien
  assert.ok(!besoin?.commandes.includes("prendre_la_main"));
  assert.deepEqual(blocageMission({ id: "m1", titre: "t", statut: "prise_en_main", journal })?.commandes, ["prendre_la_main", "rendre_la_main", "repondre"]);
  assert.deepEqual(blocageMission({ id: "m1", titre: "t", statut: "besoin_humain", journal, repriseAVerifier: true })?.commandes, ["verifier_reprendre", "repondre"]);
  assert.deepEqual(blocageMission({ id: "m1", titre: "t", statut: "a_valider" })?.commandes, ["valider"]);
  const doc = blocageMission({ id: "m1", titre: "t", statut: "attente_document" }, { manquants: ["Carte mutuelle"] });
  assert.equal(doc?.motif, "Il manque : Carte mutuelle.");
  assert.deepEqual(doc?.commandes, ["ajouter_document", "reprendre"]);
  // Ni une mission qui tourne, ni une mission finie, ni un ancien échec ne bloquent
  for (const statut of ["en_attente", "en_cours", "terminee", "annulee", "echec"]) assert.equal(blocageMission({ id: "m", titre: "t", statut }), null);
  assert.match(blocageMission({ id: "m", titre: "t", statut: "echec", resultat: { erreur: "Site indisponible" } }, { derniere: true })?.motif ?? "", /Site indisponible/);
});

test("vue d'ensemble : prochaine action et échéance, rien d'inventé", () => {
  assert.deepEqual(prochaineAction({}), { texte: "Aucune action en attente.", cible: null });
  assert.equal(prochaineAction({ question: "Qui commande ?", premiereTache: "Rappeler" }).cible, "conversation");
  assert.equal(prochaineAction({ manquants: ["Carte mutuelle"], etapeSuivante: "Envoyer" }).cible, "documents");
  assert.equal(prochaineAction({ etapeSuivante: "Envoyer la demande" }).texte, "Étape suivante du parcours : Envoyer la demande.");
  assert.equal(prochaineAction({ premiereTache: "Rappeler le client" }).cible, "taches");
  assert.equal(echeanceDossier({ etape: "devis" }), NON_RENSEIGNE);
  assert.match(echeanceDossier({ etape: "attente_document", attente: { depuis: "2026-12-01T10:00:00.000Z", documents: ["Carte"] } }), /Sans suite » le 16\/12\/2026/);
  assert.match(echeanceDossier({ etape: "devis", pecs: [{ statut: "accordee", date_validite: "2027-01-31", organisme: "Mutuelle Exemple" }] }), /Mutuelle Exemple valable jusqu’au 31\/01\/2027/);
  assert.match(echeanceDossier({ etape: "facture", factures: [{ numero: "FA-1", statut: "payee", echeance: "2027-01-05" }, { numero: "FA-2", statut: "emise", echeance: "2027-01-10" }] }), /FA-2 à régler avant le 10\/01\/2027/);
});

test("équipements : vues courtes selon le cas, OD puis OG", () => {
  const vente = {
    typeOptique: "Nouvelle ordonnance", avecLentilles: true,
    commande: { responsable: "Miya commande les verres", paires: [
      { id: "ordonnance", source: "ordonnance", transition: "Non", couleur: null, antireflet: "Classique", instructions: "" },
      { id: "p2", source: "autre", od: { sphere: "-1.25", cylindre: "-0.50", axe: "90", addition: "" }, og: { sphere: "-1.00", cylindre: "", axe: "", addition: "" },
        transition: "Oui", couleur: "Gris", antireflet: "Filtre lumière bleue", instructions: "Verres amincis" },
    ] },
  };
  const vues = vuesEquipement({
    type: "Lunettes", champs: { monture: "Monture exemple", prix_monture: "120", transition: "Oui", couleur: "Brun", vente,
      vente_suivi: { commandes: { p2: { reference: "CMD-77", confirmeeLe: "2026-12-18T09:00:00.000Z" } } } },
    documents: [{ nom: "Ordonnance - scan.jpg" }], sousDossiers: [{ type: "Lentilles" }],
  });
  assert.deepEqual(vues.map((v) => v.titre), ["Ordonnance", "Monture et verres", "Lentilles", "Commande"]);
  const [ordonnance, monture, , commande] = vues;
  assert.deepEqual(ordonnance.lignes.map((l) => l.label), ["Type de dossier", "Ordonnance jointe", "OD", "OG"]);
  assert.equal(valeur(ordonnance.lignes, "Ordonnance jointe"), "Ordonnance - scan.jpg");
  assert.equal(valeur(ordonnance.lignes, "OD"), NON_RENSEIGNE);
  assert.equal(valeur(monture.lignes, "Transition"), "Oui · Brun");
  assert.match(valeur(monture.lignes, "Prix monture") ?? "", /120,00/);
  const paire2 = valeur(monture.lignes, "Paire 2") ?? "";
  assert.ok(paire2.indexOf("OD -1.25 (-0.50) 90°") >= 0 && paire2.indexOf("OD") < paire2.indexOf("OG"), paire2);
  assert.equal(valeur(commande.lignes, "Qui commande les verres"), "Miya commande les verres");
  assert.equal(valeur(commande.lignes, "Paire 1"), "Commande à confirmer");
  assert.match(valeur(commande.lignes, "Paire 2") ?? "", /Commande confirmée · référence CMD-77 · le 18\/12\/2026/);
  // Lentilles seules, ancien dossier sans vente : pas de monture, rien d'inventé
  const lentilles = vuesEquipement({ type: "Lentilles", champs: {} });
  assert.deepEqual(lentilles.map((v) => v.id), ["ordonnance", "lentilles"]);
  assert.ok(lentilles[0].lignes.every((l) => l.absent));
  const ancien = vuesEquipement({ type: null, champs: null });
  assert.deepEqual(ancien.map((v) => v.id), ["ordonnance", "monture_verres", "commande"]);
  assert.equal(valeur(ancien[2].lignes, "Qui commande les verres"), NON_RENSEIGNE);
});

test("prise en charge : garanties et tiers payant lus dans le dossier", () => {
  const sans = vuesPriseEnCharge({ mutuelle: "Mutuelle Exemple", part_mutuelle: "300" });
  assert.equal(sans.garanties, null);
  assert.equal(valeur(sans.tiersPayant, "Mutuelle"), "Mutuelle Exemple");
  assert.match(valeur(sans.tiersPayant, "Part mutuelle") ?? "", /300,00/);
  assert.equal(valeur(sans.tiersPayant, "N° PEC"), NON_RENSEIGNE);
  const avec = vuesPriseEnCharge({ vente: { garanties: { apres: "validation" }, couverture: "Mutuelle sans tiers payant" },
    vente_suivi: { garanties: { document: "12345678-0000-4000-8000-000000000001", remboursementCentimes: 6500, resteCentimes: 1800, factureEligible: true } } });
  assert.match(valeur(avec.garanties ?? [], "Remboursement vérifié") ?? "", /65,00/);
  assert.match(valeur(avec.garanties ?? [], "Après les garanties") ?? "", /validation/);
  assert.equal(valeur(vuesPriseEnCharge({ vente: { garanties: { apres: "directe" } } }).garanties ?? [], "Remboursement vérifié"), NON_RENSEIGNE);
});

test("facturation : émission, envoi, télétransmission, règlements, relances — absent = « non renseigné »", () => {
  assert.equal(classementDossier("a_facturer").valeur, "Dossier classé « À facturer »");
  assert.equal(classementDossier("inconnue").valeur, NON_RENSEIGNE);
  const nue = etapesFacture({ numero: "FA-1", statut: "emise" });
  assert.deepEqual(nue.map((l) => l.label), ["Émission", "Envoi", "Télétransmission", "Règlements", "Relances"]);
  assert.equal(valeur(nue, "Émission"), NON_RENSEIGNE);
  assert.equal(valeur(nue, "Envoi"), NON_RENSEIGNE);
  assert.equal(valeur(nue, "Télétransmission"), NON_RENSEIGNE);
  assert.equal(valeur(nue, "Règlements"), "Aucun règlement enregistré");
  assert.equal(valeur(nue, "Relances"), "Aucune relance enregistrée");
  assert.equal(valeur(etapesFacture({ numero: "FA-1", statut: "brouillon", date_emission: "2026-12-01" }), "Émission"), "Facture préparée, à confirmer dans le logiciel");
  const pleine = etapesFacture(
    { numero: "FA-2", statut: "envoyee", date_emission: "2026-12-01", echeance: "2026-12-31", montant_ttc: 420, montant_paye: 300, details: { teletransmission: true } },
    { paiements: [{ montant: 300, payeur: "mutuelle", mode: "virement", date_paiement: "2026-12-10" }],
      relances: [{ titre: "Relance", statut: "a_faire", created_at: "2026-12-15T08:00:00.000Z" }] });
  assert.equal(valeur(pleine, "Émission"), "Émise le 01/12/2026");
  assert.equal(valeur(pleine, "Envoi"), "Envoyée");
  assert.equal(valeur(pleine, "Télétransmission"), "Prévue pour cette facture");
  assert.match(valeur(pleine, "Règlements") ?? "", /10\/12\/2026 · 300,00.*mutuelle · virement/);
  assert.match(pleine.find((l) => l.label === "Règlements")?.detail ?? "", /reste 120,00/);
  assert.equal(valeur(pleine, "Relances"), "15/12/2026 · à faire");
  const mission = etapesFacture({ numero: "FA-3", statut: "emise", details: { teletransmission: true } }, { mission: { statut: "terminee", resultat: { numero: "LOT-9" } } });
  assert.equal(valeur(mission, "Télétransmission"), "Mission « Facturer et télétransmettre » terminée · n° LOT-9");
  assert.equal(valeur(etapesFacture({ numero: "FA-4", statut: "emise", details: { teletransmission: false } }), "Télétransmission"), "Non prévue pour cette facture");
});

test("facturation : une mission terminée sans télétransmission demandée n'en affiche pas", () => {
  const terminee = { statut: "terminee", resultat: { numero: "F-1" } };
  assert.equal(valeur(etapesFacture({ numero: "FA-5", statut: "emise", details: { teletransmission: false } }, { mission: terminee }), "Télétransmission"),
    "Non prévue pour cette facture");
  // Les consignes de la mission ne demandent la télétransmission que si elle est cochée
  assert.equal(valeur(etapesFacture({ numero: "FA-6", statut: "emise", details: {} }, { mission: terminee }), "Télétransmission"),
    "Non prévue pour cette facture");
  assert.equal(valeur(etapesFacture({ numero: "FA-7", statut: "emise", details: null }), "Télétransmission"), NON_RENSEIGNE);
});

test("montants : écriture française lue, texte enregistré jamais « non renseigné »", () => {
  const espace = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");
  assert.equal(espace(euro("1 250")), "1 250,00 €");
  assert.equal(espace(euro("1 250,00 €")), "1 250,00 €");
  assert.equal(espace(euro("1\u00a0250,00\u00a0€")), "1 250,00 €");
  assert.equal(espace(euro("250 €")), "250,00 €");
  assert.equal(espace(euro("1.250,50")), "1 250,50 €");
  assert.equal(espace(euro("12,5")), "12,50 €");
  assert.equal(espace(euro(420)), "420,00 €");
  assert.equal(espace(euro(0)), "0,00 €");
  assert.equal(euro("environ 300"), "environ 300");
  assert.equal(euro(""), NON_RENSEIGNE);
  assert.equal(euro("  "), NON_RENSEIGNE);
  assert.equal(euro(null), NON_RENSEIGNE);
  assert.equal(euro(undefined), NON_RENSEIGNE);
});

test("parcours bloqué : un bouton qui résout ce qui manque", () => {
  assert.deepEqual(resolutionBlocage("Accès à la plateforme manquant."), { libelle: "Ajouter l’accès manquant", href: "/espace/acces" });
  // Méthode non formée : rien que l'opticien puisse faire lui-même, pas de lien vers les accès
  assert.deepEqual(resolutionBlocage("Méthode compatible ou accès manquant."), { libelle: "À former par l’équipe Miya" });
  // L'information vient des choix de la vente, pas des 12 champs : on la donne à Miya
  assert.deepEqual(resolutionBlocage("Information manquante pour évaluer la condition · mutuelle."),
    { libelle: "Donner l’information à Miya", onglet: "conversation", saisie: true });
  assert.equal(resolutionBlocage("Pièce manquante : ordonnance").onglet, "documents");
  const autre = resolutionBlocage("Les choix de vente nécessaires à cette condition manquent dans le dossier.");
  assert.equal(autre.onglet, "conversation");
  assert.equal(autre.saisie, true);
});
