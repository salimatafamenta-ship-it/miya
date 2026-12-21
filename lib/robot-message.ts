// Les choix de la vente dans le premier message du robot : dits une seule fois, en clair.
// Fonction pure (testée dans tests/robot-message.test.ts), appelée par worker/robot.ts.
import { consigneDecision } from "./autorisations";
import { autorisationsDeLaVente } from "./robot-garde";

/** Début du bloc écrit par Nouvelle vente dans les instructions (blocAutorisationsVente, lib/departs.ts). */
const BLOC_VENTE = "Autorisations pour cette vente";

/**
 * « Choix enregistrés lors de la vente » sans les autorisations en JSON : elles sont déjà écrites en phrases dans les
 * instructions par Nouvelle vente ; sinon elles sont écrites ici, en phrases. Une vente sans autorisations (missions
 * d'avant) donne exactement le même texte qu'avant.
 */
export function choixDeLaVente(vente: unknown, instructions: string | null | undefined): string {
  if (!vente) return "";
  if (typeof vente !== "object" || Array.isArray(vente) || !("autorisations" in vente))
    return `Choix enregistrés lors de la vente : ${JSON.stringify(vente)}\n\n`;
  const { autorisations: _autorisations, ...reste } = vente as Record<string, unknown>;
  const decisions = Object.entries(autorisationsDeLaVente({ vente }));
  let texte = `Choix enregistrés lors de la vente : ${JSON.stringify(reste)}\n\n`;
  if (!decisions.length) return texte;
  texte += (instructions ?? "").includes(BLOC_VENTE)
    ? "Les « Autorisations pour cette vente » écrites plus haut s'appliquent à cette mission ; quand elles sont plus prudentes que " +
      "les autorisations générales du magasin, ce sont elles qui comptent.\n\n"
    : `${BLOC_VENTE} (à respecter strictement) :\n${decisions.map(([operation, d]) => `- ${consigneDecision(operation, d)}`).join("\n")}\n\n`;
  return texte;
}
