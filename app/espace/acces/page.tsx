import { requireUser } from "@/lib/supabase/server";
import { ajouterAcces, supprimerAcces } from "../actions";

const TYPES: Record<string, string> = {
  logiciel: "💻 Logiciel du magasin", portail_mutuelle: "🏥 Plateforme tiers payant / mutuelle",
  verrier: "🔬 Site de commande verrier", autre: "🔗 Autre",
};

export default async function AccesPage() {
  const { supabase } = await requireUser();
  const [{ data: acces }, { data: m }] = await Promise.all([
    supabase.from("acces").select("id, nom, type, url, identifiant, consignes").order("type"),
    supabase.from("magasins").select("parametres").maybeSingle(),
  ]);
  const p = (m?.parametres ?? {}) as Record<string, unknown>;
  const attendus = [
    ...(p.logiciel ? [`${p.logiciel} (logiciel)`] : []),
    ...((p.plateformes as string[] | undefined) ?? []),
    ...((p.verriers as string[] | undefined) ?? []),
  ].filter((n) => !(acces ?? []).some((a) => n.toLowerCase().includes(a.nom.toLowerCase())));

  return (
    <div className="stack-lg narrow">
      <h1>🔑 Accès de l'assistant</h1>
      <p className="muted">
        Claude se connecte à ces sites pour faire le travail à votre place : demandes et annulations de prise en charge,
        commandes de verres, archivage des documents dans votre logiciel. Les mots de passe sont chiffrés, ne sont jamais
        réaffichés et ne sont jamais montrés à l'IA : le robot les tape lui-même dans le champ de connexion.
      </p>

      {!!attendus.length && (
        <p className="warn">D'après votre questionnaire, il manque encore : {attendus.join(", ")}.</p>
      )}

      <section className="card">
        {(acces ?? []).map((a) => (
          <div key={a.id} className="row between lecon">
            <span>{TYPES[a.type]} — <strong>{a.nom}</strong><br />
              <span className="muted">{a.url} · {a.identifiant}{a.consignes && ` · ${a.consignes}`}</span></span>
            <form action={supprimerAcces.bind(null, a.id)}><button className="secondary">Supprimer</button></form>
          </div>
        ))}
        {!acces?.length && <p className="muted">Aucun accès enregistré.</p>}
      </section>

      <section className="card">
        <h2>Ajouter un accès</h2>
        <form action={ajouterAcces} className="stack">
          <label>Type<select name="type">{Object.entries(TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label>Nom (ex. Almerys, Novacel, mon logiciel)<input name="nom" required /></label>
          <label>Adresse de connexion<input name="url" type="url" placeholder="https://…" required /></label>
          <label>Identifiant<input name="identifiant" required autoComplete="off" /></label>
          <label>Mot de passe<input name="mot_de_passe" type="password" required autoComplete="new-password" /></label>
          <label>Consignes pour l'assistant (facultatif)
            <textarea name="consignes" rows={2} placeholder="ex. Menu « Tiers payant » > « Nouvelle demande optique »" />
          </label>
          <button>Enregistrer l'accès</button>
        </form>
      </section>
    </div>
  );
}
