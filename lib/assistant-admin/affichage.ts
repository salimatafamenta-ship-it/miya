// Ce que le chat affiche (partagé entre le serveur et la page) : bulles de texte et cartes d'action.

export type Action = {
  id: string; nom: string; ecriture: boolean; ok?: boolean; lien?: string; erreur?: string;
  /** Action lourde : attend le bouton du créateur (l'entrée reste côté serveur jusqu'au clic). */
  /** `cree` : moment de la demande (une demande trop ancienne expire, voir DUREE_CONFIRMATION_MS). */
  confirmation?: { texte: string; etat: "attente" | "confirmee" | "annulee" | "expiree"; input?: unknown; cree?: string };
};
export type Bulle = { role: "user" | "assistant"; texte: string; actions: Action[]; erreur?: string };

/** Libellés lisibles des outils, pour les cartes d'action. */
export const LIBELLE_OUTIL: Record<string, string> = {
  statistiques_pilotage: "Chiffres du pilotage",
  lister_clients: "Liste des clients",
  fiche_client: "Fiche client",
  lister_factures: "Factures",
  lister_sites: "Sites enregistrés",
  lister_taches_miya: "Tâches de Miya",
  lire_tache_miya: "Lecture d'une tâche",
  lire_parametres: "Paramètres",
  lister_lecons: "Leçons des assistants",
  changer_statut_abonnement: "Statut d'abonnement modifié",
  prolonger_essai: "Essai prolongé",
  modifier_abonnement: "Abonnement modifié",
  changer_mode_demo: "Mode démo / réel modifié",
  creer_facture: "Facture créée",
  generer_factures_du_mois: "Factures du mois générées",
  changer_statut_facture: "Statut de facture modifié",
  reperer_retards: "Retards repérés",
  creer_tache_miya: "Tâche de Miya créée",
  modifier_tache_miya: "Tâche de Miya modifiée",
  publier_tache_miya: "Publication de tâche",
  modifier_parametres: "Paramètres modifiés",
  ajouter_regle_agent: "Règle ajoutée",
  statuer_lecon: "Leçon traitée",
  statistiques_marketing: "Chiffres du marketing",
  lister_prospects: "Prospects",
  changer_statut_prospect: "Statut de prospect modifié",
};

/** Une demande de confirmation reste valable 30 minutes : au-delà, il faut redemander à l'assistant. */
export const DUREE_CONFIRMATION_MS = 30 * 60_000;
