import { ArrowLeft, MonitorPlay, Plus, Search, FileText } from "lucide-react";
import Link from "next/link";
import { FenetreAction } from "@/components/FenetreAction";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { requireUser } from "@/lib/supabase/server";
import { DECLENCHEURS, LIBELLE_DECLENCHEUR, etapesDe } from "@/lib/taches-miya";
import { FAMILLES_METIER, STATUTS_FORMATION, formationTache, titreFamille, type EssaiCatalogue } from "@/lib/catalogue-miya";
import { creerTacheMiya, restaurerVersionTache, lancerApprentissage, ecrireSavoirFaire } from "../../actions";

/** Catalogue des tâches de Miya : brouillons et tâches publiées pour les opticiens. */
export default async function TachesMiya({ searchParams }: { searchParams: Promise<{ supprimee?: string; erreur?: string; detail?: string; type?: string; q?: string; site?: string; famille?: string; formation?: string; publication?: string; action?: string }> }) {
  const { supprimee, erreur, detail, type, q="", site="", famille="", formation="", publication="", action } = await searchParams;
  const { supabase, user } = await requireUser();
  const [{ data: taches, error: erreurTaches }, { data: acces }, { data: suppressions }, { data: familles }, { data: essais }] = await Promise.all([
    supabase.from("savoir_faire").select("id, titre, site, declencheur, publie, etapes, procedure, updated_at")
      .eq("owner_id", user.id).order("updated_at", { ascending: false }),
    supabase.from("acces").select("id, nom").order("nom"),
    supabase.from("savoir_faire_versions").select("id, savoir_faire_id, titre, cree_le")
      .eq("motif", "Avant suppression").order("cree_le", { ascending: false }).limit(30),
    supabase.from("savoir_faire").select("id, famille_metier").eq("owner_id", user.id),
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

  const classements = new Map((familles ?? []).map((t) => [t.id, t.famille_metier]));
  const visibles = (taches ?? []).map((tache) => ({
    ...tache,
    famille: classements.get(tache.id),
    formation: formationTache(tache, (essais ?? []) as EssaiCatalogue[]),
  })).filter((t) =>
    (type === "mini" ? t.declencheur === "etape" : type === "principales" ? t.declencheur !== "etape" : true)
    && (!site || t.site === site)
    && (!famille || (famille === "non_classee" ? !t.famille : t.famille === famille))
    && (!formation || t.formation.statut === formation)
    && (!publication || t.publie === (publication === "publiee"))
    && (!q || [t.titre, t.site, titreFamille(t.famille)].some((v) =>
      String(v ?? "").toLocaleLowerCase("fr").includes(q.trim().toLocaleLowerCase("fr")))));
  const sites = [...new Set((taches ?? []).map((t) => t.site as string | null).filter((s): s is string => !!s))].sort();
  const filtres = { type: type ?? "", q, site, famille, formation, publication };
  const lien = (patch: Record<string, string>) => {
    const p = new URLSearchParams(Object.entries({ ...filtres, ...patch }).filter(([, v]) => v));
    return "/espace/admin/taches" + (p.size ? "?" + p : "");
  };
  const retourFiltre = new URLSearchParams(Object.entries(filtres).filter(([, v]) => v)).toString();
  const retour=lien({});
  const optionsSites=<><option value="">Choisir un site</option>{(acces??[]).map(a=><option key={a.id} value={a.id}>{a.nom}</option>)}</>;

  return (
    <div className="page bibliotheque-taches">
      <Link href="/espace/admin/intelligence?espace=former" className="retour"><ArrowLeft size={18} aria-hidden/> Former Miya</Link>
      <header className="page-tete">
        <div>
          <h1>Bibliothèque des tâches</h1>
          <p className="page-sous">
            Vos procédures, écrites ou montrées. Les propositions des opticiens sont à examiner dans Améliorer Miya.
          </p>
        </div>
        <div className="actions-ligne entete-actions">
          <Link href="/espace/documentation" className="btn secondaire">Bibliothèque documentaire</Link>
          {user.app_metadata?.role === "admin" && <Link href="/espace/admin/taches/points-de-depart" className="btn secondaire">Points de départ et processus</Link>}
          <Link href={lien({action:"montrer"})} scroll={false} aria-haspopup="dialog" className="btn secondaire"><MonitorPlay size={18} aria-hidden/>Montrer une tâche</Link>
          <Link href={lien({action:"creer"})} scroll={false} aria-haspopup="dialog" className="btn primaire"><Plus size={18} aria-hidden/>Nouvelle tâche</Link>
        </div>
      </header>

      {supprimee && <p className="info" role="status">Tâche supprimée. Elle reste restaurable ci-dessous (« Tâches supprimées récemment »).</p>}
      {erreur && <p className="error" role="alert">Action impossible.{detail ? ` ${detail}` : ""}</p>}

      {action==="creer"&&<FenetreAction key="creer" titre="Nouvelle tâche" retour={retour}>
        <FormulaireActionProtegee action={creerTacheMiya} libelle="Créer et écrire les étapes" attente="Création…">
          <label>Nom de la tâche<input name="titre" required placeholder="ex. Faire une demande de PEC"/></label>
          <label>Site<select name="acces_id" defaultValue="">{optionsSites}</select></label>
          <label>Déclenchement<select name="declencheur" defaultValue={type==="mini"?"etape":"manuel"}>{DECLENCHEURS.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}</select></label>
        </FormulaireActionProtegee>
        <Link href={lien({action:"ecrire"})} scroll={false} className="btn secondaire"><FileText size={18} aria-hidden/>Saisir une procédure en texte libre</Link>
      </FenetreAction>}
      {action==="montrer"&&<FenetreAction key="montrer" titre="Montrer une tâche à Miya" retour={retour}>
        <p className="muted">Miya ouvre le site dans une mission de démonstration. Vous pourrez prendre la main et lui montrer vos gestes.</p>
        {!acces?.length?<Link href="/espace/acces" className="btn secondaire">Ajouter un site</Link>:<FormulaireActionProtegee action={lancerApprentissage} libelle="Commencer la démonstration" attente="Création de la démonstration…">
          <label>Site<select name="acces_id" required defaultValue="">{optionsSites}</select></label>
          <label>Tâche à montrer<input name="titre" required placeholder="ex. Annuler une prise en charge"/></label>
        </FormulaireActionProtegee>}
      </FenetreAction>}
      {action==="ecrire"&&<FenetreAction key="ecrire" titre="Écrire une procédure" retour={retour} large>
        <FormulaireActionProtegee action={ecrireSavoirFaire} libelle="Enregistrer la procédure" attente="Enregistrement…">
          <label>Site<select name="acces_id" defaultValue="">{optionsSites}</select></label>
          <label>Nom de la tâche<input name="titre" required/></label>
          <label>Étapes<textarea name="procedure" rows={8} required placeholder="1. Ouvrir le menu…"/></label>
          <p className="muted">La procédure est enregistrée selon le fonctionnement actuel des savoir-faire.</p>
        </FormulaireActionProtegee>
      </FenetreAction>}
      {erreurTaches&&<p className="error" role="alert">Impossible de charger la bibliothèque.</p>}
      <form className="filtres-sites acces-filtres" action="/espace/admin/taches">
        {type&&<input type="hidden" name="type" value={type}/>}
        <div className="recherche-ligne"><label className="champ-recherche"><Search size={18} aria-hidden/><input name="q" defaultValue={q} placeholder="Rechercher une tâche…" aria-label="Rechercher une tâche"/></label>
        <select name="site" defaultValue={site} aria-label="Filtrer par site"><option value="">Tous les sites</option>{sites.map(s=><option key={s}>{s}</option>)}</select>
        <select name="famille" defaultValue={famille} aria-label="Famille métier"><option value="">Toutes les familles</option>
          <option value="non_classee">Non classée</option>{Object.entries(FAMILLES_METIER).map(([v, libelle]) => <option key={v} value={v}>{libelle}</option>)}
        </select>
        <select name="formation" defaultValue={formation} aria-label="État de formation"><option value="">Tous les états de formation</option>
          {Object.entries(STATUTS_FORMATION).map(([v, libelle]) => <option key={v} value={v}>{libelle}</option>)}
        </select>
        <select name="publication" defaultValue={publication} aria-label="Publication"><option value="">Brouillons et publications</option>
          <option value="publiee">Publiées</option><option value="brouillon">Brouillons</option>
        </select>
        <button className="btn secondaire">Filtrer</button>
        {(q || site || famille || formation || publication) && <Link href={lien({q:"",site:"",famille:"",formation:"",publication:""})} className="btn fantome">Réinitialiser</Link>}</div>
      </form>
      <nav className="portail-filtres" aria-label="Type de tâche">
        {[{ href: lien({type:""}), label: "Toutes", actif: type !== "mini" && type !== "principales" }, { href: lien({type:"principales"}), label: "Tâches principales", actif: type === "principales" }, { href: lien({type:"mini"}), label: "Mini-tâches", actif: type === "mini" }].map(f => <Link key={f.href} href={f.href} className={`btn ${f.actif ? "primaire" : "secondaire"}`} aria-current={f.actif ? "page" : undefined}>{f.label}</Link>)}
        <span className="muted">{erreurTaches?"—":visibles.length} tâche{visibles.length === 1 ? "" : "s"}</span>
      </nav>
      <div className="cadre-tableau">
      <table className="liste-dossiers">
        <thead><tr><th>Tâche</th><th>Site</th><th>Quand</th><th>Étapes</th><th>Publication</th><th>Formation</th><th>Modifiée</th></tr></thead>
        <tbody>
          {visibles.map((t) => (
            <tr key={t.id} id={`tache-${t.id}`}>
              <td><Link href={{ pathname: `/espace/admin/taches/${t.id}`, query: { retour: retourFiltre } }}><strong>{t.titre}</strong></Link>
                <div className="muted">{titreFamille(t.famille)}</div></td>
              <td>{t.site ?? "—"}</td>
              <td className="muted">{LIBELLE_DECLENCHEUR[t.declencheur] ?? t.declencheur}</td>
              <td>{etapesDe(t).length}</td>
              <td>{t.publie ? <span className="chip succes">Publiée</span> : <span className="chip">Brouillon</span>}</td>
              <td>{t.formation.libelle}{t.formation.date && <div className="muted">{new Date(t.formation.date).toLocaleDateString("fr-FR")}</div>}</td>
              <td className="muted">{new Date(t.updated_at).toLocaleDateString("fr-FR")}</td>
            </tr>
          ))}
          {!visibles.length && <tr><td colSpan={7} className="muted">{erreurTaches?"Chargement impossible.":q||site?"Aucune tâche ne correspond aux filtres.":"Aucune tâche pour l’instant."}</td></tr>}
        </tbody>
      </table>
      </div>

      {supprimees.length > 0 && (
        <details className="depliable"><summary>Tâches supprimées récemment ({supprimees.length})</summary><div className="depliable-corps">
          <p className="muted">Restaurer remet la tâche en brouillon, avec ses étapes au moment de la suppression.</p>
          <ul className="liste-versions">{supprimees.map((v) => (
            <li key={v.id} className="row between">
              <span>{v.titre} <span className="muted">· supprimée le {new Date(v.cree_le).toLocaleString("fr-FR")}</span></span>
              <form action={restaurerVersionTache.bind(null, v.id)}><button className="btn secondaire petit">Restaurer</button></form>
            </li>
          ))}</ul>
        </div></details>
      )}
    </div>
  );
}
