import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { AGENTS } from "@/lib/agents/definitions";
import { ajouterLeconAdmin, statuerLecon, statuerSavoirFaire } from "../actions";

/** Réservé à l'équipe de la plateforme (app_metadata.role = 'admin'). */
export default async function AdminPage() {
  const { user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  const admin = createAdminClient();

  const [{ data: proposees }, { data: validees }, { data: retours }, { data: savoirsProposes }] = await Promise.all([
    admin.from("lecons").select("*").eq("statut", "proposee").order("occurrences", { ascending: false }),
    admin.from("lecons").select("*").eq("statut", "validee").order("agent_id"),
    admin.from("retours").select("agent_id, correct, commentaire, correction, created_at")
      .eq("correct", false).order("created_at", { ascending: false }).limit(50),
    admin.from("savoir_faire").select("id, site, titre, procedure").eq("statut", "propose").order("created_at", { ascending: false }),
  ]);

  return (
    <div className="stack-lg">
      <h1>Amélioration continue — tous les magasins</h1>

      <section className="card">
        <h2>Ajouter une règle (appliquée immédiatement partout)</h2>
        <form action={ajouterLeconAdmin} className="stack">
          <select name="agent_id">{AGENTS.map((a) => <option key={a.id} value={a.id}>{a.titre}</option>)}</select>
          <textarea name="texte" rows={3} required placeholder="ex. Pour les demandes de prise en charge Viamedis, toujours indiquer le n° de dossier et le code LPP de chaque verre." />
          <button>Ajouter la règle</button>
        </form>
      </section>

      <section className="card">
        <h2>Leçons proposées par Claude ({proposees?.length ?? 0})</h2>
        {(proposees ?? []).map((l) => (
          <div key={l.id} className="row between lecon">
            <span><strong>{l.agent_id}</strong> · {l.occurrences}× — {l.texte}</span>
            <span className="row">
              <form action={statuerLecon.bind(null, l.id, "validee")}><button>Valider</button></form>
              <form action={statuerLecon.bind(null, l.id, "rejetee")}><button className="secondary">Rejeter</button></form>
            </span>
          </div>
        ))}
      </section>

      <section className="card">
        <h2>Savoir-faire proposés par les opticiens ({savoirsProposes?.length ?? 0})</h2>
        <p className="muted">Gestes faits par un opticien en mode démo. Validé, le savoir-faire sert à tous les magasins qui ont ce site.</p>
        {(savoirsProposes ?? []).map((s) => (
          <details key={s.id} className="lecon">
            <summary><strong>{s.site ?? "site ?"}</strong> — {s.titre}</summary>
            <p className="pre">{s.procedure}</p>
            <span className="row">
              <form action={statuerSavoirFaire.bind(null, s.id, true)}><button>Valider pour tous</button></form>
              <form action={statuerSavoirFaire.bind(null, s.id, false)}><button className="secondary">Rejeter</button></form>
            </span>
          </details>
        ))}
      </section>

      <section className="card">
        <h2>Règles actives ({validees?.length ?? 0})</h2>
        {(validees ?? []).map((l) => (
          <div key={l.id} className="row between lecon">
            <span><strong>{l.agent_id}</strong> · {l.origine === "admin" ? "vous" : "Miya"} — {l.texte}</span>
            <form action={statuerLecon.bind(null, l.id, "rejetee")}><button className="secondary">Retirer</button></form>
          </div>
        ))}
      </section>

      <section className="card">
        <h2>Dernières corrections des opticiens</h2>
        <ul>{(retours ?? []).map((r, i) => (
          <li key={i}><strong>{r.agent_id}</strong> — {r.commentaire}{r.correction && <> : <em>{r.correction}</em></>}</li>
        ))}</ul>
      </section>
    </div>
  );
}
