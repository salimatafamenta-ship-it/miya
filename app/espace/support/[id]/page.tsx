import { ArrowLeft, CircleCheck } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { BoutonEnvoi } from "@/components/BoutonEnvoi";
import { PiecesJointes } from "@/components/PiecesJointes";
import { FilTicket, type MessageTicket } from "@/components/FilTicket";
import { LIBELLE_CATEGORIE, LIBELLE_STATUT_TICKET, numeroTicket } from "@/lib/tickets";
import { liensPieces } from "@/lib/tickets-serveur";
import { changerStatutTicketOpticien, repondreTicket } from "../actions";

/** Un ticket côté opticien : fil de discussion, réponse, « c'est résolu ». */
export default async function TicketPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ nouveau?: string }>;
}) {
  const { id } = await params;
  const { nouveau } = await searchParams;
  const { supabase } = await requireUser();
  const { data: t } = await supabase.from("tickets").select("*").eq("id", id).maybeSingle();
  if (!t) notFound();
  const { data: messages } = await supabase.from("ticket_messages")
    .select("id, auteur_role, auteur_nom, texte, interne, pieces, created_at").eq("ticket_id", id).order("created_at");
  if (t.non_lu_opticien) await supabase.from("tickets").update({ non_lu_opticien: false }).eq("id", id);
  const liens = await liensPieces(supabase, messages ?? []);
  const resolu = t.statut === "resolu";

  return (
    <div className="page page-formulaire">
      <Link href="/espace/support" className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Support</Link>
      {nouveau && <p className="notice succes" role="status"><CircleCheck size={20} strokeWidth={1.75} aria-hidden /><span className="notice-texte">Votre demande est envoyée à l&apos;équipe Miya. Vous verrez sa réponse ici (pastille rouge dans « Support »).</span></p>}
      <header className="page-tete">
        <div>
          <h1>{t.titre}</h1>
          <p className="page-sous actions-ligne">
            <span>{numeroTicket(t.numero)} · {LIBELLE_CATEGORIE[t.categorie]}</span>
            <span className={`chip${resolu ? " succes" : ""}`}>{LIBELLE_STATUT_TICKET[t.statut]}</span>
            {t.urgence === "urgente" && <span className="chip attention">Urgent</span>}
          </p>
        </div>
        <span className="actions-ligne">
          {t.dossier_id && <Link className="btn secondaire petit" href={`/espace/dossiers/${t.dossier_id}`}>Voir le dossier</Link>}
          {t.mission_id && <Link className="btn secondaire petit" href={`/espace/missions/${t.mission_id}`}>Voir la mission</Link>}
        </span>
      </header>

      <section className="carte">
        <FilTicket messages={(messages ?? []) as MessageTicket[]} liens={liens} cote="opticien" />
      </section>

      <form action={repondreTicket} className="carte">
        <input type="hidden" name="ticket_id" value={t.id} />
        <label>{resolu ? "Écrire pour rouvrir la demande" : "Votre réponse"}
          <textarea name="texte" rows={4} placeholder="Votre message à l'équipe Miya…" />
        </label>
        <PiecesJointes name="pieces" sansType texte="Ajouter des captures ou documents" />
        <BoutonEnvoi attente="Envoi…">Envoyer</BoutonEnvoi>
      </form>

      <form action={changerStatutTicketOpticien} className="actions-ligne">
        <input type="hidden" name="ticket_id" value={t.id} />
        <input type="hidden" name="action" value={resolu ? "rouvrir" : "resoudre"} />
        <BoutonEnvoi className="secondary" attente="">{resolu ? "Rouvrir la demande" : "C'est résolu"}</BoutonEnvoi>
      </form>
    </div>
  );
}
