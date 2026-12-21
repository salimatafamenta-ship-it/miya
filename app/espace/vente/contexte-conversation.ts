import { createContext, useContext } from "react";
import type { IdChamp } from "@/lib/vente-formulaire";
import type { ClientCompris } from "@/lib/vente-conversation";

/** Un champ prérempli d'après la conversation : « Lu par Miya » (à relire) ou « À compléter » (Miya ne l'a pas compris). */
export type MarqueMiya = "lu" | "a_completer" | null;

/** Le marquage des champs du formulaire prérempli ; null hors conversation (aucune marque). */
export const ContexteMiya = createContext<((id: IdChamp) => MarqueMiya) | null>(null);
export const useMarqueMiya = (id: IdChamp): MarqueMiya => useContext(ContexteMiya)?.(id) ?? null;

/** Ce que la conversation passe au formulaire « Un dossier à la fois » : un seul client, ses pièces seulement. */
export type PreremplissageVente = {
  client: ClientCompris;
  /** Les fichiers des pièces de ce client, avec le type retenu. */
  pieces: { fichier: File; type: string }[];
};
