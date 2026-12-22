import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  compteRenduMissions, completerFormulaire, MESSAGE_MIYA_AU_TRAVAIL, noteChangement, notesAvecDejaRealise, pieceDejaLa,
  raisonRemplacement, repartirMissions, titreApresChangement, typesDesDocuments, valeursDuDossier,
} from "../lib/changer-tache";
import { lireFiche, lireVente } from "../lib/vente";
import { pagesVisibles } from "../lib/vente-formulaire";

const racine = process.cwd();
const lire = (f: string) => readFileSync(join(racine, f), "utf8");

// Un dossier lentilles créé par « Nouvelle vente » (forme de champs.vente écrite par creerVente)
const champsLentilles = {
  mutuelle: "MGEN", numero_pec: "PEC-123",
  vente: {
    equipement: "Lentilles", typeOptique: null, couverture: "Mutuelle avec tiers payant", garanties: null, commande: null,
    choix: "pec", point: { id: "pec", nom: "PEC à faire" }, plateforme: "Almerys",
    fiche: {
      client: { nom: "Durand", prenom: "Lise", naissance: "1980-02-03", telephone: "0601020304" },
      organisme: { mutuelle: "MGEN", plateforme: "Almerys" },
      demande: { reference: "PEC-123" },
      accord: { montant: "120.00", date: "2026-12-20" },
      lentilles: { od: "Acuvue -2,00", boites: "4" },
      correction: { od: "sphère -2,00", detail: { od: { sphere: "-2,00", cylindre: "", axe: "", addition: "" }, og: null } },
      apresAccord: { suites: { facture: "valider" }, classement: { quand: "accord" } },
      exceptions: { validerAvantEnvoi: true },
      equipements: [],
      notes: "Client pressé",
    },
  },
};

test("valeurs du dossier : la fiche de la vente, rangée sous les noms du formulaire", () => {
  const v = valeursDuDossier(champsLentilles, { titre: "DURAND Lise", type: "Lentilles" });
  assert.equal(v.nom, "Durand");
  assert.equal(v.prenom, "Lise");
  assert.equal(v.naissance, "1980-02-03");
  assert.equal(v.mutuelle, "MGEN");
  assert.equal(v.plateforme, "Almerys");
  assert.equal(v.type, "Lentilles");
  assert.equal(v.type_optique, undefined, "pas de type de lunettes pour des lentilles");
  assert.equal(v.pec_reference, "PEC-123");
  assert.equal(v.accord_montant, "120.00");
  assert.equal(v.lentilles_od, "Acuvue -2,00");
  assert.equal(v.od_sphere, "-2,00");
  assert.equal(v.suite_facture, "valider");
  assert.equal(v.classement, "accord");
  assert.equal(v.valider_avant_envoi, "on");
  assert.equal(v.notes, "Client pressé");
  // Le point de départ, le début et le bouton sont propres à la nouvelle tâche
  for (const k of ["choix", "commande_partie", "mode", "debut", "debut_valeur"]) assert.equal(v[k], undefined, k);
  // Aucune valeur vide
  assert.ok(Object.values(v).every((x) => (Array.isArray(x) ? x.length > 0 : x !== "")));
});

test("valeurs du dossier : un ancien dossier sans fiche garde ses champs d'origine et son titre comme nom", () => {
  const v = valeursDuDossier({ mutuelle: "Harmonie", monture: "Ray-Ban", prix_monture: "120", numero_pec: "A1" }, { titre: "MARTIN Paul", type: "Renouvellement adapté (RA)" });
  assert.equal(v.nom, "MARTIN Paul");
  assert.equal(v.mutuelle, "Harmonie");
  assert.equal(v.monture, "Ray-Ban");
  assert.equal(v.pec_reference, "A1");
  assert.equal(v.type, "Lunettes");
  assert.equal(v.type_optique, "Renouvellement avec adaptation (RA)");
  assert.deepEqual(valeursDuDossier(null), {});
});

