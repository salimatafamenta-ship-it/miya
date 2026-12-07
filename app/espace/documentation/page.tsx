import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { FAMILLES_METIER } from "@/lib/catalogue-miya";
import { NATURES_DOCUMENTATION, rechercherDocumentation, type DocumentationMiya } from "@/lib/documentation-miya";
import { FormulaireDocumentation, ListeDocumentation } from "./BibliothequeDocumentaire";

type Filtres = {
  q?: string; nature?: string; famille?: string; portee?: string; plateforme?: string; acces?: string; tache?: string; page?: string;
};

const PAR_PAGE = 20;
const LIMITE = 500;

export default async function BibliothequeDocumentation({ searchParams }: { searchParams: Promise<Filtres> }) {
  const { supabase, user } = await requireUser();
  const filtres = await searchParams;
  const [ressources, acces, taches] = await Promise.all([
    supabase.from("documentation_plateforme").select("*").order("titre").order("id").limit(LIMITE),
    supabase.from("acces").select("id, nom").eq("owner_id", user.id).order("nom"),
    supabase.from("savoir_faire").select("id, titre, declencheur").eq("statut", "valide").order("titre"),
  ]);
  const documents = (ressources.data ?? []) as DocumentationMiya[];
  const plateformes = [...new Set([...documents.map((d) => d.plateforme), ...(acces.data ?? []).map((a) => a.nom as string)])]
    .filter((site): site is string => !!site).sort((a, b) => a.localeCompare(b, "fr"));
  const accesActif = (acces.data ?? []).find((a) => a.id === filtres.acces);
  const tacheActive = (taches.data ?? []).find((t) => t.id === filtres.tache);
  const trouves = rechercherDocumentation(documents, filtres).filter((d) => !tacheActive || d.savoir_faire_id === tacheActive.id);
  const pages = Math.ceil(trouves.length / PAR_PAGE);
  const page = Math.min(Math.max(1, pages), Math.max(1, Math.floor(Number(filtres.page)) || 1));
  const lien = (n: number) => `/espace/documentation?${new URLSearchParams(Object.entries({ ...filtres, page: String(n) }).filter(([, v]) => v))}`;

  return <div className="page stack">
    <Link href="/espace/acces" className="retour">Sites et accès</Link>
    <header className="page-tete"><div><h1>Bibliothèque documentaire</h1>
      <p className="page-sous">Guides, manuels et sources vérifiées pour les plateformes et les tâches de Miya.</p>
    </div></header>
    {ressources.error ? <p role="status" className="notice attention">La bibliothèque documentaire est momentanément indisponible.</p> : <>
      <FormulaireDocumentation admin={user.app_metadata?.role === "admin"} acces={acces.data ?? []} taches={taches.data ?? []}
        contexte={{ accesId: accesActif?.id, tacheId: tacheActive?.id, plateforme: accesActif?.nom ?? filtres.plateforme }} />
      <form className="card stack" action="/espace/documentation">
        <label>Rechercher par titre, provenance ou version<input type="search" name="q" defaultValue={filtres.q} /></label>
        <div className="champs-2">
          <label>Catégorie<select name="nature" defaultValue={filtres.nature ?? ""}><option value="">Toutes</option>
            {Object.entries(NATURES_DOCUMENTATION).map(([v, libelle]) => <option key={v} value={v}>{libelle}</option>)}
          </select></label>
          <label>Famille métier<select name="famille" defaultValue={filtres.famille ?? ""}><option value="">Toutes</option>
            {Object.entries(FAMILLES_METIER).map(([v, libelle]) => <option key={v} value={v}>{libelle}</option>)}
          </select></label>
          <label>Plateforme<select name="plateforme" defaultValue={filtres.plateforme ?? ""}><option value="">Toutes</option>
            {plateformes.map((site) => <option key={site}>{site}</option>)}
          </select></label>
          <label>Visibilité<select name="portee" defaultValue={filtres.portee ?? ""}><option value="">Toutes</option>
            <option value="magasin">Mon magasin</option><option value="generale">Générale</option>
          </select></label>
          <label>Processus ou mini-tâche<select name="tache" defaultValue={tacheActive?.id ?? ""}><option value="">Tous</option>
            {(taches.data ?? []).map((t) => <option value={t.id} key={t.id}>{t.titre}</option>)}
          </select></label>
        </div>
        <div className="actions-ligne"><button className="btn secondaire">Filtrer</button><Link href="/espace/documentation">Réinitialiser</Link></div>
      </form>
      {documents.length === LIMITE && <p className="notice" role="status">La recherche porte actuellement sur les 500 premières références par titre.</p>}
      <ListeDocumentation documents={trouves.slice((page - 1) * PAR_PAGE, page * PAR_PAGE)} owner={user.id} taches={taches.data ?? []} />
      {pages > 1 && <nav aria-label="Pagination documentaire" className="actions-ligne">
        {page > 1 && <Link className="btn secondaire petit" href={lien(page - 1)}>Page précédente</Link>}
        <span>Page {page} / {pages}</span>
        {page < pages && <Link className="btn secondaire petit" href={lien(page + 1)}>Page suivante</Link>}
      </nav>}
    </>}
  </div>;
}
