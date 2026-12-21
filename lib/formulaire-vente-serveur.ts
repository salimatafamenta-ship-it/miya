import "server-only";
import { formulairePublie } from "@/lib/formulaires-publies";
import { pourOpticien } from "@/lib/formulaires";
import { venteReglee, type VenteReglee } from "@/lib/formulaire-vente";

/**
 * « Nouvelle vente » telle que la créatrice l'a publiée (Former Miya › Formulaires), relue par le serveur.
 * pourOpticien : sans les consignes pour Miya (ce qui part vers le navigateur de l'opticien). null : rien de publié,
 * table absente ou lecture en échec : le formulaire d'origine, sans aucune question ajoutée.
 */
export async function venteRegleePubliee(o: { pourOpticien: boolean }): Promise<VenteReglee | null> {
  try {
    const r = await formulairePublie("vente");
    if (!r) return null;
    return venteReglee(o.pourOpticien ? pourOpticien(r) : r);
  } catch {
    return null;
  }
}
