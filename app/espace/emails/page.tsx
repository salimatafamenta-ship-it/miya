import Link from "next/link";
import { ArrowLeft, Inbox, Mail, RefreshCw, Send } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { classerEmail, releverMaintenant, repondreEmail } from "../actions";

const CATEGORIES: Record<string, string> = {
  mutuelle: "Mutuelle", secu: "Sécurité sociale", fournisseur: "Fournisseur", client: "Client",
  prescripteur: "Prescripteur", publicite: "Publicité", autre: "Autre",
};
const VUES = [["a_traiter", "À traiter"], ["repondu", "Répondus"], ["classe", "Classés"]] as const;
const quand = (iso?: string | null) => iso
  ? new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).format(new Date(iso))
  : "";

/** O07 — E-mails : liste à gauche (~320 px), message et réponse à droite ; sur téléphone, liste puis détail. */
export default async function EmailsPage({ searchParams }: { searchParams: Promise<{ vue?: string; id?: string }> }) {
  const { vue = "a_traiter", id } = await searchParams;
  const { supabase } = await requireUser();
  const { data: boite, error: erreurBoite } = await supabase.from("boites_mail").select("email").maybeSingle();
  const { data: emails, error: erreurEmails } = await supabase.from("emails")
    .select("id, expediteur, sujet, recu_le, categorie, resume, action, urgence, contenu, reponse_objet, reponse, statut")
    .eq("statut", vue).order("recu_le", { ascending: false }).limit(100);

  if (erreurBoite || erreurEmails) return <div className="page"><header className="page-tete"><div><h1>E-mails</h1></div></header><div className="etat erreur" role="alert"><h3>Impossible de charger la boîte mail.</h3><Link href="/espace/emails" className="btn secondaire">Réessayer</Link></div></div>;

  if (!boite) {
    return (
      <div className="page">
        <header className="page-tete"><div><h1>E-mails</h1><p className="page-sous">Miya lit vos e-mails, les classe et prépare les réponses.</p></div></header>
        <div className="etat">
          <Mail size={28} strokeWidth={1.75} aria-hidden />
          <h3>Aucune boîte mail connectée.</h3>
          <p>Connectez la boîte du magasin pour que Miya en assure le suivi.</p>
          <Link href="/espace/reglages" className="btn primaire">Connecter ma boîte mail</Link>
        </div>
      </div>
    );
  }

  // PC : le premier e-mail est ouvert par défaut ; téléphone : la liste d'abord, le détail quand on en choisit un
  const choisi = (emails ?? []).find((e) => e.id === id) ?? emails?.[0];
  const lien = (p: { vue?: string; id?: string }) => {
    const s = new URLSearchParams({ vue: p.vue ?? vue });
    if (p.id) s.set("id", p.id);
    return `/espace/emails?${s}`;
  };

  return (
    <div className="page emails-page">
      <header className="page-tete">
        <div>
          <h1>E-mails</h1>
          <p className="page-sous">{boite.email} · {emails?.length ?? 0} e-mail{(emails?.length ?? 0) > 1 ? "s" : ""} dans cette vue</p>
        </div>
        <form action={releverMaintenant}><button className="btn secondaire"><RefreshCw size={18} strokeWidth={1.75} aria-hidden />Relever maintenant</button></form>
      </header>

      <div className="segment" role="group" aria-label="Vue">
        {VUES.map(([v, l]) => <Link key={v} href={`/espace/emails?vue=${v}`} aria-current={v === vue ? "true" : undefined}>{l}</Link>)}
      </div>

      {!emails?.length ? (
        <div className="etat">
          <Inbox size={28} strokeWidth={1.75} aria-hidden />
          <h3>Aucun e-mail dans cette catégorie.</h3>
        </div>
      ) : (
        <div className={`boite${id && choisi?.id === id ? " avec-detail" : ""}`}>
          <ul className="boite-liste" aria-label="E-mails">
            {emails.map((e) => (
              <li key={e.id}>
                <Link href={lien({ id: e.id })} className="boite-ligne" aria-current={e.id === choisi?.id ? "true" : undefined}>
                  <span className="boite-ligne-tete">
                    <strong>{e.expediteur}</strong>
                    <small>{quand(e.recu_le)}</small>
                  </span>
                  <span className="boite-sujet">{e.sujet || "(sans objet)"}</span>
                  {e.resume && <small className="boite-resume">{e.resume}</small>}
                  <span className="actions-ligne">
                    <span className="chip">{CATEGORIES[e.categorie] ?? e.categorie ?? "Autre"}</span>
                    {e.urgence === "haute" && <span className="chip attention">Urgent</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          <section className="boite-detail carte" aria-label="Message">
            {!choisi ? (
              <p className="muted">Choisissez un e-mail dans la liste pour lire le message et la réponse préparée par Miya.</p>
            ) : (
              <>
                <Link href={lien({})} className="retour seulement-mobile-flex"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Retour à la liste</Link>
                <div>
                  <h2>{choisi.sujet || "(sans objet)"}</h2>
                  <p className="page-sous">{choisi.expediteur} · {quand(choisi.recu_le)}</p>
                </div>
                <div className="actions-ligne">
                  <span className="chip">{CATEGORIES[choisi.categorie] ?? choisi.categorie ?? "Autre"}</span>
                  {choisi.urgence === "haute" && <span className="chip attention">Urgent</span>}
                </div>
                {choisi.resume && <p>{choisi.resume}</p>}
                {choisi.action && <p className="notice attention"><span className="notice-texte"><strong>À faire</strong> · {choisi.action}</span></p>}
                <details className="depliable">
                  <summary>Voir l&apos;e-mail d&apos;origine</summary>
                  <div className="depliable-corps"><p className="pre">{choisi.contenu}</p></div>
                </details>
                {choisi.statut === "a_traiter" && (
                  <>
                    <form action={repondreEmail} className="stack email-reponse">
                      <input type="hidden" name="email_id" value={choisi.id} />
                      <p className="muted email-destinataire">Réponse à : {choisi.expediteur}</p>
                      <label>Objet<input name="subject" defaultValue={choisi.reponse_objet} /></label>
                      <label>Réponse préparée par Miya (modifiable)<textarea name="text" rows={8} defaultValue={choisi.reponse} required /></label>
                      <button className="btn primaire"><Send size={18} strokeWidth={1.75} aria-hidden />Envoyer la réponse</button>
                    </form>
                    <form action={classerEmail.bind(null, choisi.id)}><button className="btn secondaire">Classer sans répondre</button></form>
                  </>
                )}
                {choisi.statut === "repondu" && (
                  <div className="stack"><h3>Réponse envoyée</h3><p className="pre muted">{choisi.reponse}</p></div>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
