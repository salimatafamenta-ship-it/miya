import { History, Trash2 } from "lucide-react";
import { IconeMetier } from "@/components/IconeMetier";
import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { getAgent } from "@/lib/agents/definitions";
import { supprimerHistorique, viderHistorique } from "../actions";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";

const quand = (iso: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date(iso));

/** O16 — Historique : ce que les assistants ont fait, du plus récent au plus ancien. */
export default async function HistoriquePage({ searchParams }: { searchParams: Promise<{ famille?: string }> }) {
  const { famille } = await searchParams;
  const finance = famille === "finance";
  const { supabase } = await requireUser();
  let req = supabase.from("agent_runs")
    .select("id, agent_id, dossier_id, statut, created_at, output")
    .order("created_at", { ascending: false }).limit(100);
  if (finance) req = req.in("agent_id", ["facturation", "paiements", "relance"]);
  const { data: runs, error } = await req;

  return (
    <div className="page">
      <header className="page-tete">
        <div>
          <h1>{finance ? "Historique financier" : "Historique de l’assistant"}</h1>
          <p className="page-sous">{runs?.length ? `${runs.length >= 100 ? "100 dernières actions" : `${runs.length} action${runs.length > 1 ? "s" : ""}`} de Miya.` : "Ce que Miya a fait pour vous."} Les dossiers, factures et documents ne sont jamais touchés par l&apos;effacement.</p>
        </div>
        {!!runs?.length && !finance && (
          <BoutonConfirmer action={viderHistorique} className="btn secondaire" message="Effacer tout l'historique ? Les dossiers, factures et documents ne sont pas touchés.">
            <Trash2 size={18} strokeWidth={1.75} aria-hidden />Effacer tout l&apos;historique
          </BoutonConfirmer>
        )}
      </header>

      <nav className="portail-filtres" aria-label="Historique"><Link href="/espace/historique" className={`btn ${!finance ? "primaire" : "secondaire"}`}>Tout</Link><Link href="/espace/historique?famille=finance" className={`btn ${finance ? "primaire" : "secondaire"}`}>Finance</Link></nav>
      {error ? <p className="error" role="alert">Impossible de charger l’historique.</p> : !runs?.length ? (
        <div className="etat"><History size={28} strokeWidth={1.75} aria-hidden /><h3>Historique vide.</h3></div>
      ) : (
        <div className="cadre-tableau">
          <table>
            <thead><tr><th scope="col">Tâche</th><th scope="col">Date</th><th scope="col">Ce qui a été fait</th><th scope="col">Statut</th><th scope="col">Dossier</th><th scope="col"><span className="sr-only">Supprimer</span></th></tr></thead>
            <tbody>
              {runs.map((r) => {
                const a = getAgent(r.agent_id);
                const o = (r.output ?? {}) as { observation?: string };
                return (
                  <tr key={r.id}>
                    <td><span className="titre-icone"><IconeMetier nom={a?.icone} taille={18} />{a?.titre ?? r.agent_id}</span></td>
                    <td className="date">{quand(r.created_at)}</td>
                    <td className="pre">{o.observation ?? "—"}</td>
                    <td>{r.statut === "ok" ? <span className="chip succes">Terminé</span> : <span className="chip danger">{r.statut}</span>}</td>
                    <td>{r.dossier_id ? <Link href={`/espace/dossiers/${r.dossier_id}`}>Ouvrir le dossier</Link> : <span className="vide">—</span>}</td>
                    <td>
                      <BoutonConfirmer action={supprimerHistorique.bind(null, r.id)} className="icone-btn" libelle="Supprimer cette ligne" message="Supprimer cette ligne de l'historique ?">
                        <Trash2 size={18} strokeWidth={1.75} aria-hidden />
                      </BoutonConfirmer>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
