// Données 100 % FICTIVES pour l'aperçu local (captures, tests de navigation). Aucun vrai magasin,
// aucun vrai patient. Les noms sont inventés.
import { scenarioTaches } from "./donnees-taches.mjs";
import { scenarioFiche } from "./donnees-fiche.mjs";
import { scenarioChamps } from "./donnees-champs.mjs";
const ADMIN = "a0000000-0000-4000-8000-000000000001";
const OPT = "b0000000-0000-4000-8000-000000000002";
const OPT2 = "b0000000-0000-4000-8000-000000000003";
const OPT3 = "b0000000-0000-4000-8000-000000000004";
const maintenant = Date.now();
const il = (jours) => new Date(maintenant - jours * 86400_000).toISOString();
const dans = (jours) => new Date(maintenant + jours * 86400_000).toISOString().slice(0, 10);
const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const UTILISATEURS = {
  admin: { id: ADMIN, aud: "authenticated", role: "authenticated", email: "creatrice@exemple.test", app_metadata: { role: "admin" }, user_metadata: {}, created_at: il(200) },
  opticien: { id: OPT, aud: "authenticated", role: "authenticated", email: "contact@optique-lilas.exemple", app_metadata: {}, user_metadata: {}, created_at: il(20) },
};

const magasins = [
  { owner_id: ADMIN, nom: "Magasin pilote (fictif)", adresse: "1 rue de l'Exemple, 75000 Paris", siret: null, telephone: "01 00 00 00 00", email: "pilote@exemple.test", mentions_facture: "", autonomie: "validation", parametres: {}, onboarding_termine: true, created_at: il(200), robot: "pc", mode_demo: true },
  { owner_id: OPT, nom: "Optique des Lilas", adresse: "12 avenue des Lilas, 69000 Lyon", siret: "00000000000000", telephone: "04 00 00 00 00", email: "contact@optique-lilas.exemple", mentions_facture: "", autonomie: "validation", parametres: { logiciel: "Exemple Optique" }, onboarding_termine: true, created_at: il(20), robot: "pc", mode_demo: true },
  { owner_id: OPT2, nom: "Lunetterie du Port", adresse: "3 quai du Port, 13000 Marseille", email: "bonjour@lunetterie-port.exemple", parametres: {}, onboarding_termine: true, created_at: il(60), robot: "serveur", mode_demo: false },
  { owner_id: OPT3, nom: "Vision Centre", adresse: "8 place Centrale, 33000 Bordeaux", email: "vision@centre.exemple", parametres: {}, onboarding_termine: false, created_at: il(2), robot: "pc", mode_demo: true },
];
const abonnements = [
  { owner_id: ADMIN, statut: "essai", essai_fin: dans(300), prix_mensuel_ht: 0, debut: il(200), fin: null, note_admin: "", updated_at: il(1) },
  { owner_id: OPT, statut: "essai", essai_fin: dans(9), prix_mensuel_ht: 990, debut: il(5), fin: null, note_admin: "", updated_at: il(1) },
  { owner_id: OPT2, statut: "actif", essai_fin: il(30), prix_mensuel_ht: 890, debut: il(60), fin: null, note_admin: "Prix négocié (exemple)", updated_at: il(10) },
  { owner_id: OPT3, statut: "essai", essai_fin: dans(12), prix_mensuel_ht: 990, debut: il(2), fin: null, note_admin: "", updated_at: il(2) },
];
const clients = [
  ["Martin", "Claire", "Mutuelle Exemple"], ["Bernard", "Louis", "Assurance Test"], ["Petit", "Inès", "Mutuelle Exemple"],
  ["Durand", "Hugo", "Prévoyance Fictive"], ["Leroy", "Emma", "Assurance Test"], ["Moreau", "Nathan", "Mutuelle Exemple"],
].map(([nom, prenom, mutuelle], i) => ({ id: id("c", i + 1), owner_id: i < 5 ? OPT : ADMIN, nom, prenom, date_naissance: "1980-01-01", telephone: "06 00 00 00 0" + i, email: `${prenom.toLowerCase()}@exemple.test`, mutuelle, notes: "", created_at: il(10 - i) }));
const etapes = ["pec_a_faire", "attente_document", "devis", "commande", "a_facturer", "facture", "paye", "clos", "sans_suite"];
const dossiers = clients.flatMap((c, i) => [0, 1].map((k) => ({
  id: id("d", i * 2 + k + 1), owner_id: c.owner_id, client_id: c.id, titre: `${c.prenom} ${c.nom}`, type: k ? "Lentilles" : "Lunettes",
  etape: etapes[(i * 2 + k) % etapes.length], created_at: il(12 - i), updated_at: il(i), parent_id: null, attente: null,
  champs: { mutuelle: c.mutuelle, montant_total: 420 + i * 35, part_secu: 0.09, part_mutuelle: 300, reste_a_charge: 119.91, monture: "Monture exemple", verres: "Progressifs" },
  resume: "Dossier d'exemple, données fictives.", clients: { nom: c.nom, prenom: c.prenom, telephone: c.telephone, email: c.email, mutuelle: c.mutuelle },
})));
const acces = [
  { id: id("e", 1), owner_id: OPT, nom: "Logiciel du magasin (exemple)", type: "logiciel", url: "https://logiciel.exemple", identifiant: "magasin", mot_de_passe_chiffre: null, consignes: "", created_at: il(10), interface: 1 },
  { id: id("e", 2), owner_id: OPT, nom: "Plateforme tiers payant (exemple)", type: "plateforme", url: "https://plateforme.exemple", identifiant: "magasin", mot_de_passe_chiffre: null, consignes: "", created_at: il(9), interface: 2 },
  { id: id("e", 3), owner_id: ADMIN, nom: "Plateforme tiers payant (exemple)", type: "plateforme", url: "https://plateforme.exemple", identifiant: "pilote", mot_de_passe_chiffre: null, consignes: "", created_at: il(90), interface: 1 },
];
const statutsMission = ["en_attente", "a_valider", "en_cours", "prise_en_main", "terminee", "echec", "annulee", "attente_document", "terminee"];
const missions = statutsMission.map((s, i) => ({
  id: id("f", i + 1), owner_id: i % 2 ? ADMIN : OPT, dossier_id: dossiers[i].id, pec_id: null, acces_id: acces[i % 2].id, type: "envoyer_pec",
  titre: ["Demande de prise en charge", "Commander des verres", "Facturer et télétransmettre"][i % 3] + " (exemple)",
  instructions: "", donnees: {}, document_ids: [], statut: s, resultat: s === "terminee" ? { resume: "Fait (exemple)." } : null,
  journal: [{ t: il(0), texte: "Étape d'exemple" }], capture: null, tentatives: 0, created_at: il(i), updated_at: il(i), autres_acces_ids: [],
}));
const minis = [
  ["Se connecter à la plateforme", []], ["Chercher le bénéficiaire", []], ["Saisir l'équipement", []],
];
const savoir_faire = [
  ...minis.map(([titre], i) => ({ id: id("9", i + 1), owner_id: ADMIN, titre, declencheur: "etape", etapes: [{ texte: "Geste d'exemple " + (i + 1) }], procedure: "1. Geste d'exemple", publie: false, partage: true, statut: "valide", site: "Plateforme tiers payant (exemple)", acces_id: acces[2].id, description: "", origine: "ecrit", created_at: il(30), updated_at: il(3 + i), mission_id: null })),
  { id: id("9", 10), owner_id: ADMIN, titre: "Demande de prise en charge (exemple)", declencheur: "pec", publie: true, partage: true, statut: "valide", site: "Plateforme tiers payant (exemple)", acces_id: acces[2].id, description: "Exemple de tâche avec mini-tâches.", origine: "ecrit", created_at: il(20), updated_at: il(1), mission_id: null,
    etapes: [{ texte: "", brique: id("9", 1) }, { texte: "", brique: id("9", 2) }, { texte: "Vérifier le montant", attention: "Ne jamais valider sans relire" }, { texte: "", brique: id("9", 3) }], procedure: "" },
  { id: id("9", 11), owner_id: ADMIN, titre: "Relevé des paiements (exemple)", declencheur: "manuel", publie: false, partage: true, statut: "valide", site: null, acces_id: null, description: "", origine: "ecrit", created_at: il(15), updated_at: il(2), mission_id: null, etapes: [{ texte: "Ouvrir le relevé" }], procedure: "1. Ouvrir le relevé" },
];
const tickets = [
  { id: id("7", 1), numero: 12, owner_id: OPT, auteur_nom: "Optique des Lilas", categorie: "robot", urgence: "urgent", statut: "ouvert", titre: "Le robot ne se connecte pas (exemple)", dossier_id: null, mission_id: null, contexte: { page: "/espace/robot" }, assigne_a: null, non_lu_opticien: false, non_lu_admin: true, resolu_le: null, created_at: il(0), updated_at: il(0), magasins: { nom: "Optique des Lilas" } },
  { id: id("7", 2), numero: 11, owner_id: OPT2, auteur_nom: "Lunetterie du Port", categorie: "facturation", urgence: "normal", statut: "en_cours", titre: "Question sur une facture (exemple)", dossier_id: null, mission_id: null, contexte: {}, assigne_a: ADMIN, non_lu_opticien: true, non_lu_admin: false, resolu_le: null, created_at: il(2), updated_at: il(1), magasins: { nom: "Lunetterie du Port" } },
];
const factures_abonnement = [
  { id: id("6", 1), owner_id: OPT2, numero: "F-2026-0011", periode_debut: "2026-11-01", periode_fin: "2026-11-30", libelle: "Abonnement Miya (exemple)", montant_ht: 890, taux_tva: 20, statut: "payee", emise_le: "2026-11-01", echeance: "2026-11-15", payee_le: "2026-11-10", moyen: "virement", created_at: il(33) },
  { id: id("6", 2), owner_id: OPT2, numero: "F-2026-0012", periode_debut: "2026-12-01", periode_fin: "2026-12-31", libelle: "Abonnement Miya (exemple)", montant_ht: 890, taux_tva: 20, statut: "envoyee", emise_le: "2026-12-01", echeance: dans(11), payee_le: null, moyen: null, created_at: il(3) },
];
const factures = clients.slice(0, 4).map((c, i) => ({ id: id("5", i + 1), owner_id: OPT, client_id: c.id, client_nom: `${c.prenom} ${c.nom}`, numero: `FA-${100 + i}`, date_emission: il(10 - i).slice(0, 10), echeance: dans(20 - i), montant_ttc: 420 + i * 35, part_secu: 0.09, part_mutuelle: 300, reste_a_charge: 119.91 + i * 35, montant_paye: i % 2 ? 420 : 0, statut: i % 2 ? "payee" : "envoyee", details: {}, created_at: il(10 - i), dossier_id: dossiers[i * 2].id }));
const prospects = [
  { id: id("4", 1), email: "contact@optique-exemple.test", nom: "Paul Exemple", magasin: "Optique Exemple", telephone: "", ville: "Lille", logiciel: "Exemple", message: "Démo ?", source: "site", statut: "nouveau", consentement: true, utm: {}, notes: "", liste: null, jeton: id("4", 9), desinscrit_le: null, created_at: il(1), updated_at: il(1) },
  { id: id("4", 2), email: "bonjour@vue-fictive.test", nom: "", magasin: "Vue Fictive", telephone: "", ville: "Nantes", logiciel: "", message: "", source: "import", statut: "contacte", consentement: false, utm: {}, notes: "Rappeler lundi", liste: "Salon (exemple)", jeton: id("4", 8), desinscrit_le: null, created_at: il(8), updated_at: il(3) },
];
const emails = [0, 1, 2].map((i) => ({ id: id("3", i + 1), owner_id: OPT, message_id: `m${i}`, expediteur: ["mutuelle@exemple.test", "fournisseur@exemple.test", "client@exemple.test"][i], sujet: ["Accord de prise en charge (exemple)", "Commande expédiée (exemple)", "Question sur mes lunettes (exemple)"][i], recu_le: il(i), categorie: ["mutuelle", "fournisseur", "client"][i], resume: "Résumé d'exemple.", action: "", urgence: i ? "normale" : "haute", contenu: "Contenu d'exemple.", reponse_objet: "", reponse: "", statut: "a_traiter", run_id: null, created_at: il(i) }));

