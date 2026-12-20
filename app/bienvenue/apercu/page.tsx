import { adminDb } from "@/lib/pilotage";
import { catalogueInscription } from "@/lib/inscription-serveur";
import { lireFormulaire } from "@/lib/formulaires-serveur";
import { reponsesDepuis, type Grille, type Reponses } from "@/lib/inscription";
import { sansReglage } from "@/lib/formulaires";
import { Inscription } from "../Inscription";

export const metadata = { title: "Voir comme l’opticien" };

const ID_MAGASIN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * « Voir comme l'opticien » (créatrice seulement) : le vrai formulaire d'inscription, avec le brouillon du
 * formulaire appliqué, sans aucun enregistrement. Sur un magasin vierge, ou avec les réponses d'un magasin
 * existant, en lecture seule. Aucun accès n'est lu : le catalogue commun seul (chaque site « Accès à renseigner »).
 */
export default async function ApercuInscription({ searchParams }: { searchParams: Promise<{ magasin?: string; page?: string; version?: string }> }) {
  const { magasin, page, version } = await searchParams;
  const db = await adminDb();
  const [catalogue, lecture] = await Promise.all([catalogueInscription(null), lireFormulaire("inscription")]);
  // Le brouillon (ou la version publiée), appliqué sur le formulaire d'origine ; illisible : le formulaire d'origine
  const { formulaire: _publie, ...origine } = catalogue;
  const reglages = version === "publie" ? lecture.etat.publie : lecture.etat.brouillon;

  let reponses: Reponses = {}, grilles: Record<string, Grille> = {}, nom = "";
  if (magasin && ID_MAGASIN.test(magasin)) {
    // Seulement les réponses du magasin (jamais ses accès), relues comme l'inscription les relit
    const { data: m } = await db.from("magasins").select("parametres, nom, adresse, siret, numero_adeli, finess, telephone, email").eq("owner_id", magasin).maybeSingle();
    if (m) {
      ({ reponses, grilles } = reponsesDepuis(m.parametres as Record<string, unknown> | null, m as Record<string, string | null>));
      nom = typeof m.nom === "string" ? m.nom : "";
    }
  }
  return (
    <Inscription catalogue={sansReglage(reglages) ? origine : { ...origine, formulaire: reglages }} initial={reponses} grillesInitiales={grilles}
      depart={{ position: "", plusTard: [], commence: false }} pageDemandee={page ?? null} reprendre={false} magasin={nom} apercu />
  );
}
