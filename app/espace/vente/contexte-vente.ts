import { createContext, useContext } from "react";
import type { VenteReglee } from "@/lib/formulaire-vente";

/** Les réglages publiés de « Nouvelle vente » (Former Miya › Formulaires), ou null : le formulaire d'origine. */
export const ContexteVente = createContext<VenteReglee | null>(null);
export const useVenteReglee = () => useContext(ContexteVente);
