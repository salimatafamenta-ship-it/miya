// Formulaire de l'étape suivante sur la fiche dossier : ce que l'opticien lit selon le magasin.
// Fonctions pures : aucune lecture de base ici.
import { gardeMission } from "./garde-mission";
import { libelleOperation } from "./autorisations";
import { operationsDeLEtape } from "./lancement-etape";
import type { PlanProcessus } from "./points-depart";

export type FormulaireEtape = {
  bouton: string;
  /** Champ « Référence à rechercher » ; null pour une étape que l'opticien confirme lui-même. */
  reference: { libelle: string; requise: boolean } | null;
  /** Étape que Miya ne lance pas parce que le magasin s'en occupe lui-même : la phrase affichée au-dessus. */
  refus?: string;
};

/**
 * - Étape sans action : l'opticien la confirme (« Confirmer l’étape »).
 * - Magasin pilote : rejeu surveillé de la méthode montrée, la référence est obligatoire (inchangé).
 * - Tout autre magasin : la mission ordinaire de l'action (« Lancer l’étape »), la référence est facultative ;
 *   si le magasin a répondu « Je m’en occupe » (`refus`), l'opticien fait l'étape lui-même et la confirme.
 */
export function formulaireEtape(etape: { methode?: unknown }, pilote: boolean, refus?: string | null): FormulaireEtape {
  if (!etape.methode) return { bouton: "Confirmer l’étape", reference: null };
  if (pilote) return { bouton: "Lancer le rejeu surveillé", reference: { libelle: "Référence à rechercher", requise: true } };
  if (refus) return { bouton: "Confirmer l’étape", reference: null, refus };
  return { bouton: "Lancer l’étape", reference: { libelle: "Référence à rechercher (facultatif)", requise: false } };
}

/**
 * Étape à action lancée en mission ordinaire (hors pilote) : Miya la refuse-t-elle d'avance parce que le magasin a
 * répondu « Je m’en occupe » pour l'opération qu'elle engage ? Même règle que la création de la mission
 * (`gardeMission` sur les opérations du parcours qui contient l'action). Rend la phrase à afficher, ou null.
 */
export function refusDuMagasin(
  plan: PlanProcessus, etape: { methode?: { id: string; titre: string } }, parametres: Record<string, unknown> | null | undefined,
  autonomie: string | null | undefined,
): string | null {
  if (!etape.methode) return null;
  const operations = operationsDeLEtape(plan, etape.methode.id);
  if (!operations) return null;
  const garde = gardeMission(operations, parametres, autonomie, "manuel", etape.methode.titre);
  if (garde.creer || !garde.principale) return null;
  return `Vous avez répondu « Je m’en occupe » pour « ${libelleOperation(garde.principale.operation)} » : Miya ne lance pas cette étape. ` +
    "Faites-la vous-même, puis confirmez-la ici. Pour la confier à Miya, changez cette réponse dans « Mes habitudes et autorisations ».";
}
