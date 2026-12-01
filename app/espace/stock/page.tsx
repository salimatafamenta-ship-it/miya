import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { majQuantite } from "../actions";

export default async function StockPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const { supabase } = await requireUser();
  let req = supabase.from("montures").select("*").order("marque").order("modele").limit(500);
  if (q) req = req.or(`marque.ilike.%${q.replace(/[%,()]/g, "")}%,modele.ilike.%${q.replace(/[%,()]/g, "")}%,reference.ilike.%${q.replace(/[%,()]/g, "")}%,ean.eq.${q.replace(/[%,()]/g, "")}`);
  const { data: montures } = await req;

  return (
    <div className="stack-lg">
      <div className="row between">
        <h1>Stock montures</h1>
        <Link href="/espace/agents/stock" className="btn">📷 Scanner une livraison</Link>
      </div>
      <form className="row">
        <input name="q" defaultValue={q} placeholder="Rechercher marque, modèle, référence ou code-barres…" />
        <button className="secondary">Rechercher</button>
      </form>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Marque</th><th>Modèle</th><th>Réf.</th><th>Coloris</th><th>Calibre</th><th>Genre</th><th>Achat HT</th><th>Vente TTC</th><th>Qté</th></tr></thead>
          <tbody>
            {(montures ?? []).map((m) => (
              <tr key={m.id} className={m.quantite === 0 ? "muted" : ""}>
                <td>{m.marque}</td><td>{m.modele}</td><td>{m.reference}</td><td>{m.coloris}</td><td>{m.calibre}</td><td>{m.genre}</td>
                <td>{m.prix_achat_ht ?? "—"}</td><td>{m.prix_vente_ttc ?? "—"}</td>
                <td className="row inline">
                  <form action={majQuantite.bind(null, m.id, -1)}><button className="secondary">−</button></form>
                  <strong>{m.quantite}</strong>
                  <form action={majQuantite.bind(null, m.id, 1)}><button className="secondary">+</button></form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!montures?.length && <p className="muted">Aucune monture. Scannez un bon de livraison pour commencer.</p>}
      </div>
    </div>
  );
}
