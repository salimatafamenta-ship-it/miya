import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { ETAPES, ETAPE_LIBELLE } from "@/lib/dossiers";
import { creerDossier } from "../actions";

/** Vue tableau (kanban) des dossiers clients par étape. */
export default async function DossiersPage() {
  const { supabase } = await requireUser();
  const { data: dossiers } = await supabase.from("dossiers")
    .select("id, titre, etape, updated_at, taches(count)")
    .neq("etape", "clos").order("updated_at", { ascending: false }).limit(300);

  return (
    <div className="stack-lg">
      <div className="row between">
        <h1>Dossiers clients</h1>
        <form action={creerDossier} className="row">
          <input name="titre" placeholder="NOM Prénom — objet" required />
          <button>+ Nouveau dossier</button>
        </form>
      </div>
      <div className="kanban">
        {ETAPES.filter((e) => e !== "clos").map((etape) => (
          <section key={etape} className="colonne">
            <h3>{ETAPE_LIBELLE[etape]}</h3>
            {(dossiers ?? []).filter((d) => d.etape === etape).map((d) => (
              <Link key={d.id} href={`/espace/dossiers/${d.id}`} className="carte">
                <strong>{d.titre}</strong>
                <span className="muted">{new Date(d.updated_at).toLocaleDateString("fr-FR")}</span>
              </Link>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
