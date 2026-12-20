import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { baseFormulaire, lireFormulaire } from "@/lib/formulaires-serveur";
import { Editeur } from "../Editeur";
import "../formulaires.css";

/** L'éditeur d'un formulaire : réservé à la créatrice. Le formulaire d'origine est relu à chaque ouverture. */
export default async function EditerFormulaire({ params }: { params: Promise<{ cle: string }> }) {
  const { cle } = await params;
  const { user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  const [b, lecture, magasins] = await Promise.all([baseFormulaire(cle, user.id), lireFormulaire(cle), cle === "inscription" ? magasinsPourApercu() : Promise.resolve(undefined)]);
  if (!b) notFound();
  const vide = !b.base.blocs.length;
  return (
    <div className="fm-page">
      {vide
        ? <p className="error" role="alert">Le formulaire d’origine n’a pas pu être lu. Rechargez la page dans un instant ; rien n’a été modifié.</p>
        : <Editeur cle={cle} titre={b.definition.titre} base={b.base} initial={lecture.etat} disponible={lecture.disponible} probleme={lecture.probleme} magasins={magasins} />}
    </div>
  );
}

/** Les magasins dont « Voir comme l'opticien » peut reprendre les réponses : leur nom seulement. Liste vide si la lecture échoue. */
async function magasinsPourApercu(): Promise<{ id: string; nom: string }[]> {
  try {
    const { data } = await createAdminClient().from("magasins").select("owner_id, nom").order("nom");
    return ((data ?? []) as { owner_id: string; nom: string | null }[]).map((m) => ({ id: m.owner_id, nom: m.nom?.trim() || "Magasin sans nom" }));
  } catch {
    return [];
  }
}
