import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ajouterAcces, choisirRobot, modifierAcces, supprimerAcces, supprimerAccesCoches } from "../actions";
import { ImportChrome } from "./ImportChrome";

const INTERFACES: Record<string, string> = { "1": "Interface 1 · magasin", "2": "Interface 2 · utilisateur" };

const TYPES: Record<string, string> = {
  logiciel: "💻 Logiciel du magasin", portail_mutuelle: "🏥 Plateforme tiers payant / mutuelle",
  verrier: "🔬 Site de commande verrier", autre: "🔗 Autre (Gmail, fournisseur…)",
};

export default async function AccesPage({ searchParams }: { searchParams: Promise<{ onglet?: string }> }) {
  const { onglet: ongletDemande } = await searchParams;
  const { supabase, user } = await requireUser();
  const [{ data: acces }, { data: m }] = await Promise.all([
    supabase.from("acces").select("id, nom, type, url, identifiant, consignes, interface").order("type").order("nom"),
    supabase.from("magasins").select("parametres, robot").maybeSingle(),
  ]);
  const local = m?.robot === "local";
  // Mot de passe enregistré ? (la colonne chiffrée n'est pas lisible par l'opticien : le serveur répond oui / non)
  const { data: mdp } = await createAdminClient().from("acces").select("id, mot_de_passe_chiffre").eq("owner_id", user.id);
  const aMdp = new Set((mdp ?? []).filter((x) => x.mot_de_passe_chiffre).map((x) => x.id as string));
  const estCompte = (a: { id: string; identifiant: string | null }) => !!a.identifiant || aMdp.has(a.id);
  const comptes = (acces ?? []).filter(estCompte);
  const favoris = (acces ?? []).filter((a) => !estCompte(a));
  const onglet = ongletDemande === "favoris" ? "favoris" : "comptes";
  const liste = onglet === "favoris" ? favoris : comptes;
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

      <section className="card stack">
        {/* Deux onglets : comptes (identifiant + mot de passe) et favoris (adresse seule) */}
        <div className="bascule" role="tablist">
          <Link href="/espace/acces?onglet=comptes" className={onglet === "comptes" ? "actif" : ""} role="tab">🔑 Mots de passe ({comptes.length})</Link>
          <Link href="/espace/acces?onglet=favoris" className={onglet === "favoris" ? "actif" : ""} role="tab">⭐ Favoris ({favoris.length})</Link>
        </div>
        {/* Cases à cocher reliées au formulaire de suppression groupée (attribut form) */}
        <form id="suppression-groupee" action={supprimerAccesCoches} />
        {liste.map((a) => (
          <div key={a.id} className="lecon stack">
            <div className="row between">
              <label className="row choix">
                <input type="checkbox" name="ids" value={a.id} form="suppression-groupee" aria-label={`Sélectionner ${a.nom}`} />
                <span>{TYPES[a.type] ?? a.type} — <strong>{a.nom}</strong>{" "}
                  {a.identifiant || aMdp.has(a.id) ? <span className="badge etape-paye">🔑 Compte</span> : <span className="badge etape-devis">⭐ Favori · adresse seule</span>}
                  {a.interface && <span className="badge etape-commande">{INTERFACES[a.interface]}</span>}<br />
                  <span className="muted">{a.url}{a.identifiant && ` · ${a.identifiant}`}{aMdp.has(a.id) ? " · 🔒 mot de passe enregistré" : ""}</span>
                  {a.consignes && !a.consignes.startsWith("⭐") && <><br /><span className="muted pre">📚 {a.consignes}</span></>}
                </span>
              </label>
              <form action={supprimerAcces.bind(null, a.id)}><button className="secondary">Supprimer</button></form>
            </div>
            <details>
              <summary className="muted">✏️ Modifier</summary>
              <form action={modifierAcces} className="stack">
                <input type="hidden" name="id" value={a.id} />
                <div className="row">
                  <label>Nom<input name="nom" defaultValue={a.nom} required /></label>
                  <label>Type<select name="type" defaultValue={a.type}>{Object.entries(TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
                  <label>Catégorie de mot de passe<select name="interface" defaultValue={a.interface ? String(a.interface) : ""}>
                    <option value="">—</option>{Object.entries(INTERFACES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select></label>
                </div>
                <label>Adresse du site<input name="url" type="url" defaultValue={a.url} required /></label>
                <div className="row">
                  <label>Identifiant<input name="identifiant" defaultValue={a.identifiant ?? ""} autoComplete="off" /></label>
                  <label>Nouveau mot de passe <span className="muted">(vide = inchangé)</span>
                    <input name="mot_de_passe" type="password" autoComplete="new-password" />
                  </label>
                </div>
                {aMdp.has(a.id) && <label className="row choix muted"><input type="checkbox" name="effacer_mdp" /> Effacer le mot de passe enregistré</label>}
                <label>Consignes pour l'assistant<textarea name="consignes" rows={2} defaultValue={a.consignes ?? ""} /></label>
                <button>Enregistrer les modifications</button>
              </form>
            </details>
          </div>
        ))}
        {!liste.length && <p className="muted">{onglet === "favoris" ? "Aucun favori : importez le fichier des favoris de Chrome ci-dessous." : "Aucun compte enregistré."}</p>}
        {!!liste.length && <button form="suppression-groupee" className="secondary">🗑️ Supprimer les sites cochés</button>}
      </section>

      <ImportChrome />

      <section className="card">
        <h2>Ajouter un site</h2>
        <form action={ajouterAcces} className="stack">
          <label>Type<select name="type">{Object.entries(TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label>Nom (ex. MyEasy, Almerys, Novacel, Gmail)<input name="nom" required /></label>
          <label>Catégorie de mot de passe <span className="muted">(logiciel à deux connexions, comme MyEasy)</span>
            <select name="interface" defaultValue=""><option value="">—</option>{Object.entries(INTERFACES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </label>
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
