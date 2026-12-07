import Link from "next/link";
import { CalendarClock, Plus } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { basculerPlanif, basculerPlanification, supprimerPlanification } from "../../actions";
import { quand, type Plan } from "../taches/[id]/Planification";
import { FormulaireAutomatisation } from "./FormulaireAutomatisation";

const PLANIFS_MAGASIN: Record<string, string> = {
  tri_emails: "Relever et trier les e-mails, préparer les réponses (toutes les heures)",
  relances_impayes: "Préparer les relances des factures en retard (chaque jour)",
  synthese_hebdo: "Synthèse des paiements en attente (chaque semaine)",
};

export default async function Automatisations({ searchParams }: { searchParams: Promise<{ vue?: string }> }) {
  const { vue } = await searchParams;
  const planifier = vue === "planifier";
  const { supabase, user } = await requireUser();
  const [ts, ps, tachesAuto] = await Promise.all([
    supabase.from("savoir_faire").select("id, titre, site, declencheur, publie").eq("owner_id", user.id).order("titre"),
    supabase.from("planifications").select("id, savoir_faire_id, frequence, heure, jour_semaine, jour_mois, actif, derniere_execution").order("created_at"),
    supabase.from("taches_planifiees").select("id, type, actif, derniere_execution").order("type"),
  ]);

  const taches = ts.data ?? [];
  const ids = new Map(taches.map((t) => [t.id, t]));
  const plans = (ps.data ?? []).filter((p) => ids.has(p.savoir_faire_id));
  const planifsSysteme = tachesAuto.data ?? [];

  return (
    <div className="page automatisations-page">
      <header className="page-tete">
        <div>
          <h1>{planifier ? "Créer une automatisation" : "Automatisations"}</h1>
          <p className="page-sous">
            Choisissez simplement quelles tâches Miya exécute toute seule et à quel rythme — tout au même endroit.
          </p>
        </div>
        {!planifier && (
          <Link href="/espace/admin/automatisations?vue=planifier" className="btn primaire">
            <Plus size={18} aria-hidden /> Nouvelle automatisation
          </Link>
        )}
      </header>

      <nav className="portail-filtres" aria-label="Automatisations">
        <Link href="/espace/admin/automatisations" className={`btn ${!planifier ? "primaire" : "secondaire"}`} aria-current={!planifier ? "page" : undefined}>
          Mes automatisations ({plans.length + planifsSysteme.length})
        </Link>
        <Link href="/espace/admin/automatisations?vue=planifier" className={`btn ${planifier ? "primaire" : "secondaire"}`} aria-current={planifier ? "page" : undefined}>
          + Créer une automatisation
        </Link>
      </nav>

      {(ts.error || ps.error) && <p className="error" role="alert">Les données n’ont pas pu être chargées entièrement.</p>}

      {planifier ? (
        <FormulaireAutomatisation taches={taches} />
      ) : (
        <div className="stack">
          <section className="carte stack">
            <div className="row between">
              <div>
                <h2>Automatisations de vos tâches ({plans.length})</h2>
                <p className="muted">Tâches et parcours que Miya lance automatiquement selon l’horaire choisi.</p>
              </div>
              <Link href="/espace/admin/automatisations?vue=planifier" className="btn secondaire petit">
                <Plus size={16} aria-hidden /> Ajouter
              </Link>
            </div>
            {!plans.length && !ps.error && (
              <p className="muted">Aucune tâche planifiée pour le moment. Cliquez sur « + Nouvelle automatisation » pour en choisir une directement.</p>
            )}
            <ul className="lignes">
              {plans.map((p) => {
                const t = ids.get(p.savoir_faire_id);
                return (
                  <li key={p.id} className="automatisation-ligne">
                    <CalendarClock size={20} aria-hidden />
                    <div className="ligne-texte">
                      <Link href={`/espace/admin/taches/${p.savoir_faire_id}`}>
                        <strong>{t?.titre}</strong>
                      </Link>
                      <small>{quand(p as Plan)}{t?.site ? ` · ${t.site}` : ""}</small>
                      <small>
                        {p.derniere_execution
                          ? `Dernière exécution : ${new Date(p.derniere_execution).toLocaleString("fr-FR")}`
                          : "Pas encore exécutée"}
                      </small>
                    </div>
                    <span className={`chip${p.actif ? " succes" : ""}`}>{p.actif ? "Active" : "En pause"}</span>
                    <div className="actions-ligne">
                      <FormulaireActionProtegee
                        action={basculerPlanification.bind(null, p.id, !p.actif)}
                        libelle={p.actif ? "Pause" : "Reprendre"}
                        attente="Enregistrement…"
                        bouton="btn secondaire petit"
                      />
                      <BoutonConfirmer
                        action={supprimerPlanification.bind(null, p.id)}
                        className="btn fantome petit"
                        message="Supprimer cette automatisation ? La tâche associée sera conservée."
                      >
                        Supprimer
                      </BoutonConfirmer>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="carte stack">
            <h2>Automatisations intégrées du magasin ({planifsSysteme.length})</h2>
            <p className="muted">Fonctions automatiques de fond (e-mails, relances, synthèses). Rien n’est envoyé aux clients sans votre validation.</p>
            {planifsSysteme.length ? (
              <ul className="groupe-reglages">
                {planifsSysteme.map((p) => (
                  <li key={p.id} className="reglage">
                    <span className="ligne-texte">
                      <strong>{PLANIFS_MAGASIN[p.type] ?? p.type}</strong>
                      <small>
                        Dernière exécution : {p.derniere_execution ? new Date(p.derniere_execution).toLocaleString("fr-FR") : "jamais"}
                      </small>
                    </span>
                    <span className={`chip${p.actif ? " succes" : ""}`}>{p.actif ? "Active" : "En pause"}</span>
                    <form action={basculerPlanif.bind(null, p.id, !p.actif)}>
                      <button className={`btn ${p.actif ? "secondaire" : "primaire"} petit`} aria-pressed={p.actif}>
                        {p.actif ? "Mettre en pause" : "Activer"}
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Aucune automatisation intégrée configurée sur ce magasin.</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
