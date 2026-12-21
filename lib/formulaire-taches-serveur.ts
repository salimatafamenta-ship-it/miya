import "server-only";
import { formulairePublie } from "@/lib/formulaires-publies";
import { pourOpticien } from "@/lib/formulaires";
import { tacheReglee, type CleTache, type TacheReglee } from "@/lib/formulaire-taches";

/**
 * « Dossier existant » ou « Tâche du magasin » tel que la créatrice l'a publié (Former Miya › Formulaires), relu par
 * le serveur. pourOpticien : sans les consignes pour Miya (ce qui part vers le navigateur de l'opticien). null : rien
 * de publié, table absente ou lecture en échec : le formulaire d'origine, sans aucune question ajoutée.
 */
export async function tacheRegleePubliee(cle: CleTache, o: { pourOpticien: boolean }): Promise<TacheReglee | null> {
  try {
    const r = await formulairePublie(cle);
    if (!r) return null;
    return tacheReglee(cle, o.pourOpticien ? pourOpticien(r) : r);
  } catch {
    return null;
  }
}
