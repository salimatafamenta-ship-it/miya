import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { BoutonAide } from "@/components/BoutonAide";
import { LIBELLE_CATEGORIE, LIBELLE_STATUT_TICKET, numeroTicket } from "@/lib/tickets";

/** Les tickets du magasin vers l'équipe Miya. */
export default async function SupportPage() {
  const { supabase } = await requireUser();
  const { data: tickets } = await supabase.from("tickets")
    .select("id, numero, titre, categorie, urgence, statut, non_lu_opticien, updated_at").order("updated_at", { ascending: false });
  const enCours = (tickets ?? []).filter((t) => t.statut !== "resolu");
  const resolus = (tickets ?? []).filter((t) => t.statut === "resolu");

  const liste = (l: typeof enCours) => (
    <ul className="liste-tickets">
      {l.map((t) => (
        <li key={t.id}>
          <Link href={`/espace/support/${t.id}`} className={t.non_lu_opticien ? "non-lu" : ""}>
            <span className="muted">{numeroTicket(t.numero)}</span>
            <strong>{t.non_lu_opticien && <span className="pastille-rouge" aria-label="Nouvelle réponse" />}{t.titre}</strong>
            <span className="muted">
              {LIBELLE_STATUT_TICKET[t.statut]} · {LIBELLE_CATEGORIE[t.categorie]}{t.urgence === "urgente" ? " · 🔴 Urgent" : ""}
              {" · "}{new Date(t.updated_at).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="stack-lg">
      <div className="row between">
        <div>
          <h1>Support</h1>
          <p className="muted">Vos demandes à l'équipe Miya. Le bouton « ? Aide » en bas à droite est disponible sur toutes les pages.</p>
        </div>
        <BoutonAide />
      </div>
      <section className="card stack">
        <h2>En cours ({enCours.length})</h2>
        {enCours.length ? liste(enCours) : <p className="muted">Aucune demande en cours.</p>}
      </section>
      {!!resolus.length && (
        <details className="card">
          <summary><h2>Résolus ({resolus.length})</h2></summary>
          {liste(resolus)}
        </details>
      )}
    </div>
  );
}
