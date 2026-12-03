import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { ETAPES, ETAPE_LIBELLE } from "@/lib/dossiers";
import { Tableau, type CarteDossier } from "./Tableau";

const nettoyer = (s: string) => s.replace(/[%_,()*"\\]/g, "").trim();

/** Page d'accueil : les dossiers clients façon Asana, en liste (par défaut) ou en tableau. */
export default async function DossiersPage({ searchParams }: {
  searchParams: Promise<{ vue?: string; nom?: string; q?: string; etape?: string; clos?: string }>;
}) {
  const { vue = "liste", nom = "", q = "", etape = "", clos } = await searchParams;
  const { supabase } = await requireUser();

  let req = supabase.from("dossiers")
    .select("id, titre, type, parent_id, etape, resume, champs, updated_at, taches(count)")
    .eq("taches.statut", "a_faire")
    .order("updated_at", { ascending: false }).limit(500);
  if (!clos && !etape) req = req.not("etape", "in", "(clos,sans_suite)");
  if (nettoyer(nom)) req = req.ilike("titre", `%${nettoyer(nom)}%`);
  if (nettoyer(q)) {
    const m = nettoyer(q);
    req = req.or(`titre.ilike.%${m}%,resume.ilike.%${m}%,type.ilike.%${m}%,champs->>mutuelle.ilike.%${m}%,champs->>numero_pec.ilike.%${m}%`);
  }
  if (etape) req = req.eq("etape", etape);
  const { data } = await req;

  const dossiers: (CarteDossier & { type: string; parent_id: string | null })[] = (data ?? []).map((d) => ({
    id: d.id, titre: d.titre, type: d.type ?? "Lunettes", parent_id: d.parent_id, etape: d.etape, resume: d.resume ?? "",
    champs: (d.champs ?? {}) as Record<string, string>, updated_at: d.updated_at,
    taches: (d.taches as { count: number }[] | null)?.[0]?.count ?? 0,
  }));

  // Liste : chaque sous-dossier s'affiche sous son dossier principal (comme les sous-tâches Asana)
  const ids = new Set(dossiers.map((d) => d.id));
  const enfants = new Map<string, typeof dossiers>();
  for (const d of dossiers) if (d.parent_id && ids.has(d.parent_id)) enfants.set(d.parent_id, [...(enfants.get(d.parent_id) ?? []), d]);
  const lignes = dossiers.filter((d) => !d.parent_id || !ids.has(d.parent_id))
    .flatMap((d) => [{ d, sous: false }, ...(enfants.get(d.id) ?? []).map((e) => ({ d: e, sous: true }))]);

  const lien = (p: Record<string, string | undefined>) => {
    const s = new URLSearchParams();
    for (const [k, v] of Object.entries({ vue, nom, q, etape, clos, ...p })) if (v) s.set(k, v);
    return `/espace/dossiers?${s}`;
  };

  return (
    <div className="stack-lg">
      <header className="accueil">
        <h1>Dossiers clients</h1>
        <p className="muted">{dossiers.length} dossier{dossiers.length > 1 ? "s" : ""} en cours · Miya suit chaque étape, de la PEC au paiement.</p>
      </header>

      <form className="filtres" action="/espace/dossiers">
        <input type="hidden" name="vue" value={vue} />
        <div className="composer">
          <span aria-hidden className="composer-icone">⌕</span>
          <input name="nom" defaultValue={nom} placeholder="Nom du client" aria-label="Nom du client" />
          <span className="composer-sep" aria-hidden />
          <input name="q" defaultValue={q} placeholder="Mutuelle, n° PEC, type…" aria-label="Recherche" />
          <button className="rond" aria-label="Rechercher">↑</button>
        </div>
        <div className="row filtres-ligne">
        <select name="etape" defaultValue={etape} aria-label="Étape">
          <option value="">Toutes les étapes</option>
          {ETAPES.map((e) => <option key={e} value={e}>{ETAPE_LIBELLE[e]}</option>)}
        </select>
        <label className="puce"><input type="checkbox" name="clos" value="1" defaultChecked={!!clos} /> Afficher les clos et sans suite</label>
        <button className="secondary petit">Appliquer</button>
        {(nom || q || etape || clos) && <Link href={`/espace/dossiers?vue=${vue}`} className="puce">Effacer les filtres ✕</Link>}
        <span className="bascule">
          <Link href={lien({ vue: "liste" })} className={vue === "liste" ? "actif" : ""}>☰ Liste</Link>
          <Link href={lien({ vue: "tableau" })} className={vue === "tableau" ? "actif" : ""}>▦ Tableau</Link>
        </span>
        <Link href="/espace/vente" className="btn">＋ Nouvelle vente</Link>
        </div>
      </form>

      {vue === "tableau" ? (
        <Tableau dossiers={dossiers} />
      ) : (
        <table className="liste-dossiers">
          <thead>
            <tr><th>Client</th><th>Type</th><th>Étape</th><th>Mutuelle</th><th>Offre</th><th>Reste à charge</th><th>Où en est-on</th><th>À faire</th><th>Mis à jour</th></tr>
          </thead>
          <tbody>
            {lignes.map(({ d, sous }) => (
              <tr key={d.id} className={sous ? "sous-dossier" : ""}>
                <td><Link href={`/espace/dossiers/${d.id}`}>{sous ? "↳ " : ""}<strong>{d.titre}</strong></Link></td>
                <td>{d.type}</td>
                <td><span className={`badge etape-${d.etape}`}>{ETAPE_LIBELLE[d.etape] ?? d.etape}</span></td>
                <td>{d.champs.mutuelle ?? "—"}</td>
                <td>{d.champs.offre ?? "—"}</td>
                <td>{d.champs.reste_a_charge ? `${d.champs.reste_a_charge} €` : "—"}</td>
                <td className="muted resume">{d.resume || "—"}</td>
                <td>{d.taches ? `🔔 ${d.taches}` : ""}</td>
                <td className="muted">{new Date(d.updated_at).toLocaleDateString("fr-FR")}</td>
              </tr>
            ))}
            {!lignes.length && <tr><td colSpan={9} className="muted">Aucun dossier.</td></tr>}
          </tbody>
        </table>
      )}
    </div>
  );
}
