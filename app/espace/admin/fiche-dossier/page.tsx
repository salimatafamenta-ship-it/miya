import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { lireChampsDossier } from "@/lib/champs-dossier-serveur";
import { EditeurFicheDossier } from "./EditeurFicheDossier";
import "./fiche-dossier.css";

/** Fiche du dossier : la liste des champs que l'opticien voit et que Miya remplit, réglable sans code. Créatrice seulement. */
export default async function FicheDuDossier() {
  const { user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  const { champs, depuisTable } = await lireChampsDossier(createAdminClient());
  return (
    <div className="fd-page stack">
      <div>
        <h1>Fiche du dossier</h1>
        <p className="muted">Les champs de chaque dossier client : l’opticien les voit et les corrige dans les onglets de la fiche, Miya les remplit pendant ses missions en suivant votre consigne. Masquer un champ le retire de la fiche ; les valeurs déjà notées restent dans les dossiers.</p>
      </div>
      {!depuisTable && <p className="notice attention" role="status"><span className="notice-texte">La liste des champs n’est pas encore installée dans la base (mise à jour en attente). Miya utilise les 12 champs d’origine ; vous pourrez les régler ici dès que la mise à jour sera faite.</span></p>}
      <EditeurFicheDossier champs={champs} modifiable={depuisTable} />
    </div>
  );
}
