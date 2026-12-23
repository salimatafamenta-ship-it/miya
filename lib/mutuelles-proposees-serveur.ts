// La liste des mutuelles proposée à l'opticien (fiche du dossier, tâche du magasin) : relue en base à chaque ouverture,
// donc une mutuelle publiée plus tard par la créatrice apparaît sans changer le code. Magasin connecté seulement.
import "server-only";
import { accesDuMagasin } from "./acces-magasin";
import { chargerCatalogue } from "./mutuelles-serveur";
import { organismesVente } from "./vente-habitudes";
import { accesPourLaListe, type MutuelleProposee } from "./mutuelles-liste";

// Client Supabase quelconque (session du magasin) : seule l'interface de requête est utilisée
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (t: string) => any };
type Parametres = Record<string, unknown> | null | undefined;

/**
 * Toutes les mutuelles répertoriées pour ce magasin (catalogue commun publié et ses propres fiches, plus celles de son
 * inscription), avec leur plateforme et l'état de ses accès. `parametres` : les réglages du magasin s'ils sont déjà lus.
 * En cas d'erreur de lecture : les mutuelles de l'inscription seules (jamais une page cassée).
 */
export async function mutuellesProposees(db: Db, ownerId: string, parametres?: Parametres): Promise<MutuelleProposee[]> {
  const params = parametres !== undefined ? parametres
    : ((await db.from("magasins").select("parametres").eq("owner_id", ownerId).maybeSingle()).data?.parametres as Parametres) ?? null;
  const [catalogue, acces] = await Promise.all([
    chargerCatalogue(db, ownerId).catch(() => null),
    // Nom, adresse, genre et fiche reliée seulement : ni identifiant ni mot de passe ne sortent de cette lecture
    accesDuMagasin(ownerId).catch(() => []),
  ]);
  return organismesVente(catalogue?.disponible ? catalogue : null, params, accesPourLaListe(acces, params?.connaissances)).mutuelles;
}
