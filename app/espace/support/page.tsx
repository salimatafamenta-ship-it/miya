import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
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
    <ul className="liste-tickets lignes">
      {l.map((t) => (
        <li key={t.id}>
          <Link href={`/espace/support/${t.id}`} className={`ligne-lien${t.non_lu_opticien ? " non-lu" : ""}`}>
            <span className="ligne-texte">
              <strong>{t.non_lu_opticien && <span className="pastille-rouge" aria-label="Nouvelle réponse" />}{t.titre}</strong>
              <small>{numeroTicket(t.numero)} · {LIBELLE_CATEGORIE[t.categorie]} · {new Date(t.updated_at).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}</small>
            </span>
            <span className="actions-ligne">
              {t.urgence === "urgente" && <span className="chip attention">Urgent</span>}
              <span className={`chip${t.statut === "resolu" ? " succes" : ""}`}>{LIBELLE_STATUT_TICKET[t.statut]}</span>
            </span>
            <ChevronRight size={20} strokeWidth={1.75} aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="page">
      <header className="page-tete">
        <div>
          <h1>Support</h1>
          <p className="page-sous">Vos demandes à l&apos;équipe Miya. Le bouton Aide, en bas à droite, est disponible sur toutes les pages.</p>
        </div>
        <BoutonAide />
      </header>
      <section className="carte" aria-labelledby="titre-en-cours">
        <h2 id="titre-en-cours">En cours · {enCours.length}</h2>
        {enCours.length ? liste(enCours) : <p className="muted">Aucune demande en cours.</p>}
      </section>
      {!!resolus.length && (
        <details className="depliable">
          <summary>Résolus · {resolus.length} <ChevronDown size={20} strokeWidth={1.75} aria-hidden /></summary>
          <div className="depliable-corps">{liste(resolus)}</div>
        </details>
      )}
    </div>
  );
}
