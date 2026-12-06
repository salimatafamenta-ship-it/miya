import "server-only";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";

const date = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" });
const cout = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "USD", maximumFractionDigits: 4 });

/** Réutilise les objets en place. db est une connexion du magasin, ou une connexion administrateur déjà vérifiée. */
export async function ApercuMagasin({ db, ownerId, administrateur = false }: {
  db: SupabaseClient; ownerId: string; administrateur?: boolean;
}) {
  const mois = new Date(Date.now() - 30 * 24 * 60 * 60_000).toISOString();
  const [sites, robots, dossiers, missions, automatisations, tickets, appels] = await Promise.all([
    db.from("acces").select("id, nom, type").eq("owner_id", ownerId).order("nom"),
    db.from("robots_magasin").select("id, nom, vu_le").eq("owner_id", ownerId).is("revoque_le", null).order("nom"),
    db.from("dossiers").select("id", { count: "exact", head: true }).eq("owner_id", ownerId).gte("created_at", mois),
    db.from("missions").select("id", { count: "exact", head: true }).eq("owner_id", ownerId).gte("created_at", mois),
    db.from("planifications").select("id", { count: "exact", head: true }).eq("owner_id", ownerId).eq("actif", true),
    db.from("tickets").select("id, numero, titre, statut").eq("owner_id", ownerId).order("updated_at", { ascending: false }).limit(5),
    administrateur ? db.from("ia_consommation").select("cout_usd").eq("owner_id", ownerId)
      .order("created_at", { ascending: false }).limit(100) : Promise.resolve(null),
  ]);
  const coutConnu = appels?.data?.reduce((total, a) => total + Number(a.cout_usd), 0);
  return <section className="card stack" aria-labelledby="titre-espace-magasin">
    <h2 id="titre-espace-magasin">Activité et configuration</h2>
    <div className="grid-2">
      <div className="stack">
        <h3>Activité récente</h3>
        <p>{dossiers.count ?? "—"} dossier(s) et {missions.count ?? "—"} mission(s) créés sur les 30 derniers jours.</p>
        <p>{automatisations.count ?? "—"} automatisation(s) active(s).</p>
        {!administrateur && <div className="actions-ligne">
          <Link href="/espace/dossiers">Dossiers</Link><Link href="/espace/missions">Missions</Link><Link href="/espace/a-traiter">À traiter</Link><Link href="/espace/finance">Miya Finance</Link>
        </div>}
      </div>
      <div className="stack">
        <h3>Plateformes et règles</h3>
        {sites.error ? <p>Les accès sont momentanément indisponibles.</p> : sites.data?.length ? <ul>
          {sites.data.map((a) => <li key={a.id}>{administrateur ? a.nom : <Link href={`/espace/acces/${a.id}`}>{a.nom}</Link>}</li>)}
        </ul> : <p>Aucun accès enregistré.</p>}
        {administrateur ? <Link href={`/espace/admin/taches/points-de-depart?magasin=${ownerId}#formation`}>Compatibilité du magasin</Link>
          : <div className="actions-ligne"><Link href="/espace/acces">Sites et accès</Link><Link href="/espace/connaissances">Préférences et règles</Link><Link href="/espace/competences">Compétences</Link></div>}
      </div>
      <div className="stack">
        <h3>Robots du magasin</h3>
        {robots.error ? <p>La liste des robots est momentanément indisponible.</p> : robots.data?.length ? <ul>
          {robots.data.map((r) => <li key={r.id}>{r.nom} · {r.vu_le ? date.format(new Date(r.vu_le)) : "Aucune connexion"}</li>)}
        </ul> : <p>Aucun ordinateur associé.</p>}
        <Link href={administrateur ? "/espace/admin/robots" : "/espace/robot"}>Consulter les robots</Link>
        {administrateur && typeof coutConnu === "number" && Number.isFinite(coutConnu) && <p>
          {cout.format(coutConnu)} sur les {appels?.data?.length ?? 0} derniers appels suivis.{" "}
          <Link href="/espace/admin/consommation">Consommation IA</Link>
        </p>}
      </div>
      <div className="stack">
        <h3>Support</h3>
        {tickets.error ? <p>Le support est momentanément indisponible.</p> : tickets.data?.length ? <ul>
          {tickets.data.map((t) => <li key={t.id}>
            <Link href={`/espace/${administrateur ? "admin/tickets" : "support"}/${t.id}`}>#{t.numero} · {t.titre}</Link>
          </li>)}
        </ul> : <p>Aucune demande de support.</p>}
        <Link href={administrateur ? "/espace/admin/tickets" : "/espace/support"}>Consulter le support</Link>
      </div>
    </div>
  </section>;
}
