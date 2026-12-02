import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { DECLENCHEURS, LIBELLE_DECLENCHEUR, etapesDe } from "@/lib/taches-miya";
import { creerTacheMiya } from "../../actions";

/** Catalogue des tâches de Miya : brouillons et tâches publiées pour les opticiens. */
export default async function TachesMiya() {
  const { supabase, user } = await requireUser();
  const [{ data: taches }, { data: acces }] = await Promise.all([
    supabase.from("savoir_faire").select("id, titre, site, declencheur, publie, etapes, procedure, updated_at")
      .eq("owner_id", user.id).order("updated_at", { ascending: false }),
    supabase.from("acces").select("id, nom").order("nom"),
  ]);

  return (
    <div className="stack-lg">
      <div>
        <h1>🧩 Tâches de Miya</h1>
        <p className="muted">
          Écrivez chaque tâche étape par étape, testez-la dans le navigateur, puis publiez-la :
          elle devient une option pour tous les opticiens qui ont le même site.
        </p>
      </div>

      <section className="card">
        <h2>Nouvelle tâche</h2>
        <form action={creerTacheMiya} className="row filtres">
          <input name="titre" placeholder="ex. Faire une demande de PEC sur Almerys" required style={{ flex: "2 1 280px" }} />
          <select name="acces_id" defaultValue="" aria-label="Site">
            <option value="">Site…</option>
            {(acces ?? []).map((a) => <option key={a.id} value={a.id}>{a.nom}</option>)}
          </select>
          <select name="declencheur" defaultValue="manuel" aria-label="Quand Miya la fait">
            {DECLENCHEURS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
          <button>Créer et écrire les étapes</button>
        </form>
        {!acces?.length && <p className="muted">Ajoutez d'abord vos sites (logiciel, plateformes) dans <Link href="/espace/acces">Accès</Link>.</p>}
      </section>

      <table className="liste-dossiers">
        <thead><tr><th>Tâche</th><th>Site</th><th>Quand</th><th>Étapes</th><th>État</th><th>Modifiée</th></tr></thead>
        <tbody>
          {(taches ?? []).map((t) => (
            <tr key={t.id}>
              <td><Link href={`/espace/admin/taches/${t.id}`}><strong>{t.titre}</strong></Link></td>
              <td>{t.site ?? "—"}</td>
              <td className="muted">{LIBELLE_DECLENCHEUR[t.declencheur] ?? t.declencheur}</td>
              <td>{etapesDe(t).length}</td>
              <td>{t.publie ? <span className="badge etape-paye">Publiée</span> : <span className="badge etape-devis">Brouillon</span>}</td>
              <td className="muted">{new Date(t.updated_at).toLocaleDateString("fr-FR")}</td>
            </tr>
          ))}
          {!taches?.length && <tr><td colSpan={6} className="muted">Aucune tâche pour l'instant.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
