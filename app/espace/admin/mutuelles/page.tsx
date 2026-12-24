import Link from "next/link";
import { ChevronRight, Eye, EyeOff, Plus, Sparkles, Trash2 } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import { CATEGORIES_REGLE, suggererEntree, type CategorieRegle } from "@/lib/mutuelles";
import { EXCLUS_PREREMPLISSAGE } from "@/lib/mutuelles-preremplissage";
import { ChampsRegle, ChoixCibles, nomsDe } from "@/app/espace/mutuelles/Cibles";
import {
  enregistrerEntreeCommune, enregistrerRegleCommune, preremplirCatalogue, publierEntreeCommune, publierRegleCommune,
  enregistrerConsignesAcces, preremplirCartesLookOptique, rattacherAuCatalogue, supprimerEntreeCommune, supprimerRegleCommune, toutPublier,
} from "@/app/espace/mutuelles/actions";
import { ProcessPartages } from "./ProcessPartages";
import { carteRemplie, reponsesDeBase, type Carte, type Process } from "@/lib/cartes-plateformes";

type Entree = { id: string; nom: string; url: string; domaines: string[]; note: string; a_verifier: boolean; publie: boolean };
type RegleC = { id: string; titre: string; texte: string; categorie: CategorieRegle; version: number; publie: boolean };

