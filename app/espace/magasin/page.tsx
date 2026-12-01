import { requireUser } from "@/lib/supabase/server";
import { majMagasin } from "../actions";

const CHAMPS = [
  ["nom", "Nom du magasin"],
  ["adresse", "Adresse"],
  ["siret", "SIRET"],
  ["numero_adeli", "N° ADELI / RPPS"],
  ["finess", "N° FINESS"],
  ["telephone", "Téléphone"],
  ["email", "Email"],
] as const;

export default async function MagasinPage() {
  const { supabase } = await requireUser();
  const { data: m } = await supabase.from("magasins").select("*").maybeSingle();

  return (
    <div className="card">
      <h1>Mon magasin</h1>
      <p className="muted">Ces informations apparaissent sur vos factures, devis et courriers.</p>
      <form action={majMagasin} className="stack">
        {CHAMPS.map(([name, label]) => (
          <label key={name}>
            {label}
            <input name={name} defaultValue={(m?.[name] as string) ?? ""} />
          </label>
        ))}
        <label>
          Mentions sur les factures (IBAN, conditions de paiement…)
          <textarea name="mentions_facture" rows={3} defaultValue={m?.mentions_facture ?? ""} />
        </label>
        <button>Enregistrer</button>
      </form>
    </div>
  );
}
