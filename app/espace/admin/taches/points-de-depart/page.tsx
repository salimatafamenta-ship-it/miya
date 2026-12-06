import Link from "next/link";
import { ChoixMiniTaches } from "./ChoixMiniTaches";
import { redirect } from "next/navigation";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEPART_VENTE } from "@/lib/dossiers";
import { DOCS_DEPART, INFOS_DEPART, choisirMethode, type Methode, type PointDepart } from "@/lib/points-depart";
import { etapesDe } from "@/lib/taches-miya";
import { associerMethodeCompetence, creerBriqueProcessus, enregistrerPointDepart } from "../../../actions";

const LIBELLES_INFOS = { telephone: "Téléphone", mutuelle: "Mutuelle", plateforme: "Plateforme", notes: "Notes" };

export default async function PointsDepartPage({ searchParams }: { searchParams: Promise<{ q?: string; magasin?: string; site?: string }> }) {
  const { supabase, user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  const { q = "", magasin, site = "" } = await searchParams;
  const admin = createAdminClient();
  const [{ data: points, error }, { data: taches }, { data: acces }, { data: magasins }, { data: liens }, { data: essais }] = await Promise.all([
    supabase.from("points_depart").select("*").eq("owner_id", user.id).order("position").order("nom"),
    supabase.from("savoir_faire").select("id, titre, description, declencheur, site, etapes, procedure, publie, updated_at")
      .eq("owner_id", user.id).order("titre"),
    supabase.from("acces").select("id, nom").eq("owner_id", user.id).order("nom"),
    admin.from("magasins").select("owner_id, nom").order("nom"),
    supabase.from("methodes_competences").select("*"),
    supabase.from("missions").select("donnees, created_at").eq("owner_id", user.id).eq("statut", "terminee")
      .not("donnees->>entrainement_rejeu", "is", null).order("created_at", { ascending: false }).limit(200),
  ]);
  const tachesListe = taches ?? [];
  const minis = tachesListe.filter((t) => t.declencheur === "etape");
  const processus = tachesListe.filter((t) => t.declencheur !== "etape");
  const filtres = (t: { titre: string; site: string | null }) => (!q || t.titre.toLocaleLowerCase("fr").includes(q.trim().toLocaleLowerCase("fr")))
    && (!site || t.site === site);
  const magasinActif = magasins?.find((m) => m.owner_id === magasin)?.owner_id ?? user.id;
  const { data: accesMagasin } = magasinActif === user.id ? { data: acces }
    : await admin.from("acces").select("nom").eq("owner_id", magasinActif);
  const plateformes = (accesMagasin ?? []).map((a) => a.nom as string);
  const methodes = (liens ?? []) as Methode[];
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
      <label>Étape de départ<select name="heritage" defaultValue={p?.heritage ?? "pec"}>{DEPART_VENTE.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select></label>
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
      <table className="liste-dossiers"><thead><tr><th>Compétence</th><th>Méthode</th><th>État</th><th>Dernier test réussi</th></tr></thead><tbody>
        {minis.filter((m) => !q || m.titre.toLocaleLowerCase("fr").includes(q.trim().toLocaleLowerCase("fr"))).map((m) => {
          const associations = methodes.filter((l) => l.competence_id === m.id);
          const choix = choisirMethode(associations, m.id, site ? plateformes.filter((p) => p === site) : plateformes, magasinActif);
          const methode = choix ? minis.find((t) => t.id === choix.methode_id) : !associations.length && (!site || m.site === site) ? m : undefined;
          const publiee = methode && etapesDe(methode)[0]?.proposition_surveillee;
          const essai = publiee && essais?.find((e) => (e.donnees as Record<string, unknown> | null)?.entrainement_rejeu === publiee);
          const etat = !methode ? "Méthode compatible manquante ou ambiguë"
            : !methode.site ? "En attente de formation"
            : !plateformes.includes(methode.site) ? "Accès manquant"
            : essai && magasinActif === user.id ? "Test surveillé réussi" : publiee ? "Validée, test à confirmer" : etapesDe(methode).length ? "Procédure écrite" : "En attente de formation";
          return <tr key={m.id}><td><Link href={`/espace/admin/taches/${m.id}`}>{m.titre}</Link></td>
            <td>{methode ? <Link href={`/espace/admin/taches/${methode.id}`}>{methode.site ?? "Former Miya"}</Link> : "—"}</td>
            <td>{etat}</td><td>{essai && magasinActif === user.id ? new Date(essai.created_at).toLocaleDateString("fr-FR") : "—"}</td></tr>;
        })}
      </tbody></table>
    </section>
  </main>;
}
