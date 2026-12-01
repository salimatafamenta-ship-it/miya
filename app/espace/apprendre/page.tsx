import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { ecrireSavoirFaire, lancerApprentissage, majSavoirFaire, supprimerSavoirFaire } from "../actions";

const EXEMPLES = [
  "Facturer un dossier CSS et télétransmettre",
  "Faire une demande de prise en charge",
  "Annuler une prise en charge",
  "Commander des verres",
  "Ajouter un document dans la fiche client",
];

export default async function ApprendrePage() {
  const { supabase } = await requireUser();
  const [{ data: acces }, { data: savoirs }] = await Promise.all([
    supabase.from("acces").select("id, nom, type").order("nom"),
    supabase.from("savoir_faire").select("id, titre, procedure, origine, acces_id, updated_at").order("updated_at", { ascending: false }),
  ]);
  const nomSite = new Map((acces ?? []).map((a) => [a.id, a.nom]));

  return (
    <div className="stack-lg">
      <div>
        <h1>🎓 Apprendre au robot</h1>
        <p className="muted">Montrez une tâche une fois : Claude la refait seul ensuite, en suivant la procédure tirée de votre démonstration.</p>
      </div>

      {!acces?.length ? (
        <p className="warn">Ajoutez d'abord un site (MyEasy, plateforme…) dans <Link href="/espace/acces">Réglages → Accès</Link>.</p>
      ) : (
        <div className="grid-2">
          <section className="card stack">
            <h2>▶️ Montrer une tâche</h2>
            <p className="muted">Le robot ouvre le site et vous passe la main tout de suite. Faites la tâche comme d'habitude
              en commentant si vous voulez, puis rendez-lui la main : il rédige la procédure.</p>
            <form action={lancerApprentissage} className="stack">
              <label>Sur quel site ?
                <select name="acces_id" required>{acces.map((a) => <option key={a.id} value={a.id}>{a.nom}</option>)}</select>
              </label>
              <label>Quelle tâche ?
                <input name="titre" list="exemples-taches" required placeholder="ex. Facturer un dossier CSS et télétransmettre" />
                <datalist id="exemples-taches">{EXEMPLES.map((e) => <option key={e} value={e} />)}</datalist>
              </label>
              <button className="big-btn">🎓 Commencer la démonstration</button>
            </form>
          </section>

          <section className="card stack">
            <h2>✍️ Écrire une procédure</h2>
            <form action={ecrireSavoirFaire} className="stack">
              <label>Site
                <select name="acces_id">{acces.map((a) => <option key={a.id} value={a.id}>{a.nom}</option>)}</select>
              </label>
              <label>Tâche<input name="titre" list="exemples-taches" required /></label>
              <label>Étapes
                <textarea name="procedure" rows={6} required placeholder={"1. Menu « Facturation » > « Nouvelle facture »\n2. Rechercher le client par son nom\n3. …"} />
              </label>
              <button>Enregistrer</button>
            </form>
          </section>
        </div>
      )}

      <section className="stack">
        <h2>Ce que le robot sait faire ({savoirs?.length ?? 0})</h2>
        {(savoirs ?? []).map((s) => (
          <details key={s.id} className="card">
            <summary className="row between">
              <span><strong>{s.titre}</strong> <span className="muted">· {nomSite.get(s.acces_id ?? "") ?? "tous les sites"} ·
                {s.origine === "demonstration" ? " 🎓 montré" : " ✍️ écrit"}</span></span>
              <span className="muted">{new Date(s.updated_at).toLocaleDateString("fr-FR")}</span>
            </summary>
            <form action={majSavoirFaire} className="stack">
              <input type="hidden" name="id" value={s.id} />
              <label>Tâche<input name="titre" defaultValue={s.titre} /></label>
              <label>Procédure (modifiable)<textarea name="procedure" rows={8} defaultValue={s.procedure} /></label>
              <div className="row">
                <button>Enregistrer les modifications</button>
              </div>
            </form>
            <form action={supprimerSavoirFaire.bind(null, s.id)}><button className="secondary">🗑 Supprimer</button></form>
          </details>
        ))}
        {!savoirs?.length && <p className="muted">Le robot n'a encore rien appris. Commencez par lui montrer une tâche.</p>}
      </section>
    </div>
  );
}
