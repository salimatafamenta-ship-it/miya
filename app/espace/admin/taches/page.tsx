import { FenetreAction } from "@/components/FenetreAction";
import { requireUser } from "@/lib/supabase/server";
import { etapesDe, type Etape } from "@/lib/taches-miya";
import { formationTache, type EssaiCatalogue } from "@/lib/catalogue-miya";
import { restaurerVersionTache } from "../../actions";
import { AccueilActions, type LigneAction, type LigneParcours } from "./AccueilActions";
import { AssistantCreationTache } from "./AssistantCreationTache";

/** Catalogue des tâches de Miya : brouillons et tâches publiées pour les opticiens. */
export default async function TachesMiya({ searchParams }: { searchParams: Promise<{ supprimee?: string; erreur?: string; detail?: string; type?: string; q?: string; site?: string; famille?: string; formation?: string; publication?: string; action?: string; titre?: string; acces?: string }> }) {
  const { supprimee, erreur, detail, type, action, titre: titreInitial = "", acces: accesInitial = "" } = await searchParams;
  const { supabase, user } = await requireUser();
  const [{ data: taches, error: erreurTaches }, { data: acces }, { data: suppressions }, { data: essais }] = await Promise.all([
    supabase.from("savoir_faire").select("id, titre, site, declencheur, publie, etapes, procedure, updated_at")
      .eq("owner_id", user.id).order("titre"),
    supabase.from("acces").select("id, nom, url").order("nom"),
    supabase.from("savoir_faire_versions").select("id, savoir_faire_id, titre, cree_le")
      .eq("motif", "Avant suppression").order("cree_le", { ascending: false }).limit(30),
    supabase.from("missions").select("id, type, statut, donnees, resultat, created_at").eq("owner_id", user.id)
      .not("donnees->>savoir_faire_id", "is", null).order("created_at", { ascending: false }).limit(500),
  ]);
  // Tâches supprimées (encore absentes) : la dernière version de chacune peut être restaurée
  const presentes = new Set((taches ?? []).map((t) => t.id as string));
  const vues = new Set<string>();
  const supprimees = (suppressions ?? []).filter((v) => {
    if (presentes.has(v.savoir_faire_id) || vues.has(v.savoir_faire_id)) return false;
    vues.add(v.savoir_faire_id); return true;
  }).slice(0, 10);

  const { data: liens } = await supabase.from("methodes_competences").select("competence_id, methode_id");
  const sontVersions = new Set((liens ?? []).map((l) => l.methode_id as string));
  const lignes = (taches ?? []).map((t) => ({ ...t, etapes: etapesDe(t), formation: formationTache(t, (essais ?? []) as EssaiCatalogue[]) }));
  const parTitre = (x: { titre: string }, y: { titre: string }) => x.titre.localeCompare(y.titre, "fr");
  const actions: LigneAction[] = lignes.filter((t) => t.declencheur === "etape" && !sontVersions.has(t.id)).sort(parTitre).map((t) => {
    const reussi = t.formation.statut === "test_reussi" || t.formation.statut === "maitrisee";
    return {
      id: t.id, titre: t.titre, publie: Boolean(t.publie), etat: reussi ? "prete" : t.etapes.length ? "ecrite" : "rien",
      libelle: reussi ? "essayée" : t.etapes.length ? "écrite, jamais montrée" : "rien de montré",
      versions: (t.site ? 1 : 0) + (liens ?? []).filter((l) => l.competence_id === t.id).length,
    };
  });
  const idsActions = new Set(actions.map((x) => x.id));
  const parId = new Map(lignes.map((t) => [t.id as string, t]));
  // Les actions d'un parcours, dans l'ordre, y compris celles rangées dans une action qu'il réutilise.
  const deplier = (etapes: Etape[], vues: string[]): string[] => etapes.flatMap((e) => {
    if (!e.brique || vues.includes(e.brique)) return [];
    const sous = parId.get(e.brique);
    const dedans = sous ? deplier(sous.etapes, [...vues, e.brique]) : [];
    return idsActions.has(e.brique) ? [e.brique, ...dedans] : dedans;
  });
  const parcours: LigneParcours[] = lignes.filter((t) => t.declencheur !== "etape").sort(parTitre).map((t) => ({
    id: t.id, titre: t.titre, publie: Boolean(t.publie), libelle: t.formation.libelle, actions: [...new Set(deplier(t.etapes, [t.id]))],
  }));
  const retour = "/espace/admin/taches";
  const ouvrirAssistant = action === "creer" || action === "montrer" || action === "ecrire";
  const modeInitial = action === "montrer" ? "montrer" : action === "ecrire" ? "texte" : "editeur";
  const typeInitial = type === "principales" ? "parcours" : "action";

  const notices = (
    <>
      {supprimee && <p className="info" role="status">Supprimée. Elle reste restaurable à droite (« Supprimées récemment »).</p>}
      {erreur && <p className="error" role="alert">Action impossible.{detail ? ` ${detail}` : ""}</p>}
      {erreurTaches && <p className="error" role="alert">Impossible de charger les actions et les parcours.</p>}
      {ouvrirAssistant && (
        <FenetreAction key={`assistant-${modeInitial}`} titre="Apprendre une tâche à Miya" retour={retour} large>
          <AssistantCreationTache acces={acces ?? []} modeInitial={modeInitial} typeInitial={typeInitial} titreInitial={titreInitial.slice(0, 200)} accesInitial={accesInitial} />
        </FenetreAction>
      )}
    </>
  );
  const corbeille = supprimees.length > 0 && (
    <details className="depliable"><summary>Supprimées récemment ({supprimees.length})</summary><div className="depliable-corps">
      <ul className="liste-versions">{supprimees.map((v) => (
        <li key={v.id} className="row between">
          <span>{v.titre} <span className="muted">· {new Date(v.cree_le).toLocaleDateString("fr-FR")}</span></span>
          <form action={restaurerVersionTache.bind(null, v.id)}><button className="btn secondaire petit">Restaurer</button></form>
        </li>
      ))}</ul>
    </div></details>
  );
  return <AccueilActions actions={actions} parcours={parcours} notices={notices} supprimees={corbeille} />;
}
