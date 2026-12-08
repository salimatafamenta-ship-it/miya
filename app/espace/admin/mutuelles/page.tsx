import { Eye, EyeOff, Plus, Sparkles, Trash2 } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import { CATEGORIES_REGLE, type CategorieRegle } from "@/lib/mutuelles";
import { EXCLUS_PREREMPLISSAGE } from "@/lib/mutuelles-preremplissage";
import { ChampsRegle, ChoixCibles, nomsDe } from "@/app/espace/mutuelles/Cibles";
import {
  enregistrerEntreeCommune, enregistrerRegleCommune, preremplirCatalogue, publierEntreeCommune, publierRegleCommune,
  supprimerEntreeCommune, supprimerRegleCommune, toutPublier,
} from "@/app/espace/mutuelles/actions";

type Entree = { id: string; nom: string; url: string; domaines: string[]; note: string; a_verifier: boolean; publie: boolean };
type RegleC = { id: string; titre: string; texte: string; categorie: CategorieRegle; version: number; publie: boolean };

/** Créateur : catalogue commun des mutuelles / plateformes et règles communes à tous les magasins. */
export default async function MutuellesCreateurPage() {
  await requireUser();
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
  const brouillons = [...plateformes, ...mutuelles, ...regles].filter((x) => !x.publie).length;
  const vide = !plateformes.length && !mutuelles.length;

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
            <form action={publierEntreeCommune.bind(null, genre, e.id, !e.publie)}>
              <button className="btn secondaire petit">{e.publie ? <><EyeOff size={16} aria-hidden />Retirer</> : <><Eye size={16} aria-hidden />Publier</>}</button>
            </form>
            <BoutonConfirmer action={supprimerEntreeCommune.bind(null, genre, e.id)} className="btn fantome petit"
              message={`Supprimer « ${e.nom} » du catalogue commun ? Les accès des magasins reliés perdent seulement ce lien ; les règles ne la ciblent plus.`}>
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
          <h1>Mutuelles et règles communes</h1>
          <p className="page-sous">Ce que vous écrivez ici vaut pour tous les magasins. Chaque magasin peut ensuite garder, désactiver ou adapter une règle chez lui : sa version gagne, et il est prévenu quand vous modifiez la règle commune.</p>
        </div>
      </header>

      <section className="carte stack">
        <div className="row between">
          <p>{brouillons ? <><strong>{brouillons} élément(s) en brouillon</strong> : invisibles des magasins tant que vous ne les publiez pas.</> : "Tout est publié."}</p>
          <span className="actions-ligne">
            <form action={preremplirCatalogue}>
              <button className="btn secondaire"><Sparkles size={18} aria-hidden />{vide ? "Préremplir depuis Look Optique" : "Compléter depuis Look Optique"}</button>
            </form>
            {brouillons > 0 && (
              <BoutonConfirmer action={toutPublier} className="btn primaire"
                message={`Publier les ${brouillons} élément(s) en brouillon ? Ils deviendront visibles de tous les magasins et Miya appliquera les règles publiées. Vérifiez d'abord les éléments « À vérifier ».`}>
                <Eye size={18} aria-hidden />Tout publier
              </BoutonConfirmer>
            )}
          </span>
        </div>
        <p className="muted">Le préremplissage n&apos;ajoute que des brouillons « à vérifier » et ne duplique jamais une entrée existante. Sites écartés car ce ne sont ni des mutuelles ni des plateformes : {EXCLUS_PREREMPLISSAGE.join(", ")}.</p>
      </section>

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
          {!liste.length && <p className="muted">Aucune entrée. Utilisez « Préremplir depuis Look Optique » ou « Ajouter ».</p>}
        </section>
      ))}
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
