import Link from "next/link";
import { Link2, Plus, RotateCcw, Trash2, Wand2 } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import { CATEGORIES_REGLE, suggererLiens } from "@/lib/mutuelles";
import { chargerCatalogue, chargerRegles } from "@/lib/mutuelles-serveur";
import { ChampsRegle, ChoixCibles, nomsDe } from "./Cibles";
import {
  adapterRegle, ajouterEntreeMagasin, basculerRegleCommune, basculerReglePropre, enregistrerModeEnvoiMagasin, enregistrerReglePropre,
  garderMaVersion, relierAcces, relierAutomatiquement, reprendreRegleCommune, supprimerEntreeMagasin, supprimerModeEnvoiMagasin,
  supprimerReglePropre,
} from "./actions";
import { ModesEnvoi, type LigneMode } from "./ModesEnvoi";

/** Magasin : règles mutuelles héritées (gardées, adaptées ou désactivées), règles du magasin et liens des accès. */
export default async function MutuellesMagasinPage() {
  const { supabase, user } = await requireUser();
  const [cat, { regles, disponible }, accesRes, modesRes] = await Promise.all([
    chargerCatalogue(supabase, user.id),
    chargerRegles(supabase, user.id),
    supabase.from("acces").select("id, nom, url, type, plateforme_id, mutuelle_id").eq("owner_id", user.id).order("nom"),
    supabase.from("modes_envoi_pec").select("id, owner_id, plateforme_id, mutuelle_id, mode, email, pieces, note").or(`owner_id.is.null,owner_id.eq.${user.id}`),
  ]);
  const modes = (modesRes.error ? [] : modesRes.data ?? []) as LigneMode[];
  if (!cat.disponible || !disponible) {
    return (
      <div className="page">
        <header className="page-tete"><div><h1>Mutuelles et règles</h1></div></header>
        <p className="carte">Cette fonction sera disponible très bientôt.</p>
      </div>
    );
  }
  const noms = new Map([...cat.plateformes, ...cat.mutuelles].map((x) => [x.id, x.nom]));
  const communes = regles.filter((r) => r.communeId);
  const propres = regles.filter((r) => r.source === "propre");
  const aComparer = communes.filter((r) => r.communeModifiee);
  const acces = (accesRes.error ? [] : accesRes.data ?? []) as { id: string; nom: string; url: string; type: string; plateforme_id: string | null; mutuelle_id: string | null }[];
  const suggestions = suggererLiens(acces, cat.plateformes, cat.mutuelles);
  const accesUtiles = acces.filter((a) => ["portail_mutuelle", "autre", "administratif"].includes(a.type) || a.plateforme_id || a.mutuelle_id);

  return (
    <div className="page">
      <header className="page-tete">
        <div>
          <h1>Mutuelles et règles</h1>
          <p className="page-sous">Les règles que Miya applique pour chaque mutuelle et plateforme de tiers payant. Les règles communes viennent de l&apos;équipe Miya : vous pouvez les garder, les adapter ou les désactiver chez vous. Votre version gagne toujours.</p>
        </div>
      </header>

      {aComparer.length > 0 && (
        <section className="carte mutuelles-alerte" role="status">
          <h2>{aComparer.length} règle(s) commune(s) modifiée(s) depuis votre adaptation</h2>
          <p>Votre version reste appliquée. Comparez ci-dessous et choisissez de garder la vôtre ou de reprendre la nouvelle.</p>
        </section>
      )}

      <section className="carte stack">
        <div className="section-tete"><h2>Règles communes</h2><span className="chip">{communes.length}</span></div>
        {!communes.length && <p className="muted">Aucune règle commune publiée pour l&apos;instant.</p>}
        <ul className="mutuelles-liste">
          {communes.map((r) => (
            <li key={r.communeId} className={`mutuelles-ligne${r.communeModifiee ? " mutuelles-ligne-alerte" : ""}`}>
              <div className="row between">
                <span>
                  <strong>{r.titre}</strong> <span className="chip">{CATEGORIES_REGLE[r.categorie] ?? r.categorie}</span>{" "}
                  <span className={`chip ${r.active ? "" : "attention"}`}>{!r.active ? "Désactivée chez vous" : r.source === "adaptee" ? "Adaptée par vous" : "Commune"}</span>
                  {r.communeModifiee && <> <span className="chip attention">Nouvelle version à comparer</span></>}
                  <br /><span className="muted">{nomsDe([...r.plateformes, ...r.mutuelles], noms)}</span>
                  {r.texte && <><br /><span className="pre">{r.texte}</span></>}
                </span>
                <span className="actions-ligne">
                  <form action={basculerRegleCommune.bind(null, r.communeId as string, r.active)}>
                    <button className="btn secondaire petit">{r.active ? "Désactiver" : "Réactiver"}</button>
                  </form>
                  {r.source === "adaptee" && (
                    <BoutonConfirmer action={reprendreRegleCommune.bind(null, r.communeId as string)} className="btn fantome petit"
                      message={`Abandonner votre version de « ${r.titre} » et reprendre la règle commune actuelle ?`}>
                      <RotateCcw size={16} aria-hidden />Reprendre la règle commune
                    </BoutonConfirmer>
                  )}
                </span>
              </div>
              {r.communeModifiee && r.commune && (
                <div className="mutuelles-comparaison">
                  <div><h3>Votre version (appliquée)</h3><p className="pre">{r.texte}</p></div>
                  <div><h3>Nouvelle règle commune (version {r.commune.version})</h3><p className="pre">{r.commune.texte}</p></div>
                  <div className="actions-ligne">
                    <form action={garderMaVersion.bind(null, r.communeId as string)}><button className="btn secondaire petit">Garder ma version</button></form>
                    <form action={reprendreRegleCommune.bind(null, r.communeId as string)}><button className="btn primaire petit">Reprendre la nouvelle version</button></form>
                  </div>
                </div>
              )}
{r.categorie !== "navigation" && (
              <details>
                <summary>Adapter pour mon magasin</summary>
                <form action={adapterRegle.bind(null, r.communeId as string)} className="stack">
                  <ChampsRegle sansNavigation titre={r.titre} texte={r.texte} categorie={r.categorie} />
                  <p className="muted">Les mutuelles concernées restent celles de la règle commune. Pour d&apos;autres mutuelles, créez une règle à vous.</p>
                  <button className="btn primaire petit">Enregistrer ma version</button>
                </form>
              </details>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="carte stack">
        <div className="section-tete"><h2>Règles de mon magasin</h2><span className="chip">{propres.length}</span></div>
        <details open={!propres.length}>
          <summary className="btn secondaire petit"><Plus size={16} aria-hidden />Nouvelle règle</summary>
          <form action={enregistrerReglePropre.bind(null, null)} className="stack">
            <ChampsRegle sansNavigation />
            <ChoixCibles mutuelles={cat.mutuelles} plateformes={cat.plateformes} />
            <button className="btn primaire">Enregistrer</button>
          </form>
        </details>
        <ul className="mutuelles-liste">
          {propres.map((r) => (
            <li key={r.id} className="mutuelles-ligne">
              <div className="row between">
                <span>
                  <strong>{r.titre}</strong> <span className="chip">{CATEGORIES_REGLE[r.categorie] ?? r.categorie}</span>
                  {!r.active && <> <span className="chip attention">Désactivée</span></>}
                  <br /><span className="muted">{nomsDe([...r.plateformes, ...r.mutuelles], noms)}</span>
                  {r.texte && <><br /><span className="pre">{r.texte}</span></>}
                </span>
                <span className="actions-ligne">
                  <form action={basculerReglePropre.bind(null, r.id, r.active)}><button className="btn secondaire petit">{r.active ? "Désactiver" : "Réactiver"}</button></form>
                  <BoutonConfirmer action={supprimerReglePropre.bind(null, r.id)} className="btn fantome petit" message={`Supprimer la règle « ${r.titre} » ?`}>
                    <Trash2 size={16} aria-hidden />Supprimer
                  </BoutonConfirmer>
                </span>
              </div>
              <details>
                <summary>Modifier</summary>
                <form action={enregistrerReglePropre.bind(null, r.id)} className="stack">
                  <ChampsRegle sansNavigation titre={r.titre} texte={r.texte} categorie={r.categorie} />
                  <ChoixCibles mutuelles={cat.mutuelles} plateformes={cat.plateformes} mutuellesCochees={r.mutuelles} plateformesCochees={r.plateformes} />
                  <button className="btn primaire petit">Enregistrer</button>
                </form>
              </details>
            </li>
          ))}
        </ul>
      </section>

      <section className="carte stack">
        <div className="section-tete"><h2>Envoi des prises en charge</h2><span className="chip">{modes.filter((l) => l.owner_id).length}</span></div>
        <p className="muted">Si chez vous une prise en charge ne se fait pas sur la plateforme (par exemple par e-mail), indiquez-le : Miya prépare le devis et vous propose l&apos;e-mail prêt à envoyer, avec les documents du dossier. Rien n&apos;est envoyé sans votre clic.</p>
        {modesRes.error ? <p className="muted">Disponible très bientôt.</p> : (
          <ModesEnvoi lignes={modes.filter((l) => l.owner_id)} defauts={modes.filter((l) => !l.owner_id)} plateformes={cat.plateformes} mutuelles={cat.mutuelles}
            enregistrer={enregistrerModeEnvoiMagasin} supprimer={supprimerModeEnvoiMagasin} libelleAjout="Ajouter une particularité" />
        )}
      </section>

      <section className="carte stack">
        <div className="section-tete"><h2>Mes accès reliés</h2><span className="chip">{acces.filter((a) => a.plateforme_id || a.mutuelle_id).length}</span></div>
        <p className="muted">Reliez chaque accès à sa plateforme ou à sa mutuelle : Miya saura quelles règles appliquer sur ce site. Les mots de passe ne sont ni lus ni modifiés ici.</p>
        {accesRes.error ? <p className="muted">Disponible très bientôt.</p> : <>
          {suggestions.length > 0 && (
            <form action={relierAutomatiquement}>
              <button className="btn secondaire"><Wand2 size={18} aria-hidden />Relier automatiquement {suggestions.length} accès d&apos;après leur adresse</button>
            </form>
          )}
          <ul className="mutuelles-liste">
            {accesUtiles.map((a) => (
              <li key={a.id} className="mutuelles-ligne">
                <form action={relierAcces.bind(null, a.id)} className="row between">
                  <span><Link href={`/espace/acces/${a.id}`}><strong>{a.nom}</strong></Link><br /><span className="muted">{(() => { try { return new URL(a.url).hostname; } catch { return a.url; } })()}</span></span>
                  <span className="actions-ligne">
                    <select name="lien" aria-label={`Plateforme ou mutuelle de ${a.nom}`} defaultValue={a.plateforme_id ? `p:${a.plateforme_id}` : a.mutuelle_id ? `m:${a.mutuelle_id}` : ""}>
                      <option value="">Non relié</option>
                      <optgroup label="Plateformes">{cat.plateformes.map((p) => <option key={p.id} value={`p:${p.id}`}>{p.nom}</option>)}</optgroup>
                      <optgroup label="Mutuelles">{cat.mutuelles.map((m) => <option key={m.id} value={`m:${m.id}`}>{m.nom}</option>)}</optgroup>
                    </select>
                    <button className="btn secondaire petit"><Link2 size={16} aria-hidden />Relier</button>
                  </span>
                </form>
              </li>
            ))}
          </ul>
          {!accesUtiles.length && <p className="muted">Aucun accès de mutuelle enregistré. Ajoutez-les dans <Link href="/espace/acces">Sites et accès</Link>.</p>}
        </>}
      </section>

      <section className="carte stack">
        <div className="section-tete"><h2>Mutuelles et plateformes connues</h2><span className="chip">{cat.mutuelles.length + cat.plateformes.length}</span></div>
        <p className="muted">
          Plateformes : {cat.plateformes.map((p) => p.nom).join(", ") || "aucune"}.<br />
          Mutuelles : {cat.mutuelles.map((m) => m.nom).join(", ") || "aucune"}.
        </p>
        {[...cat.plateformes.map((x) => ["plateforme", x] as const), ...cat.mutuelles.map((x) => ["mutuelle", x] as const)].filter(([, x]) => x.owner_id).map(([genre, x]) => (
          <div key={x.id} className="row between">
            <span>{x.nom} <span className="chip">Ajoutée par vous</span></span>
            <BoutonConfirmer action={supprimerEntreeMagasin.bind(null, genre, x.id)} className="btn fantome petit" message={`Retirer « ${x.nom} » de votre liste ? Vos règles ne la cibleront plus.`}>
              <Trash2 size={16} aria-hidden />Retirer
            </BoutonConfirmer>
          </div>
        ))}
        <details>
          <summary className="btn secondaire petit"><Plus size={16} aria-hidden />Ajouter une mutuelle ou une plateforme manquante</summary>
          <form action={ajouterEntreeMagasin} className="stack">
            <div className="row">
              <label>Type<select name="genre" defaultValue="mutuelle"><option value="mutuelle">Mutuelle</option><option value="plateforme">Plateforme de tiers payant</option></select></label>
              <label>Nom<input name="nom" required maxLength={120} /></label>
            </div>
            <label>Adresse de l&apos;espace professionnel (facultatif)<input name="url" type="url" placeholder="https://…" /></label>
            <label>Adresses reconnues (facultatif)<input name="domaines" placeholder="exemple.fr" /></label>
            <button className="btn primaire petit">Ajouter pour mon magasin</button>
          </form>
        </details>
      </section>
    </div>
  );
}
