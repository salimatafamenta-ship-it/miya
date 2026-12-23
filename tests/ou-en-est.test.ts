// « Où en est le dossier » en trois lignes courtes (lib/fiche-dossier.ts) : phraseCourte, etatDuDossier, prochaineAction.
// Noms et numéros inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import { blocageMission, etatDuDossier, phraseCourte, prochaineAction } from "../lib/fiche-dossier";

test("phraseCourte : la première phrase, sans émoji, espaces normalisés, rien de coupé si c'est court", () => {
  assert.equal(phraseCourte("⚠️  La facture   est prête. Elle part demain."), "La facture est prête.");
  assert.equal(phraseCourte("Bonjour 🙂 le dossier\n est prêt. Suite."), "Bonjour le dossier est prêt.");
  assert.equal(phraseCourte("Court"), "Court");
  assert.equal(phraseCourte(""), "");
  assert.equal(phraseCourte(null), "");
  // « … » seulement si le texte est coupé
  assert.ok(!phraseCourte("Une phrase entière qui tient.").endsWith("…"));
  // Une abréviation en tête n'est pas une fin de phrase
  assert.equal(phraseCourte("M. Exemple a appelé pour sa commande. Rappeler demain."), "M. Exemple a appelé pour sa commande.");
  // … ni au milieu du texte : « M. », « Dr. », « réf. », une initiale
  assert.equal(phraseCourte("Répondre à Miya : Pour le dossier de M. Exemple, quelle carte faut-il utiliser ? La seconde est expirée."),
    "Répondre à Miya : Pour le dossier de M. Exemple, quelle carte faut-il utiliser ?");
  assert.equal(phraseCourte("L'ordonnance du Dr. Modèle est illisible sur la signature. Rien n'est parti."),
    "L'ordonnance du Dr. Modèle est illisible sur la signature.");
  assert.equal(phraseCourte("La plateforme refuse la demande pour le bénéficiaire Mme Exemple, réf. 4471. Vérifiez."),
    "La plateforme refuse la demande pour le bénéficiaire Mme Exemple, réf. 4471.");
  assert.equal(phraseCourte("Fiche client trouvée pour J. Exemple, née en 1961. Suite."), "Fiche client trouvée pour J. Exemple, née en 1961.");
  // Compte rendu en liste : la première ligne assez longue suffit
  assert.equal(phraseCourte("Échec de la facturation sur la plateforme : erreur 403\n- étape 1 : connexion\n- étape 2 : recherche"),
    "Échec de la facturation sur la plateforme : erreur 403");
  assert.equal(phraseCourte("Résumé :\n- La plateforme a refusé l'accès. Rien n'est parti."), "Résumé : La plateforme a refusé l'accès.");
});

test("phraseCourte : coupée sur un mot, jamais au milieu d'un nombre, d'une date ou d'un montant", () => {
  const long = "La mission s'est arrêtée parce que la plateforme demandait une vérification supplémentaire de l'identité du magasin avant toute facturation en ligne";
  const court = phraseCourte(long, 80);
  assert.ok(court.length <= 80, court);
  assert.ok(court.endsWith("…"));
  assert.ok(long.startsWith(court.slice(0, -1)), "coupé sur un espace, sans mot tronqué");
  assert.match(court, /\S…$/);
  // Le montant reste entier : « 339,91 € » n'est jamais séparé de son unité
  const montant = phraseCourte("Le reste à charge du client est de 339,91 € après la part mutuelle", 40);
  assert.ok(!/339,91…$/.test(montant), montant);
  assert.ok(montant.includes("339,91 €") || !montant.includes("339"), montant);
  // Milliers « 1 250,00 € »
  const milliers = phraseCourte("Montant total de la facture : 1 250,00 € à régler", 34);
  assert.ok(!/1…$/.test(milliers) && !/1 250,00…$/.test(milliers), milliers);
  // Date jamais coupée
  const date = phraseCourte("Facture n° 7781 envoyée à la mutuelle le 22/12/2026 par vous", 50);
  assert.ok(date.includes("22/12/2026") || !date.includes("22/"), date);
  // « n° » reste avec son numéro
  assert.ok(!/n°…$/.test(phraseCourte("Une longue phrase qui parle de la facture n° 7781 envoyée", 46)));
});