/** Créateur : catalogue commun des mutuelles / plateformes et règles communes à tous les magasins. */
export default async function MutuellesCreateurPage() {
  const { user } = await requireUser();
  const db = createAdminClient();
  const [p, m, l, r, c, v] = await Promise.all([
    db.from("plateformes_tp").select("id, nom, url, domaines, note, a_verifier, publie").is("owner_id", null).order("nom"),
    db.from("mutuelles").select("id, nom, url, domaines, note, a_verifier, publie").is("owner_id", null).order("nom"),
    db.from("mutuelle_plateformes").select("mutuelle_id, plateforme_id"),
    db.from("regles_mutuelles").select("id, titre, texte, categorie, version, publie").is("owner_id", null).order("titre"),
    db.from("regle_cibles").select("regle_id, mutuelle_id, plateforme_id"),
    db.from("regles_mutuelles").select("origine_id, desactivee").not("origine_id", "is", null),
  ]);
  if (p.error || m.error || r.error) {
    return (
      <div className="page">
        <header className="page-tete"><div><h1>Mutuelles et règles communes</h1></div></header>
        <p className="carte">Cette fonction sera disponible dès que la mise à jour de la base de données aura été appliquée.</p>
      </div>
    );
  }
  const plateformes = (p.data ?? []) as Entree[];
  const mutuelles = (m.data ?? []) as Entree[];
  const liens = l.data ?? [];
  const regles = (r.data ?? []) as RegleC[];
  const cibles = c.data ?? [];
  const versions = v.data ?? [];
  const noms = new Map([...plateformes, ...mutuelles].map((x) => [x.id, x.nom]));
  const ciblesDe = (id: string) => ({
    mutuelles: cibles.filter((x) => x.regle_id === id && x.mutuelle_id).map((x) => x.mutuelle_id as string),
    plateformes: cibles.filter((x) => x.regle_id === id && x.plateforme_id).map((x) => x.plateforme_id as string),
  });
  // Lot 2 : l'existant (procédures, leçons, documentation) à rattacher au catalogue, une par une
  const [sf, le, docs, ac, ca, pr, autres] = await Promise.all([
    db.from("savoir_faire").select("id, titre, site, acces_id, plateforme_id, mutuelle_id").eq("owner_id", user.id).eq("statut", "valide").order("titre").limit(300),
    db.from("lecons").select("id, agent_id, texte, plateforme_id, mutuelle_id").eq("statut", "validee").like("agent_id", "robot:%").limit(300),
    db.from("documentation_plateforme").select("id, titre, plateforme, acces_id, plateforme_id, mutuelle_id").eq("owner_id", user.id).limit(300),
    db.from("acces").select("id, url").eq("owner_id", user.id),
    db.from("cartes_catalogue").select("id, plateforme_id, mutuelle_id, reponses, process_pec_id, process_facturation_id, consignes"),
    db.from("process_partages").select("id, nom, etape, mode, email, pieces, details").order("nom"),
    db.from("acces").select("id, nom, type, consignes").eq("owner_id", user.id).is("plateforme_id", null).is("mutuelle_id", null).order("nom"),
  ]);
  const cartesDispo = !ca.error && !pr.error;
  const cartes = (ca.data ?? []) as Carte[];
  const processListe = (pr.data ?? []) as Process[];
  const processParId = new Map(processListe.map((x) => [x.id, x]));
  const carteDe = (genre: "plateforme" | "mutuelle", id: string) => cartes.find((c) => (genre === "plateforme" ? c.plateforme_id : c.mutuelle_id) === id);
  const autresSites = ((autres.data ?? []) as { id: string; nom: string; type: string; consignes: string | null }[])
    .filter((a) => !/^[⭐🔎]/u.test(a.consignes?.trim() ?? ""));
  const urlAcces = new Map((ac.data ?? []).map((a) => [a.id as string, a.url as string]));
  type ARattacher = { id: string; titre: string; site: string; url: string | null; lien: string };
  const lienDe = (x: { plateforme_id: string | null; mutuelle_id: string | null }) => x.plateforme_id ? `p:${x.plateforme_id}` : x.mutuelle_id ? `m:${x.mutuelle_id}` : "";
  const aRattacher: { genre: "procedure" | "lecon" | "documentation"; titre: string; liste: ARattacher[]; disponible: boolean }[] = [
    { genre: "procedure", titre: "Procédures de navigation", disponible: !sf.error, liste: (sf.data ?? []).map((x) => ({ id: x.id, titre: x.titre, site: x.site ?? "", url: x.acces_id ? urlAcces.get(x.acces_id) ?? null : null, lien: lienDe(x) })) },
    { genre: "lecon", titre: "Leçons validées", disponible: !le.error, liste: (le.data ?? []).map((x) => ({ id: x.id, titre: x.texte, site: String(x.agent_id).replace(/^robot:/, ""), url: null, lien: lienDe(x) })) },
    { genre: "documentation", titre: "Documentation", disponible: !docs.error, liste: (docs.data ?? []).map((x) => ({ id: x.id, titre: x.titre, site: x.plateforme ?? "", url: x.acces_id ? urlAcces.get(x.acces_id) ?? null : null, lien: lienDe(x) })) },
  ];
  const brouillons = [...plateformes, ...mutuelles, ...regles].filter((x) => !x.publie).length;

  const ligneEntree = (genre: "plateforme" | "mutuelle", e: Entree) => {
    const lies = liens.filter((x) => genre === "mutuelle" ? x.mutuelle_id === e.id : x.plateforme_id === e.id)
      .map((x) => noms.get(genre === "mutuelle" ? x.plateforme_id : x.mutuelle_id)).filter(Boolean);
    return (
      <li key={e.id} className="mutuelles-ligne">
        <div className="row between">
          <span>
            <strong>{e.nom}</strong>{" "}
            <span className={`chip ${e.publie ? "" : "attention"}`}>{e.publie ? "Publiée" : "Brouillon"}</span>
            {e.a_verifier && <> <span className="chip attention">À vérifier</span></>}
            <br /><span className="muted">{e.domaines.join(", ") || "aucune adresse reconnue"}
              {genre === "mutuelle" ? ` · plateforme : ${lies.join(", ") || "à compléter"}` : lies.length ? ` · mutuelles : ${lies.join(", ")}` : ""}</span>
            {e.note && <><br /><span className="muted">{e.note}</span></>}
          </span>
          <span className="actions-ligne">
            {e.publie
              ? <BoutonConfirmer action={publierEntreeCommune.bind(null, genre, e.id, false)} className="btn secondaire petit"
                  message={`Retirer « ${e.nom} » du catalogue ? Elle ne sera plus proposée aux magasins. Sa fiche est gardée : vous pourrez la publier à nouveau.`}>
                  <EyeOff size={16} aria-hidden />Retirer
                </BoutonConfirmer>
              : <form action={publierEntreeCommune.bind(null, genre, e.id, true)}>
                  <button className="btn secondaire petit"><Eye size={16} aria-hidden />Publier</button>
                </form>}
            <BoutonConfirmer action={supprimerEntreeCommune.bind(null, genre, e.id)} className="btn fantome petit"
              message={`Supprimer « ${e.nom} » du catalogue commun ? Sa fiche, ses réponses et ses consignes seront effacées. C’est définitif. Les règles ne la ciblent plus. Les accès des magasins reliés sont gardés : ils perdent seulement ce lien.`}>
              <Trash2 size={16} aria-hidden />Supprimer
            </BoutonConfirmer>
          </span>
        </div>
        <details>
          <summary>Modifier</summary>
          <form action={enregistrerEntreeCommune.bind(null, genre, e.id)} className="stack">
            <FormEntree e={e} />
            {genre === "mutuelle" && <>
              <input type="hidden" name="plateformes_envoyees" value="1" />
              <fieldset><legend>Plateforme(s) qui gèrent son tiers payant</legend><div className="mutuelles-cases">
                {plateformes.map((x) => <label key={x.id} className="choix"><input type="checkbox" name="plateformes" value={x.id}
                  defaultChecked={liens.some((k) => k.mutuelle_id === e.id && k.plateforme_id === x.id)} />{x.nom}</label>)}
              </div></fieldset>
            </>}
            <button className="btn primaire petit">Enregistrer</button>
          </form>
        </details>
      </li>
    );
  };

  return (
    <div className="page">
      <header className="page-tete">
        <div>
          <h1>Mutuelles et plateformes</h1>
          <p className="page-sous">Une carte par plateforme ou mutuelle : ses habitudes de base, sa documentation et ce que Miya doit savoir pour naviguer dessus. Ce que vous remplissez ici vaut pour tous les magasins ; chacun le retrouve par défaut dans « Habitudes du magasin » et peut le modifier chez lui.</p>
        </div>
      </header>

      <section className="carte stack">
        <div className="row between">
          <p>{brouillons ? <><strong>{brouillons} élément(s) en brouillon</strong> : invisibles des magasins tant que vous ne les publiez pas.</> : "Tout est publié."}</p>
          <span className="actions-ligne">
            <form action={cartesDispo ? preremplirCartesLookOptique : preremplirCatalogue}>
              <button className="btn secondaire"><Sparkles size={18} aria-hidden />Reprendre la liste des sites du magasin pilote</button>
            </form>
            {brouillons > 0 && (
              <BoutonConfirmer action={toutPublier} className="btn primaire"
                message={`Publier les ${brouillons} élément(s) en brouillon ? Ils deviendront visibles de tous les magasins et Miya appliquera les règles publiées. Vérifiez d'abord les éléments « À vérifier ».`}>
                <Eye size={18} aria-hidden />Tout publier
              </BoutonConfirmer>
            )}
          </span>
        </div>
        <p className="muted">Ce bouton reprend seulement la liste des sites du magasin pilote : le nom de chaque plateforme ou mutuelle, son type et son adresse publique. Ses identifiants, ses consignes d&apos;accès, ses habitudes, ses réponses et ses notes ne sont jamais recopiés. Ce qui existe déjà ici n&apos;est jamais modifié ; les nouveaux sites arrivent en brouillon « à vérifier » et ne sont pas utilisables avant votre vérification.{cartesDispo ? " Vos propres accès qui ne sont reliés à rien sont aussi reliés aux sites du catalogue dont l'adresse correspond (seulement les vôtres, sans lire identifiants ni mots de passe)." : ""} Sites écartés car ce ne sont ni des mutuelles ni des plateformes : {EXCLUS_PREREMPLISSAGE.join(", ")}.</p>
      </section>

      <section className="carte stack" aria-labelledby="titre-cartes">
        <div className="section-tete"><h2 id="titre-cartes">Mutuelles et plateformes</h2>
          <span className="chip">{cartes.filter((c) => carteRemplie(c, processParId)).length} remplie(s) sur {plateformes.length + mutuelles.length}</span></div>
        {!cartesDispo ? <p className="muted">Disponible après la mise à jour de la base.</p> : <>
          <details>
            <summary><strong>Process partagés</strong> · {processListe.length} — décrits une fois, choisis pour plusieurs plateformes (ex. TP+ et SP Santé)</summary>
            <ProcessPartages process={processListe} />
          </details>
          {([["plateforme", "Plateformes de tiers payant", plateformes], ["mutuelle", "Mutuelles", mutuelles]] as const).map(([genre, titre, liste]) => (
            <div key={genre} className="stack">
              <h3>{titre}</h3>
              <div className="cartes-action">
                {liste.map((e) => {
                  const c = carteDe(genre, e.id);
                  const r = c ? reponsesDeBase(c, processParId) : {};
                  const remplie = carteRemplie(c, processParId);
                  return (
                    <Link key={e.id} href={`/espace/admin/mutuelles/carte/${genre}/${e.id}`} className="carte-action carte-sujet">
                      <div className="section-tete">
                        <h4>{e.nom}</h4>
                        <span className={`chip ${remplie ? "succes" : "attention"}`}>{remplie ? "Remplie" : "À remplir"}</span>
                      </div>
                      <ul className="reponses-sujet">
                        {r.canal && <li><small>Prise en charge</small>{r.canal}</li>}
                        {r.reglement && <li><small>Paiement</small>{r.reglement}</li>}
                        {!r.canal && !r.reglement && <li className="muted">Habitudes de base, documentation, apprentissage</li>}
                      </ul>
                      <span className="muted">{e.publie ? "Publiée" : "Brouillon (invisible des magasins)"}{c?.consignes?.trim() ? " · consignes de navigation" : ""} <ChevronRight size={14} aria-hidden /></span>
                    </Link>
                  );
                })}
                {!liste.length && <p className="muted">Aucune. Utilisez « Reprendre la liste des sites du magasin pilote » ou ajoutez-en une plus bas.</p>}
              </div>
            </div>
          ))}
        </>}
      </section>

      {autresSites.length > 0 && (
        <section className="carte stack">
          <div className="section-tete"><h2>Apprentissage Miya : autres sites</h2><span className="chip">{autresSites.length}</span></div>
          <p className="muted">Vos sites qui ne sont ni une plateforme ni une mutuelle (logiciel, verriers…) : ce que Miya doit savoir pour y naviguer. Les consignes ne sont plus modifiables dans « Sites et accès ».</p>
          <ul className="mutuelles-liste">
            {autresSites.map((a) => (
              <li key={a.id} className="mutuelles-ligne">
                <details>
                  <summary><strong>{a.nom}</strong> {a.consignes?.trim() ? <span className="chip succes">Consignes</span> : <span className="muted">aucune consigne</span>}</summary>
                  <form action={enregistrerConsignesAcces.bind(null, a.id)} className="stack">
                    <label>Consignes de navigation pour Miya<textarea name="consignes" rows={4} defaultValue={a.consignes ?? ""} placeholder="ex. Menu « Facturation » > « Nouvelle facture tiers payant »" /></label>
                    <button className="btn primaire petit">Enregistrer</button>
                  </form>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="carte stack">
        <div className="section-tete"><h2>Règles communes</h2><span className="chip">{regles.length}</span></div>
        <details open={!regles.length}>
          <summary className="btn secondaire petit"><Plus size={16} aria-hidden />Nouvelle règle</summary>
          <form action={enregistrerRegleCommune.bind(null, null)} className="stack">
            <ChampsRegle />
            <ChoixCibles mutuelles={mutuelles} plateformes={plateformes} />
            <button className="btn primaire">Enregistrer en brouillon</button>
          </form>
        </details>
        <ul className="mutuelles-liste">
          {regles.map((x) => {
            const cib = ciblesDe(x.id);
            const adaptees = versions.filter((k) => k.origine_id === x.id);
            return (
              <li key={x.id} className="mutuelles-ligne">
                <div className="row between">
                  <span>
                    <strong>{x.titre}</strong> <span className="chip">{CATEGORIES_REGLE[x.categorie] ?? x.categorie}</span>{" "}
                    <span className={`chip ${x.publie ? "" : "attention"}`}>{x.publie ? "Publiée" : "Brouillon"}</span>{" "}
                    <span className="muted">version {x.version}</span>
                    <br /><span className="muted">{nomsDe([...cib.plateformes, ...cib.mutuelles], noms)}</span>
                    {x.texte && <><br /><span className="pre">{x.texte}</span></>}
                    {adaptees.length > 0 && <><br /><span className="muted">{adaptees.filter((k) => !k.desactivee).length} magasin(s) l&apos;ont adaptée, {adaptees.filter((k) => k.desactivee).length} l&apos;ont désactivée.</span></>}
                  </span>
                  <span className="actions-ligne">
                    <form action={publierRegleCommune.bind(null, x.id, !x.publie)}>
                      <button className="btn secondaire petit">{x.publie ? <><EyeOff size={16} aria-hidden />Retirer</> : <><Eye size={16} aria-hidden />Publier</>}</button>
                    </form>
                    <BoutonConfirmer action={supprimerRegleCommune.bind(null, x.id)} className="btn fantome petit"
                      message={`Supprimer la règle commune « ${x.titre} » ? Les magasins qui l'ont adaptée gardent leur version comme règle à eux.`}>
                      <Trash2 size={16} aria-hidden />Supprimer
                    </BoutonConfirmer>
                  </span>
                </div>
                <details>
                  <summary>Modifier</summary>
                  <form action={enregistrerRegleCommune.bind(null, x.id)} className="stack">
                    <ChampsRegle titre={x.titre} texte={x.texte} categorie={x.categorie} />
                    <ChoixCibles mutuelles={mutuelles} plateformes={plateformes} mutuellesCochees={cib.mutuelles} plateformesCochees={cib.plateformes} />
                    <p className="muted">Si vous changez le texte, les magasins qui ont adapté cette règle sont prévenus et gardent leur version.</p>
                    <button className="btn primaire petit">Enregistrer</button>
                  </form>
                </details>
              </li>
            );
          })}
        </ul>
      </section>

      {([["plateforme", "Plateformes de tiers payant", plateformes], ["mutuelle", "Mutuelles", mutuelles]] as const).map(([genre, titre, liste]) => (
        <section key={genre} className="carte stack">
          <div className="section-tete"><h2>{titre}</h2><span className="chip">{liste.length}</span></div>
          <details>
            <summary className="btn secondaire petit"><Plus size={16} aria-hidden />Ajouter</summary>
            <form action={enregistrerEntreeCommune.bind(null, genre, null)} className="stack">
              <FormEntree />
              <button className="btn primaire petit">Ajouter en brouillon</button>
            </form>
          </details>
          <ul className="mutuelles-liste">{liste.map((e) => ligneEntree(genre, e))}</ul>
          {!liste.length && <p className="muted">Aucune entrée. Utilisez « Reprendre la liste des sites du magasin pilote » ou « Ajouter ».</p>}
        </section>
      ))}

      <section className="carte stack">
        <div className="section-tete"><h2>Ce que Miya a déjà appris : à rattacher au catalogue</h2></div>
        <p className="muted">Une procédure, une leçon ou une documentation rattachée à une plateforme sert à tous les magasins dont l&apos;accès est relié à cette plateforme, quel que soit le nom qu&apos;ils lui ont donné. Une proposition est faite d&apos;après l&apos;adresse ou le nom du site : rien n&apos;est rattaché tant que vous ne cliquez pas.</p>
        {aRattacher.map((bloc) => {
          const restants = bloc.liste.filter((x) => !x.lien).length;
          return (
            <details key={bloc.genre} open={restants > 0 && bloc.genre === "procedure"}>
              <summary><strong>{bloc.titre}</strong> · {bloc.liste.length - restants} rattachée(s), {restants} à rattacher</summary>
              {!bloc.disponible ? <p className="muted">Disponible après la mise à jour de la base.</p> : (
                <ul className="mutuelles-liste">
                  {[...bloc.liste].sort((a, b) => Number(!!a.lien) - Number(!!b.lien)).map((x) => {
                    const propose = x.lien ? null : suggererEntree({ url: x.url, nom: x.site || x.titre }, plateformes, mutuelles);
                    const valeur = x.lien || (propose ? `${propose.genre}:${propose.id}` : "");
                    return (
                      <li key={x.id} className="mutuelles-ligne">
                        <form action={rattacherAuCatalogue.bind(null, bloc.genre, x.id)} className="row between">
                          <span><strong>{x.titre.length > 140 ? `${x.titre.slice(0, 140)}…` : x.titre}</strong><br />
                            <span className="muted">Site : {x.site || "non précisé"}</span>{" "}
                            {x.lien ? <span className="chip succes">Rattachée</span> : propose ? <span className="chip attention">Proposition</span> : null}
                          </span>
                          <span className="actions-ligne">
                            <select name="lien" defaultValue={valeur} aria-label={`Plateforme ou mutuelle de ${x.titre.slice(0, 60)}`}>
                              <option value="">Non rattachée</option>
                              <optgroup label="Plateformes">{plateformes.map((p) => <option key={p.id} value={`p:${p.id}`}>{p.nom}</option>)}</optgroup>
                              <optgroup label="Mutuelles">{mutuelles.map((m) => <option key={m.id} value={`m:${m.id}`}>{m.nom}</option>)}</optgroup>
                            </select>
                            <button className="btn secondaire petit">{x.lien ? "Modifier" : "Rattacher"}</button>
                          </span>
                        </form>
                      </li>
                    );
                  })}
                  {!bloc.liste.length && <li className="muted">Rien pour l&apos;instant.</li>}
                </ul>
              )}
            </details>
          );
        })}
      </section>
    </div>
  );
}

function FormEntree({ e }: { e?: Entree }) {
  return (
    <>
      <div className="row">
        <label>Nom<input name="nom" defaultValue={e?.nom} required maxLength={120} /></label>
        <label>Adresse de l&apos;espace professionnel<input name="url" type="url" defaultValue={e?.url} placeholder="https://…" /></label>
      </div>
      <label>Adresses reconnues <span className="muted">(pour relier automatiquement les accès des magasins, séparées par des virgules)</span>
        <input name="domaines" defaultValue={e?.domaines.join(", ")} placeholder="viamedis.net, viamedispro.com" /></label>
      <label>Note<input name="note" defaultValue={e?.note} maxLength={500} /></label>
      <label className="row choix"><input type="checkbox" name="a_verifier" defaultChecked={e?.a_verifier ?? false} /> À vérifier</label>
    </>
  );
}
