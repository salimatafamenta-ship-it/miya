import { IconeMetier } from "@/components/IconeMetier";
import { requireUser } from "@/lib/supabase/server";
import { PLATEFORMES, SUJETS, SUJET_PAR_ID, VERRIERS, slug, sujetPlateforme, type Sujet } from "@/lib/connaissances";
import { avecReglagesDeBase, questionsUtiles, sujetConnu, type Connaissances } from "@/lib/connaissances-serveur";
import { chargerDefautsPlateformes } from "@/lib/cartes-plateformes";
import { BoutonSujet } from "./BoutonSujet";

/** Ce que Miya sait du magasin : jauge, un sujet par carte, réponses modifiables à tout moment. */
export default async function ConnaissancesPage() {
  const { supabase } = await requireUser();
  const [{ data: m }, { data: demandes }] = await Promise.all([
    supabase.from("magasins").select("parametres").maybeSingle(),
    supabase.from("connaissances_demandes").select("sujet, statut"),
  ]);
  const p = (m?.parametres ?? {}) as Record<string, unknown>;
  // Réglages de base de l'équipe Miya (cartes plateformes) : affichés tant que le magasin ne les a pas modifiés
  const base = await chargerDefautsPlateformes(supabase);
  const c = avecReglagesDeBase((p.connaissances ?? {}) as Connaissances, base);
  const avecBase = new Set(Object.keys(base).map((k) => k.split(".")[0].slice("plateforme-".length)));
  const { data: catalogue } = await supabase.from("plateformes_tp").select("nom").is("owner_id", null);
  const { data: catalogueM } = await supabase.from("mutuelles").select("nom").is("owner_id", null);
  const extras = [...(catalogue ?? []), ...(catalogueM ?? [])].map((x) => x.nom as string)
    .filter((n) => avecBase.has(slug(n)) && !SUJET_PAR_ID.has(`plateforme:${slug(n)}`)).map(sujetPlateforme);
  const statut = new Map((demandes ?? []).map((d) => [d.sujet as string, d.statut as string]));

  // Plateformes et verriers : seulement ceux du magasin (questionnaire) ou déjà rencontrés
  const declares = [...((p.plateformes as string[] | undefined) ?? []), ...((p.verriers as string[] | undefined) ?? []), String(p.verrier_principal ?? "")]
    .map((x) => slug(x));
  const garder = (s: Sujet) => {
    if (!s.id.startsWith("plateforme:") && !s.id.startsWith("verrier:")) return true;
    const id = s.id.split(":")[1];
    return statut.has(s.id) || avecBase.has(id) || declares.some((d) => d && (d.includes(id.split("-")[0]) || id.includes(d.split("-")[0])));
  };
  const sujets = [...SUJETS, ...extras].filter(garder);
  const connus = sujets.filter((s) => sujetConnu(s, c));
  const pourcent = sujets.length ? Math.round((connus.length / sujets.length) * 100) : 0;
  const valeurs = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.valeur]));

  const etat = (s: Sujet) => sujetConnu(s, c) ? { t: "Connu", cl: "succes" }
    : statut.get(s.id) === "ignore" ? { t: "Je ne sais pas", cl: "" }
    : statut.has(s.id) ? { t: "À compléter", cl: "attention" }
    : { t: "Demandé à la 1re fois", cl: "" };

  return (
    <div className="page connaissances-page">
      <header className="page-tete">
        <div>
          <h1>Ce que Miya sait de votre magasin</h1>
          <p className="page-sous">
            Pas besoin de tout remplir : la première fois que Miya touche un sujet (une PEC Almerys, une commande, une facture…),
            elle vous pose ses questions. Vous pouvez aussi répondre en avance ou corriger ici.
          </p>
        </div>
      </header>
      <section className="carte" aria-label="Avancement">
        <div className="section-tete">
          <strong>Connaissances complétées à {pourcent} %</strong>
          <span className="muted">{connus.length} sujet{connus.length > 1 ? "s" : ""} sur {sujets.length}</span>
        </div>
        <div className="jauge" role="progressbar" aria-valuenow={pourcent} aria-valuemin={0} aria-valuemax={100} aria-label="Avancement des réponses aux sujets du magasin"><span style={{ width: `${pourcent}%` }} /></div>
      </section>

      {([["Mon organisation", (s: Sujet) => ["magasin:organisation", "tache:personnel", "tache:priorites"].includes(s.id)],
         ["Mes outils de travail", (s: Sujet) => ["logiciel:usage", "tache:technique"].includes(s.id)],
         ["Mes pratiques optiques", (s: Sujet) => ["tache:pieces", "tache:ordonnance", "tache:devis", "tache:lentilles"].includes(s.id)],
         ["Mes règles commerciales et financières", (s: Sujet) => ["tache:prix", "tache:facturation", "tache:paiements", "tache:compta"].includes(s.id)],
         ["Mes procédures administratives", (s: Sujet) => ["tache:pec", "tache:commande", "tache:stock"].includes(s.id)],
         ["Autonomie", (s: Sujet) => ["tache:relation_client", "tache:autonomie"].includes(s.id)],
         ["Plateformes de tiers payant", (s: Sujet) => s.id.startsWith("plateforme:")],
         ["Verriers", (s: Sujet) => s.id.startsWith("verrier:")]] as const).map(([titre, filtre]) => {
        const liste = sujets.filter(filtre);
        if (!liste.length) return null;
        return (
          <section key={titre} className="section">
            <h2>{titre}</h2>
            <div className="cartes-action">
              {liste.map((s) => {
                const e = etat(s);
                const repondues = questionsUtiles(s, valeurs).filter((q) => c[q.id]);
                return (
                  <div key={s.id} className="carte-action carte-sujet">
                    <div className="section-tete">
                      <h3 className="titre-icone"><IconeMetier nom={s.icone} />{s.titre.replace(/^Première (fois avec|commande chez) /, "")}</h3>
                      <span className={`chip ${e.cl}`}>{e.t}</span>
                    </div>
                    <ul className="reponses-sujet">
                      {repondues.slice(0, 4).map((q) => (
                        <li key={q.id}><small>{q.label}</small>
                          {(() => { const t = Array.isArray(c[q.id].valeur) ? (c[q.id].valeur as string[]).join(", ") : String(c[q.id].valeur); return t.length > 140 ? `${t.slice(0, 140)}…` : t; })()}
                          {c[q.id].source === "appris" && <span className="muted"> · appris en vous regardant</span>}
                          {c[q.id].source === "base" && <span className="muted"> · réglage de base Miya</span>}
                        </li>
                      ))}
                      {!repondues.length && <li className="muted">{s.pourquoi}</li>}
                      {repondues.length > 4 && <li className="muted">… et {repondues.length - 4} autre(s) réponse(s)</li>}
                    </ul>
                    <BoutonSujet sujetId={s.id} libelle={repondues.length ? "Voir / modifier" : "Répondre maintenant"} />
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
      <p className="page-sous">Plateformes et verriers : seuls ceux de votre questionnaire ou déjà rencontrés sont affichés ({PLATEFORMES.length} plateformes et {VERRIERS.length} verriers connus de Miya).</p>
    </div>
  );
}
