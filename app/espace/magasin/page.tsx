import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { reponsesManquantes } from "@/lib/inscription-serveur";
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
  const [{ data: m }, manques] = await Promise.all([
    supabase.from("magasins").select("*").eq("owner_id", user.id).maybeSingle(),
    reponsesManquantes(supabase, user.id),
  ]);

  return (
    <div className="page page-formulaire">
      <header className="page-tete">
        <div>
          <h1>Mon magasin</h1>
          <p className="page-sous">Ces informations apparaissent sur vos factures, devis et courriers.</p>
        </div>
      </header>
      <section className="carte" aria-labelledby="titre-manquantes">
        <div className="section-tete">
          <span className="ligne-texte">
            <strong id="titre-manquantes">Les réglages du magasin</strong>
            <small className="muted">
              {manques?.nombre
                ? `${manques.nombre} question${manques.nombre > 1 ? "s" : ""} sans réponse. Miya ouvre la première. Vos réponses actuelles et vos autorisations ne changent pas.`
                : manques ? "Toutes les questions ont une réponse. Vous pouvez les relire et les modifier."
                : "Miya ouvre la première question sans réponse. Vos réponses actuelles et vos autorisations ne changent pas."}
            </small>
          </span>
          <span className="actions-ligne">
            <Link className="btn secondaire" href="/bienvenue/configuration">Configuration du magasin</Link>
            <Link className="btn primaire" href="/bienvenue?reprendre=1">Compléter les réponses manquantes</Link>
          </span>
        </div>
      </section>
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
