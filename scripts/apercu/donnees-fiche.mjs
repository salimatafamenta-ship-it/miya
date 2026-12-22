// Données 100 % FICTIVES pour regarder la fiche du dossier qui suit l'état réel du dossier (APERCU_FICHE=1) :
// mission arrêtée que le dossier a dépassée, carte qui reste tant que l'envoi est à faire, « C'est réglé ».
// Aucun vrai magasin, aucun vrai patient : noms et numéros inventés.

const COMPTE_RENDU = [
  "Échec de la facturation sur la plateforme : la page a répondu « 403 accès refusé » après la connexion.",
  "Étape 1 : connexion à la plateforme réussie.",
  "Étape 2 : recherche du bénéficiaire par numéro de sécurité sociale.",
  "Étape 3 : bénéficiaire trouvé, droits ouverts au 22/12/2026.",
  "Étape 4 : ouverture du formulaire de facturation.",
  "Étape 5 : saisie du montant de 339,91 € pris en charge.",
  "Étape 6 : validation refusée par la plateforme (erreur 403).",
  "Étape 7 : nouvel essai après rechargement, même erreur.",
  "Étape 8 : aucune facture n'a été créée sur la plateforme.",
  "Étape 9 : capture d'écran enregistrée.",
  "Étape 10 : la facture du logiciel n'a pas été modifiée.",
  "À faire : vérifier les accès de la plateforme ou facturer vous-même.",
].join("\n");

