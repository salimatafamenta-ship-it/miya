import Link from "next/link";
import { PointsDepart, type ParcoursDepart, type PointSaisi } from "./PointsDepart";
import { DEPART_VENTE } from "@/lib/dossiers";
import { estReglesParcours } from "@/lib/parcours";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { type Methode, type PointDepart } from "@/lib/points-depart";
import { formationTache, methodePourMagasin, type EssaiCatalogue } from "@/lib/catalogue-miya";
import { etapesDe } from "@/lib/taches-miya";


export default async function PointsDepartPage({ searchParams }: { searchParams: Promise<{ q?: string; magasin?: string; site?: string; parcours?: string; debut?: string; action?: string }> }) {
  const { supabase, user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  const { q = "", magasin, site = "", parcours: parcoursVoulu, debut: debutVoulu, action: actionVoulue } = await searchParams;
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
  const compatibles = minis.map((m) => {
    const selection = methodePourMagasin(m, minis, methodes, plateformesFiltrees, magasinActif);
    const formation = selection.tache ? formationTache(selection.tache, formations) : null;
    return { m, selection, formation };
  });
  const statuts = new Map(compatibles.map((c) => [c.m.id, c]));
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
  const choixMagasins = () => <>{(magasins ?? []).map((m) => <option key={m.owner_id} value={m.owner_id}>{m.nom}</option>)}</>;
  const titreMini = new Map(minis.map((m) => [m.id as string, m.titre as string]));
  const parcours: ParcoursDepart[] = processus.map((t) => {
    const lignes = etapesDe(t).filter((e) => !estReglesParcours(e) && (e.texte.trim() || e.brique));
    return {
      id: t.id, titre: t.titre, declencheur: t.declencheur ?? "manuel", publie: Boolean(t.publie),
      actions: lignes.map((e) => ((e.brique && titreMini.get(e.brique)) || e.texte.trim() || "Action").replace(/[.;]/g, " ").trim().slice(0, 90)),
      briques: lignes.map((e) => e.brique ?? null),
      // Ce que Miya lit pour proposer les pièces : le texte de l'étape, sa consigne, et les étapes de l'action
      indices: lignes.map((e) => [e.texte, e.attention, e.brique ? titreMini.get(e.brique) : "", ...(e.brique ? etapesDe(miniParId.get(e.brique) ?? {}).map((x) => `${x.texte} ${x.attention ?? ""}`) : [])].join(" ").toLocaleLowerCase("fr")),
    };
  });
  // Arrivée depuis un parcours ou une action : le point de départ est déjà rempli
  const cible = parcours.find((x) => x.id === parcoursVoulu);
  const rang = cible ? (actionVoulue ? Math.max(0, cible.briques.indexOf(actionVoulue)) : Math.min(Math.max(0, Number.parseInt(debutVoulu ?? "0", 10) || 0), Math.max(0, cible.actions.length - 1))) : 0;
  const depuis = cible ? { parcours: cible.id, debut: rang } : null;
  const saisis: PointSaisi[] = ((points ?? []) as PointDepart[]).map((p) => ({
    id: p.id, nom: p.nom, description: p.description ?? "", objectif: p.objectif ?? "", requis: p.requis ?? [], documents: p.documents ?? [], deja_realise: p.deja_realise ?? "",
    processus_id: p.processus_id, position: p.position ?? 0, contexte: p.contexte ?? "tous", actif: p.actif, publie: p.publie,
    magasins: p.magasins_ids?.length ? p.magasins_ids : p.magasin_id ? [p.magasin_id] : [], condition: p.condition_information ?? null,
  }));
  const compatibilite = (
    <>
      <h2>Ce que Miya sait faire, magasin par magasin</h2>
      <form className="champs-2" action="/espace/admin/taches/points-de-depart#formation">
        <label>Nom de la compétence<input name="q" defaultValue={q} /></label>
        <label>Plateforme<select name="site" defaultValue={site}><option value="">Toutes</option>
          {[...new Set(methodes.map((m) => m.plateforme))].map((p) => <option key={p}>{p}</option>)}
        </select></label>
        <label>Magasin<select name="magasin" defaultValue={magasinActif}>{choixMagasins()}</select></label>
        <button className="btn secondaire">Afficher</button>
      </form>
      <h3>Compétences du magasin</h3>
      <div className="cadre-tableau"><table className="liste-dossiers"><thead><tr><th>Compétence</th><th>Méthode</th><th>État</th><th>Dernier essai</th></tr></thead><tbody>
        {compatibles.filter(({ m, selection }) =>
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
    </>
  );
  return <PointsDepart points={saisis} parcours={parcours} historiques={DEPART_VENTE.map((d) => ({ id: d.id, nom: d.label }))} compatibilite={compatibilite} erreur={Boolean(error)} depuis={depuis} />;
}
