import Link from "next/link";
import { Glasses, Minus, Plus, ScanLine, Search } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { majQuantite } from "../actions";

const euros = (v: number | string | null) => v == null || v === "" ? null
  : Number.isFinite(Number(v)) ? Number(v).toLocaleString("fr-FR", { style: "currency", currency: "EUR" }) : String(v);

/** O11 — Entrées en stock : scanner une livraison, rechercher une monture, ajuster la quantité. */
export default async function StockPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const { supabase } = await requireUser();
  let req = supabase.from("montures").select("*").order("marque").order("modele").limit(500);
  if (q) req = req.or(`marque.ilike.%${q.replace(/[%,()]/g, "")}%,modele.ilike.%${q.replace(/[%,()]/g, "")}%,reference.ilike.%${q.replace(/[%,()]/g, "")}%,ean.eq.${q.replace(/[%,()]/g, "")}`);
  const { data: montures } = await req;
  const liste = montures ?? [];
  const pieces = liste.reduce((s, m) => s + (m.quantite ?? 0), 0);

  return (
    <div className="page">
      <header className="page-tete">
        <div>
          <h1>Entrées en stock</h1>
          <p className="page-sous">{liste.length >= 500 ? "500 premières références" : `${liste.length} référence${liste.length > 1 ? "s" : ""}`} · {pieces} pièce{pieces > 1 ? "s" : ""}{q ? " pour cette recherche" : " en stock"}</p>
        </div>
        <Link href="/espace/agents/stock" className="btn primaire"><ScanLine size={20} strokeWidth={1.75} aria-hidden />Scanner une livraison</Link>
      </header>

      <section className="carte stock-entree"><div><h2>Ajouter une livraison</h2><p className="muted">Importez un bon de livraison pour extraire les montures. Le stock Miya actuel reste accessible ci-dessous ; la saisie directe dans votre logiciel n’est pas encore disponible.</p></div><Link href="/espace/agents/stock" className="btn secondaire"><ScanLine size={20} strokeWidth={1.75} aria-hidden />Importer un document</Link></section>
      <h2>Stock actuellement enregistré</h2>
      <form className="recherche-ligne" action="/espace/stock">
        <label className="champ-recherche">
          <Search size={20} strokeWidth={1.75} aria-hidden />
          <input name="q" defaultValue={q} placeholder="Marque, modèle, référence ou code-barres" aria-label="Rechercher une monture" />
        </label>
        <button className="btn secondaire"><Search size={18} strokeWidth={1.75} aria-hidden />Rechercher</button>
        {q && <Link href="/espace/stock" className="btn fantome">Réinitialiser</Link>}
      </form>

      {!liste.length ? (
        <div className="etat">
          <Glasses size={28} strokeWidth={1.75} aria-hidden />
          <h3>{q ? "Aucune monture ne correspond." : "Aucune monture."}</h3>
          <p>{q ? "Essayez une autre recherche." : "Scannez un bon de livraison pour commencer."}</p>
        </div>
      ) : (
        <div className="cadre-tableau">
          <table>
            <thead><tr>
              <th scope="col">Monture</th><th scope="col">Réf.</th><th scope="col">Coloris</th><th scope="col">Calibre</th><th scope="col">Genre</th>
              <th scope="col" className="montant">Achat HT</th><th scope="col" className="montant">Vente TTC</th><th scope="col">Quantité</th>
            </tr></thead>
            <tbody>
              {liste.map((m) => (
                <tr key={m.id} className={m.quantite === 0 ? "epuise" : ""}>
                  <td><strong>{m.marque}</strong> {m.modele}</td><td>{m.reference || "—"}</td><td>{m.coloris || "—"}</td><td>{m.calibre || "—"}</td><td>{m.genre || "—"}</td>
                  <td className="montant">{euros(m.prix_achat_ht) ?? "—"}</td><td className="montant">{euros(m.prix_vente_ttc) ?? "—"}</td>
                  <td>
                    <span className="quantite">
                      <form action={majQuantite.bind(null, m.id, -1)}><button className="icone-btn" aria-label="Retirer une pièce" title={`${m.marque} ${m.modele}`} disabled={m.quantite <= 0}><Minus size={18} strokeWidth={1.75} aria-hidden /></button></form>
                      <strong aria-label="Quantité">{m.quantite}</strong>
                      <form action={majQuantite.bind(null, m.id, 1)}><button className="icone-btn" aria-label="Ajouter une pièce" title={`${m.marque} ${m.modele}`}><Plus size={18} strokeWidth={1.75} aria-hidden /></button></form>
                      {m.quantite === 0 && <span className="chip">Épuisé</span>}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
