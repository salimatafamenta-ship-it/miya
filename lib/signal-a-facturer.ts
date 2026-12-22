// Signal du navigateur « la liste À facturer sur les plateformes a changé » : la pastille de la barre latérale
// (components/Navigation.tsx) relit alors son nombre sans attendre un changement de page.
export const SIGNAL_A_FACTURER = "miya:a-facturer-plateformes";

/** À appeler après une action réussie qui ajoute ou retire une facture de la liste. */
export function signalerAFacturer(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(SIGNAL_A_FACTURER));
}