/** Les sept dossiers du scénario pour le compte « opticien » (owner), avec leurs missions, factures et tâches. */
export function scenarioFiche({ owner, id, il }) {
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const D = (n) => id("d", 900 + n);
  const M = (n) => id("f", 900 + n);
  const FACTURER = "5c493a3c-8f4f-479c-8287-166e782b45ce";
  const VENTE_PEC = "5965b19f-5e6b-4774-9aa9-90490ea30a1a";
  const dossier = (n, titre, etape, point) => ({
    id: D(n), owner_id: owner, client_id: null, titre, type: "Lunettes", etape, created_at: il(3), updated_at: il(0), parent_id: null, attente: null,
    champs: { mutuelle: "Mutuelle Exemple", montant_total: 480, part_secu: 0.09, part_mutuelle: 339.91, reste_a_charge: 140, monture: "Monture exemple", verres: "Progressifs",
      vente: { point, processus: null, equipement: "Lunettes", typeOptique: "Optique classique", couverture: "Tiers payant" } },
    resume: "", clients: { nom: titre.split(" ")[1] ?? titre, prenom: titre.split(" ")[0], telephone: "", email: "", mutuelle: "Mutuelle Exemple" },
  });
  const dossiers = [
    dossier(1, "Lina EXEMPLE", "facture", { id: "facturer", nom: "À facturer" }),
    dossier(2, "Hugo FICTIF", "facture", { id: "facturer", nom: "À facturer" }),
    dossier(3, "Rose ESSAI", "commande", { id: "pec", nom: "PEC à faire" }),
    dossier(4, "Paul MODELE", "a_facturer", { id: "commande", nom: "Commande à passer" }),
    // Corrections après relecture : la demande de PEC lancée met le dossier au devis (pas réglée), facture enregistrée
    // avant la mission puis envoyée (réglée), vente avec garanties dont la facture est seulement « émise » (pas réglée)
    dossier(5, "Nora TEST", "devis", { id: "pec", nom: "PEC à faire" }),
    dossier(6, "Marc EXEMPLE", "facture", { id: "facturer", nom: "À facturer" }),
    dossier(7, "Léa FICTIVE", "facture", { id: "facturer", nom: "À facturer" }),
  ];
  // Les colonnes lues à plat par la fiche (numero, savoir_faire_id, reglee…) sont recopiées : le faux Supabase ne lit pas `donnees->…`
  const mission = (n, dossierN, o) => {
    const donnees = o.donnees ?? {};
    return {
      id: M(n), owner_id: owner, dossier_id: D(dossierN), pec_id: null, acces_id: null, instructions: "", document_ids: [], capture: null, tentatives: 0,
      autres_acces_ids: [], created_at: il(0.4), updated_at: il(0.35), journal: [{ t: il(0.35), texte: "Validation refusée par la plateforme : erreur 403 au moment d'enregistrer la facture du client sur le portail de la mutuelle." }],
      numero: donnees.numero ?? null, reprise: null, lancement: null, savoir_faire_id: donnees.savoir_faire_id ?? null,
      vente_choix: donnees.vente?.choix ?? null, vente_point: donnees.vente?.point?.id ?? null, reglee: donnees.reglee ?? null,
      ...o, donnees,
    };
  };
  const missions = [
    mission(1, 1, { type: "executer_savoir_faire", titre: "Facturation · Vente prête à facturer", statut: "echec", resultat: { resume: COMPTE_RENDU },
      donnees: { savoir_faire_id: FACTURER, vente: { choix: "facturer", point: { id: "facturer" } } } }),
    mission(2, 2, { type: "executer_savoir_faire", titre: "Facturation · Vente prête à facturer", statut: "echec", resultat: { resume: COMPTE_RENDU },
      donnees: { savoir_faire_id: FACTURER, vente: { choix: "facturer", point: { id: "facturer" } } } }),
    mission(3, 3, { type: "executer_savoir_faire", titre: "Vente · Lunettes avec PEC", statut: "echec", created_at: il(2), updated_at: il(1.9),
      resultat: { resume: "La plateforme ne trouvait pas le bénéficiaire. Demande non envoyée." }, donnees: { savoir_faire_id: VENTE_PEC, vente: { choix: "pec" } } }),
    mission(4, 4, { type: "commander_verres", titre: "Commander les verres", statut: "besoin_humain", created_at: il(1), updated_at: il(0.9),
      resultat: { raison: "Le verrier demande la référence exacte de la monture." }, donnees: { verrier: "Verrier Exemple", reglee: { par: "opticien", le: il(0.2) } } }),
    mission(5, 5, { type: "dossier_pec_complet", titre: "Dossier PEC complet — Nora TEST (Plateforme Exemple)", statut: "besoin_humain", created_at: il(0.5), updated_at: il(0.45),
      journal: [{ t: il(0.46), texte: "Recherche du bénéficiaire pour M. Test sur la plateforme." },
        { t: il(0.45), texte: "🙋 Miya vous passe la main : J'ai trouvé deux bénéficiaires au même nom, nés en 1961 et en 1987. Lequel dois-je choisir ?" }],
      resultat: null, donnees: {} }),
    mission(6, 6, { type: "executer_savoir_faire", titre: "Facturation · Vente prête à facturer", statut: "echec", resultat: { resume: COMPTE_RENDU },
      donnees: { savoir_faire_id: FACTURER, vente: { choix: "facturer", point: { id: "facturer" } } } }),
    mission(7, 7, { type: "facturer_logiciel", titre: "Facturer et télétransmettre F-2026-0007", statut: "echec", created_at: il(0.3), updated_at: il(0.25),
      resultat: { raison: "Le logiciel du magasin était fermé : la plateforme a refusé la connexion du robot pour le bénéficiaire M. Fictive, aucune facture n'a été créée." },
      donnees: { numero: "F-2026-0007" } }),
  ];
  const facture = (n, dossierN, numero, details) => ({
    id: id("5", 900 + n), owner_id: owner, client_id: null, client_nom: dossiers[dossierN - 1].titre, numero, date_emission: aujourdhui,
    echeance: details.envoi_mutuelle === "envoyee" ? new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10) : null,
    montant_ttc: 480, part_secu: 0.09, part_mutuelle: 339.91, reste_a_charge: 140, montant_paye: 0, statut: "emise", details,
    created_at: il(0.1), dossier_id: D(dossierN),
  });
  const factures = [
    facture(1, 1, "6120", { source: "logiciel", envoi_mutuelle: "envoyee", envoyee_le: aujourdhui, enregistree_par: "opticien", numero_logiciel: "6120", emise_le: aujourdhui }),
    facture(2, 2, "6121", { source: "logiciel", envoi_mutuelle: "a_faire", enregistree_par: "opticien", numero_logiciel: "6121", emise_le: aujourdhui }),
    { ...facture(3, 6, "6122", { source: "logiciel", envoi_mutuelle: "envoyee", envoyee_le: aujourdhui, enregistree_par: "opticien", numero_logiciel: "6122", emise_le: aujourdhui }), created_at: il(2) },
    { ...facture(4, 7, "F-2026-0007", { emise_le: aujourdhui, part_mutuelle: 339.91 }), created_at: il(0.31), echeance: new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10) },
  ];
  const prises_en_charge = [
    { id: id("4", 900), owner_id: owner, dossier_id: D(3), organisme: "Mutuelle Exemple", plateforme: "Plateforme Exemple", numero_pec: "PEC-4471", montant_demande: 360,
      montant_accorde: 339.91, statut: "accordee", motif: null, date_validite: new Date(Date.now() + 40 * 86400_000).toISOString().slice(0, 10), details: {}, created_at: il(1.5) },
  ];
  let n = 0;
  const t = (o) => ({ id: id("1", 900 + ++n), owner_id: owner, detail: "La mission n'a pas pu être terminée.", type: "mission", statut: "a_faire", facture_id: null, source: "agent", created_at: il(0.3), ...o });
  const taches = [
    t({ titre: "⚠️ Facturation · Vente prête à facturer : échec", dossier_id: D(1), lien: { mission_id: M(1) } }),
    t({ titre: "⚠️ Facturation · Vente prête à facturer : échec", dossier_id: D(2), lien: { mission_id: M(2) } }),
    t({ titre: "⚠️ Vente · Lunettes avec PEC : échec", dossier_id: D(3), lien: { mission_id: M(3) } }),
    t({ titre: "Rappeler le client pour le rendez-vous", type: "autre", source: "opticien", dossier_id: D(3), lien: null, detail: "" }),
    t({ titre: "🙋 Dossier PEC complet : j'ai besoin de vous", dossier_id: D(5), lien: { mission_id: M(5) } }),
    t({ titre: "⚠️ Facturation · Vente prête à facturer : échec", dossier_id: D(6), lien: { mission_id: M(6) } }),
    t({ titre: "⚠️ Facturer et télétransmettre F-2026-0007 : échec", dossier_id: D(7), lien: { mission_id: M(7) } }),
  ];
  const observations = [
    { id: id("2", 900), owner_id: owner, dossier_id: D(4), auteur: "ia", auteur_nom: null, agent_id: "robot", genre: "note", created_at: il(0.2),
      texte: "Vous avez indiqué avoir réglé vous-même « Commander les verres »." },
  ];
  return { dossiers, missions, factures, prises_en_charge, taches, observations };
}
