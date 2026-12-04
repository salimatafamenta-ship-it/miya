import { Search } from "lucide-react";
import Link from "next/link";
import { adminDb, chargerClients, chargerParametres } from "@/lib/pilotage";
import {
  BADGE_ABONNEMENT, LIBELLE_ABONNEMENT, STATUTS_ABONNEMENT, dateFr, etatAcces, euros, prixEffectif,
} from "@/lib/abonnements";

/** Tous les magasins clients, avec leur abonnement et leur activité. */
export default async function Clients({ searchParams }: { searchParams: Promise<{ q?: string; statut?: string }> }) {
  const { q = "", statut = "" } = await searchParams;
  const db = await adminDb();
  const [tous, params] = await Promise.all([chargerClients(db), chargerParametres(db)]);
  const m = q.trim().toLowerCase();
  const clients = tous.filter((c) =>
    (!statut || (c.abonnement?.statut ?? "essai") === statut) &&
    (!m || [c.nom, c.email, c.telephone, c.adresse, c.logiciel].some((v) => v.toLowerCase().includes(m))));

  return (
    <div className="page">
      <header className="page-tete">
        <div>
        <h1>Clients</h1>
        <p className="page-sous">{tous.length} magasin{tous.length > 1 ? "s" : ""} inscrit{tous.length > 1 ? "s" : ""}. Cliquez sur un magasin pour gérer son abonnement.</p>
        </div>
      </header>

      <form className="filtres-sites" action="/espace/admin/clients">
        <div className="recherche-ligne">
          <label className="champ-recherche">
          <Search size={20} strokeWidth={1.75} aria-hidden />
          <input name="q" defaultValue={q} placeholder="Magasin, email, téléphone, ville, logiciel…" aria-label="Rechercher un client" />
          </label>
          <button className="btn secondaire" aria-label="Rechercher"><Search size={18} strokeWidth={1.75} aria-hidden />Rechercher</button>
        </div>
        <div className="actions-ligne filtres-ligne">
          <Link href={`/espace/admin/clients${q ? `?q=${encodeURIComponent(q)}` : ""}`} className={`puce${!statut ? " actif" : ""}`}>Tous · {tous.length}</Link>
          {STATUTS_ABONNEMENT.map((s) => {
            const n = tous.filter((c) => (c.abonnement?.statut ?? "essai") === s).length;
            return (
              <Link key={s} href={`/espace/admin/clients?statut=${s}${q ? `&q=${encodeURIComponent(q)}` : ""}`} className={`puce${statut === s ? " actif" : ""}`}>
                {LIBELLE_ABONNEMENT[s]} · {n}
              </Link>
            );
          })}
        </div>
      </form>

      <div className="cadre-tableau">
      <table className="liste-dossiers">
        <thead>
          <tr><th>Magasin</th><th>Abonnement</th><th>Prix HT/mois</th><th>Mode</th><th>Logiciel</th><th>Activité 30 j</th><th>Dernière connexion</th><th>Inscrit le</th></tr>
        </thead>
        <tbody>
          {clients.map((c) => {
            const s = c.abonnement?.statut ?? "essai";
            const e = etatAcces(c.abonnement);
            return (
              <tr key={c.owner_id}>
                <td><Link href={`/espace/admin/clients/${c.owner_id}`}><strong>{c.nom}</strong></Link><br /><span className="muted">{c.email}</span></td>
                <td>
                  <span className={`chip ${BADGE_ABONNEMENT[s]}`}>{LIBELLE_ABONNEMENT[s]}</span>
                  {s === "essai" && c.abonnement && (
                    <div className="muted">{e.essaiFini ? "terminé" : "jusqu'au"} {dateFr(c.abonnement.essai_fin)}</div>
                  )}
                </td>
                <td>{euros(prixEffectif(c.abonnement, params.prix_mensuel_ht))}{c.abonnement?.prix_mensuel_ht != null && <div className="muted">négocié</div>}</td>
                <td>{c.mode_demo ? "Démo" : "Réel"}</td>
                <td>{c.logiciel}</td>
                <td>{c.dossiers_30j} dossiers<div className="muted">{c.missions_30j} missions</div></td>
                <td className="muted">{c.derniere_connexion ? dateFr(c.derniere_connexion) : "jamais"}</td>
                <td className="muted">{dateFr(c.created_at)}</td>
              </tr>
            );
          })}
          {!clients.length && <tr><td colSpan={8} className="muted">Aucun magasin ne correspond.</td></tr>}
        </tbody>
      </table>
      </div>
    </div>
  );
}
