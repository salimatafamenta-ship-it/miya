import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { departsDuMagasin } from "@/lib/departs-serveur";
import { chargerCatalogue } from "@/lib/mutuelles-serveur";
import { habitudesVente, organismesVente } from "@/lib/vente-habitudes";
import { venteRegleePubliee } from "@/lib/formulaire-vente-serveur";
import { EcranVente } from "./EcranVente";
import { RetourEnHaut } from "./RetourEnHaut";
import "./vente.css";

// Miya peut lire les pièces et préparer la suite pendant l'envoi du formulaire
export const maxDuration = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Nouvelle vente : « Où en est le dossier ? », puis six rubriques courtes ; ou plusieurs dossiers d'un coup.
 * Valeurs de départ : les habitudes du magasin connecté seulement (jamais la vente précédente, jamais un autre magasin).
 */
export default async function NouvelleVente({ searchParams }: { searchParams: Promise<{ suivant?: string }> }) {
  const { supabase, user } = await requireUser();
  const { suivant } = await searchParams;
  const [departs, { data: magasin }, catalogue, precedent, formulaire] = await Promise.all([
    departsDuMagasin(user.id),
    supabase.from("magasins").select("parametres").eq("owner_id", user.id).maybeSingle(),
    chargerCatalogue(supabase, user.id).catch(() => null),
    suivant && UUID.test(suivant)
      ? supabase.from("dossiers").select("id, titre").eq("id", suivant).eq("owner_id", user.id).maybeSingle().then((r) => r.data)
      : Promise.resolve(null),
    // La version publiée par la créatrice, sans ses consignes pour Miya (relues par le serveur à l'envoi)
    venteRegleePubliee({ pourOpticien: true }),
  ]);
  const parametres = (magasin?.parametres ?? {}) as Record<string, unknown>;
  const donnees = {
    // Un nouvel identifiant à chaque affichage : « Créer le dossier suivant » repart d'un formulaire vierge
    idVente: crypto.randomUUID(),
    departs,
    habitudes: habitudesVente(parametres),
    organismes: organismesVente(catalogue?.disponible ? catalogue : null, parametres),
    formulaire,
  };
  return (
    <div className="page page-formulaire vente vente-large">
      <Link href="/espace/dossiers" className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Dossiers</Link>
      <header className="page-tete">
        <div>
          <h1>Nouvelle vente</h1>
          <p className="page-sous">Dites où en est le dossier, déposez les pièces, puis confiez la suite à Miya.</p>
        </div>
        {user.app_metadata?.role === "admin" && <Link href="/espace/admin/taches/points-de-depart#nouveau" className="btn secondaire">+ Créer un point de départ</Link>}
      </header>
      {suivant && <RetourEnHaut key={suivant} />}
      {precedent && <p className="vente-suivant" role="status">
        Dossier « {String(precedent.titre)} » enregistré : sa fiche montre ce que Miya en fait. <Link href={`/espace/dossiers/${precedent.id}`} className="link">Voir le dossier</Link>
      </p>}
      <EcranVente key={donnees.idVente} donnees={donnees} />
    </div>
  );
}
