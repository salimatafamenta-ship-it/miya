import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { classerEmail, releverMaintenant, repondreEmail } from "../actions";

const ICONES: Record<string, string> = {
  mutuelle: "🏥", secu: "🏛️", fournisseur: "📦", client: "🙂", prescripteur: "👨‍⚕️", publicite: "📢", autre: "✉️",
};

export default async function EmailsPage({ searchParams }: { searchParams: Promise<{ vue?: string }> }) {
  const { vue = "a_traiter" } = await searchParams;
  const { supabase } = await requireUser();
  const { data: boite } = await supabase.from("boites_mail").select("email").maybeSingle();
  const { data: emails } = await supabase.from("emails")
    .select("id, expediteur, sujet, recu_le, categorie, resume, action, urgence, contenu, reponse_objet, reponse, statut")
    .eq("statut", vue).order("recu_le", { ascending: false }).limit(100);

  if (!boite) {
    return <div className="card"><h1>Emails</h1><p>Aucune boîte mail connectée. <Link href="/espace/reglages">Connecter ma boîte mail →</Link></p></div>;
  }

  return (
    <div className="stack-lg">
      <div className="row between">
        <h1>Emails — {boite.email}</h1>
        <form action={releverMaintenant}><button className="secondary">📥 Relever maintenant</button></form>
      </div>
      <div className="row">
        {[["a_traiter", "À traiter"], ["repondu", "Répondus"], ["classe", "Classés"]].map(([v, l]) => (
          <Link key={v} href={`?vue=${v}`} className={`btn ${v === vue ? "" : "secondary"}`}>{l}</Link>
        ))}
      </div>
      {(emails ?? []).map((e) => (
        <details key={e.id} className="card email">
          <summary>
            <span>{ICONES[e.categorie] ?? "✉️"} {e.urgence === "haute" && "🔴 "}<strong>{e.sujet || "(sans objet)"}</strong></span>
            <span className="muted">{e.expediteur} · {e.recu_le ? new Date(e.recu_le).toLocaleString("fr-FR") : ""}</span>
            <span>{e.resume}</span>
          </summary>
          {e.action && <p className="info">À faire : {e.action}</p>}
          <details><summary className="muted">Voir l'email d'origine</summary><p className="pre">{e.contenu}</p></details>
          {e.statut === "a_traiter" && (
            <>
              <form action={repondreEmail} className="stack">
                <input type="hidden" name="email_id" value={e.id} />
                <label>Objet<input name="subject" defaultValue={e.reponse_objet} /></label>
                <label>Réponse préparée par Claude (modifiable)<textarea name="text" rows={8} defaultValue={e.reponse} required /></label>
                <button>Envoyer la réponse</button>
              </form>
              <form action={classerEmail.bind(null, e.id)}><button className="secondary">Classer sans répondre</button></form>
            </>
          )}
          {e.statut === "repondu" && <p className="pre muted">Réponse envoyée :{"\n"}{e.reponse}</p>}
        </details>
      ))}
      {!emails?.length && <p className="muted">Aucun email dans cette catégorie.</p>}
    </div>
  );
}