export const DONNEES = {
  magasins, abonnements, clients, dossiers, acces, savoir_faire,
  missions: process.env.APERCU_TACHES === "tri" ? [...missions, ...scenarioTaches({ owner: OPT, dossiers, id }).missions] : missions, tickets, factures_abonnement, factures, prospects, emails,
  documentation_plateforme: [
    { id: id("6", 100), owner_id: ADMIN, titre: "Guide de vérification des prises en charge (exemple)", source: "Éditeur fictif",
      url: "https://documentation.exemple/guide", fichier: null, nature: "guide", edition: "2.1",
      verifie_le: "2026-12-03", plateforme: acces[2].nom, acces_id: null, famille_metier: "tiers_payant",
      savoir_faire_id: id("9", 10), portee: "generale" },
    { id: id("6", 101), owner_id: ADMIN, titre: "Manuel de recette MyEasy (exemple)", source: "Équipe pilote fictive",
      url: null, fichier: `${ADMIN}/${id("6", 101)}.pdf`, nature: "manuel", edition: "1.0", verifie_le: "2026-12-02",
      plateforme: acces[2].nom, acces_id: acces[2].id, famille_metier: "connexion", savoir_faire_id: null, portee: "magasin" },
  ],
  plateforme_parametres: [{ id: 1, prix_mensuel_ht: 990, duree_essai_jours: 14, annonce: "Nouveau : exemple d'annonce Miya.", annonce_active: true, emetteur: { raison_sociale: "Sola Santé (exemple)" }, updated_at: il(5) }],
  lecons: [{ id: id("2", 1), agent_id: "prise_en_charge", texte: "Leçon d'exemple : vérifier la date de validité.", occurrences: 3, origine: "retours", statut: "proposee", created_at: il(2) }],
  // APERCU_TACHES=tri : trop-plein de tâches variées (scripts/apercu/donnees-taches.mjs) pour regarder « À traiter »
  taches: process.env.APERCU_TACHES === "tri" ? scenarioTaches({ owner: OPT, dossiers, id }).taches
    : Array.from({length:24},(_,i)=>({ id: id("1", i+1), owner_id: OPT, titre: `Rappeler le client ${i+1} (exemple)`, detail: "Information fictive pour tester la liste et les actions.", type: "relance", statut: "a_faire", facture_id: null, lien: null, source: "agent", created_at: il(i+1), dossier_id: dossiers[0].id })),
  planifications: [{ id: id("8", 1), owner_id: ADMIN, savoir_faire_id: id("9", 11), frequence: "hebdomadaire", heure: 9, jour_semaine: 1, jour_mois: null, actif: false, derniere_execution: null, created_at: il(10) }],
  admin_conversations: [
    { id: id("0", 1), owner_id: ADMIN, titre: "Essais de cette semaine (exemple)", messages: [], affichage: [], created_at: il(1), updated_at: il(1) },
    { id: id("0", 2), owner_id: ADMIN, titre: "Suivi de l’entraînement sur plusieurs plateformes et vérification des étapes avant publication des procédures", messages: [],
      affichage: Array.from({ length: 30 }, (_, i) => ({
        role: i % 2 ? "assistant" : "user",
        texte: i % 2 ? "Le rejeu a réussi en simulation. Vérifiez la méthode et les permissions du magasin avant de publier." : `Que reste-t-il à vérifier avant de publier la procédure fictive ${i + 1} ?`,
        actions: [],
      })), created_at: il(2), updated_at: il(2) },
    ...Array.from({ length: 48 }, (_, i) => ({
      id: id("0", i + 3), owner_id: ADMIN,
      titre: `Conversation de contrôle ${i + 1} avec un titre volontairement long pour vérifier le défilement dans la navigation`,
      messages: [], affichage: [], created_at: il(i + 3), updated_at: il(i + 3),
    })),
  ],
  robots_actifs: [
    { cle: "serveur", mode: "serveur", owner_id: null, vu_le: il(0) },
    { cle: `robot:${id("8", 1)}`, mode: "local", owner_id: OPT, vu_le: il(0), version: "fictif-1" },
    { cle: `robot:${id("8", 2)}`, mode: "local", owner_id: OPT, vu_le: il(1), version: "fictif-2" },
  ],
  robots_magasin: [
    { id: id("8", 1), owner_id: OPT, nom: "Poste accueil", created_at: il(8), vu_le: il(0), pause_demandee: false,
      version_desktop: "1.1.0", demarre_le: il(0), dernier_battement_le: il(0) },
    { id: id("8", 2), owner_id: OPT, nom: "Poste atelier", created_at: il(3), vu_le: il(1), pause_demandee: true,
      version_desktop: "1.1.0", demarre_le: il(1), dernier_battement_le: il(1) },
  ],
  robot_connexions: [
    { robot_id: id("8", 1), owner_id: OPT, connecte_le: il(0), version_robot: "fictif-1", version_desktop: "1.1.0" },
    { robot_id: id("8", 1), owner_id: OPT, connecte_le: il(2), version_robot: "fictif-1", version_desktop: "1.1.0" },
    { robot_id: id("8", 2), owner_id: OPT, connecte_le: il(1), version_robot: "fictif-2", version_desktop: "1.1.0" },
  ],
  formulaires: [],
  documents: [], observations: [], prises_en_charge: [], paiements: [], montures: [], connaissances_demandes: [],
  ticket_messages: [], retours: [], agent_runs: [], taches_planifiees: [], savoir_faire_versions: [], codes_jumelage: [], commandes_mission: [],
  // Budget IA (exemple fictif : compteurs seulement)
  ia_config: [{ id: true, campagne_nom: "Première campagne de tests", campagne_budget_usd: 5, campagne_debut: il(3), marge: 1, plafond_magasin_usd: 2, plafonds_magasins: {}, routage: {},
    plafonds: { simple: 0.25, standard: 1, complexe: 2, decouverte: 3 }, alertes: [50, 80, 100], alertes_envoyees: [50],
    categories: { "mission:envoyer_pec": "standard", "mission:annuler_pec": "simple", "mission:dossier_pec_complet": "complexe", "mission:apprentissage": "decouverte", agent: "standard", commentaire: "simple", ticket: "simple", job: "simple", assistant_createur: "standard", banc: "simple" } }],
  ia_consommation: Array.from({ length: 24 }, (_, i) => ({
    created_at: il(i % 3), route: ["robot:tour", "agent:prise_en_charge", "superviseur:prise_en_charge", "assistant_createur"][i % 4],
    modele: "claude-opus-5-5", operation_id: id("7", 1 + (i % 5)), mission_id: i % 4 === 0 ? id("7", 1) : null,
    tokens_entree: 1800, tokens_cache_ecriture: i % 6 ? 0 : 12000, tokens_cache_lecture: i % 6 ? 24000 : 0, tokens_sortie: 900,
    cout_usd: 0.11, estimation_usd: 0.15, duree_ms: 6400, succes: i !== 7, arret: i === 7 ? null : "tool_use", erreur: i === 7 ? "http_529" : null, banc: null,
  })),
  ia_reservations: [],
  ia_operations: [{ operation_id: id("7", 1), owner_id: null, mission_id: id("7", 1), categorie: "standard", plafond_base_usd: 1, created_at: il(1) }],
  ia_supplements: [],
};

// APERCU_FICHE=1 : dossiers dont la mission s'est arrêtée mais qui ont avancé sans elle (scripts/apercu/donnees-fiche.mjs)
if (process.env.APERCU_FICHE === "1") {
  for (const [cle, lignes] of Object.entries(scenarioFiche({ owner: OPT, id, il }))) DONNEES[cle] = [...(DONNEES[cle] ?? []), ...lignes];
}

// APERCU_CHAMPS=1 : la liste des champs réglable et deux dossiers remplis par Miya (scripts/apercu/donnees-champs.mjs).
// Les missions sont aussi rangées dans leur dossier, pour la liste « Dossiers » (le faux Supabase ne fait pas les jointures).
if (process.env.APERCU_CHAMPS === "1") {
  for (const [cle, lignes] of Object.entries(scenarioChamps({ owner: OPT, id, il }))) DONNEES[cle] = [...(DONNEES[cle] ?? []), ...lignes];
  for (const d of DONNEES.dossiers) d.missions = DONNEES.missions.filter((m) => m.dossier_id === d.id);
}
