import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { FormulaireVente } from "./FormulaireVente";

// Miya peut lire les pièces et préparer la suite pendant l'envoi du formulaire
export const maxDuration = 300;

/** Nouvelle vente : un seul formulaire avec tout à l'intérieur. */
export default async function NouvelleVente() {
  await requireUser();
  return (
    <div className="page page-formulaire vente">
      <Link href="/espace/dossiers" className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Dossiers</Link>
      <header className="page-tete">
        <div>
          <h1>Nouvelle vente</h1>
          <p className="page-sous">Un seul formulaire : le client, la vente, les pièces. Miya crée le dossier et lance la suite.</p>
        </div>
      </header>
      <FormulaireVente />
    </div>
  );
}
