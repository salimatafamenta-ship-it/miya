import Link from "next/link";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { SelecteurSite, type AccesOption } from "@/components/SelecteurSite";
import { requireUser } from "@/lib/supabase/server";
import { associerMethodeCompetence } from "../../../actions";
import { creerMethodePour } from "./methodes-actions";

export async function MethodesPlateformes({ competence, acces }: {
  competence: string;
  acces: readonly AccesOption[];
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
      <h2 id="titre-methodes">Versions par logiciel ou site (MyEasy, Cosium, Optimum, mutuelles…)</h2>
      <p className="muted">Même logique métier, mais clics adaptés à chaque logiciel. Associez ou créez ici une version spécifique par site.</p>
      {associations?.length ? <ul>{associations.map((a) => {
        const mini = minis?.find((m) => m.id === a.methode_id);
        return <li key={a.methode_id}>
          <Link href={`/espace/admin/taches/${a.methode_id}`}>{mini?.titre ?? a.plateforme}</Link>
          {" · "}{a.plateforme}{" · "}{a.magasin_id ? "Mon magasin" : "Tous les magasins"}
          {mini && (mini.publie ? " · Active" : " · En préparation")}
        </li>;
      })}</ul> : <p className="muted">Aucune version spécifique par logiciel ajoutée pour le moment.</p>}
      {options.length > 0 && <details className="depliable"><summary>Associer une version existante</summary>
        <FormulaireActionProtegee action={associerMethodeCompetence} libelle="Associer" attente="Association…">
          <input type="hidden" name="competence" value={competence} />
          <label>Version existante<select name="methode" required><option value="">Choisir une version</option>
            {options.map((m) => <option key={m.id} value={m.id}>{m.site} · {m.titre}</option>)}
          </select></label>
          <label><input type="checkbox" name="privee" defaultChecked /> Réserver uniquement à mon magasin</label>
        </FormulaireActionProtegee>
      </details>}
      {acces.length > 0 && <details className="depliable"><summary>+ Ajouter une version pour un autre logiciel</summary>
        <FormulaireActionProtegee action={creerMethodePour.bind(null, competence)} libelle="Créer cette version" attente="Création…">
          <label>Nom de la version<input name="titre" required maxLength={120} placeholder="Ex. Rechercher un client sur Cosium" /></label>
          <SelecteurSite
            acces={[...acces]}
            name="acces"
            required
            libelle="Logiciel ou site concerné"
            placeholderVide="Choisir le logiciel ou le site…"
          />
          <label>Particularités sur ce logiciel (facultatif)<textarea name="objectif" rows={2} maxLength={1500} placeholder="Ex. Le menu Clients est dans la barre du haut à droite…" /></label>
          <label><input type="checkbox" name="privee" defaultChecked /> Réserver uniquement à mon magasin</label>
        </FormulaireActionProtegee>
      </details>}
    </section>
  );
}
