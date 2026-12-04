import { Trash2 } from "lucide-react";
import { IconeMetier } from "@/components/IconeMetier";
import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { getAgent } from "@/lib/agents/definitions";
import { supprimerHistorique, viderHistorique } from "../actions";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";

export default async function HistoriquePage() {
  const { supabase } = await requireUser();
  const { data: runs } = await supabase.from("agent_runs")
    .select("id, agent_id, dossier_id, statut, created_at, output")
    .order("created_at", { ascending: false }).limit(100);

  return (
    <div className="stack-lg">
      <div className="row between">
        <h1>Historique de l'assistant</h1>
        {!!runs?.length && (
          <BoutonConfirmer action={viderHistorique} message="Effacer tout l'historique ? Les dossiers, factures et documents ne sont pas touchés.">
            Effacer tout l'historique
          </BoutonConfirmer>
        )}
      </div>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Date</th><th>Tâche</th><th>Ce qui a été fait</th><th>Statut</th><th></th><th></th></tr></thead>
          <tbody>
            {(runs ?? []).map((r) => {
              const a = getAgent(r.agent_id);
              const o = (r.output ?? {}) as { observation?: string };
              return (
                <tr key={r.id}>
                  <td>{new Date(r.created_at).toLocaleString("fr-FR")}</td>
                  <td><span className="titre-icone"><IconeMetier nom={a?.icone} taille={16} />{a?.titre ?? r.agent_id}</span></td>
                  <td className="pre">{o.observation ?? "—"}</td>
                  <td>{r.statut === "ok" ? <span className="chip succes">Terminé</span> : <span className="chip danger">{r.statut}</span>}</td>
                  <td>{r.dossier_id && <Link href={`/espace/dossiers/${r.dossier_id}`}>Dossier</Link>}</td>
                  <td>
                    <form action={supprimerHistorique.bind(null, r.id)}>
                      <button className="link" title="Supprimer cette ligne" aria-label="Supprimer cette ligne"><Trash2 size={18} strokeWidth={1.75} aria-hidden /></button>
                    </form>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!runs?.length && <p className="muted">Historique vide.</p>}
      </div>
    </div>
  );
}
