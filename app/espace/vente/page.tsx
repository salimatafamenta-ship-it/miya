import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { pointsDisponibles } from "@/lib/points-depart";
import { FormulaireVente } from "./FormulaireVente";

// Miya peut lire les pièces et préparer la suite pendant l'envoi du formulaire
export const maxDuration = 300;

/** Nouvelle vente : un seul formulaire avec tout à l'intérieur. */
export default async function NouvelleVente() {
  const { supabase, user } = await requireUser();
  const points = await pointsDisponibles(supabase, user.id, "nouveau");
  return (
    <div className="page page-formulaire vente">
      <Link href="/espace/dossiers" className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Dossiers</Link>
      <header className="page-tete">
        <div>
          <h1>Nouvelle vente</h1>
          <p className="page-sous">Un seul formulaire : le client, la vente, les pièces. Miya crée le dossier et lance la suite.</p>
        </div>
        {user.app_metadata?.role === "admin" && <Link href="/espace/admin/taches/points-de-depart#nouveau" className="btn secondaire">+ Créer un point de départ</Link>}
      </header>
      <FormulaireVente idVente={crypto.randomUUID()} points={points.map(({ id, nom, description, objectif, requis, documents, deja_realise }) => ({ id, nom, description, objectif, requis, documents, deja_realise }))} />
    </div>
  );
}
