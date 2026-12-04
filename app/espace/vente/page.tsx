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
    <div className="stack-lg vente">
      <p><Link href="/espace/dossiers" className="retour"><ArrowLeft size={18} strokeWidth={1.75} aria-hidden />Dossiers</Link></p>
      <h1>Nouvelle vente</h1>
      <FormulaireVente />
    </div>
  );
}
