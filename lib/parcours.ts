import type { Etape } from "./taches-miya";
import { CONDITIONS_VENTE } from "./vente";

/** Le bloc « Complément métier validé » d'un parcours porte ses règles, pas un geste. */
export const estReglesParcours = (e: Etape) => !e.brique && /^compl[ée]ment m[ée]tier/i.test(e.texte.trim());

/** Ce qui change le déroulé d'une étape : un « si… », une attente, une étape faite si possible. */
export function etiquetteMode(e: Etape): { ton: string; texte: string } | null {
  if (e.mode === "si" || e.mode === "sinon") return { ton: "si", texte: `${e.mode === "si" ? "si" : "sinon"} · ${e.condition ? CONDITIONS_VENTE[e.condition] : "à choisir"}` };
  if (e.mode === "attente") return { ton: "attente", texte: "Miya attend" };
  if (e.mode === "facultative") return { ton: "facultatif", texte: "si possible" };
  return null;
}
