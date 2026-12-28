// « Changer de tâche » : corrections après relecture (valeurs reprises, missions pas finies, délai pendant la saisie).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  choixActuelDe, compteRenduMissions, DELAI_MODIFICATION_MINUTES, messageMissionsEnAttente, missionCommencee, pairesDuDossier,
  pasAvantPendantModification, repartirMissions, valeursDuDossier,
} from "../lib/changer-tache";
import { cleExigence } from "../lib/points-depart";
import { nomQuestion } from "../lib/formulaire-vente";

const lire = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

test("valeurs du dossier : une correction faite sur la fiche du dossier prime sur la vente figée", () => {
  const champs = {
    mutuelle: "Harmonie", numero_pec: "NOUVEAU-9", monture: "Lindberg", prix_monture: "320", verres: "Varilux", transition: "Oui", couleur: "Gris",
    vente: { fiche: {
      organisme: { mutuelle: "MGEN" }, demande: { reference: "ANCIEN-1" }, monture: { designation: "Ray-Ban", prix: "120" },
      verres: { designation: "Essilor" }, transition: "Non", couleur: "",
    } },
  };
  const v = valeursDuDossier(champs);
  assert.equal(v.mutuelle, "Harmonie");
  assert.equal(v.pec_reference, "NOUVEAU-9");
  assert.equal(v.monture, "Lindberg");
  assert.equal(v.prix_monture, "320");
  assert.equal(v.verres, "Varilux");
  assert.equal(v.transition, "Oui");
  assert.equal(v.couleur, "Gris");
  // Sans champ du dossier : la fiche de la vente
  const seule = valeursDuDossier({ vente: champs.vente });
  assert.equal(seule.mutuelle, "MGEN");
  assert.equal(seule.pec_reference, "ANCIEN-1");
});

test("valeurs du dossier : début souhaité, commande partie, sous-dossier lentilles, informations et questions ajoutées", () => {
  const v = valeursDuDossier({ vente: {
    commandePartie: false, avecLentilles: true,
    informations: { telephone: "0601", "Numéro d’adhérent du conjoint": "X42" },
    questionsAjoutees: [{ id: "q1", valeur: "Oui" }, { id: "q2", valeur: ["A", "B"] }, { id: "", valeur: "x" }],
    fiche: { debut: { quand: "evenement", valeur: "à réception de la carte" } },
  } });
  assert.equal(v.debut, "evenement");
  assert.equal(v.debut_valeur, "à réception de la carte");
  assert.equal(v.commande_partie, "non");
  assert.equal(v.avec_lentilles, "on");
  assert.equal(v[cleExigence("information", "Numéro d’adhérent du conjoint")], "X42");
  assert.equal(v[cleExigence("information", "telephone")], undefined, "le téléphone a son propre champ");
  assert.equal(v[nomQuestion("q1")], "Oui");
  assert.deepEqual(v[nomQuestion("q2")], ["A", "B"]);
  assert.equal(valeursDuDossier({ vente: { commandePartie: true } }).commande_partie, "oui");
  // « Immédiatement » n'est pas repris (c'est la valeur de départ de l'écran)
  assert.equal(valeursDuDossier({ vente: { fiche: { debut: { quand: "maintenant" } } } }).debut, undefined);
});

test("paires de verres enregistrées : reprises dans l'ordre avec leurs traitements et mesures", () => {
  const paires = pairesDuDossier({ vente: { commande: { responsable: "Miya commande", paires: [
    { id: "ordonnance", source: "ordonnance", transition: "Oui", couleur: "Brun", antireflet: "Filtre lumière bleue", instructions: "indice 1.67" },
    { id: "autre-0", source: "autre", transition: "Non", couleur: null, antireflet: "Classique", instructions: "solaire",
      od: { sphere: "-1,00", cylindre: "", axe: "", addition: "" }, og: { sphere: "-1,25" } },
    { id: "x", source: "inconnue" },
  ] } } });
  assert.equal(paires.length, 2);
  assert.deepEqual(paires[0], { source: "ordonnance", transition: "Oui", couleur: "Brun", antireflet: "Filtre lumière bleue", instructions: "indice 1.67", mesures: {} });
  assert.deepEqual(paires[1].mesures, { od_sphere: "-1,00", og_sphere: "-1,25" });
  assert.deepEqual(pairesDuDossier({ vente: { commande: null } }), []);
});

