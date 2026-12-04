import { redirect } from "next/navigation";
import Link from "next/link";
import { FenetreAction } from "@/components/FenetreAction";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { AGENTS } from "@/lib/agents/definitions";
import { ajouterLeconAdmin, statuerLecon, statuerSavoirFaire } from "../actions";

/** Réservé à l'équipe de la plateforme (app_metadata.role = 'admin'). */
export default async function AdminPage({searchParams}:{searchParams:Promise<{vue?:string;action?:string}>}) {
  const sp=await searchParams;const vue=["lecons","propositions","regles","corrections"].includes(sp.vue??"")?sp.vue:"lecons";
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
    <div className="page">
      <header className="page-tete">
        <div>
          <h1>Leçons et propositions</h1>
          <p className="page-sous">Amélioration continue, tous magasins : rien n&apos;est appris en général sans votre validation.</p>
        </div>
      </header>

      <nav className="portail-filtres" aria-label="Sections">
        {[["lecons","Leçons · "+(proposees?.length??0)],["propositions","Propositions · "+(savoirsProposes?.length??0)],["regles","Règles actives · "+(validees?.length??0)],["corrections","Corrections"]].map(([id,label])=><Link key={id} href={`/espace/admin?vue=${id}`} className={"btn "+(vue===id?"primaire":"secondaire")} aria-current={vue===id?"page":undefined}>{label}</Link>)}
      </nav>


      {vue==="lecons"&&<section className="card" id="lecons">
        <h2>Leçons proposées par Miya · {proposees?.length ?? 0}</h2>
        {!proposees?.length && <p className="muted">Aucune leçon en attente.</p>}
        {(proposees ?? []).map((l) => (
          <div key={l.id} className="row between lecon">
            <span><strong>{l.agent_id}</strong> · {l.occurrences}× — {l.texte}</span>
            <span className="actions-ligne">
              <form action={statuerLecon.bind(null, l.id, "validee")}><button className="btn primaire petit">Valider</button></form>
              <form action={statuerLecon.bind(null, l.id, "rejetee")}><button className="btn secondaire petit">Rejeter</button></form>
            </span>
          </div>
        ))}
      </section>}

      {vue==="regles"&&<Link href="/espace/admin?vue=regles&action=ajouter" className="btn primaire" scroll={false} aria-haspopup="dialog">Ajouter une règle</Link>}
      {sp.action==="ajouter"&&<FenetreAction titre="Ajouter une règle" retour="/espace/admin?vue=regles" action={ajouterLeconAdmin} bouton="Ajouter la règle"><p className="muted">La règle sera appliquée immédiatement à l’assistant sélectionné.</p><label>Assistant<select name="agent_id">{AGENTS.map(a=><option key={a.id} value={a.id}>{a.titre}</option>)}</select></label><label>Règle<textarea name="texte" rows={4} required/></label></FenetreAction>}


      {vue==="propositions"&&<section className="card" id="propositions">
        <h2>Savoir-faire proposés par les opticiens · {savoirsProposes?.length ?? 0}</h2>
        <p className="muted">Gestes faits par un opticien en mode démo. Validé, le savoir-faire sert à tous les magasins qui ont ce site.</p>
        {(savoirsProposes ?? []).map((s) => (
          <details key={s.id} className="lecon">
            <summary><strong>{s.site ?? "site ?"}</strong> — {s.titre}</summary>
            <p className="pre">{s.procedure}</p>
            <span className="actions-ligne">
              <form action={statuerSavoirFaire.bind(null, s.id, true)}><button className="btn primaire petit">Valider pour tous</button></form>
              <form action={statuerSavoirFaire.bind(null, s.id, false)}><button className="btn secondaire petit">Rejeter</button></form>
            </span>
          </details>
        ))}
      </section>}

      {vue==="regles"&&<section className="card" id="regles">
        <h2>Règles actives · {validees?.length ?? 0}</h2>
        {(validees ?? []).map((l) => (
          <div key={l.id} className="row between lecon">
            <span><strong>{l.agent_id}</strong> · {l.origine === "admin" ? "vous" : "Miya"} — {l.texte}</span>
            <form action={statuerLecon.bind(null, l.id, "rejetee")}><button className="btn fantome petit">Retirer</button></form>
          </div>
        ))}
      </section>}

      {vue==="corrections"&&<section className="card" id="corrections">
        <h2>Dernières corrections des opticiens</h2>
        <ul>{(retours ?? []).map((r, i) => (
          <li key={i}><strong>{r.agent_id}</strong> — {r.commentaire}{r.correction && <> : <em>{r.correction}</em></>}</li>
        ))}</ul>
      </section>}
    </div>
  );
}
