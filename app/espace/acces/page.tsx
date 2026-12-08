import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import { IconeMetier } from "@/components/IconeMetier";
import { ArrowLeft, ArrowRight, CircleCheck, Download, Pencil, Plus, Search, Settings, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CATEGORIES, LIBELLE_TYPE } from "@/lib/categories-acces";
import { cleSiteNormalisee } from "@/lib/sites";
import { ajouterAcces, choisirRobot, modifierAcces, supprimerAcces, supprimerAccesCoches } from "../actions";
import { ImportChrome } from "./ImportChrome";
import { VoirMotDePasse } from "./VoirMotDePasse";
import { FenetreAcces } from "./FenetreAcces";

const INTERFACES: Record<string, string> = { "1": "Accès magasin (partagé)", "2": "Accès personnel" };
const PAR_PAGE = 20;
const PAR_CARTE = 8;

type Params = {
  vue?: string; affichage?: string; q?: string; type?: string; etat?: string; page?: string;
  ok?: string; erreur?: string; ajouter?: string; section?: string; modifier?: string;
};

/** Sites et accès : rangés par cartes (catégories) ou en liste, avec recherche et filtres. */
export default async function AccesPage({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const section = sp.modifier ? "modifier" : sp.ajouter ? "ajouter" : ["ajouter","importer","robot"].includes(sp.section ?? "") ? sp.section : "sites";
  const vue = sp.vue === "liste" ? "liste" : "cartes";
  const affichage = sp.affichage === "comptes" || sp.affichage === "favoris" ? sp.affichage : "tout";
  const q = sp.q ?? "", filtreType = sp.type ?? "", etat = sp.etat ?? "";
  const { supabase, user } = await requireUser();
  const [{ data: acces }, { data: m }] = await Promise.all([
    supabase.from("acces").select("id, nom, type, url, identifiant, consignes, interface").order("nom"),
    supabase.from("magasins").select("parametres, robot").maybeSingle(),
  ]);
  const local = m?.robot === "local";
  // Consignes de navigation : réservées à la créatrice de Miya (non affichées ni modifiables par le magasin)
  const createur = user.app_metadata?.role === "admin";
  // Mot de passe enregistré ? (la colonne chiffrée n'est pas lisible par l'opticien : le serveur répond oui / non)
  const { data: mdp } = await createAdminClient().from("acces").select("id, mot_de_passe_chiffre").eq("owner_id", user.id);
  const aMdp = new Set((mdp ?? []).filter((x) => x.mot_de_passe_chiffre).map((x) => x.id as string));
  const estCompte = (a: { id: string; identifiant: string | null }) => !!a.identifiant || aMdp.has(a.id);
  const tous = acces ?? [];
  const nbComptes = tous.filter(estCompte).length;
  const groupesDoublons = [...tous.reduce((m, a) => {
    const cle = cleSiteNormalisee(a.nom, a.url);
    const l = m.get(cle) ?? [];
    l.push(a);
    m.set(cle, l);
    return m;
  }, new Map<string, (typeof tous)>()).values()].filter((g) => g.length > 1);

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
  const dialogue = (p:Record<string,string>) => lien({...p,...(vue==="liste"?{page:String(page)}:{})});
  const siteModifie=tous.find(a=>a.id===sp.modifier);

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
    <div className="page acces-page">
      <header className="page-tete">
        <div>
          <h1>Sites et accès</h1>
          <p className="page-sous">Les sites où Miya travaille pour vous : logiciel, plateformes, verriers, messagerie. Les mots de passe sont chiffrés et jamais montrés à l&apos;IA.</p>
        </div>
        <div className="actions-ligne acces-actions">
          <Link href="/espace/documentation" className="btn secondaire">Bibliothèque documentaire</Link>
          <Link href={dialogue({section:"importer"})} scroll={false} aria-haspopup="dialog" className="btn secondaire"><Download size={18} strokeWidth={1.75} aria-hidden/>Importer</Link>
          <Link href={dialogue({section:"ajouter"})} scroll={false} aria-haspopup="dialog" className="btn primaire"><Plus size={20} strokeWidth={1.75} aria-hidden/>Ajouter un site</Link>
        </div>
      </header>

      {!!attendus.length && <p className="notice attention"><TriangleAlert size={20} strokeWidth={1.75} aria-hidden /><span className="notice-texte">D&apos;après votre questionnaire, il manque encore : {attendus.join(", ")}.</span></p>}
      {sp.ok && <p className="notice succes" role="status"><CircleCheck size={20} strokeWidth={1.75} aria-hidden /><span className="notice-texte">Modification enregistrée.</span></p>}
      {sp.erreur && <p className="error" role="alert">{sp.erreur === "adresse" ? "L'adresse doit commencer par https://" : "La modification n'a pas pu être enregistrée, réessayez."}</p>}

      <section className="carte acces-mode">
        <div className="acces-mode-info"><Settings size={22} strokeWidth={1.75} aria-hidden/><div><strong>Lieu de travail de Miya</strong><p>{local?"Chrome · PC du magasin":"Serveur"}</p></div></div>
        <div className="actions-ligne">
          <Link href="/espace/robot" className="btn fantome petit">Paramètres Robots</Link>
          <Link href={dialogue({section:"robot"})} scroll={false} aria-haspopup="dialog" className="btn secondaire">Configurer</Link>
        </div>
      </section>
      {groupesDoublons.length > 0 && (
        <details className="depliable">
          <summary><strong>{groupesDoublons.length} groupe{groupesDoublons.length > 1 ? "s" : ""} de doublons détecté{groupesDoublons.length > 1 ? "s" : ""}</strong> <span className="muted">(imports Chrome)</span></summary>
          <div className="depliable-corps stack">
            <p className="muted">Les doublons sont masqués automatiquement dans vos listes de formation, mais vous pouvez nettoyer ceux dont vous n’avez plus besoin :</p>
            <ul className="lignes">
              {groupesDoublons.slice(0, 12).map((g, idx) => (
                <li key={idx} className="row between">
                  <span>{g.map((x) => x.nom).join(" · ")}</span>
                  <Link href={lien({ vue: "liste", q: g[0].nom.split(/\s+/)[0] })} className="btn fantome petit">Voir en liste pour nettoyer</Link>
                </li>
              ))}
            </ul>
          </div>
        </details>
      )}
      <section className="filtres-sites acces-filtres">
        <div className="section-tete">
          <div className="segment" role="group" aria-label="Vue">
            <Link href={lien({ vue: "cartes" })} aria-current={vue === "cartes" ? "true" : undefined}>Cartes</Link>
            <Link href={lien({ vue: "liste" })} aria-current={vue === "liste" ? "true" : undefined}>Liste</Link>
          </div>
          <div className="segment" role="group" aria-label="Afficher">
            <Link href={lien({ affichage: "tout" })} aria-current={affichage === "tout" ? "true" : undefined}>Tout ({tous.length})</Link>
            <Link href={lien({ affichage: "comptes" })} aria-current={affichage === "comptes" ? "true" : undefined}>Comptes ({nbComptes})</Link>
            <Link href={lien({ affichage: "favoris" })} aria-current={affichage === "favoris" ? "true" : undefined}>Favoris ({tous.length - nbComptes})</Link>
          </div>
        </div>
        <form className="recherche-ligne" action="/espace/acces">
          <input type="hidden" name="vue" value={vue} />
          <input type="hidden" name="affichage" value={affichage} />
          <label className="champ-recherche"><Search size={20} strokeWidth={1.75} aria-hidden /><input name="q" defaultValue={q} placeholder="Site, adresse ou identifiant" aria-label="Rechercher" /></label>
          <select name="type" defaultValue={filtreType} aria-label="Filtrer par catégorie">
            <option value="">Toutes les catégories</option>
            {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.titre}</option>)}
          </select>
          <select name="etat" defaultValue={etat} aria-label="Filtrer par mot de passe">
            <option value="">Avec ou sans mot de passe</option>
            <option value="avec_mdp">Avec mot de passe</option>
            <option value="sans_mdp">Sans mot de passe</option>
          </select>
          <button className="btn secondaire"><Search size={18} strokeWidth={1.75} aria-hidden />Filtrer</button>
          {(q || filtreType || etat) && <Link href={`/espace/acces?vue=${vue}&affichage=${affichage}`} className="btn fantome">Tout afficher</Link>}
        </form>
        <p className="page-sous">{trouves.length} site{trouves.length > 1 ? "s" : ""}{q ? ` pour « ${q} »` : ""}</p>
      </section>

      {vue === "cartes" ? (
        <div className="acces-categories">
          {CATEGORIES.filter((c) => (!filtreType || c.id === filtreType) && (filtreType || trouves.some(a=>a.type===c.id))).map((c) => {
            const sites = trouves.filter((a) => a.type === c.id);
            return (
              <section key={c.id} className="carte-action carte-site">
                <div className="section-tete">
                  <h2 className="titre-icone titre-carte"><IconeMetier nom={c.icone} />{c.titre}</h2>
                  <span className="chip">{sites.length}</span>
                </div>
                <p className="muted">{c.aide}</p>
                <ul className="sites-carte">
                  {sites.slice(0, PAR_CARTE).map((a) => (
                    <li key={a.id} className="row between">
                      <span className="acces-site-identite"><strong><Link href={`/espace/acces/${a.id}`}>{a.nom}</Link></strong><span className="acces-site-badges">{badges(a)}</span></span>
                      <Link href={dialogue({modifier:a.id})} scroll={false} aria-haspopup="dialog" className="icone-btn acces-modifier" aria-label={`Modifier ${a.nom}`}><Pencil size={16} strokeWidth={1.75} aria-hidden /></Link>
                    </li>
                  ))}
                  {!sites.length && <li className="muted">Aucun site.</li>}
                </ul>
                <div className="row between">
                  {sites.length > 0 ? <Link href={lien({ vue: "liste", type: c.id })} className="btn fantome petit">Voir {sites.length} site{sites.length>1?"s":""}</Link> : <span />}
                  <Link href={dialogue({ajouter:c.id})} scroll={false} aria-haspopup="dialog" className="btn secondaire petit"><Plus size={16} strokeWidth={1.75} aria-hidden />Ajouter</Link>
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <section className="carte acces-liste">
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
                    {createur && a.consignes && !a.consignes.startsWith("⭐") && <><br /><span className="muted pre">{a.consignes}</span></>}
                  </span>
                </label>
                <BoutonConfirmer action={supprimerAcces.bind(null, a.id)} className="btn fantome petit" message={`Supprimer « ${a.nom} » de vos accès ?`}>Supprimer</BoutonConfirmer>
              </div>
              <div className="actions-ligne"><Link href={`/espace/acces/${a.id}`} className="btn secondaire petit">Fiche plateforme</Link><Link href={dialogue({modifier:a.id})} scroll={false} aria-haspopup="dialog" className="btn secondaire petit"><Pencil size={16} strokeWidth={1.75} aria-hidden/>Modifier</Link></div>
            </div>
          ))}
          {!liste.length && <p className="muted">Aucun site ne correspond.</p>}
          <div className="row between">
            {!!liste.length && <button form="suppression-groupee" className="btn secondaire">Supprimer les sites cochés</button>}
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

      {vue==="cartes" && !q && !filtreType && !etat && affichage==="tout" && CATEGORIES.some(c=>!tous.some(a=>a.type===c.id)) && <section className="carte acces-categories-vides"><h2>Autres catégories</h2><div className="acces-categories-liens">{CATEGORIES.filter(c=>!tous.some(a=>a.type===c.id)).map(c=><Link key={c.id} href={dialogue({ajouter:c.id})} scroll={false} aria-haspopup="dialog" className="btn secondaire"><IconeMetier nom={c.icone}/>{c.titre}<Plus size={16} strokeWidth={1.75} aria-hidden/></Link>)}</div></section>}
      {vue==="cartes" && !trouves.length && <p className="muted">Aucun site ne correspond à ces filtres.</p>}
      {section==="modifier" && siteModifie && (()=>{const a=siteModifie;return <FenetreAcces key={a.id} titre={`Modifier ${a.nom}`} retour={ici} action={modifierAcces} bouton="Enregistrer les modifications">
                  <input type="hidden" name="id" value={a.id} />
                  <input type="hidden" name="retour" value={ici} />
                  <div className="row">
                    <label>Nom<input name="nom" defaultValue={a.nom} required /></label>
                    <label>Catégorie<select name="type" defaultValue={a.type}>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.titre}</option>)}</select></label>
                    <label>Interface de connexion<select name="interface" defaultValue={a.interface ? String(a.interface) : ""}>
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
                  {createur && <label>Consignes pour l'assistant<textarea name="consignes" rows={2} defaultValue={a.consignes?.startsWith("⭐") ? "" : a.consignes ?? ""} /></label>}
                  
                </FenetreAcces>;})()}
      {section==="ajouter" && <FenetreAcces key="ajouter" titre="Ajouter un site" retour={ici} action={ajouterAcces} bouton="Enregistrer le site">
            <label>Catégorie<select name="type" defaultValue={sp.ajouter ?? "logiciel"}>
              {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.titre}</option>)}
            </select></label>
            <label>Nom du site<input name="nom" placeholder="MyEasy, Essilor, Almerys…" required /></label>
            <label>Interface de connexion <span className="muted">(logiciel à deux connexions, comme MyEasy)</span>
              <select name="interface" defaultValue=""><option value="">—</option>{Object.entries(INTERFACES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </label>
            <label>Adresse du site<input name="url" type="url" placeholder="https://…" required /></label>
            <label>Identifiant {local && <span className="muted">(facultatif : Chrome le connaît peut-être)</span>}
              <input name="identifiant" autoComplete="off" />
            </label>
            <label>Mot de passe {local && <span className="muted">(facultatif)</span>}
              <input name="mot_de_passe" type="password" autoComplete="new-password" />
            </label>
            {createur && <label>Consignes pour l'assistant (facultatif)
              <textarea name="consignes" rows={2} placeholder="ex. Menu « Facturation » > « Nouvelle facture tiers payant »" />
            </label>}
      </FenetreAcces>}
      {section==="importer" && <FenetreAcces key="importer" titre="Importer des sites" retour={ici} large><ImportChrome existants={tous.map((a) => ({
          id: a.id, nom: a.nom, identifiant: a.identifiant ?? "", aMdp: aMdp.has(a.id),
          hote: (() => { try { return new URL(a.url).hostname.replace(/^www\./, ""); } catch { return a.url; } })(),
        }))} /></FenetreAcces>}

      {section==="robot" && <FenetreAcces key="robot" titre="Où travaille Miya ?" retour={ici}><div className="acces-robot stack">
        <div className="actions-ligne" role="group" aria-label="Lieu de travail de l'assistant">
          <form action={choisirRobot.bind(null, "local")}>
            <button className={`btn ${local ? "primaire" : "secondaire"}`} aria-pressed={local}>Dans Chrome, sur le PC du magasin</button>
          </form>
          <form action={choisirRobot.bind(null, "cloud")}>
            <button className={`btn ${!local ? "primaire" : "secondaire"}`} aria-pressed={!local}>Sur le serveur</button>
          </form>
        </div>
        <p className="muted">
          {local
            ? "Recommandé : l'assistant travaille dans Google Chrome sur le PC du magasin (réseau du magasin). Il utilise les identifiants enregistrés ici, ou ceux que Chrome connaît déjà."
            : "L'assistant travaille sur un serveur, même PC éteint. Il a besoin de l'identifiant et du mot de passe de chaque site (chiffrés et jamais montrés à l'IA)."}
        </p>
      </div></FenetreAcces>}
    </div>
  );
}
