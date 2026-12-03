import { requireUser } from "@/lib/supabase/server";
import { ajouterAcces, choisirRobot, supprimerAcces } from "../actions";
import { ImportChrome } from "./ImportChrome";

const TYPES: Record<string, string> = {
  logiciel: "💻 Logiciel du magasin", portail_mutuelle: "🏥 Plateforme tiers payant / mutuelle",
  verrier: "🔬 Site de commande verrier", autre: "🔗 Autre (Gmail, fournisseur…)",
};

export default async function AccesPage() {
  const { supabase } = await requireUser();
  const [{ data: acces }, { data: m }] = await Promise.all([
    supabase.from("acces").select("id, nom, type, url, identifiant, consignes").order("type"),
    supabase.from("magasins").select("parametres, robot").maybeSingle(),
  ]);
  const local = m?.robot === "local";
  const p = (m?.parametres ?? {}) as Record<string, unknown>;
  const attendus = [
    ...(p.logiciel ? [`${p.logiciel} (logiciel)`] : []),
    ...((p.plateformes as string[] | undefined) ?? []),
    ...((p.verriers as string[] | undefined) ?? []),
  ].filter((n) => !(acces ?? []).some((a) => n.toLowerCase().includes(a.nom.toLowerCase())));

  return (
    <div className="stack-lg narrow">
      <h1>🔑 Sites et accès de l'assistant</h1>

      <section className="card stack">
        <h2>Où travaille l'assistant ?</h2>
        <div className="row">
          <form action={choisirRobot.bind(null, "local")}>
            <button className={local ? "" : "secondary"}>💻 Dans Chrome, sur le PC du magasin</button>
          </form>
          <form action={choisirRobot.bind(null, "cloud")}>
            <button className={!local ? "" : "secondary"}>☁️ Sur le serveur</button>
          </form>
        </div>
        <p className="muted">
          {local
            ? "Recommandé : l'assistant ouvre Google Chrome sur le PC du magasin, avec le profil « Optique Agents » où vos mots de passe sont déjà enregistrés. Vous n'avez rien à saisir ici : indiquez seulement l'adresse de chaque site. Le PC doit rester allumé avec le robot lancé."
            : "L'assistant travaille sur un serveur, même PC éteint. Il a besoin de l'identifiant et du mot de passe de chaque site (chiffrés, jamais réaffichés ni montrés à l'IA)."}
        </p>
      </section>

      {!!attendus.length && (
        <p className="warn">D'après votre questionnaire, il manque encore : {attendus.join(", ")}.</p>
      )}

      <section className="card">
        {(acces ?? []).map((a) => (
          <div key={a.id} className="row between lecon">
            <span>{TYPES[a.type]} — <strong>{a.nom}</strong><br />
              <span className="muted">{a.url}{a.identifiant && ` · ${a.identifiant}`}</span>
              {a.consignes && <><br /><span className="muted pre">📚 {a.consignes}</span></>}
            </span>
            <form action={supprimerAcces.bind(null, a.id)}><button className="secondary">Supprimer</button></form>
          </div>
        ))}
        {!acces?.length && <p className="muted">Aucun site enregistré.</p>}
      </section>

      <ImportChrome />

      <section className="card">
        <h2>Ajouter un site</h2>
        <form action={ajouterAcces} className="stack">
          <label>Type<select name="type">{Object.entries(TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label>Nom (ex. MyEasy, Almerys, Novacel, Gmail)<input name="nom" required /></label>
          <label>Adresse du site<input name="url" type="url" placeholder="https://…" required /></label>
          <label>Identifiant {local && <span className="muted">(facultatif : Chrome le connaît déjà)</span>}
            <input name="identifiant" required={!local} autoComplete="off" />
          </label>
          <label>Mot de passe {local && <span className="muted">(facultatif : Chrome le connaît déjà)</span>}
            <input name="mot_de_passe" type="password" required={!local} autoComplete="new-password" />
          </label>
          <label>Consignes pour l'assistant (facultatif)
            <textarea name="consignes" rows={2} placeholder="ex. Menu « Facturation » > « Nouvelle facture tiers payant »" />
          </label>
          <button>Enregistrer le site</button>
        </form>
        <p className="muted">Les consignes 📚 s'enrichissent toutes seules : chaque fois que vous reprenez la main pour guider l'assistant, il note comment faire.</p>
      </section>
    </div>
  );
}
