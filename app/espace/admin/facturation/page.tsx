import Link from "next/link";
import { adminDb } from "@/lib/pilotage";
import {
  BADGE_FACTURE, LIBELLE_FACTURE, STATUTS_FACTURE, aujourdhui, dateFr, euros, moisDe, ttc, type StatutFacture,
} from "@/lib/abonnements";
import { genererFacturesDuMois, marquerRetards, statuerFacture } from "../actions";

/** Abonnements et facturation : les factures de Sola Santé aux magasins. */
export default async function Facturation({ searchParams }: { searchParams: Promise<{ statut?: string; creees?: string }> }) {
  const { statut = "", creees } = await searchParams;
  const db = await adminDb();
  const [{ data: toutes }, { data: magasins }] = await Promise.all([
    db.from("factures_abonnement").select("*").order("emise_le", { ascending: false }).order("numero", { ascending: false }).limit(1000),
    db.from("magasins").select("owner_id, nom"),
  ]);
  const nomDe = new Map((magasins ?? []).map((m) => [m.owner_id, m.nom || "(sans nom)"]));
  const jour = aujourdhui();
  const factures = (toutes ?? []).filter((f) => !statut || f.statut === statut);
  const somme = (l: typeof factures) => l.reduce((s, f) => s + ttc(Number(f.montant_ht), Number(f.taux_tva)), 0);
  const valides = (toutes ?? []).filter((f) => f.statut !== "annulee");
  const mois = moisDe(jour);

  return (
    <div className="page">
      <header className="page-tete">
        <div>
          <h1>Abonnements et facturation</h1>
          <p className="page-sous">Factures de l'abonnement Miya envoyées aux magasins. Le PDF s'obtient depuis chaque facture (Imprimer, puis PDF).</p>
        </div>
        <div className="actions-ligne">
          <form action={marquerRetards}><button className="btn secondaire">Repérer les retards</button></form>
          <form action={genererFacturesDuMois}><button className="btn primaire">Générer les factures de {mois.libelle}</button></form>
        </div>
      </header>
      {creees != null && <p className="info" role="status">{creees === "0" ? "Aucune nouvelle facture : chaque abonné a déjà la sienne pour ce mois." : `${creees} facture(s) créée(s).`}</p>}

      <div className="kpis quatre">
        <div className="kpi"><span>Facturé (TTC)</span><strong>{euros(somme(valides))}</strong><span className="muted">{valides.length} factures</span></div>
        <div className="kpi"><span>Encaissé</span><strong>{euros(somme(valides.filter((f) => f.statut === "payee")))}</strong></div>
        <div className="kpi"><span>À encaisser</span><strong>{euros(somme(valides.filter((f) => f.statut !== "payee")))}</strong></div>
        <div className={`kpi${valides.some((f) => f.statut !== "payee" && f.echeance < jour) ? " alerte" : ""}`}>
          <span>Échéance dépassée</span><strong>{euros(somme(valides.filter((f) => f.statut !== "payee" && f.echeance < jour)))}</strong>
        </div>
      </div>

      <div className="actions-ligne filtres-ligne">
        <Link href="/espace/admin/facturation" className={`puce${!statut ? " actif" : ""}`}>Toutes · {toutes?.length ?? 0}</Link>
        {STATUTS_FACTURE.map((s) => (
          <Link key={s} href={`/espace/admin/facturation?statut=${s}`} className={`puce${statut === s ? " actif" : ""}`}>
            {LIBELLE_FACTURE[s]} · {(toutes ?? []).filter((f) => f.statut === s).length}
          </Link>
        ))}
      </div>

      <div className="cadre-tableau">
      <table className="liste-dossiers">
        <thead><tr><th>N°</th><th>Magasin</th><th>Période</th><th>HT</th><th>TTC</th><th>État</th><th>Échéance</th><th>Actions</th></tr></thead>
        <tbody>
          {factures.map((f) => (
            <tr key={f.id}>
              <td><Link href={`/espace/admin/facturation/${f.id}`}><strong>{f.numero}</strong></Link></td>
              <td><Link href={`/espace/admin/clients/${f.owner_id}`}>{nomDe.get(f.owner_id) ?? "—"}</Link></td>
              <td className="muted">{dateFr(f.periode_debut)} – {dateFr(f.periode_fin)}</td>
              <td className="montant">{euros(Number(f.montant_ht))}</td>
              <td className="montant">{euros(ttc(Number(f.montant_ht), Number(f.taux_tva)))}</td>
              <td><span className={`chip ${BADGE_FACTURE[f.statut as StatutFacture]}`}>{LIBELLE_FACTURE[f.statut as StatutFacture]}</span>
                {f.payee_le && <div className="muted">le {dateFr(f.payee_le)}</div>}</td>
              <td>{f.statut !== "payee" && f.echeance < jour ? <span className="chip attention">{dateFr(f.echeance)}</span> : <span className="muted">{dateFr(f.echeance)}</span>}</td>
              <td>
                <div className="actions-ligne">
                  {f.statut === "a_envoyer" && <form action={statuerFacture.bind(null, f.id, "envoyee")}><button className="btn secondaire petit">Envoyée</button></form>}
                  {f.statut !== "payee" && f.statut !== "annulee" && (
                    <form action={statuerFacture.bind(null, f.id, "payee")} className="actions-ligne encaisser">
                      <select name="moyen" aria-label="Moyen de paiement" defaultValue="virement">
                        <option value="virement">Virement</option><option value="prelevement">Prélèvement</option>
                        <option value="carte">Carte</option><option value="cheque">Chèque</option>
                      </select>
                      <button className="btn primaire petit">Payée</button>
                    </form>
                  )}
                </div>
              </td>
            </tr>
          ))}
          {!factures.length && <tr><td colSpan={8} className="muted">Aucune facture. Activez l'abonnement d'un magasin puis générez les factures du mois.</td></tr>}
        </tbody>
      </table>
      </div>
    </div>
  );
}