test("formulaire complété : ce que l'écran n'a pas présenté est gardé, ce qui est présenté garde la valeur envoyée", () => {
  const valeurs = valeursDuDossier(champsLentilles, { titre: "DURAND Lise", type: "Lentilles" });
  // Nouveau départ « À facturer » : « Ce qui est déjà fait » ne montre que l'accord ; la demande (référence) n'est pas présentée
  const form = new FormData();
  form.set("choix", "facturer");
  form.set("nom", "Durand");
  form.set("prenom", "");          // présenté et vidé par l'opticien : reste vide
  form.set("mutuelle", "MGEN");
  form.set("accord_montant", "150"); // présenté et corrigé : la correction gagne
  form.set("notes", "");
  form.set("od_sphere", "-2,00");
  const repris = completerFormulaire(form, valeurs, pagesVisibles({ choix: "facturer" }));
  assert.equal(form.get("pec_reference"), "PEC-123", "la référence de la demande n'est pas perdue");
  assert.equal(form.get("accord_montant"), "150");
  assert.equal(form.get("prenom"), "");
  assert.equal(form.get("notes"), "");
  assert.ok(repris.includes("pec_reference"));
  // Jamais repris : les cases (une case décochée n'est pas envoyée), le choix, les champs de pages présentées
  assert.equal(form.get("valider_avant_envoi"), null);
  assert.equal(form.get("lentilles_od"), null, "page Articles présentée : l'opticien a pu vider le champ");
  // Une correction en texte n'est reprise que si aucune mesure n'est saisie pour cet œil
  assert.equal(form.get("od"), null);
  const f2 = new FormData();
  completerFormulaire(f2, { og: "sphère +1" }, pagesVisibles({ choix: "facturer" }));
  assert.equal(f2.get("og"), "sphère +1");
});

test("formulaire complété : un départ « Devis » garde les réglages « Après l'accord » qu'il ne montre pas", () => {
  const form = new FormData();
  form.set("choix", "devis");
  completerFormulaire(form, valeursDuDossier(champsLentilles), pagesVisibles({ choix: "devis" }));
  assert.equal(form.get("suite_facture"), "valider");
  assert.equal(form.get("classement"), "accord");
  // Relu par le serveur comme une vente normale
  form.set("type", "Lentilles");
  form.set("nom", "Durand");
  const fiche = lireFiche(form);
  assert.ok(fiche.fiche);
  assert.equal(fiche.fiche.apresAccord.suites.facture, "valider");
  assert.equal(fiche.fiche.demande.reference, "PEC-123");
  assert.ok(lireVente(form).vente);
});

test("pièces déjà dans le dossier : leur type est lu dans leur nom", () => {
  const types = typesDesDocuments(["Carte mutuelle - carte.pdf", "Ordonnance - lunettes - ordo.jpg", "photo.jpg", "Devis signé - d.pdf", "Inconnu - x.pdf"]);
  assert.deepEqual(types.sort(), ["Carte mutuelle", "Devis signé", "Ordonnance"]);
  assert.ok(pieceDejaLa("Carte mutuelle", types));
  assert.ok(pieceDejaLa("Ordonnance lunettes", types));
  assert.ok(!pieceDejaLa("Accord PEC", types));
});

test("missions au moment du changement : pas commencées annulées, au travail refusé, arrêtées ou terminées gardées", () => {
  const r = repartirMissions([
    { id: "1", statut: "a_valider" }, { id: "2", statut: "en_attente" }, { id: "3", statut: "en_cours" },
    { id: "4", statut: "prise_en_main" }, { id: "5", statut: "terminee" }, { id: "6", statut: "annulee" }, { id: "7", statut: "echec" },
  ]);
  assert.deepEqual(r.aAnnuler.map((m) => m.id), ["1", "2"]);
  assert.deepEqual(r.auTravail.map((m) => m.id), ["3", "4"]);
  assert.deepEqual(r.gardees.map((m) => m.id), ["5", "6", "7"]);
  assert.equal(MESSAGE_MIYA_AU_TRAVAIL, "Miya travaille sur ce dossier. Arrêtez-la d’abord (« Arrêter » dans la vue en direct), puis changez de tâche.");
  assert.equal(raisonRemplacement("À facturer"), "Remplacée par « À facturer »");
});

