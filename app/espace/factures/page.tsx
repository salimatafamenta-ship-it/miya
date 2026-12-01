import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { ajouterPaiement } from "../actions";

const euros = (n: number) => Number(n).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const STATUTS: Record<string, string> = {
  brouillon: "Brouillon", emise: "À payer", payee_partiel: "Payée en partie",
  payee: "✅ Payée", en_retard: "🔴 En retard", annulee: "Annulée",
};

export default async function FacturesPage() {
  const { supabase } = await requireUser();
  const { data: factures } = await supabase.from("factures")
    .select("id, numero, client_nom, date_emission, echeance, montant_ttc, part_secu, part_mutuelle, reste_a_charge, montant_paye, statut")
    .order("date_emission", { ascending: false }).limit(200);

  return (
    <div className="stack-lg">
      <div className="row between">
        <h1>Factures & paiements</h1>
        <div className="row">
          <Link href="/espace/agents/facturation" className="btn">💶 Nouvelle facture</Link>
          <Link href="/espace/agents/paiements" className="btn secondary">📊 Analyser les impayés</Link>
          <Link href="/espace/agents/relance" className="btn secondary">🔔 Relancer</Link>
        </div>
      </div>
      <div className="card table-wrap">
        <table>
          <thead>
            <tr><th>N°</th><th>Client</th><th>Date</th><th>Échéance</th><th>Total</th><th>Sécu</th><th>Mutuelle</th><th>Client</th><th>Payé</th><th>Statut</th><th>Encaisser</th></tr>
          </thead>
          <tbody>
            {(factures ?? []).map((f) => (
              <tr key={f.id}>
                <td>{f.numero}</td><td>{f.client_nom}</td>
                <td>{new Date(f.date_emission).toLocaleDateString("fr-FR")}</td>
                <td>{f.echeance ? new Date(f.echeance).toLocaleDateString("fr-FR") : "—"}</td>
                <td>{euros(f.montant_ttc)}</td><td>{euros(f.part_secu)}</td><td>{euros(f.part_mutuelle)}</td>
                <td>{euros(f.reste_a_charge)}</td><td>{euros(f.montant_paye)}</td>
                <td>{STATUTS[f.statut] ?? f.statut}</td>
                <td>
                  {f.statut !== "payee" && f.statut !== "annulee" && (
                    <form action={ajouterPaiement} className="row inline">
                      <input type="hidden" name="facture_id" value={f.id} />
                      <input name="montant" placeholder="€" size={6} required />
                      <select name="payeur"><option value="client">Client</option><option value="secu">Sécu</option><option value="mutuelle">Mutuelle</option></select>
                      <input name="mode" placeholder="CB, chèque…" size={8} />
                      <button>+</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!factures?.length && <p className="muted">Aucune facture. Créez-en une avec l'assistant facturation.</p>}
      </div>
    </div>
  );
}