test("missions pas finies : en attente de réponse, de document, de budget, ou déjà commencées, le changement est refusé", () => {
  const r = repartirMissions([
    { id: "1", statut: "en_attente" },
    { id: "2", statut: "besoin_humain" }, { id: "3", statut: "attente_document" }, { id: "4", statut: "pause_budget" },
    { id: "5", statut: "a_valider", donnees: { validation_geste: { etat: "attendue" } } },
    { id: "6", statut: "en_attente", journal: [{ texte: "Formulaire rempli" }] },
    { id: "7", statut: "en_attente", donnees: { reprise: { journal: [] } } },
    { id: "8", statut: "a_valider", donnees: { pas_avant: "2026-12-22T10:00:00Z" } },
    { id: "9", statut: "echec" }, { id: "10", statut: "en_cours" },
  ]);
  assert.deepEqual(r.aAnnuler.map((m) => m.id), ["1", "8"]);
  assert.deepEqual(r.enAttente.map((m) => m.id), ["2", "3", "4", "5", "6", "7"]);
  assert.deepEqual(r.auTravail.map((m) => m.id), ["10"]);
  assert.deepEqual(r.gardees.map((m) => m.id), ["9"]);
  assert.ok(!missionCommencee({ journal: [], donnees: {} }));
  const msg = messageMissionsEnAttente(["Facturation"]);
  assert.match(msg, /« Facturation »/);
  assert.match(msg, /supprimez-la depuis « Missions », puis changez de tâche/);
});

test("compte rendu : un échec n'est jamais présenté comme « Déjà réalisé »", () => {
  const cr = compteRenduMissions([
    { id: "1", titre: "Facturation", statut: "echec", resultat: { erreur: "Plateforme indisponible" } },
    { id: "2", titre: "PEC", statut: "terminee", resultat: { resume: "Demande déposée, n° 456." } },
    { id: "3", titre: "Question", statut: "besoin_humain", resultat: { message: "Miya a besoin de vous : quel montant facturer ?" } },
  ]);
  const [faites, tentees] = cr.split("\n\n");
  assert.match(faites, /^Déjà réalisé/);
  assert.match(faites, /« PEC » \(terminée\)/);
  assert.ok(!faites.includes("Facturation") && !cr.includes("quel montant"));
  assert.match(tentees, /^Tentatives non abouties/);
  assert.match(tentees, /« Facturation » \(en échec\) : Plateforme indisponible/);
  assert.match(compteRenduMissions([{ id: "1", titre: "F", statut: "echec", resultat: { erreur: "x" } }]), /^Tentatives non abouties/);
});

test("tâche actuelle : le choix enregistré, sinon le point de départ publié", () => {
  assert.equal(choixActuelDe({ vente: { choix: "facturer", points: [{ id: "p1" }] } }), "facturer");
  assert.equal(choixActuelDe({ vente: { point: { id: "p1" }, points: [{ id: "p1", nom: "Vente lentilles" }] } }), "point:p1");
  assert.equal(choixActuelDe({ vente: { points: [] } }), "");
  assert.equal(choixActuelDe(null), "");
});

test("délai pendant une modification : repoussé de 30 minutes, jamais avancé", () => {
  const t = new Date("2026-12-22T10:00:00Z");
  assert.equal(DELAI_MODIFICATION_MINUTES, 30);
  assert.equal(pasAvantPendantModification("2026-12-22T10:01:40Z", t), "2026-12-22T10:30:00.000Z");
  assert.equal(pasAvantPendantModification("2026-12-22T12:00:00Z", t), "2026-12-22T12:00:00.000Z");
  assert.equal(pasAvantPendantModification(undefined, t), "2026-12-22T10:30:00.000Z");
});