const envoyee = { numero: "7781", statut: "emise", date_emission: "2026-12-22", created_at: "2026-12-22T10:00:00Z",
  details: { source: "logiciel", envoi_mutuelle: "envoyee", envoyee_le: "2026-12-22", numero_logiciel: "7781" } };

test("État : d'après le dossier réel, en une phrase courte", () => {
  assert.equal(etatDuDossier({ etape: "facture", factures: [envoyee], missions: 1 }),
    "Facturé · attente paiement · facture n° 7781 du 22/12/2026, envoyée le 22/12/2026.");
  const aEnvoyer = { ...envoyee, details: { source: "logiciel", envoi_mutuelle: "a_faire" } };
  assert.equal(etatDuDossier({ etape: "facture", factures: [aEnvoyer] }), "Facturé · pas encore envoyé · facture n° 7781 du 22/12/2026.");
  const portail = { ...envoyee, details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Plateforme Exemple" } } };
  assert.equal(etatDuDossier({ etape: "facture", factures: [portail] }),
    "Facturé sur le logiciel · à facturer sur Plateforme Exemple · facture n° 7781 du 22/12/2026.");
  assert.equal(etatDuDossier({ etape: "facture", factures: [{ ...portail, details: { ...portail.details, envoi_mutuelle: "envoyee", envoyee_le: "2026-12-23" } }] }),
    "Facturé · attente paiement · facture n° 7781 du 22/12/2026, facturée sur Plateforme Exemple le 23/12/2026.");
  assert.equal(etatDuDossier({ etape: "paye", factures: [{ ...envoyee, statut: "payee" }] }), "Payé · facture n° 7781 du 22/12/2026, payée.");
  // Une demande de prise en charge
  assert.equal(etatDuDossier({ etape: "pec_a_faire", pecs: [{ statut: "accordee", organisme: "Mutuelle Exemple", numero_pec: "A-12", date_validite: "2027-01-31" }], missions: 2 }),
    "PEC à faire · demande Mutuelle Exemple accordée (n° A-12), valable jusqu’au 31/01/2027.");
  assert.equal(etatDuDossier({ etape: "pec_a_faire", pecs: [{ statut: "envoyee", plateforme: "Plateforme Exemple" }] }), "PEC à faire · demande Plateforme Exemple envoyée.");
  // Rien : la phrase d'avant, seulement s'il n'y a ni mission, ni facture, ni prise en charge
  assert.equal(etatDuDossier({ etape: "pec_a_faire" }), "PEC à faire · Miya n'a encore rien fait sur ce dossier.");
  assert.equal(etatDuDossier({ etape: "commande", missions: 1 }), "Commandé.");
  // L'ancien résumé complète, coupé à sa première phrase
  assert.equal(etatDuDossier({ etape: "commande", missions: 1, resume: "Verres commandés chez le verrier. Livraison prévue lundi.\nDétail : …" }),
    "Commandé · Verres commandés chez le verrier.");
  // Toujours court
  assert.ok(etatDuDossier({ etape: "commande", missions: 1, resume: "x ".repeat(400) }).length <= 160);
});

test("Prochaine action : textes courts, et ce que l'étape laisse à faire", () => {
  const compteRendu = "Échec : la plateforme a répondu 403 au moment de facturer. " + "Détail de l'étape suivante. ".repeat(20);
  const b = blocageMission({ id: "m1", titre: "Facturation", statut: "echec", resultat: { resume: compteRendu } }, { derniere: true });
  const a = prochaineAction({ blocage: b });
  assert.equal(a.texte, "La mission s’est arrêtée : Échec : la plateforme a répondu 403 au moment de facturer.");
  assert.ok(a.texte.length <= 90);
  // Un motif d'une seule longue phrase tient sur une ligne : coupé sur un mot, avec « … »
  const long = blocageMission({ id: "m2", titre: "Facturation", statut: "echec",
    resultat: { raison: "la page a répondu « 403 accès refusé » après la connexion au portail de la plateforme et le robot n'a pas pu continuer" } }, { derniere: true });
  const coupe = prochaineAction({ blocage: long }).texte;
  assert.ok(coupe.length <= 90 && coupe.endsWith("…"), coupe);
  assert.ok(prochaineAction({ question: "Pour le dossier de M. Exemple, quelle carte utiliser entre celle de 1961 et celle de 1987, la seconde étant expirée depuis peu ?" }).texte.length <= 90);
  assert.equal(b?.compteRendu, compteRendu.trim(), "le compte rendu complet reste disponible pour le dépliant");
  assert.equal(prochaineAction({ premiereTache: "⚠️ Rappeler le client" }).texte, "Rappeler le client");
  // Rien n'attend : d'après l'étape
  assert.equal(prochaineAction({ etape: "facture", factures: [envoyee] }).texte, "Attendre le paiement de la mutuelle.");
  assert.equal(prochaineAction({ etape: "facture", factures: [{ ...envoyee, details: { envoi_mutuelle: "a_faire" } }] }).texte, "Envoyer la facture n° 7781 à la mutuelle.");
  assert.equal(prochaineAction({ etape: "facture", factures: [{ ...envoyee, details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Plateforme Exemple" } } }] }).texte,
    "Facturer la facture n° 7781 sur Plateforme Exemple.");
  assert.equal(prochaineAction({ etape: "paye" }).texte, "Rien à faire.");
  assert.equal(prochaineAction({ etape: "clos" }).texte, "Rien à faire.");
  assert.equal(prochaineAction({ etape: "commande" }).texte, "Aucune action en attente.");
  assert.equal(prochaineAction({}).texte, "Aucune action en attente.");
});

test("Prochaine action : un dossier passé « Clos » dont la facture reste à facturer sur la plateforme le dit (comme la ligne « État »)", () => {
  const aFacturer = { ...envoyee, numero: "9001", details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Mutuelle Exemple" } } };
  for (const etape of ["clos", "sans_suite", "paye"]) {
    assert.equal(prochaineAction({ etape, factures: [aFacturer] }).texte, "Facturer la facture n° 9001 sur Mutuelle Exemple.", etape);
  }
  // La ligne « État » et la « Prochaine action » disent la même chose
  assert.equal(etatDuDossier({ etape: "clos", factures: [aFacturer] }), "Clos · facture n° 9001 du 22/12/2026, à facturer sur Mutuelle Exemple.");
  // Facturée sur la plateforme, payée, annulée ou encore en brouillon : rien à faire sur un dossier clos, comme avant
  const facturee = { ...aFacturer, details: { ...aFacturer.details, envoi_mutuelle: "envoyee", envoyee_le: "2026-12-23" } };
  assert.equal(prochaineAction({ etape: "clos", factures: [facturee] }).texte, "Rien à faire.");
  assert.equal(prochaineAction({ etape: "clos", factures: [{ ...aFacturer, statut: "annulee" }] }).texte, "Rien à faire.");
  assert.equal(prochaineAction({ etape: "clos", factures: [{ ...aFacturer, statut: "brouillon" }] }).texte, "Rien à faire.");
  assert.equal(prochaineAction({ etape: "clos", factures: [envoyee] }).texte, "Rien à faire.");
  // Facture à envoyer par courriel sur un dossier clos : la même phrase qu'à l'étape « Facturé »
  assert.equal(prochaineAction({ etape: "clos", factures: [{ ...envoyee, details: { envoi_mutuelle: "a_faire" } }] }).texte, "Envoyer la facture n° 7781 à la mutuelle.");
  // Une question ou une mission bloquée passe toujours avant
  assert.equal(prochaineAction({ question: "Quel verrier ?", etape: "clos", factures: [aFacturer] }).cible, "conversation");
});
