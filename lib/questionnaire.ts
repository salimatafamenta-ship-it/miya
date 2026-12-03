// Questionnaire d'accueil : ses réponses règlent tous les agents (injectées dans leurs instructions).

export type Question = {
  id: string;
  label: string;
  aide?: string;
  type: "text" | "textarea" | "number" | "choix" | "multi";
  options?: string[];
  autre?: boolean; // champ libre « autre » pour les choix multiples
  defaut?: string;
  requis?: boolean;
};

export type Etape = { titre: string; intro: string; questions: Question[] };

export const QUESTIONNAIRE: Etape[] = [
  {
    titre: "Votre magasin",
    intro: "Ces informations apparaissent sur vos devis, factures et courriers.",
    questions: [
      { id: "nom", label: "Nom du magasin", type: "text", requis: true },
      { id: "adresse", label: "Adresse complète", type: "textarea", requis: true },
      { id: "siret", label: "SIRET", type: "text", requis: true },
      { id: "numero_adeli", label: "N° ADELI / RPPS de l'opticien", type: "text", requis: true },
      { id: "finess", label: "N° FINESS (si vous en avez un)", type: "text" },
      { id: "telephone", label: "Téléphone", type: "text", requis: true },
      { id: "email", label: "Email du magasin", type: "text", requis: true },
      { id: "horaires", label: "Horaires d'ouverture", type: "text", aide: "Utilisé dans les messages aux clients" },
      { id: "signature", label: "Signature des emails", type: "textarea", defaut: "L'équipe du magasin" },
    ],
  },
  {
    titre: "Votre logiciel et vos outils",
    intro: "L'assistant se connecte à ces outils pour faire le travail à votre place.",
    questions: [
      { id: "logiciel", label: "Quel logiciel de gestion utilisez-vous ?", type: "text", requis: true,
        aide: "Miya travaille uniquement avec les logiciels qui s'ouvrent dans un navigateur web (ex. My Easy, Optimum). Un logiciel installé sur l'ordinateur n'est pas pris en charge." },
      { id: "logiciel_url", label: "Adresse web du logiciel", type: "text", requis: true, aide: "L'adresse que vous tapez dans Chrome pour l'ouvrir" },
      { id: "utilisateur_myeasy", label: "Utilisateur du logiciel que Miya utilisera", type: "text", defaut: "Miya",
        aide: "Créez dans votre logiciel un utilisateur « Miya » : elle ne déconnectera jamais un vendeur en plein travail." },
      { id: "archivage", label: "Où archiver les documents des clients ?", type: "choix", options: ["Dans la fiche client du logiciel", "Dans la fiche client + dossier partagé"], defaut: "Dans la fiche client du logiciel" },
    ],
  },
  {
    titre: "Tiers payant et mutuelles",
    intro: "Pour que Miya fasse vos demandes et annulations de prise en charge sur les bonnes plateformes.",
    questions: [
      { id: "tiers_payant", label: "Pratiquez-vous le tiers payant ?", type: "choix", options: ["Sécu + mutuelle", "Mutuelle uniquement", "Sécu uniquement", "Non"], requis: true },
      { id: "plateformes", label: "Plateformes de tiers payant utilisées", type: "multi", options: ["Almerys", "Viamedis", "SP Santé", "iSanté", "Actil"], autre: true, requis: true },
      { id: "reseaux", label: "Réseaux de soins dont vous êtes partenaire", type: "multi", options: ["Kalixia", "Itelis", "Santéclair", "Sévéane", "Carte Blanche", "Aucun"], autre: true },
      { id: "pec_logiciel", label: "Faites-vous les demandes de prise en charge électroniques dans votre logiciel (crédits PEC) ?", type: "choix", options: ["Oui, j'ai des crédits PEC dans mon logiciel", "Non, je passe par le site des plateformes", "Je ne sais pas"], defaut: "Je ne sais pas" },
      { id: "teletransmission_mode", label: "Télétransmission", type: "choix", options: ["En dégradé (pas d'e-CPS ni de carte Vitale lue)", "En SESAM-Vitale avec ma carte ou e-CPS (je tape le code)"], defaut: "En dégradé (pas d'e-CPS ni de carte Vitale lue)" },
      { id: "pec_auto", label: "Faire la demande de prise en charge", type: "choix", options: ["Systématiquement dès que le devis est prêt", "Seulement quand je le demande"], defaut: "Systématiquement dès que le devis est prêt" },
      { id: "pec_annulation", label: "Annuler une prise en charge", type: "choix", options: ["Automatiquement si le client change d'équipement ou abandonne", "Seulement quand je le demande"], defaut: "Seulement quand je le demande" },
    ],
  },
  {
    titre: "Reste à charge et prix",
    intro: "Vos règles commerciales, appliquées à chaque devis.",
    questions: [
      { id: "reste_a_charge", label: "Règle de reste à charge client (hors 100% Santé)", type: "choix", options: ["Aucun reste à charge (ajuster l'offre au remboursement)", "Minimum 5 % du total", "Minimum 10 % du total", "Montant minimum fixe", "Au cas par cas"], requis: true },
      { id: "rac_montant", label: "Montant minimum fixe de reste à charge (€)", type: "number", aide: "Si vous avez choisi « montant fixe »" },
      { id: "offre_100", label: "Proposer l'offre 100% Santé", type: "choix", options: ["Toujours, en premier", "Toujours, en second choix", "Seulement si demandée"], defaut: "Toujours, en second choix" },
      { id: "remise_max", label: "Remise maximale autorisée (%)", type: "number", defaut: "10" },
      { id: "deuxieme_paire", label: "Offre deuxième paire", type: "choix", options: ["Aucune", "Deuxième paire offerte", "Deuxième paire à 1 €", "Remise sur la deuxième paire"], defaut: "Aucune" },
      { id: "coef_montures", label: "Coefficient de vente des montures (× prix d'achat HT)", type: "number", defaut: "2.8" },
      { id: "monture_min", label: "Devis de prise en charge : prix de monture minimum (€)", type: "number", defaut: "100", aide: "Miya choisit une monture dans cette fourchette" },
      { id: "monture_max", label: "Devis de prise en charge : prix de monture maximum (€)", type: "number", defaut: "135" },
      { id: "grille_verres", label: "Prix de base de vos verres (jamais en dessous)", type: "textarea", aide: "Une ligne par gamme et indice, ex. « Unifocal 1.5 : 50 € — 1.6 : 80 € ; Progressif Elite 1.5 : 90 € »" },
      { id: "regle_remise", label: "Règle de remise selon le remboursement", type: "choix", options: [
        "Remise sur les verres pour atteindre le reste à charge cible, dans la limite de la remise maximale",
        "Remise sur la monture d'abord, puis sur les verres",
        "Pas de remise : ajuster seulement le choix de la monture et des verres",
      ], defaut: "Remise sur les verres pour atteindre le reste à charge cible, dans la limite de la remise maximale" },
    ],
  },
  {
    titre: "Équipements et verriers",
    intro: "Ce que l'assistant propose par défaut et chez qui il commande.",
    questions: [
      { id: "verriers", label: "Vos verriers", type: "multi", options: ["Essilor", "Zeiss", "Hoya", "BBGR", "Nikon", "Novacel", "Mega Optic", "Shamir", "Rodenstock"], autre: true, requis: true },
      { id: "verrier_principal", label: "Verrier principal", type: "text", requis: true },
      { id: "gamme_unifocal", label: "Gamme unifocale proposée par défaut", type: "text", aide: "ex. indice 1.6, antireflet premium" },
      { id: "gamme_progressif", label: "Gamme progressive proposée par défaut", type: "text" },
      { id: "traitements", label: "Traitements inclus par défaut", type: "multi", options: ["Antireflet", "Durci", "Hydrophobe", "Filtre lumière bleue", "Anti-UV"], autre: true },
      { id: "fournisseurs_montures", label: "Fournisseurs de montures", type: "textarea" },
      { id: "envoi_monture", label: "Envoyez-vous la monture au verrier pour montage ?", type: "choix", options: ["Jamais (montage au magasin)", "Pour les montures percées / nylor", "Toujours"], defaut: "Jamais (montage au magasin)" },
    ],
  },
  {
    titre: "Facturation et relances",
    intro: "Comment l'assistant facture et relance les impayés.",
    questions: [
      { id: "acompte", label: "Acompte demandé à la commande (%)", type: "number", defaut: "30" },
      { id: "echeance", label: "Délai de paiement par défaut (jours)", type: "number", defaut: "30" },
      { id: "modes_paiement", label: "Modes de paiement acceptés", type: "multi", options: ["CB", "Espèces", "Chèque", "Virement", "Paiement en plusieurs fois"], autre: true },
      { id: "relance_delai", label: "Première relance après l'échéance (jours)", type: "number", defaut: "7" },
      { id: "relance_canal", label: "Canal de relance", type: "choix", options: ["Email", "SMS", "Email + SMS"], defaut: "Email" },
      { id: "relance_nombre", label: "Nombre de relances avant mise en demeure", type: "number", defaut: "2" },
      { id: "relance_mutuelle", label: "Relancer une mutuelle qui n'a pas payé après (jours)", type: "number", defaut: "30" },
    ],
  },
  {
    titre: "Autonomie de l'assistant",
    intro: "Jusqu'où Miya peut aller seule.",
    questions: [
      { id: "responsable", label: "Prénom de la personne que Miya consulte pour valider", type: "text", requis: true },
      { id: "canal_contact", label: "Comment Miya vous prévient quand elle a besoin de vous ?", type: "choix", options: ["WhatsApp", "Email", "WhatsApp et email"], defaut: "WhatsApp", requis: true },
      { id: "telephone_contact", label: "Numéro WhatsApp (si WhatsApp)", type: "text", aide: "ex. 06 12 34 56 78" },
      { id: "autonomie", label: "Niveau d'autonomie", type: "choix", options: ["Totale : Miya fait tout seule et me tient informé", "Validation : je valide chaque envoi, commande et annulation"], defaut: "Totale : Miya fait tout seule et me tient informé", requis: true },
      { id: "emails_auto", label: "Réponses aux emails", type: "choix", options: ["Miya répond seule aux emails simples", "Miya prépare, j'envoie"], defaut: "Miya prépare, j'envoie" },
      { id: "remarques", label: "Autre chose que l'assistant doit savoir ?", type: "textarea", aide: "Habitudes du magasin, cas particuliers, consignes…" },
    ],
  },
];

export const TOUTES_QUESTIONS = QUESTIONNAIRE.flatMap((e) => e.questions);
