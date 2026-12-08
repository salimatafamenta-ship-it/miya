import Link from "next/link";
import { ArrowLeft, RotateCcw, Trash2 } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import { depuis } from "@/lib/corbeille";
import { restaurerDossier, supprimerDefinitivement } from "../corbeille-actions";

/** Corbeille des dossiers clients : restaurer, ou supprimer définitivement (avec les documents). */
export default async function CorbeillePage() {
  const { user } = await requireUser();
  // La session de l'opticien ne voit plus ces dossiers (RLS) : lecture serveur limitée à son magasin
  const { data } = await createAdminClient().from("dossiers")
    .select("id, titre, type, parent_id, supprime_le").eq("owner_id", user.id).not("supprime_le", "is", null)
    .order("supprime_le", { ascending: false }).limit(300);
  const tous = data ?? [];
  const ids = new Set(tous.map((d) => d.id));
  // Un sous-dossier supprimé avec son dossier se restaure avec lui : seuls les dossiers « racines » sont listés
  const racines = tous.filter((d) => !d.parent_id || !ids.has(d.parent_id));
  const sous = (id: string) => tous.filter((d) => d.parent_id === id).length;

  return (
    <div className="page">
      <header className="page-tete">
        <div>
          <Link href="/espace/dossiers" className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Dossiers clients</Link>
          <h1>Corbeille des dossiers</h1>
          <p className="page-sous">Les dossiers supprimés restent ici jusqu&apos;à ce que vous les restauriez ou les supprimiez définitivement.</p>
        </div>
      </header>
      {!racines.length ? <p className="carte">La corbeille est vide.</p> : (
        <ul className="corbeille-liste" aria-label="Dossiers à la corbeille">
          {racines.map((d) => (
            <li key={d.id} className="carte">
              <div>
                <strong>{d.titre}</strong> <span className="chip">{d.type ?? "Lunettes"}</span>
                <p className="page-sous">Supprimé {depuis(d.supprime_le as string)}{sous(d.id) ? ` · avec ${sous(d.id)} sous-dossier(s)` : ""}</p>
              </div>
              <div className="actions-ligne">
                <form action={restaurerDossier.bind(null, d.id)}>
                  <button className="btn secondaire"><RotateCcw size={18} strokeWidth={1.75} aria-hidden />Restaurer</button>
                </form>
                <BoutonConfirmer action={supprimerDefinitivement.bind(null, d.id)} className="btn secondaire danger-texte"
                  message={`Le dossier « ${d.titre} », ses sous-dossiers, ses tâches, ses notes et ses documents seront effacés définitivement. Cette action est irréversible. Les missions, prises en charge et factures passées restent dans l'historique.`}>
                  <Trash2 size={18} strokeWidth={1.75} aria-hidden />Supprimer définitivement
                </BoutonConfirmer>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
