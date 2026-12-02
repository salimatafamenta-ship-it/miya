import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { Depot } from "@/components/Depot";
import { DEPART_VENTE, TYPES_DOSSIER } from "@/lib/dossiers";
import { creerDossier } from "../actions";

/** Nouvelle vente : on crée le dossier à la main, ou on scanne et Miya le crée. */
export default async function NouvelleVente() {
  await requireUser();
  return (
    <div className="stack-lg">
      <p><Link href="/espace/dossiers">← Dossiers</Link></p>
      <h1>Nouvelle vente</h1>
      <div className="grid-2">
        <section className="card">
          <h2>Saisir le dossier</h2>
          <form action={creerDossier} className="stack">
            <label>Nom du client<input name="titre" placeholder="NOM Prénom" required /></label>
            <label>Équipement
              <select name="type" defaultValue="Lunettes">{TYPES_DOSSIER.map((t) => <option key={t}>{t}</option>)}</select>
            </label>
            <label>Par quoi on commence
              <select name="depart" defaultValue="pec">{DEPART_VENTE.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select>
            </label>
            <label>Mutuelle<input name="mutuelle" placeholder="ex. MGEN" /></label>
            <label className="row"><input type="checkbox" name="avec_lentilles" /> Ajouter un sous-dossier lentilles</label>
            <button>Créer le dossier</button>
          </form>
        </section>
        <section className="card">
          <h2>…ou scanner</h2>
          <p className="muted">Ordonnance, carte mutuelle : Miya crée le dossier et lance la suite.</p>
          <Depot />
        </section>
      </div>
    </div>
  );
}
