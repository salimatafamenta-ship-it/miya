// Données 100 % FICTIVES pour regarder « À traiter » avec un trop-plein de tâches (APERCU_TACHES=tri) :
// essais successifs d'une même mission, doublons, prise en main urgente, rafale de la conversation, vieilles alertes.
// Aucun vrai magasin, aucun vrai patient.

/** Rend les missions et les tâches du scénario pour le compte « opticien » (owner) et ses dossiers. */
export function scenarioTaches({ owner, dossiers, id }) {
  const h = (heures) => new Date(Date.now() - heures * 3600_000).toISOString();
  const M = (n) => id("f", 100 + n);
  const [d1, , d3, , d5, , d7, , d9, d10] = dossiers.filter((d) => d.owner_id === owner).map((d) => d.id);
  const mission = (n, statut, dossier_id, titre, heures) => ({
    id: M(n), owner_id: owner, dossier_id, pec_id: null, acces_id: null, type: "executer_savoir_faire", titre, instructions: "", donnees: {},
    document_ids: [], statut, resultat: null, journal: [], capture: null, tentatives: 0, created_at: h(heures), updated_at: h(heures - 1), autres_acces_ids: [],
  });
  const missions = [
    // Facturation d'un même dossier : deux essais ratés puis un essai terminé (cas réel du 21/12)
    mission(1, "echec", d1, "Facturation (exemple)", 96), mission(2, "besoin_humain", d1, "Facturation (exemple)", 72), mission(3, "terminee", d1, "Facturation (exemple)", 26),
    mission(4, "prise_en_main", d3, "Demande de prise en charge (exemple)", 2), mission(5, "en_cours", d3, "Demande de prise en charge (exemple)", 30),
    mission(6, "echec", d5, "Commander des verres (exemple)", 20), mission(7, "a_valider", d7, "Envoyer la facture (exemple)", 10),
    mission(8, "echec", null, "Relevé des paiements (exemple)", 440),
  ];
  let n = 0;
  const t = (o) => ({ id: id("1", 500 + ++n), owner_id: owner, detail: "", type: "autre", statut: "a_faire", facture_id: null, lien: {}, source: "agent", dossier_id: null, ...o });
  const taches = [
    // Essais successifs de la facturation : tout ceci n'a plus lieu d'être (sauf l'envoi à vérifier)
    t({ titre: "⚠️ Facturation (exemple) : échec", type: "mission", dossier_id: d1, lien: { mission_id: M(1) }, created_at: h(95), detail: "La mission n'a pas pu être terminée." }),
    t({ titre: "⚠️ Facturation (exemple) : échec", type: "mission", dossier_id: d1, lien: { mission_id: M(1) }, created_at: h(94), detail: "La mission n'a pas pu être terminée." }),
    t({ titre: "Facturation (exemple) : vérifiez avant de reprendre", type: "mission", dossier_id: d1, lien: { mission_id: M(1) }, created_at: h(90), detail: "Vérifiez sur la plateforme." }),
    t({ titre: "Facturation (exemple) : vérification nécessaire", type: "mission", dossier_id: d1, lien: { mission_id: M(2) }, created_at: h(70), detail: "Mission interrompue." }),
    t({ titre: "🙋 Facturation (exemple) : j'ai besoin de vous", type: "mission", dossier_id: d1, lien: { mission_id: M(2) }, created_at: h(69), detail: "Le numéro d'adhérent est illisible." }),
    t({ titre: "🙋 Facturation (exemple) : j'ai besoin de vous", type: "mission", dossier_id: d1, lien: { mission_id: M(3) }, created_at: h(27), detail: "Connexion refusée." }),
    t({ titre: "Facturation (exemple) : envoi à vérifier", type: "mission", dossier_id: d1, lien: { mission_id: M(3) }, created_at: h(25), detail: "Rien ne prouve le dépôt : vérifiez sur la plateforme." }),
    // Prise en main : urgente tant que la mission attend ; l'ancienne d'une mission relancée est fermée
    t({ titre: "🙋 URGENT : Miya a besoin de vous — Demande de prise en charge (exemple)", type: "prise_en_main", dossier_id: d3, lien: { mission_id: M(4) }, created_at: h(1.5), detail: "Le site demande un code reçu par SMS." }),
    t({ titre: "🙋 URGENT : Miya a besoin de vous — Demande de prise en charge (exemple)", type: "prise_en_main", dossier_id: d3, lien: { mission_id: M(5) }, created_at: h(29), detail: "Captcha à résoudre." }),
    t({ titre: "⚠️ Demande de prise en charge (exemple) : échec", type: "mission", dossier_id: d3, lien: { mission_id: M(5) }, created_at: h(28) }),
    // À faire : dernier essai en échec, validation, accès, document, e-mail, relance, prise en charge par e-mail
    t({ titre: "⚠️ Commander des verres (exemple) : échec", type: "mission", dossier_id: d5, lien: { mission_id: M(6) }, created_at: h(19), detail: "Le verrier ne répond pas." }),
    t({ titre: "Envoyer la facture (exemple) : à valider", type: "mission", dossier_id: d7, lien: { mission_id: M(7) }, created_at: h(9), detail: "Tout est prêt : validez pour envoyer." }),
    t({ titre: "Demande de prise en charge (exemple) : ajoutez l'accès à la plateforme Exemple", type: "acces", dossier_id: d7, created_at: h(8), detail: "Ajoutez-le dans Sites et accès." }),
    t({ titre: "Ordonnance à scanner dans le logiciel avant le 26/12", dossier_id: d5, lien: { document_id: id("2", 900) }, created_at: h(5), detail: "Scannez-la avant cette date." }),
    t({ titre: "Ordonnance à scanner dans le logiciel avant le 26/12", dossier_id: d5, lien: { document_id: id("2", 900) }, created_at: h(5), detail: "Scannez-la avant cette date." }),
    t({ titre: "Email mutuelle : Accord de prise en charge (exemple)", type: "email", source: "email", lien: { email_id: id("3", 1) }, created_at: h(4), detail: "Accord reçu.\n→ Rattacher au dossier." }),
    t({ titre: "Relancer Claire Martin — facture FA-100 (119.91 €)", type: "relance", source: "planifie", dossier_id: d1, created_at: h(30), detail: "SMS proposé : Bonjour…" }),
    t({ titre: "Prise en charge Exemple à envoyer par e-mail — Inès Petit", type: "pec", dossier_id: d5, created_at: h(3), detail: "Vérifiez puis envoyez.",
      lien: { brouillon: { to: "pec@mutuelle.exemple", subject: "Demande de prise en charge optique — Inès Petit", text: "Bonjour,\n\nVeuillez trouver ci-joint notre demande." } } }),
    // Tâches de l'opticien : jamais fermées automatiquement, même en double
    t({ titre: "Appeler Mme Leroy pour l'essayage", source: "opticien", dossier_id: d10, created_at: h(6) }),
    t({ titre: "Appeler Mme Leroy pour l'essayage", source: "opticien", dossier_id: d10, created_at: h(6) }),
    // Rafale de la conversation du dossier (anciennes suggestions) et une tâche avec rappel demandé
    ...["Vérifier la mutuelle de M. Exemple", "Demander la carte Vitale", "Relire le devis avec le client", "Vérifier l'ordonnance (date)", "Prévoir l'essayage"]
      .map((titre, i) => t({ titre, dossier_id: d9, created_at: h(2 - i * 0.01) })),
    t({ titre: "Rappeler le laboratoire pour le délai", dossier_id: d9, lien: { origine: "conversation", rappel: true }, created_at: h(1) }),
    // Service : vieille alerte (le service a refonctionné depuis) et blocage actuel
    t({ titre: "IA indisponible : crédits épuisés ou clé invalide", type: "blocage", created_at: h(19 * 24), detail: "Rechargez les crédits." }),
    t({ titre: "⏸️ Service Miya momentanément indisponible", type: "mission", lien: { mission_id: M(8) }, created_at: h(18 * 24), detail: "Relancez plus tard." }),
    t({ titre: "Budget IA atteint : appels bloqués", type: "blocage", created_at: h(0.5), detail: "Les appels à l'IA sont bloqués." }),
    t({ titre: "Budget IA : 50 % atteint", type: "blocage", created_at: h(48), detail: "Seuil franchi." }),
    t({ titre: "Budget IA : 80 % atteint", type: "blocage", created_at: h(12), detail: "Seuil franchi." }),
    // Synthèses et vieille mission de test
    t({ titre: "Synthèse de la semaine : 320.00 € en attente", type: "synthese", source: "planifie", created_at: h(20 * 24), detail: "Synthèse." }),
    t({ titre: "Synthèse de la semaine : 410.00 € en attente", type: "synthese", source: "planifie", created_at: h(6 * 24), detail: "Synthèse." }),
    t({ titre: "⚠️ Mission de test : échec", type: "mission", lien: { mission_id: M(9) }, created_at: h(19 * 24), detail: "Essai." }),
  ];
  return { missions, taches };
}
