import { redirect } from "next/navigation";
import Link from "next/link";
import { BookOpen, Plus, Search } from "lucide-react";
import { FenetreAction } from "@/components/FenetreAction";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { AGENTS } from "@/lib/agents/definitions";
import { ajouterLeconAdmin, modifierLeconAdmin, statuerLecon, statuerSavoirFaire } from "../actions";

const NOM_DOMAINE = new Map<string, string>(AGENTS.map((a) => [a.id, a.titre]));
const nomDomaine = (id: string) => NOM_DOMAINE.get(id) ?? id.replace(/[_-]+/g, " ");

/** Règles, leçons et propositions : organisé par métier, avec recherche, filtres et édition directe. */
export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ vue?: string; action?: string; q?: string; domaine?: string; origine?: string }>;
}) {
  const sp = await searchParams;
  const vue = ["lecons", "propositions", "regles", "corrections"].includes(sp.vue ?? "") ? sp.vue! : "lecons";
  const q = (sp.q ?? "").trim();
  const domaine = sp.domaine ?? "";
  const origine = sp.origine ?? "";

  const { user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  const admin = createAdminClient();

  const [{ data: proposees }, { data: validees }, { data: retours }, { data: savoirsProposes }] = await Promise.all([
    admin.from("lecons").select("*").eq("statut", "proposee").order("occurrences", { ascending: false }),
    admin.from("lecons").select("*").eq("statut", "validee").order("agent_id"),
    admin.from("retours").select("agent_id, correct, commentaire, correction, created_at")
      .eq("correct", false).order("created_at", { ascending: false }).limit(50),
    admin.from("savoir_faire").select("id, site, titre, procedure").eq("statut", "propose").order("created_at", { ascending: false }),
  ]);

  const contient = (valeurs: (string | null | undefined)[]) => {
    if (!q) return true;
    const c = q.toLocaleLowerCase("fr");
    return valeurs.some((v) => String(v ?? "").toLocaleLowerCase("fr").includes(c));
  };

  const leconsFiltrees = (proposees ?? []).filter((l) =>
    (!domaine || l.agent_id === domaine)
    && (!origine || (origine === "admin" ? l.origine === "admin" : l.origine !== "admin"))
    && contient([l.texte, nomDomaine(l.agent_id)]),
  );

  const reglesFiltrees = (validees ?? []).filter((l) =>
    (!domaine || l.agent_id === domaine)
    && (!origine || (origine === "admin" ? l.origine === "admin" : l.origine !== "admin"))
    && contient([l.texte, nomDomaine(l.agent_id)]),
  );

  const propositionsFiltrees = (savoirsProposes ?? []).filter((s) =>
    contient([s.titre, s.site, s.procedure]),
  );

  const correctionsFiltrees = (retours ?? []).filter((r) =>
    (!domaine || r.agent_id === domaine)
    && contient([r.commentaire, r.correction, nomDomaine(r.agent_id)]),
  );

  function grouperParDomaine<T extends { agent_id: string }>(items: T[]) {
    const map = new Map<string, T[]>();
    for (const item of items) {
      const k = nomDomaine(item.agent_id);
      const arr = map.get(k) ?? [];
      arr.push(item);
      map.set(k, arr);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], "fr"));
  }

  const lienVue = (v: string) => {
    const p = new URLSearchParams({ vue: v });
    if (q) p.set("q", q);
    if (domaine) p.set("domaine", domaine);
    if (origine) p.set("origine", origine);
    return `/espace/admin?${p}`;
  };

  const groupesLecons = grouperParDomaine(leconsFiltrees);
  const groupesRegles = grouperParDomaine(reglesFiltrees);

  return (
    <div className="page">
      <header className="page-tete">
        <div>
          <h1>Règles &amp; Guides</h1>
          <p className="page-sous">
            Tout ce que Miya doit retenir : propositions à valider, règles métier actives (modifiables à tout moment) et guides de référence.
          </p>
        </div>
        <div className="actions-ligne">
          <Link href="/espace/documentation" className="btn secondaire">
            <BookOpen size={16} aria-hidden /> Guides &amp; manuels
          </Link>
          <Link href="/espace/admin?vue=regles&action=ajouter" className="btn primaire" scroll={false} aria-haspopup="dialog">
            <Plus size={16} aria-hidden /> Ajouter une règle
          </Link>
        </div>
      </header>

      <nav className="portail-filtres" aria-label="Sections">
        {[
          ["lecons", `À valider · ${proposees?.length ?? 0}`],
          ["propositions", `Gestes proposés par les opticiens · ${savoirsProposes?.length ?? 0}`],
          ["regles", `Règles actives · ${validees?.length ?? 0}`],
          ["corrections", `Retours & corrections · ${retours?.length ?? 0}`],
        ].map(([id, label]) => (
          <Link key={id} href={lienVue(id)} className={`btn ${vue === id ? "primaire" : "secondaire"}`} aria-current={vue === id ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>

      <form className="filtres-sites acces-filtres" action="/espace/admin">
        <input type="hidden" name="vue" value={vue} />
        <div className="recherche-ligne">
          <label className="champ-recherche">
            <Search size={18} aria-hidden />
            <input name="q" defaultValue={q} placeholder="Rechercher une règle, un mot-clé ou un logiciel…" aria-label="Rechercher dans les règles" />
          </label>
          {vue !== "propositions" && (
            <select name="domaine" defaultValue={domaine} aria-label="Filtrer par domaine métier">
              <option value="">Tous les métiers / domaines</option>
              {AGENTS.map((a) => <option key={a.id} value={a.id}>{a.titre}</option>)}
            </select>
          )}
          {(vue === "lecons" || vue === "regles") && (
            <select name="origine" defaultValue={origine} aria-label="Filtrer par origine">
              <option value="">Toutes origines</option>
              <option value="admin">Ajouté par Sola Santé</option>
              <option value="miya">Proposé par Miya</option>
            </select>
          )}
          <button className="btn secondaire">Filtrer</button>
          {(q || domaine || origine) && <Link href={`/espace/admin?vue=${vue}`} className="btn fantome">Réinitialiser</Link>}
        </div>
      </form>

      {sp.action === "ajouter" && (
        <FenetreAction titre="Ajouter une règle" retour="/espace/admin?vue=regles" action={ajouterLeconAdmin} bouton="Ajouter la règle">
          <p className="muted">La règle sera appliquée immédiatement au domaine métier sélectionné.</p>
          <label>Domaine métier
            <select name="agent_id">{AGENTS.map((a) => <option key={a.id} value={a.id}>{a.titre}</option>)}</select>
          </label>
          <label>Règle en français clair<textarea name="texte" rows={4} required placeholder="Ex. Toujours vérifier la date de l’ordonnance avant de demander une PEC." /></label>
        </FenetreAction>
      )}

      {vue === "lecons" && (
        <section className="stack" id="lecons">
          {!groupesLecons.length && (
            <div className="carte"><p className="muted">Aucune proposition en attente{q || domaine ? " pour ce filtre" : ""}.</p></div>
          )}
          {groupesLecons.map(([categorie, items]) => (
            <details key={categorie} className="depliable" open>
              <summary><strong>{categorie}</strong> <span className="chip">{items.length} à valider</span></summary>
              <div className="depliable-corps stack">
                {items.map((l) => (
                  <div key={l.id} className="carte stack">
                    <div className="row between">
                      <span className="chip">Observée {l.occurrences} fois</span>
                      <span className="actions-ligne">
                        <form action={statuerLecon.bind(null, l.id, "validee")}><button className="btn primaire petit">Valider telle quelle</button></form>
                        <form action={statuerLecon.bind(null, l.id, "rejetee")}><button className="btn fantome petit">Rejeter</button></form>
                      </span>
                    </div>
                    <p>{l.texte}</p>
                    <details className="depliable">
                      <summary className="muted">Reformuler avant de valider</summary>
                      <form action={modifierLeconAdmin.bind(null, l.id, true)} className="depliable-corps stack">
                        <textarea name="texte" rows={3} defaultValue={l.texte} required />
                        <div><button className="btn primaire petit">Enregistrer et valider</button></div>
                      </form>
                    </details>
                  </div>
                ))}
              </div>
            </details>
          ))}
        </section>
      )}

      {vue === "propositions" && (
        <section className="card stack" id="propositions">
          <h2>Gestes proposés par les opticiens · {propositionsFiltrees.length}</h2>
          <p className="muted">Gestes enregistrés par un magasin. Une fois validé, ce savoir-faire profite à tous les magasins équipés du même logiciel.</p>
          {!propositionsFiltrees.length && <p className="muted">Aucune proposition pour le moment.</p>}
          {propositionsFiltrees.map((s) => (
            <details key={s.id} className="depliable">
              <summary><strong>{s.site ?? "Logiciel non précisé"}</strong> — {s.titre}</summary>
              <div className="depliable-corps stack">
                <p className="pre">{s.procedure}</p>
                <span className="actions-ligne">
                  <form action={statuerSavoirFaire.bind(null, s.id, true)}><button className="btn primaire petit">Valider pour tous</button></form>
                  <form action={statuerSavoirFaire.bind(null, s.id, false)}><button className="btn secondaire petit">Rejeter</button></form>
                </span>
              </div>
            </details>
          ))}
        </section>
      )}

      {vue === "regles" && (
        <section className="stack" id="regles">
          {!groupesRegles.length && (
            <div className="carte"><p className="muted">Aucune règle active{q || domaine ? " pour ce filtre" : ""}.</p></div>
          )}
          {groupesRegles.map(([categorie, items]) => (
            <details key={categorie} className="depliable" open={groupesRegles.length <= 4}>
              <summary><strong>{categorie}</strong> <span className="chip succes">{items.length} règle{items.length > 1 ? "s" : ""}</span></summary>
              <div className="depliable-corps stack">
                {items.map((l) => (
                  <div key={l.id} className="carte stack">
                    <div className="row between">
                      <span className="chip">{l.origine === "admin" ? "Sola Santé" : "Apprise par Miya"}</span>
                      <form action={statuerLecon.bind(null, l.id, "rejetee")}><button className="btn fantome petit">Retirer</button></form>
                    </div>
                    <p>{l.texte}</p>
                    <details className="depliable">
                      <summary className="muted">Modifier cette règle</summary>
                      <form action={modifierLeconAdmin.bind(null, l.id, false)} className="depliable-corps stack">
                        <textarea name="texte" rows={3} defaultValue={l.texte} required />
                        <div><button className="btn secondaire petit">Enregistrer la modification</button></div>
                      </form>
                    </details>
                  </div>
                ))}
              </div>
            </details>
          ))}
        </section>
      )}

      {vue === "corrections" && (
        <section className="card stack" id="corrections">
          <h2>Derniers retours et corrections des opticiens · {correctionsFiltrees.length}</h2>
          {!correctionsFiltrees.length ? (
            <p className="muted">Aucun retour pour ce filtre.</p>
          ) : (
            <ul className="lignes">
              {correctionsFiltrees.map((r, i) => (
                <li key={i} className="stack">
                  <strong>{nomDomaine(r.agent_id)}</strong>
                  <span>{r.commentaire}{r.correction && <> — <em>{r.correction}</em></>}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
