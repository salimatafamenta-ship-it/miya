import { ListePaginee } from "@/components/ListePaginee";
import Link from "next/link";
import { ChevronRight, Filter } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { CATEGORIES_TICKET, LIBELLE_CATEGORIE, LIBELLE_STATUT_ADMIN, STATUTS_TICKET, numeroTicket } from "@/lib/tickets";

type Filtres = { statut?: string; categorie?: string; urgence?: string; magasin?: string };

/** Admin › Tickets : toutes les demandes des magasins, les urgentes en premier. */
export default async function TicketsAdminPage({ searchParams }: { searchParams: Promise<Filtres> }) {
  const f = await searchParams;
  const db = createAdminClient();
  let q = db.from("tickets").select("id, numero, owner_id, titre, categorie, urgence, statut, non_lu_admin, auteur_nom, updated_at")
    .order("updated_at", { ascending: false }).limit(300);
  if (f.statut === "actifs" || !f.statut) q = q.neq("statut", "resolu");
  else if (f.statut !== "tous") q = q.eq("statut", f.statut);
  if (f.categorie) q = q.eq("categorie", f.categorie);
  if (f.urgence) q = q.eq("urgence", f.urgence);
  if (f.magasin) q = q.eq("owner_id", f.magasin);
  const [{ data: tickets }, { data: magasins }] = await Promise.all([q, db.from("magasins").select("owner_id, nom").order("nom")]);
  const nomMagasin = new Map((magasins ?? []).map((m) => [m.owner_id as string, (m.nom as string) || "Magasin"]));
  // Urgents d'abord, puis non lus, puis les plus récents
  const tries = [...(tickets ?? [])].sort((a, b) =>
    Number(b.urgence === "urgente" && b.statut !== "resolu") - Number(a.urgence === "urgente" && a.statut !== "resolu")
    || Number(b.non_lu_admin) - Number(a.non_lu_admin));

  return (
    <div className="page">
      <header className="page-tete">
        <div>
          <h1>Tickets</h1>
          <p className="page-sous">Les demandes des opticiens · {tries.length} affiché{tries.length > 1 ? "s" : ""}. Les urgentes et les non lues sont en haut.</p>
        </div>
      </header>
      <form className="filtres-tickets" method="get">
        <label>Statut
          <select name="statut" defaultValue={f.statut ?? "actifs"}>
            <option value="actifs">À traiter (non résolus)</option>
            <option value="tous">Tous</option>
            {STATUTS_TICKET.map((s) => <option key={s.id} value={s.id}>{LIBELLE_STATUT_ADMIN[s.id]}</option>)}
          </select>
        </label>
        <label>Magasin
          <select name="magasin" defaultValue={f.magasin ?? ""}>
            <option value="">Tous</option>
            {(magasins ?? []).map((m) => <option key={m.owner_id} value={m.owner_id}>{m.nom || "Magasin"}</option>)}
          </select>
        </label>
        <label>Catégorie
          <select name="categorie" defaultValue={f.categorie ?? ""}>
            <option value="">Toutes</option>
            {CATEGORIES_TICKET.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        <label>Urgence
          <select name="urgence" defaultValue={f.urgence ?? ""}>
            <option value="">Toutes</option><option value="urgente">Urgente</option><option value="normale">Normale</option>
          </select>
        </label>
        <button className="btn secondaire"><Filter size={18} strokeWidth={1.75} aria-hidden />Filtrer</button>
      </form>
      <section className="carte">
        {tries.length ? (
          <ListePaginee className="liste-tickets lignes" taille={8} libelle="Tickets">
            {tries.map((t) => (
              <li key={t.id}>
                <Link href={`/espace/admin/tickets/${t.id}`} className={`ligne-lien${t.non_lu_admin ? " non-lu" : ""}`}>
                  <span className="ligne-texte">
                    <strong>{t.non_lu_admin && <span className="pastille-rouge" aria-label="Non lu" />}{t.titre}</strong>
                    <small>{numeroTicket(t.numero)} · {nomMagasin.get(t.owner_id) ?? "Magasin"}{t.auteur_nom ? ` (${t.auteur_nom})` : ""} · {LIBELLE_CATEGORIE[t.categorie]} · {new Date(t.updated_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" })}</small>
                  </span>
                  <span className="actions-ligne">
                    {t.urgence === "urgente" && <span className="chip attention">Urgent</span>}
                    <span className={`chip${t.statut === "resolu" ? " succes" : ""}`}>{LIBELLE_STATUT_ADMIN[t.statut]}</span>
                  </span>
                  <ChevronRight size={20} strokeWidth={1.75} aria-hidden />
                </Link>
              </li>
            ))}
          </ListePaginee>
        ) : <p className="muted">Aucun ticket pour ces filtres.</p>}
      </section>
    </div>
  );
}