test("compte rendu court de ce qui est déjà fait, sans les missions annulées sans rien faire", () => {
  const cr = compteRenduMissions([
    { id: "1", titre: "Demande de prise en charge", statut: "terminee", resultat: { resume: "Demande déposée sur Almerys, n° 456." } },
    { id: "2", titre: "Ancienne tâche", statut: "annulee", resultat: { raison: "Remplacée par « X »" }, journal: [{ texte: "ouvert" }] },
    { id: "3", titre: "Arrêtée sans étape", statut: "annulee", resultat: { raison: "Arrêtée par l’opticien." } },
    { id: "4", titre: "Suivi", statut: "annulee", resultat: { raison: "Arrêtée par l’opticien." }, journal: [{ t: "1", texte: "Accord trouvé : 120 €" }] },
  ]);
  assert.match(cr, /^Déjà réalisé sur ce dossier/);
  assert.match(cr, /« Demande de prise en charge » \(terminée\) : Demande déposée sur Almerys, n° 456\./);
  assert.match(cr, /« Suivi » \(arrêtée en cours de route\) : Accord trouvé : 120 €/);
  assert.ok(!cr.includes("Ancienne tâche") && !cr.includes("Arrêtée sans étape"));
  assert.equal(compteRenduMissions([{ id: "1", statut: "annulee" }]), "");
  // Les notes reçoivent le compte rendu une seule fois
  const notes = notesAvecDejaRealise("Client pressé", cr);
  assert.ok(notes.startsWith("Client pressé\n\nDéjà réalisé"));
  assert.equal(notesAvecDejaRealise(notes, cr), notes);
  assert.equal(notesAvecDejaRealise("A", ""), "A");
});

test("conversation et titre après un changement", () => {
  assert.equal(noteChangement("PEC à faire", "À facturer"), "Tâche changée : « PEC à faire » → « À facturer ».");
  assert.equal(noteChangement("À facturer", "À facturer"), "Tâche modifiée : « À facturer ».");
  const prerempli = { nom: "Durand", prenom: "Lise" };
  assert.equal(titreApresChangement("DURAND Lise", prerempli, { nom: "Durand", prenom: "Lise" }, "DURAND Lise"), "DURAND Lise");
  assert.equal(titreApresChangement("Mme Durand", prerempli, { nom: "Durand", prenom: "Lise" }, "DURAND Lise"), "Mme Durand", "nom inchangé : le titre reste");
  assert.equal(titreApresChangement("DURAND Lise", prerempli, { nom: "Dupont", prenom: "Lise" }, "DUPONT Lise"), "DUPONT Lise");
});

test("code : le changement agit sur le dossier du magasin, jamais sur un nouveau dossier", () => {
  const actions = lire("app/espace/actions.ts");
  const fonction = actions.slice(actions.indexOf("async function changerTacheDuDossier"), actions.indexOf("async function enTeteSansEnvoi"));
  // Magasin connecté, corbeille exclue, verrou sur la date de mise à jour, annulation seulement si pas commencée
  assert.match(fonction, /\.eq\("owner_id", ownerId\)/);
  assert.match(fonction, /supprime_le/);
  assert.match(fonction, /\.eq\("updated_at", d\.updated_at\)/);
  assert.match(fonction, /\.in\("statut", \[\.\.\.MISSIONS_NON_COMMENCEES\]\)/);
  assert.ok(!/\.insert\(/.test(fonction), "aucun nouveau dossier");
  // La page lit le dossier par lireDossierAChanger (owner_id, corbeille exclue)
  const serveur = lire("lib/changer-tache-serveur.ts");
  assert.match(serveur, /\.eq\("owner_id", ownerId\)/);
  assert.match(serveur, /supprime_le/);
  assert.match(lire("app/espace/vente/page.tsx"), /lireDossierAChanger\(supabase, user\.id/);
});
