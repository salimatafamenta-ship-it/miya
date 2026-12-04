import { Plus } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { DECLENCHEURS, LIBELLE_DECLENCHEUR, etapesDe } from "@/lib/taches-miya";
import { creerTacheMiya, restaurerVersionTache } from "../../actions";

/** Catalogue des tâches de Miya : brouillons et tâches publiées pour les opticiens. */
export default async function TachesMiya({ searchParams }: { searchParams: Promise<{ supprimee?: string; erreur?: string; detail?: string; type?: string }> }) {
  const { supprimee, erreur, detail, type } = await searchParams;
  const { supabase, user } = await requireUser();
  const [{ data: taches }, { data: acces }, { data: suppressions }] = await Promise.all([
    supabase.from("savoir_faire").select("id, titre, site, declencheur, publie, etapes, procedure, updated_at")
      .eq("owner_id", user.id).order("updated_at", { ascending: false }),
    supabase.from("acces").select("id, nom").order("nom"),
    supabase.from("savoir_faire_versions").select("id, savoir_faire_id, titre, cree_le")
      .eq("motif", "Avant suppression").order("cree_le", { ascending: false }).limit(30),
  ]);
  // Tâches supprimées (encore absentes) : la dernière version de chacune peut être restaurée
  const presentes = new Set((taches ?? []).map((t) => t.id as string));
  const vues = new Set<string>();
  const supprimees = (suppressions ?? []).filter((v) => {
    if (presentes.has(v.savoir_faire_id) || vues.has(v.savoir_faire_id)) return false;
    vues.add(v.savoir_faire_id); return true;
  }).slice(0, 10);

  const visibles = (taches ?? []).filter(t => type === "mini" ? t.declencheur === "etape" : type === "principales" ? t.declencheur !== "etape" : true);

  return (
    <div className="page">
      <header className="page-tete">
        <div>
          <h1>Tâches de Miya</h1>
          <p className="page-sous">
            Écrivez chaque tâche étape par étape, testez-la dans le navigateur, puis publiez-la :
            elle devient une option pour tous les opticiens qui ont le même site.
          </p>
        </div>
      </header>

      {supprimee && <p className="info" role="status">Tâche supprimée. Elle reste restaurable ci-dessous (« Tâches supprimées récemment »).</p>}
      {erreur && <p className="error" role="alert">Action impossible.{detail ? ` ${detail}` : ""}</p>}

      <section className="card">
        <h2>Nouvelle tâche</h2>
        <form action={creerTacheMiya} className="recherche-ligne">
          <input name="titre" placeholder="ex. Faire une demande de PEC sur Almerys" required style={{ flex: "2 1 280px" }} />
          <select name="acces_id" defaultValue="" aria-label="Site">
            <option value="">Site…</option>
            {(acces ?? []).map((a) => <option key={a.id} value={a.id}>{a.nom}</option>)}
          </select>
          <select name="declencheur" defaultValue="manuel" aria-label="Quand Miya la fait">
            {DECLENCHEURS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
          <button className="btn primaire"><Plus size={18} strokeWidth={1.75} aria-hidden />Créer et écrire les étapes</button>
        </form>
        {!acces?.length && <p className="muted">Ajoutez d'abord vos sites (logiciel, plateformes) dans <Link href="/espace/acces">Accès</Link>.</p>}
      </section>

      <nav className="portail-filtres" aria-label="Type de tâche">
        {[{ href: "/espace/admin/taches", label: "Toutes", actif: type !== "mini" && type !== "principales" }, { href: "/espace/admin/taches?type=principales", label: "Tâches principales", actif: type === "principales" }, { href: "/espace/admin/taches?type=mini", label: "Mini-tâches", actif: type === "mini" }].map(f => <Link key={f.href} href={f.href} className={`btn ${f.actif ? "primaire" : "secondaire"}`} aria-current={f.actif ? "page" : undefined}>{f.label}</Link>)}
        <span className="muted">{visibles.length} tâche{visibles.length === 1 ? "" : "s"}</span>
      </nav>
      <div className="cadre-tableau">
      <table className="liste-dossiers">
        <thead><tr><th>Tâche</th><th>Site</th><th>Quand</th><th>Étapes</th><th>État</th><th>Modifiée</th></tr></thead>
        <tbody>
          {visibles.map((t) => (
            <tr key={t.id}>
              <td><Link href={`/espace/admin/taches/${t.id}`}><strong>{t.titre}</strong></Link></td>
              <td>{t.site ?? "—"}</td>
              <td className="muted">{LIBELLE_DECLENCHEUR[t.declencheur] ?? t.declencheur}</td>
              <td>{etapesDe(t).length}</td>
              <td>{t.publie ? <span className="chip succes">Publiée</span> : <span className="chip">Brouillon</span>}</td>
              <td className="muted">{new Date(t.updated_at).toLocaleDateString("fr-FR")}</td>
            </tr>
          ))}
          {!visibles.length && <tr><td colSpan={6} className="muted">Aucune tâche pour l'instant.</td></tr>}
        </tbody>
      </table>
      </div>

      {supprimees.length > 0 && (
        <section className="card stack" aria-labelledby="titre-supprimees">
          <h2 id="titre-supprimees">Tâches supprimées récemment</h2>
          <p className="muted">Restaurer remet la tâche en brouillon, avec ses étapes au moment de la suppression.</p>
          <ul className="liste-versions">{supprimees.map((v) => (
            <li key={v.id} className="row between">
              <span>{v.titre} <span className="muted">· supprimée le {new Date(v.cree_le).toLocaleString("fr-FR")}</span></span>
              <form action={restaurerVersionTache.bind(null, v.id)}><button className="btn secondaire petit">Restaurer</button></form>
            </li>
          ))}</ul>
        </section>
      )}
    </div>
  );
}
