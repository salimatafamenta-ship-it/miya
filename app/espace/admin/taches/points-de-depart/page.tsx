import Link from "next/link";
import { ChoixMiniTaches } from "./ChoixMiniTaches";
import { redirect } from "next/navigation";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEPART_VENTE, ETAPES, ETAPE_LIBELLE } from "@/lib/dossiers";
import { DOCS_DEPART, INFOS_DEPART, type Methode, type PointDepart } from "@/lib/points-depart";
import { formationTache, methodePourMagasin, type EssaiCatalogue } from "@/lib/catalogue-miya";
import { etapesDe } from "@/lib/taches-miya";
import { associerMethodeCompetence, creerBriqueProcessus, enregistrerPointDepart } from "../../../actions";

const LIBELLES_INFOS = { telephone: "Téléphone", mutuelle: "Mutuelle", plateforme: "Plateforme", notes: "Notes" };

export default async function PointsDepartPage({ searchParams }: { searchParams: Promise<{ q?: string; magasin?: string; site?: string }> }) {
  const { supabase, user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  const { q = "", magasin, site = "" } = await searchParams;
  const admin = createAdminClient();
  const [{ data: points, error }, { data: taches }, { data: acces }, { data: magasins }, { data: liens }] = await Promise.all([
    supabase.from("points_depart").select("*").eq("owner_id", user.id).order("position").order("nom"),
    supabase.from("savoir_faire").select("id, titre, description, declencheur, site, etapes, procedure, publie, updated_at")
      .eq("owner_id", user.id).order("titre"),
    supabase.from("acces").select("id, nom").eq("owner_id", user.id).order("nom"),
    admin.from("magasins").select("owner_id, nom").order("nom"),
    supabase.from("methodes_competences").select("*"),
  ]);
  const tachesListe = taches ?? [];
  const minis = tachesListe.filter((t) => t.declencheur === "etape");
  const processus = tachesListe.filter((t) => t.declencheur !== "etape");
  const filtres = (t: { titre: string; site: string | null }) => (!q || t.titre.toLocaleLowerCase("fr").includes(q.trim().toLocaleLowerCase("fr")))
    && (!site || t.site === site);
  const magasinActif = magasins?.find((m) => m.owner_id === magasin)?.owner_id ?? user.id;
  const [{ data: accesMagasin }, { data: essais }] = await Promise.all([
    magasinActif === user.id ? Promise.resolve({ data: acces }) : admin.from("acces").select("nom").eq("owner_id", magasinActif),
    admin.from("missions").select("id, type, statut, donnees, resultat, created_at").eq("owner_id", magasinActif)
      .not("donnees->>savoir_faire_id", "is", null).order("created_at", { ascending: false }).limit(500),
  ]);
  const plateformes = (accesMagasin ?? []).map((a) => a.nom as string);
  const plateformesFiltrees = site ? plateformes.filter((p) => p === site) : plateformes;
  const methodes = (liens ?? []) as Methode[];
  const formations = (essais ?? []) as EssaiCatalogue[];
  const compatibilite = minis.map((m) => {
    const selection = methodePourMagasin(m, minis, methodes, plateformesFiltrees, magasinActif);
    const formation = selection.tache ? formationTache(selection.tache, formations) : null;
    return { m, selection, formation };
  });
  const statuts = new Map(compatibilite.map((c) => [c.m.id, c]));
  const miniParId = new Map(minis.map((m) => [m.id, m]));
  const dependances = (etapes: ReturnType<typeof etapesDe>, visites: Set<string>) => {
    for (const e of etapes) {
      if (!e.brique || visites.has(e.brique)) continue;
      visites.add(e.brique);
      const mini = miniParId.get(e.brique);
      if (mini) dependances(etapesDe(mini), visites);
    }
    return visites;
  };
  const processusParMagasin = processus.map((t) => {
    const depend = [...dependances(etapesDe(t), new Set())];
    const manquantes: string[] = [];
    let maitrisees = 0;
    for (const id of depend) {
      const c = statuts.get(id);
      if (c?.selection.etat === "disponible" && c.formation && ["test_reussi", "maitrisee"].includes(c.formation.statut)) maitrisees++;
      else manquantes.push(c?.m.titre ?? "Mini-tâche indisponible");
    }
    return { t, maitrisees, depend, manquantes };
  });
  const choixMagasins = (avecGlobal = true) => <>
    {avecGlobal && <option value="">Tous les magasins</option>}
    {(magasins ?? []).map((m) => <option key={m.owner_id} value={m.owner_id}>{m.nom}</option>)}
  </>;
  const listeMinis = (avecVide = false) => <>
    {avecVide && <option value="">Choisir…</option>}
    {minis.map((m) => <option key={m.id} value={m.id}>{m.titre}{m.site ? ` · ${m.site}` : ""}</option>)}
  </>;
  const champs = (p?: PointDepart) => <FormulaireActionProtegee action={enregistrerPointDepart.bind(null, p?.id ?? null)} libelle={p ? "Enregistrer" : "Créer le point de départ"} attente="Enregistrement…">
    <div className="champs-2">
      <label>Nom<input name="nom" required maxLength={120} defaultValue={p?.nom} /></label>
      <label>Processus<select name="processus" required defaultValue={p?.processus_id ?? ""}>
        <option value="">Choisir un processus</option>
        {processus.map((t) => <option key={t.id} value={t.id}>{t.titre}</option>)}
      </select></label>
      <label>Règle historique de secours<select name="heritage" defaultValue={p?.heritage ?? "pec"}>{DEPART_VENTE.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select></label>
      <label>Étape d’entrée du dossier<select name="etape_entree" defaultValue={p?.etape_entree ?? ""}>
        <option value="">Étape de la règle historique</option>
        {ETAPES.map((etape) => <option key={etape} value={etape}>{ETAPE_LIBELLE[etape]}</option>)}
      </select></label>
      <label>Disponibilité<select name="magasin" defaultValue={p?.magasin_id ?? ""}>{choixMagasins()}</select></label>
      <label>Ordre d’affichage<input type="number" min={0} max={999} name="position" defaultValue={p?.position ?? 0} /></label>
    </div>
    <label>Description<textarea name="description" rows={2} maxLength={1500} defaultValue={p?.description} /></label>
    <label>Étapes déjà réalisées<textarea name="deja_realise" rows={2} maxLength={1500} defaultValue={p?.deja_realise} /></label>
    <fieldset className="champs-2"><legend>Informations nécessaires</legend>
      {INFOS_DEPART.map((c) => <label key={c}><input type="checkbox" name="requis" value={c} defaultChecked={p?.requis.includes(c)} /> {LIBELLES_INFOS[c]}</label>)}
    </fieldset>
    <fieldset className="champs-2"><legend>Documents nécessaires</legend>
      {DOCS_DEPART.map((c) => <label key={c}><input type="checkbox" name="documents" value={c} defaultChecked={p?.documents.includes(c)} /> {c}</label>)}
    </fieldset>
    <label><input type="checkbox" name="actif" defaultChecked={p?.actif ?? true} /> Actif</label>
    <label><input type="checkbox" name="publie" defaultChecked={p?.publie ?? false} /> Publié dans Nouvelle vente</label>
  </FormulaireActionProtegee>;

  return <main className="page stack">
    <Link href="/espace/admin/taches" className="retour">Bibliothèque des tâches</Link>
    <header className="page-tete"><div><h1>Points de départ et processus</h1></div></header>
    <nav className="actions-ligne" aria-label="Organisation de la bibliothèque">
      <a href="#nouveau">Points de départ</a><a href="#processus">Processus métier</a>
      <a href="#minis">Mini-tâches</a><a href="#methodes">Méthodes par plateforme</a><a href="#formation">Formation et compatibilité</a>
    </nav>
    {error && <p role="alert" className="error">Le catalogue des nouveaux points de départ n’est pas disponible.</p>}
    <section className="carte stack" id="nouveau">
      <h2>Points de départ</h2>
      <p>Les quatre départs historiques restent disponibles. Assemblez les étapes du nouveau parcours dans son processus.</p>
      {champs()}
      {((points ?? []) as PointDepart[]).map((p) => <details className="depliable" key={p.id}><summary>{p.nom} · {p.actif ? p.publie ? "Publié" : "Brouillon" : "Désactivé"}</summary>
        <div className="depliable-corps">{champs(p)}</div></details>)}
    </section>
    <section className="carte stack" id="processus">
      <h2>Processus métier</h2>
      <FormulaireActionProtegee action={creerBriqueProcessus} libelle="Créer le processus" attente="Création…">
        <label>Nom du processus<input name="titre" required maxLength={120} /></label>
        <details><summary>Rechercher et sélectionner des mini-tâches</summary>
          <ChoixMiniTaches minis={minis} />
        </details>
      </FormulaireActionProtegee>
      <ul>{processus.filter(filtres).map((t) => <li key={t.id}><Link href={`/espace/admin/taches/${t.id}`}>{t.titre}</Link> · {etapesDe(t).length} étape(s)</li>)}</ul>
    </section>
    <section className="carte stack" id="minis">
      <h2>Mini-tâches</h2>
      <details className="depliable"><summary>Créer une mini-tâche</summary><div className="depliable-corps">
        <FormulaireActionProtegee action={creerBriqueProcessus} libelle="Créer la mini-tâche" attente="Création…">
          <input type="hidden" name="type" value="mini" />
          <label>Nom<input name="titre" required maxLength={120} /></label>
          <label>Objectif<textarea name="description" rows={2} maxLength={1500} /></label>
          <label>Site de la méthode<select name="acces_id"><option value="">Compétence sans plateforme imposée</option>{(acces ?? []).map((a) => <option key={a.id} value={a.id}>{a.nom}</option>)}</select></label>
          <label>Étapes déjà connues<textarea name="instructions" rows={3} /></label>
        </FormulaireActionProtegee>
      </div></details>
      <ul>{minis.filter(filtres).map((t) => <li key={t.id}><Link href={`/espace/admin/taches/${t.id}`}>{t.titre}</Link>{t.description && ` · ${t.description}`}</li>)}</ul>
    </section>
    <section className="carte stack" id="methodes">
      <h2>Méthodes par plateforme</h2>
      <FormulaireActionProtegee action={associerMethodeCompetence} libelle="Associer une méthode" attente="Enregistrement…">
        <label>Compétence réutilisable<select name="competence" required>{listeMinis(true)}</select></label>
        <label>Mini-tâche décrivant la méthode<select name="methode" required><option value="">Choisir…</option>{minis.filter((m) => m.site).map((m) => <option key={m.id} value={m.id}>{m.titre} · {m.site}</option>)}</select></label>
        <label>Variante<input name="variante" maxLength={120} /></label>
        <label><input type="checkbox" name="privee" /> Réserver cette méthode à mon magasin</label>
      </FormulaireActionProtegee>
    </section>
    <section className="carte stack" id="formation">
      <h2>Formation et compatibilité</h2>
      <form className="champs-2" action="/espace/admin/taches/points-de-depart#formation">
        <label>Nom de la compétence<input name="q" defaultValue={q} /></label>
        <label>Plateforme<select name="site" defaultValue={site}><option value="">Toutes</option>
          {[...new Set(methodes.map((m) => m.plateforme))].map((p) => <option key={p}>{p}</option>)}
        </select></label>
        <label>Magasin<select name="magasin" defaultValue={magasinActif}>{choixMagasins(false)}</select></label>
        <button className="btn secondaire">Afficher</button>
      </form>
      <h3>Compétences du magasin</h3>
      <div className="cadre-tableau"><table className="liste-dossiers"><thead><tr><th>Compétence</th><th>Méthode</th><th>État</th><th>Dernier essai</th></tr></thead><tbody>
        {compatibilite.filter(({ m, selection }) =>
          (!q || m.titre.toLocaleLowerCase("fr").includes(q.trim().toLocaleLowerCase("fr")))
          && (!site || selection.tache?.site === site || methodes.some((l) => l.competence_id === m.id && l.plateforme === site))
        ).map(({ m, selection, formation }) => (
          <tr key={m.id}><td><Link href={`/espace/admin/taches/${m.id}`}>{m.titre}</Link></td>
            <td>{selection.tache ? <Link href={`/espace/admin/taches/${selection.tache.id}`}>{selection.tache.site ?? "Former Miya"}</Link> : "—"}</td>
            <td>{selection.etat === "incompatible" ? "Méthode incompatible, indisponible ou ambiguë"
              : selection.etat === "acces" ? "Accès compatible manquant"
              : selection.etat === "formation" ? "En attente de formation par plateforme" : formation?.libelle}</td>
            <td>{formation?.date ? new Date(formation.date).toLocaleDateString("fr-FR") : "—"}</td></tr>
        ))}
      </tbody></table></div>
      <h3>Processus et compétences à vérifier</h3>
      <ul>{processusParMagasin.filter(({ t }) => !q || t.titre.toLocaleLowerCase("fr").includes(q.trim().toLocaleLowerCase("fr")))
        .map(({ t, depend, maitrisees, manquantes }) => <li key={t.id}>
          <Link href={`/espace/admin/taches/${t.id}`}>{t.titre}</Link>
          {depend.length ? ` · ${maitrisees}/${depend.length} mini-tâches testées avec succès` : " · Aucune mini-tâche référencée"}
          {manquantes.length > 0 && <div className="muted">À vérifier : {manquantes.join(", ")}</div>}
        </li>)}
      </ul>
    </section>
  </main>;
}
