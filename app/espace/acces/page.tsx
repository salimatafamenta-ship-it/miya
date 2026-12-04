import { IconeMetier } from "@/components/IconeMetier";
import { ArrowLeft, ArrowRight, Pencil } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CATEGORIES, LIBELLE_TYPE } from "@/lib/categories-acces";
import { ajouterAcces, choisirRobot, modifierAcces, supprimerAcces, supprimerAccesCoches } from "../actions";
import { ImportChrome } from "./ImportChrome";
import { VoirMotDePasse } from "./VoirMotDePasse";

const INTERFACES: Record<string, string> = { "1": "Interface 1 · magasin", "2": "Interface 2 · utilisateur" };
const PAR_PAGE = 20;
const PAR_CARTE = 8;

type Params = {
  vue?: string; affichage?: string; q?: string; type?: string; etat?: string; page?: string;
  ok?: string; erreur?: string; ajouter?: string;
};

/** Sites et accès : rangés par cartes (catégories) ou en liste, avec recherche et filtres. */
export default async function AccesPage({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const vue = sp.vue === "liste" ? "liste" : "cartes";
  const affichage = sp.affichage === "comptes" || sp.affichage === "favoris" ? sp.affichage : "tout";
  const q = sp.q ?? "", filtreType = sp.type ?? "", etat = sp.etat ?? "";
  const { supabase, user } = await requireUser();
  const [{ data: acces }, { data: m }] = await Promise.all([
    supabase.from("acces").select("id, nom, type, url, identifiant, consignes, interface").order("nom"),
    supabase.from("magasins").select("parametres, robot").maybeSingle(),
  ]);
  const local = m?.robot === "local";
  // Mot de passe enregistré ? (la colonne chiffrée n'est pas lisible par l'opticien : le serveur répond oui / non)
  const { data: mdp } = await createAdminClient().from("acces").select("id, mot_de_passe_chiffre").eq("owner_id", user.id);
  const aMdp = new Set((mdp ?? []).filter((x) => x.mot_de_passe_chiffre).map((x) => x.id as string));
  const estCompte = (a: { id: string; identifiant: string | null }) => !!a.identifiant || aMdp.has(a.id);
  const tous = acces ?? [];
  const nbComptes = tous.filter(estCompte).length;

  // Mêmes filtres pour les deux vues : mots de passe / favoris, recherche, type, état du mot de passe
  const cherche = q.trim().toLowerCase();
  const trouves = tous
    .filter((a) => affichage === "tout" || (affichage === "comptes" ? estCompte(a) : !estCompte(a)))
    .filter((a) => !cherche || [a.nom, a.url, a.identifiant ?? ""].some((x) => x.toLowerCase().includes(cherche)))
    .filter((a) => !filtreType || a.type === filtreType)
    .filter((a) => !etat || (etat === "sans_mdp" ? !aMdp.has(a.id) : aMdp.has(a.id)));

  const params = { vue, affichage, ...(q ? { q } : {}), ...(filtreType ? { type: filtreType } : {}), ...(etat ? { etat } : {}) };
  const lien = (p: Record<string, string>) => `/espace/acces?${new URLSearchParams({ ...params, ...p })}`;
  const pages = Math.max(1, Math.ceil(trouves.length / PAR_PAGE));
  const page = Math.min(pages, Math.max(1, Number(sp.page) || 1));
  const liste = trouves.slice((page - 1) * PAR_PAGE, page * PAR_PAGE);
  const ici = lien(vue === "liste" ? { page: String(page) } : {});

  const p = (m?.parametres ?? {}) as Record<string, unknown>;
  const attendus = [
    ...(p.logiciel ? [`${p.logiciel} (logiciel)`] : []),
    ...((p.plateformes as string[] | undefined) ?? []),
    ...((p.verriers as string[] | undefined) ?? []),
  ].filter((n) => !tous.some((a) => n.toLowerCase().includes(a.nom.toLowerCase())));

  const badges = (a: (typeof tous)[number]) => (
    <>
      {estCompte(a) ? <span className="chip succes">{aMdp.has(a.id) ? "Compte · mot de passe" : "Compte"}</span> : <span className="chip">Favori</span>}
      {a.interface && <span className="chip">{INTERFACES[a.interface]}</span>}
    </>
  );

  return (
    <div className="stack-lg">
      <h1>Sites et accès</h1>

      {!!attendus.length && <p className="warn">D'après votre questionnaire, il manque encore : {attendus.join(", ")}.</p>}
      {sp.ok && <p className="info" role="status">Modification enregistrée.</p>}
      {sp.erreur && <p className="error" role="alert">{sp.erreur === "adresse" ? "L'adresse doit commencer par https://" : "La modification n'a pas pu être enregistrée, réessayez."}</p>}

      {/* Barre d'affichage : vue, mots de passe / favoris, recherche et filtres */}
      <section className="card stack barre-sites">
        <div className="row between">
          <div className="bascule" role="tablist" aria-label="Vue">
            <Link href={lien({ vue: "cartes" })} className={vue === "cartes" ? "actif" : ""}>Cartes</Link>
            <Link href={lien({ vue: "liste" })} className={vue === "liste" ? "actif" : ""}>Liste</Link>
          </div>
          <div className="bascule" role="tablist" aria-label="Afficher">
            <Link href={lien({ affichage: "tout" })} className={affichage === "tout" ? "actif" : ""}>Tout ({tous.length})</Link>
            <Link href={lien({ affichage: "comptes" })} className={affichage === "comptes" ? "actif" : ""}>Mots de passe ({nbComptes})</Link>
            <Link href={lien({ affichage: "favoris" })} className={affichage === "favoris" ? "actif" : ""}>Favoris ({tous.length - nbComptes})</Link>
          </div>
        </div>
        <form className="row" action="/espace/acces">
          <input type="hidden" name="vue" value={vue} />
          <input type="hidden" name="affichage" value={affichage} />
          <input name="q" defaultValue={q} placeholder="Rechercher un site, une adresse, un identifiant…" style={{ flex: 1, minWidth: 200 }} aria-label="Rechercher" />
          <select name="type" defaultValue={filtreType} aria-label="Filtrer par catégorie">
            <option value="">Toutes les catégories</option>
            {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.titre}</option>)}
          </select>
          <select name="etat" defaultValue={etat} aria-label="Filtrer par mot de passe">
            <option value="">Avec ou sans mot de passe</option>
            <option value="avec_mdp">Avec mot de passe</option>
            <option value="sans_mdp">Sans mot de passe</option>
          </select>
          <button className="secondary">Filtrer</button>
          {(q || filtreType || etat) && <Link href={`/espace/acces?vue=${vue}&affichage=${affichage}`} className="btn secondary">Tout afficher</Link>}
        </form>
        <p className="muted">{trouves.length} site(s){q ? ` pour « ${q} »` : ""}</p>
      </section>

      {vue === "cartes" ? (
        <div className="cartes-sites">
          {CATEGORIES.filter((c) => !filtreType || c.id === filtreType).map((c) => {
            const sites = trouves.filter((a) => a.type === c.id);
            return (
              <section key={c.id} className="card carte-site stack">
                <div className="row between">
                  <h2 className="titre-icone"><IconeMetier nom={c.icone} />{c.titre}</h2>
                  <span className="chip">{sites.length}</span>
                </div>
                <p className="muted">{c.aide}</p>
                <ul className="sites-carte">
                  {sites.slice(0, PAR_CARTE).map((a) => (
                    <li key={a.id} className="row between">
                      <span><strong>{a.nom}</strong> {badges(a)}</span>
                      <Link href={`${lien({ vue: "liste", type: c.id, q: a.nom })}#site-${a.id}`} className="link" aria-label={`Modifier ${a.nom}`}><Pencil size={16} strokeWidth={1.75} aria-hidden /></Link>
                    </li>
                  ))}
                  {!sites.length && <li className="muted">Aucun site.</li>}
                </ul>
                <div className="row between">
                  {sites.length > PAR_CARTE
                    ? <Link href={lien({ vue: "liste", type: c.id })} className="link">Voir les {sites.length}</Link>
                    : <span />}
                  <Link href={`/espace/acces?ajouter=${c.id}#ajouter`} className="btn secondary">+ Ajouter</Link>
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <section className="card stack">
          {/* Cases à cocher reliées au formulaire de suppression groupée (attribut form) */}
          <form id="suppression-groupee" action={supprimerAccesCoches} />
          {liste.map((a) => (
            <div key={a.id} id={`site-${a.id}`} className="ligne-site">
              <div className="row between">
                <label className="row choix">
                  <input type="checkbox" name="ids" value={a.id} form="suppression-groupee" aria-label={`Sélectionner ${a.nom}`} />
                  <span>{LIBELLE_TYPE[a.type] ?? a.type} — <strong>{a.nom}</strong> {badges(a)}<br />
                    <span className="muted">{a.url}{a.identifiant && ` · ${a.identifiant}`}{aMdp.has(a.id) ? " · mot de passe enregistré " : ""}</span>
                    {aMdp.has(a.id) && <VoirMotDePasse id={a.id} />}
                    {a.consignes && !a.consignes.startsWith("⭐") && <><br /><span className="muted pre">{a.consignes}</span></>}
                  </span>
                </label>
                <form action={supprimerAcces.bind(null, a.id)}><button className="secondary">Supprimer</button></form>
              </div>
              <details open={!!q && liste.length === 1}>
                <summary className="muted">Modifier</summary>
                <form action={modifierAcces} className="stack">
                  <input type="hidden" name="id" value={a.id} />
                  <input type="hidden" name="retour" value={ici} />
                  <div className="row">
                    <label>Nom<input name="nom" defaultValue={a.nom} required /></label>
                    <label>Catégorie<select name="type" defaultValue={a.type}>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.titre}</option>)}</select></label>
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
                  <label>Consignes pour l'assistant<textarea name="consignes" rows={2} defaultValue={a.consignes?.startsWith("⭐") ? "" : a.consignes ?? ""} /></label>
                  <button>Enregistrer les modifications</button>
                </form>
              </details>
            </div>
          ))}
          {!liste.length && <p className="muted">Aucun site ne correspond.</p>}
          <div className="row between">
            {!!liste.length && <button form="suppression-groupee" className="secondary">Supprimer les sites cochés</button>}
            {pages > 1 && (
              <span className="row">
                {page > 1 && <Link href={lien({ page: String(page - 1) })} className="btn secondary"><ArrowLeft size={18} strokeWidth={1.75} aria-hidden />Précédents</Link>}
                <span className="muted">{page} / {pages}</span>
                {page < pages && <Link href={lien({ page: String(page + 1) })} className="btn secondary">Suivants<ArrowRight size={18} strokeWidth={1.75} aria-hidden /></Link>}
              </span>
            )}
          </div>
        </section>
      )}

      <div className="grid-2">
        <section className="card" id="ajouter">
          <h2>Ajouter un site</h2>
          <form action={ajouterAcces} className="stack">
            <label>Catégorie<select name="type" defaultValue={sp.ajouter ?? "logiciel"}>
              {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.titre}</option>)}
            </select></label>
            <label>Nom (ex. MyEasy, Essilor, Almerys, Gmail)<input name="nom" required autoFocus={!!sp.ajouter} /></label>
            <label>Catégorie de mot de passe <span className="muted">(logiciel à deux connexions, comme MyEasy)</span>
              <select name="interface" defaultValue=""><option value="">—</option>{Object.entries(INTERFACES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </label>
            <label>Adresse du site<input name="url" type="url" placeholder="https://…" required /></label>
            <label>Identifiant {local && <span className="muted">(facultatif : Chrome le connaît peut-être)</span>}
              <input name="identifiant" autoComplete="off" />
            </label>
            <label>Mot de passe {local && <span className="muted">(facultatif)</span>}
              <input name="mot_de_passe" type="password" autoComplete="new-password" />
            </label>
            <label>Consignes pour l'assistant (facultatif)
              <textarea name="consignes" rows={2} placeholder="ex. Menu « Facturation » > « Nouvelle facture tiers payant »" />
            </label>
            <button>Enregistrer le site</button>
          </form>
        </section>

        <ImportChrome existants={tous.map((a) => ({
          id: a.id, nom: a.nom, identifiant: a.identifiant ?? "", aMdp: aMdp.has(a.id),
          hote: (() => { try { return new URL(a.url).hostname.replace(/^www\./, ""); } catch { return a.url; } })(),
        }))} />
      </div>

      <section className="card stack">
        <h2>Où travaille l'assistant ?</h2>
        <div className="row">
          <form action={choisirRobot.bind(null, "local")}>
            <button className={local ? "" : "secondary"}>Dans Chrome, sur le PC du magasin</button>
          </form>
          <form action={choisirRobot.bind(null, "cloud")}>
            <button className={!local ? "" : "secondary"}>Sur le serveur</button>
          </form>
        </div>
        <p className="muted">
          {local
            ? "Recommandé : l'assistant travaille dans Google Chrome sur le PC du magasin (réseau du magasin). Il utilise les identifiants enregistrés ici, ou ceux que Chrome connaît déjà."
            : "L'assistant travaille sur un serveur, même PC éteint. Il a besoin de l'identifiant et du mot de passe de chaque site (chiffrés, jamais réaffichés ni montrés à l'IA)."}
        </p>
      </section>
    </div>
  );
}
