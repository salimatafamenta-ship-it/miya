import { ArrowLeft, ChevronDown } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { BoutonEnvoi } from "@/components/BoutonEnvoi";
import { FilTicket, type MessageTicket } from "@/components/FilTicket";
import { LIBELLE_CATEGORIE, LIBELLE_STATUT_ADMIN, STATUTS_TICKET, numeroTicket } from "@/lib/tickets";
import { liensPieces } from "@/lib/tickets-serveur";
import { changerStatutTicketAdmin, prendreTicket } from "../actions";
import { ReponseAdmin } from "../ReponseAdmin";

type Contexte = {
  page?: string | null; magasin?: string | null; logiciel?: string | null; mode_demo?: boolean | null;
  dossier?: { titre: string; type: string; etape: string };
  mission?: { titre: string; type: string; statut: string; resume: string | null; savoir_faire_id: string | null; journal: { t: string; texte: string }[] };
};

/** Un ticket côté équipe Miya : contexte, fil (avec notes internes), réponse, statut, correction. */
export default async function TicketAdminPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = createAdminClient();
  const { data: t } = await db.from("tickets").select("*").eq("id", id).maybeSingle();
  if (!t) notFound();
  const [{ data: messages }, { data: mag }] = await Promise.all([
    db.from("ticket_messages").select("id, auteur_role, auteur_nom, texte, interne, pieces, created_at").eq("ticket_id", id).order("created_at"),
    db.from("magasins").select("nom").eq("owner_id", t.owner_id).maybeSingle(),
  ]);
  if (t.non_lu_admin) await db.from("tickets").update({ non_lu_admin: false }).eq("id", id);
  const liens = await liensPieces(db, messages ?? []);
  const c = (t.contexte ?? {}) as Contexte;
  const sfId = c.mission?.savoir_faire_id;

  return (
    <div className="page">
      <Link href="/espace/admin/tickets" className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Tickets</Link>
      <header className="page-tete">
        <div>
          <h1>{t.titre}</h1>
          <p className="page-sous actions-ligne">
            <span>{numeroTicket(t.numero)} · {LIBELLE_CATEGORIE[t.categorie]} · ouvert le {new Date(t.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" })}</span>
            {t.urgence === "urgente" && <span className="chip attention">Urgent</span>}
            <span className={`chip${t.statut === "resolu" ? " succes" : ""}`}>{LIBELLE_STATUT_ADMIN[t.statut]}</span>
          </p>
        </div>
        <div className="actions-ligne">
          {t.statut === "ouvert" && (
            <form action={prendreTicket}><input type="hidden" name="ticket_id" value={t.id} />
              <BoutonEnvoi className="secondary petit" attente="">Je m'en occupe</BoutonEnvoi></form>
          )}
          <form action={changerStatutTicketAdmin} className="actions-ligne">
            <input type="hidden" name="ticket_id" value={t.id} />
            <select name="statut" defaultValue={t.statut} aria-label="Statut">
              {STATUTS_TICKET.map((s) => <option key={s.id} value={s.id}>{LIBELLE_STATUT_ADMIN[s.id]}</option>)}
            </select>
            <BoutonEnvoi className="secondary petit" attente="">Changer</BoutonEnvoi>
          </form>
        </div>
      </header>

      <div className="fiche-colonnes">
        <div className="fiche-principale">
          <section className="carte">
            <FilTicket messages={(messages ?? []) as MessageTicket[]} liens={liens} cote="equipe" />
          </section>
          <ReponseAdmin ticketId={t.id} />
        </div>

        <aside className="fiche-panneau" aria-label="Contexte du ticket">
          <section className="carte">
            <h2>Contexte</h2>
            <span><Link href={`/espace/admin/clients/${t.owner_id}`}>{mag?.nom || c.magasin || "Magasin"}</Link>{t.auteur_nom ? ` · ${t.auteur_nom}` : ""}</span>
            <span>Logiciel : {c.logiciel || "non renseigné"}{c.mode_demo ? " · mode démo" : ""}</span>
            {c.page && <span>Page : <code>{c.page}</code></span>}
            {c.dossier && <span>Dossier : {c.dossier.titre} ({c.dossier.type}, {c.dossier.etape})</span>}
            {c.mission && <span>Mission : {c.mission.titre} — {c.mission.statut}</span>}
            {c.mission?.resume && <p className="muted">Compte rendu : {c.mission.resume}</p>}
          </section>

          {!!c.mission?.journal?.length && (
            <details className="depliable">
              <summary>Journal du robot · {c.mission.journal.length} dernières lignes <ChevronDown size={20} strokeWidth={1.75} aria-hidden /></summary>
              <ol className="journal-ticket depliable-corps">
                {c.mission.journal.map((l, i) => (
                  <li key={i}><span className="muted">{new Date(l.t).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris" })}</span> {l.texte}</li>
                ))}
              </ol>
            </details>
          )}

          {(t.categorie === "erreur_miya" || sfId) && (
            <section className="carte">
              <h2>Transformer en correction</h2>
              <p className="muted">Corrigez l'étape de la tâche (ou de la mini-tâche) en cause : la correction vaut pour tous les magasins.</p>
              <Link className="btn secondaire" href={sfId ? `/espace/admin/taches/${sfId}?ticket=${t.id}` : "/espace/admin/taches"}>
                {sfId ? "Ouvrir la tâche concernée" : "Ouvrir les tâches de Miya"}
              </Link>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
