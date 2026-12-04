import { Play, Trash2 } from "lucide-react";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import {
  basculerPlanification, ecrireSavoirFaire, lancerApprentissage, lancerSavoirFaire, majSavoirFaire, mettreAuPropre,
  planifierSavoirFaire, supprimerPlanification, supprimerSavoirFaire,
} from "../actions";

const JOURS = ["", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
const quand = (p: { frequence: string; heure: number; jour_semaine: number | null; jour_mois: number | null }) =>
  p.frequence === "quotidien" ? `Tous les jours à ${p.heure} h`
  : p.frequence === "hebdomadaire" ? `Chaque ${JOURS[p.jour_semaine ?? 1]} à ${p.heure} h`
  : `Le ${p.jour_mois} de chaque mois à ${p.heure} h`;

const EXEMPLES = [
  "Facturer un dossier CSS et télétransmettre",
  "Faire une demande de prise en charge",
  "Annuler une prise en charge",
  "Commander des verres",
  "Ajouter un document dans la fiche client",
];

/** Réservé au créateur de Miya : ce qu'il apprend ici sert à tous les magasins. */
export default async function ApprendrePage({ searchParams }: { searchParams: Promise<{ erreur?: string }> }) {
  const { erreur } = await searchParams;
  const { supabase, user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  const [{ data: acces }, { data: savoirs }, { data: plans }] = await Promise.all([
    supabase.from("acces").select("id, nom, type").order("nom"),
    supabase.from("savoir_faire").select("id, titre, procedure, origine, acces_id, updated_at").order("updated_at", { ascending: false }),
    supabase.from("planifications").select("id, savoir_faire_id, frequence, heure, jour_semaine, jour_mois, actif, derniere_execution"),
  ]);
  const nomSite = new Map((acces ?? []).map((a) => [a.id, a.nom]));

  return (
    <div className="page">
      <header className="page-tete">
        <div>
          <h1>Apprendre au robot</h1>
          <p className="page-sous">Montrez une tâche une fois : Miya la refait seule ensuite, en suivant la procédure tirée de votre démonstration.</p>
        </div>
      </header>

      {erreur && (
        <p className="error" role="alert">
          {erreur === "utilisee"
            ? "Cette procédure sert de mini-tâche dans d'autres tâches : retirez-la d'abord de ces tâches (Tâches de Miya). Rien n'a été supprimé."
            : "Suppression impossible. Rien n'a été supprimé."}
        </p>
      )}

      <p className="notice bloc" role="note">
        <span className="notice-texte">Cette page est remplacée par <Link href="/espace/admin/taches">Tâches de Miya</Link> : on y écrit les étapes,
        on lui montre (Je lui montre), on teste, on publie et on planifie. Elle reste ouverte pour consulter les anciens savoir-faire.</span>
      </p>

      {!acces?.length ? (
        <p className="notice attention" role="note">Ajoutez d'abord un site (MyEasy, plateforme…) dans <Link href="/espace/acces">Sites et accès</Link>.</p>
      ) : (
        <div className="grille-2">
          <section className="carte" id="demonstration">
            <h2>Montrer une tâche</h2>
            <p className="muted">Le robot ouvre le site et vous passe la main tout de suite. Faites la tâche comme d'habitude
              en commentant si vous voulez, puis rendez-lui la main : il rédige la procédure.</p>
            <FormulaireActionProtegee action={lancerApprentissage} libelle="Commencer la démonstration" attente="Création de la démonstration…" icone={<Play size={18} strokeWidth={1.75} aria-hidden/>}>
              <label>Sur quel site ?
                <select name="acces_id" required>{acces.map((a) => <option key={a.id} value={a.id}>{a.nom}</option>)}</select>
              </label>
              <label>Quelle tâche ?
                <input name="titre" list="exemples-taches" required placeholder="ex. Facturer un dossier CSS et télétransmettre" />
                <datalist id="exemples-taches">{EXEMPLES.map((e) => <option key={e} value={e} />)}</datalist>
              </label>
            </FormulaireActionProtegee>
          </section>

          <section className="carte" id="procedure">
            <h2>Écrire une procédure</h2>
            <form action={ecrireSavoirFaire} className="stack">
              <label>Site
                <select name="acces_id">{acces.map((a) => <option key={a.id} value={a.id}>{a.nom}</option>)}</select>
              </label>
              <label>Tâche<input name="titre" list="exemples-taches" required /></label>
              <label>Étapes
                <textarea name="procedure" rows={6} required placeholder={"1. Menu « Facturation » > « Nouvelle facture »\n2. Rechercher le client par son nom\n3. …"} />
              </label>
              <div><button className="btn secondaire">Enregistrer</button></div>
            </form>
          </section>
        </div>
      )}

      <section className="section" id="savoir-faire">
        <h2>Ce que le robot sait faire ({savoirs?.length ?? 0})</h2>
        {(savoirs ?? []).map((s) => (
          <details key={s.id} className="depliable">
            <summary className="row between">
              <span><strong>{s.titre}</strong> <span className="muted">· {nomSite.get(s.acces_id ?? "") ?? "tous les sites"} ·
                {s.origine === "demonstration" ? " montré" : " écrit"}</span></span>
              <span className="muted">
                {(plans ?? []).filter((p) => p.savoir_faire_id === s.id && p.actif).map((p) => `${quand(p)}`).join(" · ")
                  || new Date(s.updated_at).toLocaleDateString("fr-FR")}
              </span>
            </summary>

            <div className="depliable-corps stack">
            <div className="actions-ligne">
              <FormulaireActionProtegee action={lancerSavoirFaire.bind(null,s.id)} libelle="Lancer maintenant" attente="Création de la mission…" icone={<Play size={18} strokeWidth={1.75} aria-hidden/>}/>
              <FormulaireActionProtegee action={mettreAuPropre.bind(null,s.id)} libelle="Mettre au propre avec Miya" attente="Reformulation en cours…" bouton="btn secondaire"/>
            </div>

            <div className="stack planif">
              <strong>Planifier</strong>
              {(plans ?? []).filter((p) => p.savoir_faire_id === s.id).map((p) => (
                <div key={p.id} className="row between">
                  <span>{quand(p)}{!p.actif && " (en pause)"}
                    {p.derniere_execution && <span className="muted"> · dernière fois le {new Date(p.derniere_execution).toLocaleString("fr-FR")}</span>}</span>
                  <span className="row">
                    <form action={basculerPlanification.bind(null, p.id, !p.actif)}>
                      <button className="btn secondaire petit">{p.actif ? "Pause" : "Reprendre"}</button>
                    </form>
                    <BoutonConfirmer action={supprimerPlanification.bind(null, p.id)} className="btn secondaire petit" libelle="Supprimer ce planning"
                      message={`Supprimer le planning « ${quand(p)} » ?`}><Trash2 size={18} strokeWidth={1.75} aria-hidden /></BoutonConfirmer>
                  </span>
                </div>
              ))}
              <form action={planifierSavoirFaire} className="actions-ligne">
                <input type="hidden" name="savoir_faire_id" value={s.id} />
                <select name="frequence" defaultValue="quotidien">
                  <option value="quotidien">Tous les jours</option>
                  <option value="hebdomadaire">Chaque semaine</option>
                  <option value="mensuel">Chaque mois</option>
                </select>
                <select name="jour_semaine" defaultValue="1" title="Jour (si chaque semaine)">
                  {JOURS.slice(1).map((j, i) => <option key={j} value={i + 1}>le {j}</option>)}
                </select>
                <select name="jour_mois" defaultValue="1" title="Jour du mois (si chaque mois)">
                  {Array.from({ length: 28 }, (_, i) => <option key={i} value={i + 1}>le {i + 1}</option>)}
                </select>
                <select name="heure" defaultValue="9">
                  {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>à {h} h</option>)}
                </select>
                <button className="btn secondaire">Ajouter</button>
              </form>
              <span className="muted">Le jour de la semaine ne sert que pour « Chaque semaine », le jour du mois que pour « Chaque mois ».</span>
            </div>
            <form action={majSavoirFaire} className="stack">
              <input type="hidden" name="id" value={s.id} />
              <label>Tâche<input name="titre" defaultValue={s.titre} /></label>
              <label>Procédure (modifiable)<textarea name="procedure" rows={8} defaultValue={s.procedure} /></label>
              <div className="actions-ligne">
                <button className="btn primaire">Enregistrer les modifications</button>
                <BoutonConfirmer action={supprimerSavoirFaire.bind(null, s.id)} className="btn danger-texte"
                  message={`Supprimer « ${s.titre} » ? Cette action est définitive.`}>Supprimer</BoutonConfirmer>
              </div>
            </form>
            </div>
          </details>
        ))}
        {!savoirs?.length && <p className="muted">Le robot n'a encore rien appris. Commencez par lui montrer une tâche.</p>}
      </section>
    </div>
  );
}
