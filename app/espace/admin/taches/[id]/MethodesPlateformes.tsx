import Link from "next/link";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { requireUser } from "@/lib/supabase/server";
import { associerMethodeCompetence } from "../../../actions";
import { creerMethodePour } from "./methodes-actions";

export async function MethodesPlateformes({ competence, acces }: {
  competence: string;
  acces: readonly { id: string; nom: string }[];
}) {
  const { supabase, user } = await requireUser();
  const [{ data: associations }, { data: minis }] = await Promise.all([
    supabase.from("methodes_competences").select("methode_id, plateforme, magasin_id")
      .eq("competence_id", competence).order("plateforme"),
    supabase.from("savoir_faire").select("id, titre, site, publie")
      .eq("owner_id", user.id).eq("declencheur", "etape").neq("id", competence).order("titre"),
  ]);
  const ids = new Set((associations ?? []).map((a) => a.methode_id));
  const options = (minis ?? []).filter((mini) => !!mini.site && !ids.has(mini.id));
  return (
    <section className="card stack" data-section-tache="general" aria-labelledby="titre-methodes">
      <h2 id="titre-methodes">Méthodes par plateforme</h2>
      {associations?.length ? <ul>{associations.map((a) => {
        const mini = minis?.find((m) => m.id === a.methode_id);
        return <li key={a.methode_id}>
          <Link href={`/espace/admin/taches/${a.methode_id}`}>{mini?.titre ?? a.plateforme}</Link>
          {" · "}{a.plateforme}{" · "}{a.magasin_id ? "Mon magasin" : "Catalogue"}
          {mini && (mini.publie ? " · Publiée" : " · Brouillon")}
        </li>;
      })}</ul> : <p>Aucune méthode associée.</p>}
      {options.length > 0 && <details className="depliable"><summary>Associer une méthode existante</summary>
        <FormulaireActionProtegee action={associerMethodeCompetence} libelle="Associer" attente="Association…">
          <input type="hidden" name="competence" value={competence} />
          <label>Méthode<select name="methode" required><option value="">Choisir une méthode</option>
            {options.map((m) => <option key={m.id} value={m.id}>{m.site} · {m.titre}</option>)}
          </select></label>
          <label><input type="checkbox" name="privee" defaultChecked /> Réserver à mon magasin</label>
        </FormulaireActionProtegee>
      </details>}
      {acces.length > 0 && <details className="depliable"><summary>Créer une méthode</summary>
        <FormulaireActionProtegee action={creerMethodePour.bind(null, competence)} libelle="Créer la méthode" attente="Création…">
          <label>Titre<input name="titre" required maxLength={120} /></label>
          <label>Plateforme<select name="acces" required><option value="">Choisir un accès</option>
            {acces.map((a) => <option key={a.id} value={a.id}>{a.nom}</option>)}
          </select></label>
          <label>Objectif<textarea name="objectif" rows={2} maxLength={1500} /></label>
          <label><input type="checkbox" name="privee" defaultChecked /> Réserver à mon magasin</label>
        </FormulaireActionProtegee>
      </details>}
    </section>
  );
}