test("code : refus et gardes du changement de tâche, avant toute écriture", () => {
  const actions = lire("app/espace/actions.ts");
  const lancer = actions.slice(actions.indexOf("export async function lancerVente"), actions.indexOf("type FinVente"));
  assert.ok(lancer.indexOf("changement.enAttente.length") > 0 && lancer.indexOf("changement.enAttente.length") < lancer.indexOf("creerVente("));
  const creer = actions.slice(actions.indexOf("async function creerVente"), actions.indexOf("async function changerTacheDuDossier"));
  // Facture déjà émise ou préparée, dépôt de PEC à vérifier : vérifiés avant d'écrire dans le dossier
  assert.ok(creer.indexOf("refusOperationSurDossier(") > 0 && creer.indexOf("refusOperationSurDossier(") < creer.indexOf("changerTacheDuDossier("));
  // Une mission qui existait avant le changement n'est jamais annoncée comme « confiée »
  assert.equal((creer.match(/changement\?\.missions\.some\(/g) ?? []).length, 2);
  // L'ordonnance lentilles va dans le sous-dossier qui existe déjà
  assert.match(creer, /rangerPieces\(supabase, ownerId, changement\.sousLentilles, lentilles\)/);
  // Le délai est annoncé par Miya, pas signé « Opticien »
  assert.match(actions, /await noter\(supabase, dossierId, phrase, "ia"\)/);
  const changer = actions.slice(actions.indexOf("async function changerTacheDuDossier"), actions.indexOf("async function enTeteSansEnvoi"));
  assert.match(changer, /missions\.enAttente\.length/);
  // L'ancien parcours démarré depuis la fiche part avec l'ancienne vente
  assert.match(changer, /const \{ parcours_points: parcoursAvant, \.\.\.garde \} = avant/);
  const serveur = lire("lib/changer-tache-serveur.ts");
  assert.match(serveur, /\.not\("statut", "in", "\(brouillon,annulee\)"\)/);
  assert.match(serveur, /factureEnAttente\(/);
  assert.match(serveur, /details->>etat_envoi/);
});

test("code : l'écran garde la saisie (réponse du serveur, rafraîchissement, sous-page réaffichée)", () => {
  const form = lire("app/espace/vente/FormulaireVente.tsx");
  // En phase de capture : l'annulation précède l'écoute de PiecesJointes, qui garde alors les pièces déposées
  assert.match(form, /f\.addEventListener\("reset", garder, true\)/);
  assert.match(form, /if \(!f\.elements\.namedItem\(nom\)\) \{ posees\.current\.delete\(nom\); continue; \}/);
  assert.match(form, /paires=\{dossier\?\.paires\}/);
  const page = lire("app/espace/vente/page.tsx");
  // Clés stables, distinctes de celle de RetourEnHaut (l'identifiant du dossier précédent)
  assert.match(page, /<EcranVente key=\{`changer-\$\{aChanger\.dossier\.id\}`\}/);
  assert.match(page, /<EcranVente key=\{`vente-\$\{precedent\?\.id \?\? "vierge"\}`\}/);
  assert.ok(!page.includes("key={donnees.idVente}"));
  assert.match(page, /<DepartDiffere dossierId=\{aChanger\.dossier\.id\} surLaVente \/>/);
  const compte = lire("app/espace/dossiers/[id]/CompteARebours.tsx");
  assert.match(compte, /const fin = Date\.now\(\) \+ resteInitial/);
  assert.match(compte, /await retenirPendantModification\(missionId\)/);
  // Sur la vente rouverte, quel que soit le lien qui l'a ouverte (bandeau, menu « Plus »…), la mission est retenue au
  // montage, et « Elle attend » n'est écrit qu'une fois la retenue confirmée
  const debut = compte.indexOf("if (!surLaVente || retenueDe.current === missionId) return;");
  assert.ok(debut > 0);
  const effet = compte.slice(debut);
  assert.match(effet.slice(0, 400), /void retenirPendantModification\(missionId\)\.then\(\(r\) => \{\s*if \(r\.ok\) setRetenue\(true\); else setEtat\(r\);\s*router\.refresh\(\);/);
  assert.match(compte, /\? retenue\s*\? "\. Elle attend pendant votre modification/);
  const actions = lire("app/espace/dossiers/[id]/depart-actions.ts");
  const retenir = actions.slice(actions.indexOf("export async function retenirPendantModification"));
  assert.match(retenir, /requireUser\(\)/);
  assert.equal((retenir.match(/\.eq\("owner_id", user\.id\)\.eq\("statut", "en_attente"\)/g) ?? []).length, 2);
});
