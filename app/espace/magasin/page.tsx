import { requireUser } from "@/lib/supabase/server";
import { majMagasin } from "../actions";
import { ApercuMagasin } from "./ApercuMagasin";

const CHAMPS = [
  ["nom", "Nom du magasin", "organization"],
  ["adresse", "Adresse", "street-address"],
  ["siret", "SIRET", "off"],
  ["numero_adeli", "N° ADELI / RPPS", "off"],
  ["finess", "N° FINESS", "off"],
  ["telephone", "Téléphone", "tel"],
  ["email", "E-mail", "email"],
] as const;

/** O15 — Mon magasin : identité reprise sur les factures, devis et courriers. */
export default async function MagasinPage() {
  const { supabase, user } = await requireUser();
  const { data: m } = await supabase.from("magasins").select("*").eq("owner_id", user.id).maybeSingle();

  return (
    <div className="page page-formulaire">
      <header className="page-tete">
        <div>
          <h1>Mon magasin</h1>
          <p className="page-sous">Ces informations apparaissent sur vos factures, devis et courriers.</p>
        </div>
      </header>
      <ApercuMagasin db={supabase} ownerId={user.id} />
      <form action={majMagasin} className="carte">
        <h2>Identité du magasin</h2>
        <div className="champs-2">
          {CHAMPS.map(([name, label, auto]) => (
            <label key={name} className={name === "adresse" ? "pleine" : ""}>
              {label}
              <input name={name} defaultValue={(m?.[name] as string) ?? ""} autoComplete={auto}
                type={name === "email" ? "email" : name === "telephone" ? "tel" : "text"} />
            </label>
          ))}
        </div>
        <label>
          Mentions sur les factures (IBAN, conditions de paiement…)
          <textarea name="mentions_facture" rows={3} defaultValue={m?.mentions_facture ?? ""} />
        </label>
        <div className="actions-ligne"><button className="btn primaire">Enregistrer</button></div>
      </form>
    </div>
  );
}
