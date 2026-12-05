import { Download, Plus, Search, Upload } from "lucide-react";
import Link from "next/link";
import { FenetreAction } from "@/components/FenetreAction";
import { adminDb } from "@/lib/pilotage";
import { BADGE_PROSPECT, LIBELLE_PROSPECT, STATUTS_PROSPECT, statistiquesMarketing, type StatutProspect } from "@/lib/marketing";
import { dateFr } from "@/lib/abonnements";
import { ajouterProspect, importerListe, statuerProspect } from "../actions";

const ERREURS: Record<string, string> = { email: "Email invalide.", existe: "Ce prospect existe déjà." };

/** Marketing : demandes du site, listes importées, suivi jusqu'à l'abonnement. */
export default async function Marketing({ searchParams }: {
  searchParams: Promise<{ statut?: string; source?: string; q?: string; ajoutes?: string; deja?: string; erreur?: string; action?: string }>;
}) {
  const { statut = "", source = "", q = "", ajoutes, deja, erreur, action } = await searchParams;
  const db = await adminDb();
  let req = db.from("prospects").select("*").order("created_at", { ascending: false }).limit(300);
  if (statut) req = req.eq("statut", statut);
  if (source) req = req.eq("source", source);
  const m = q.replace(/[%_,()*"\\]/g, "").trim();
  if (m) req = req.or(`email.ilike.%${m}%,nom.ilike.%${m}%,magasin.ilike.%${m}%,ville.ilike.%${m}%,liste.ilike.%${m}%`);
  const [{ data: prospects }, s] = await Promise.all([req, statistiquesMarketing(db)]);
  const lien = (p: Record<string, string>) => {
    const u = new URLSearchParams(Object.entries({ statut, source, q, ...p }).filter(([, v]) => v));
    return `/espace/admin/marketing${u.size ? `?${u}` : ""}`;
  };

  return (
    <div className="page">
      <header className="page-tete">
        <div>
          <h1>Marketing</h1>
          <p className="page-sous">Demandes du site, listes importées et suivi jusqu'à l'abonnement. <Link href="/" target="_blank">Voir le site</Link></p>
        </div>
        <div className="actions-ligne entete-actions">
          <a href="/api/admin/prospects" className="btn secondaire"><Download size={18} strokeWidth={1.75} aria-hidden/>Exporter en CSV</a>
          <Link href={lien({action:"importer"})} scroll={false} aria-haspopup="dialog" className="btn secondaire"><Upload size={18} strokeWidth={1.75} aria-hidden/>Importer</Link>
          <Link href={lien({action:"ajouter"})} scroll={false} aria-haspopup="dialog" className="btn primaire"><Plus size={18} strokeWidth={1.75} aria-hidden/>Ajouter un prospect</Link>
        </div>
      </header>
      {ajoutes != null && <p className="info" role="status">{ajoutes} prospect(s) ajouté(s){deja && deja !== "0" ? `, ${deja} déjà présent(s) (non modifiés)` : ""}.</p>}
      {erreur && ERREURS[erreur] && <p className="error" role="alert">{ERREURS[erreur]}</p>}

      <div className="kpis quatre">
        <div className="kpi"><span>Prospects</span><strong>{s.total}</strong><span className="muted">{s.nouveaux_7j} nouveaux cette semaine</span></div>
        <div className="kpi"><span>Demandes de rappel (30 j)</span><strong>{s.demandes_site_30j}</strong><span className="muted">via le formulaire du site</span></div>
        <div className="kpi"><span>Inscriptions (30 j)</span><strong>{s.inscriptions_30j}</strong><span className="muted">comptes créés sur Miya</span></div>
        <div className="kpi"><span>Devenus clients</span><strong>{s.par_statut.client}</strong><span className="muted">{s.par_statut.essai} en essai · {s.par_statut.rdv} en rendez-vous</span></div>
      </div>

      <details className="depliable"><summary>D’où viennent les prospects</summary><div className="depliable-corps">
          <table><tbody>
            {s.par_campagne.length
              ? s.par_campagne.slice(0, 8).map(([k, n]) => <tr key={k}><td>{k}</td><td>{n}</td></tr>)
              : <tr><td className="muted">Aucune pub suivie pour l'instant. Ajoutez ?utm_source=…&utm_campaign=… aux liens de vos pubs.</td></tr>}
            {s.par_liste.slice(0, 5).map(([k, n]) => <tr key={k}><td>Liste « {k} »</td><td>{n}</td></tr>)}
          </tbody></table>
      </div></details>


      <form className="filtres-sites" action="/espace/admin/marketing">
        <div className="recherche-ligne">
          <label className="champ-recherche">
          <Search size={20} strokeWidth={1.75} aria-hidden />
          <input name="q" defaultValue={q} placeholder="Email, nom, magasin, ville, liste…" aria-label="Rechercher un prospect" />
          </label>
          {statut && <input type="hidden" name="statut" value={statut} />}
          {source && <input type="hidden" name="source" value={source} />}
          <button className="btn secondaire" aria-label="Rechercher"><Search size={18} strokeWidth={1.75} aria-hidden />Rechercher</button>
        </div>
        <div className="actions-ligne filtres-ligne">
          <Link href={lien({ statut: "" })} className={`puce${!statut ? " actif" : ""}`}>Tous · {s.total}</Link>
          {STATUTS_PROSPECT.map((x) => (
            <Link key={x} href={lien({ statut: x })} className={`puce${statut === x ? " actif" : ""}`}>{LIBELLE_PROSPECT[x]} · {s.par_statut[x]}</Link>
          ))}
          <span className="bascule">
            {[["", "Toutes sources"], ["site", "Site"], ["import", "Import"], ["manuel", "Manuel"]].map(([v, l]) => (
              <Link key={v} href={lien({ source: v })} className={source === v ? "actif" : ""}>{l}</Link>
            ))}
          </span>
        </div>
      </form>

      <div className="cadre-tableau">
      <table className="liste-dossiers">
        <thead><tr><th>Prospect</th><th>Magasin</th><th>Source</th><th>Statut</th><th>Notes</th><th>Arrivé le</th></tr></thead>
        <tbody>
          {(prospects ?? []).map((p) => {
            const st = p.statut as StatutProspect;
            const utm = (p.utm ?? {}) as Record<string, string>;
            return (
              <tr key={p.id}>
                <td><strong>{p.nom || p.email}</strong><div className="muted">{p.email}{p.telephone && ` · ${p.telephone}`}</div></td>
                <td>{p.magasin || "—"}<div className="muted">{[p.ville, p.logiciel].filter(Boolean).join(" · ")}</div></td>
                <td>{p.source === "site" ? "Site" : p.source === "import" ? `Liste ${p.liste ? `« ${p.liste} »` : ""}` : "Manuel"}
                  {utm.utm_campaign && <div className="muted">{utm.utm_source} · {utm.utm_campaign}</div>}
                  {p.consentement && <div className="muted">accepte les emails</div>}</td>
                <td>
                  <form action={statuerProspect.bind(null, p.id)} className="stack prospect-statut">
                    <span className={`chip ${BADGE_PROSPECT[st]}`}>{LIBELLE_PROSPECT[st]}</span>
                    <select name="statut" defaultValue={st} aria-label="Nouveau statut">
                      {STATUTS_PROSPECT.map((x) => <option key={x} value={x}>{LIBELLE_PROSPECT[x]}</option>)}
                    </select>
                    <input name="note" placeholder="Note (appel, rdv…)" aria-label="Note" />
                    <button className="btn secondaire petit">Enregistrer</button>
                  </form>
                </td>
                <td className="muted resume pre">{p.notes || "—"}</td>
                <td className="muted">{dateFr(p.created_at)}</td>
              </tr>
            );
          })}
          {!prospects?.length && <tr><td colSpan={6} className="muted">Aucun prospect. Importez une liste ou attendez les premières demandes du site.</td></tr>}
        </tbody>
      </table>
      </div>

      {action==="ajouter"&&<FenetreAction titre="Ajouter un prospect" retour={lien({})} action={ajouterProspect} bouton="Ajouter"><div className="champs-2">
          <label>Email<input name="email" type="email" required /></label>
          <label>Nom<input name="nom" /></label>
          <label>Magasin<input name="magasin" /></label>
          <label>Téléphone<input name="telephone" /></label>
          <label>Ville<input name="ville" /></label>
        </div></FenetreAction>}
      {action==="importer"&&<FenetreAction titre="Importer une liste d’emails" retour={lien({})} action={importerListe} bouton="Importer" large>
            <label>Nom de la liste<input name="nom_liste" placeholder="ex. Salon Silmo 2026"/></label>
            <textarea aria-label="Liste des emails à importer" name="liste" rows={5} required
              placeholder={"Un email par ligne, ou un tableau copié depuis Excel avec une ligne d'en-tête :\nemail;nom;magasin;telephone;ville"} />

          <p className="muted">Les emails déjà présents ne sont pas modifiés, et un désinscrit n'est jamais réinscrit.</p>
      </FenetreAction>}

    </div>
  );
}
