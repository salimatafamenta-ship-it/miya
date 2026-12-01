import type { z } from "zod";

export type Champ = {
  name: string;
  label: string;
  type: "text" | "textarea" | "select" | "facture";
  options?: string[];
  placeholder?: string;
  requis?: boolean;
};

/** Données du magasin injectées dans le prompt de l'agent. */
export type Contexte = {
  aujourdhui: string;
  magasin: Record<string, unknown> | null;
  impayes?: Record<string, unknown>[];
  facture?: Record<string, unknown> | null;
  pecs?: Record<string, unknown>[];
};

export type AgentDef = {
  id: string;
  titre: string;
  /** Phrase simple affichée sur la tuile, du point de vue de l'opticien. */
  description: string;
  icone: string;
  fichier: "aucun" | "optionnel" | "requis";
  aideFichier?: string;
  /**
   * true : action à faire sur un site (facture, PEC, commande). Claude prépare vite les données
   * puis le robot part aussitôt sur la plateforme ; l'opticien suit en direct.
   */
  directe?: boolean;
  /** false : le document est lu par Claude puis jeté, jamais stocké (ex. ordonnances). */
  conserverDocuments?: boolean;
  champs: Champ[];
  besoins: ("impayes" | "facture" | "pec")[];
  effort: "low" | "medium" | "high";
  system: string;
  schema: z.ZodObject;
  prompt: (input: Record<string, string>, ctx: Contexte) => string;
  /** Bouton d'action proposé sous le résultat. */
  action?: { id: "enregistrer_facture" | "ajouter_stock" | "creer_client" | "enregistrer_pec"; label: string };
};
