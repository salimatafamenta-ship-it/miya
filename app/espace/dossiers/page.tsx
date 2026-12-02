import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { ETAPES, ETAPE_LIBELLE } from "@/lib/dossiers";
import { creerDossier } from "../actions";
import { Tableau, type CarteDossier } from "./Tableau";

/** Dossiers clients façon Asana : liste ou tableau par étape, avec recherche. */
export default async function DossiersPage({ searchParams }: {
  searchParams: Promise<{ vue?: string; q?: string; etape?: string; clos?: string }>;
}) {
  const { vue = "tableau", q = "", etape = "", clos } = await searchParams;
  const { supabase } = await requireUser();

  let req = supabase.from("dossiers")
    .select("id, titre, etape, resume, champs, updated_at, taches(count)")
    .eq("taches.statut", "a_faire")
    .order("updated_at", { ascending: false }).limit(500);
  if (!clos) req = req.neq("etape", "clos");
  if (q) req = req.ilike("titre", `%${q.replace(/[%_]/g, "")}%`);
  if (etape && vue === "liste") req = req.eq("etape", etape);
  const { data } = await req;

  const dossiers: CarteDossier[] = (data ?? []).map((d) => ({
    id: d.id, titre: d.titre, etape: d.etape, resume: d.resume ?? "",
    champs: (d.champs ?? {}) as Record<string, string>, updated_at: d.updated_at,
    taches: (d.taches as { count: number }[] | null)?.[0]?.count ?? 0,
  }));

  const lien = (p: Record<string, string | undefined>) => {
    const s = new URLSearchParams();
    for (const [k, v] of Object.entries({ vue, q, etape, clos, ...p })) if (v) s.set(k, v);
    return `/espace/dossiers?${s}`;
  };

  return (
    <div className="stack-lg">
      <div className="row between">
        <h1>Dossiers clients</h1>
        <form action={creerDossier} className="row">
          <input name="titre" placeholder="NOM Prénom — objet" required />
          <button>+ Nouveau dossier</button>
        </form>
      </div>

      <div className="row between">
        <div className="bascule">
          <Link href={lien({ vue: "tableau" })} className={vue === "tableau" ? "actif" : ""}>▦ Tableau</Link>
          <Link href={lien({ vue: "liste" })} className={vue === "liste" ? "actif" : ""}>☰ Liste</Link>
        </div>
        <form className="row" action="/espace/dossiers">
          <input type="hidden" name="vue" value={vue} />
          <input name="q" defaultValue={q} placeholder="Rechercher un client…" />
          {vue === "liste" && (
            <select name="etape" defaultValue={etape}>
              <option value="">Toutes les étapes</option>
              {ETAPES.map((e) => <option key={e} value={e}>{ETAPE_LIBELLE[e]}</option>)}
            </select>
          )}
          <label className="row"><input type="checkbox" name="clos" value="1" defaultChecked={!!clos} /> clos</label>
          <button className="secondary">Filtrer</button>
        </form>
      </div>

      {vue === "liste" ? (
        <table className="liste-dossiers">
          <thead>
            <tr><th>Client</th><th>Étape</th><th>Mutuelle</th><th>Offre</th><th>Reste à charge</th><th>Où en est-on</th><th>À faire</th><th>Mis à jour</th></tr>
          </thead>
          <tbody>
            {dossiers.map((d) => (
              <tr key={d.id}>
                <td><Link href={`/espace/dossiers/${d.id}`}><strong>{d.titre}</strong></Link></td>
                <td><span className={`badge etape-${d.etape}`}>{ETAPE_LIBELLE[d.etape] ?? d.etape}</span></td>
                <td>{d.champs.mutuelle ?? "—"}</td>
                <td>{d.champs.offre ?? "—"}</td>
                <td>{d.champs.reste_a_charge ? `${d.champs.reste_a_charge} €` : "—"}</td>
                <td className="muted resume">{d.resume || "—"}</td>
                <td>{d.taches ? `🔔 ${d.taches}` : ""}</td>
                <td className="muted">{new Date(d.updated_at).toLocaleDateString("fr-FR")}</td>
              </tr>
            ))}
            {!dossiers.length && <tr><td colSpan={8} className="muted">Aucun dossier.</td></tr>}
          </tbody>
        </table>
      ) : (
        <Tableau dossiers={dossiers} />
      )}
    </div>
  );
}
