import { IconeMetier } from "@/components/IconeMetier";
import { ListChecks, Play } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { AGENTS } from "@/lib/agents/definitions";
import { Depot } from "@/components/Depot";
import { Tache, type TacheRow } from "@/components/Tache";
import { lancerTacheMiya, releverMaintenant, supprimerDoublons } from "../actions";

const euros = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

export default async function TableauDeBord({ searchParams }: { searchParams: Promise<{ manque?: string }> }) {
  const { manque } = await searchParams;
  const { supabase } = await requireUser();
  // Les tâches de Miya publiées « à la demande » : ce que l'opticien peut lancer d'ici
  const { data: tachesMiya } = await supabase.from("savoir_faire").select("id, titre, site, description")
    .eq("publie", true).eq("declencheur", "manuel").order("titre");

  const [{ data: taches }, { data: impayes }, { data: stock }, { count: emailsATraiter }, { data: boite }, { data: enCours }] = await Promise.all([
    supabase.from("taches").select("id, titre, detail, type, lien, created_at").eq("statut", "a_faire").order("created_at", { ascending: false }).limit(30),
    supabase.from("factures").select("montant_ttc, montant_paye, statut").in("statut", ["emise", "payee_partiel", "en_retard"]),
    supabase.from("montures").select("quantite"),
    supabase.from("emails").select("id", { count: "exact", head: true }).eq("statut", "a_traiter"),
    supabase.from("boites_mail").select("email").maybeSingle(),
    supabase.from("missions").select("id, titre, statut").in("statut", ["prise_en_main", "en_cours", "en_attente"]).order("created_at").limit(5),
  ]);

  const du = (impayes ?? []).reduce((s, f) => s + Number(f.montant_ttc) - Number(f.montant_paye), 0);
  const retard = (impayes ?? []).filter((f) => f.statut === "en_retard");
  const pieces = (stock ?? []).reduce((s, m) => s + m.quantite, 0);

  return (
    <div className="stack-lg">
      {(enCours ?? []).map((m) => (
        <Link key={m.id} href={`/espace/missions/${m.id}`} className="bandeau-direct">
          <span className={m.statut === "en_attente" ? "" : "point-direct"}>{m.statut === "en_attente" ? "" : ""}</span>
          <strong>{m.statut === "prise_en_main" ? "Miya a besoin de vous :" : m.statut === "en_cours" ? "Miya travaille en ce moment :" : "Bientôt :"}</strong> {m.titre}
          <span className="muted">— regarder en direct</span>
        </Link>
      ))}
      <section className="kpis">
        <Link href="/espace/tableau" className="kpi"><strong>{taches?.length ?? 0}</strong><span>tâches à faire</span></Link>
        <Link href="/espace/factures" className="kpi"><strong>{euros(du)}</strong><span>en attente de paiement</span></Link>
        <Link href="/espace/factures" className={`kpi ${retard.length ? "alerte" : ""}`}><strong>{retard.length}</strong><span>factures en retard</span></Link>
        <Link href="/espace/emails" className="kpi"><strong>{emailsATraiter ?? 0}</strong><span>emails à traiter</span></Link>
        <Link href="/espace/stock" className="kpi"><strong>{pieces}</strong><span>montures en stock</span></Link>
      </section>

      <div className="grid-2">
        <section className="card">
          <h2>Que puis-je faire pour vous ?</h2>
          <Depot />
        </section>

        <section className="card">
          <div className="row between">
            <h2>À faire</h2>
            <span className="row">
              {!!taches?.length && (
                <form action={supprimerDoublons}><button className="secondary">Supprimer les doublons</button></form>
              )}
              {boite && (
                <form action={releverMaintenant}><button className="secondary">Relever les emails</button></form>
              )}
            </span>
          </div>
          {!boite && (
            <p className="info"><Link href="/espace/reglages">Connectez votre boîte mail</Link> pour que j'en assure le suivi automatiquement.</p>
          )}
          {taches?.length ? (
            <ul className="taches">{(taches as TacheRow[]).map((t) => <Tache key={t.id} t={t} />)}</ul>
          ) : (
            <p className="muted">Rien à faire pour l'instant </p>
          )}
        </section>
      </div>

      <section className="stack">
        <h2>Ou demandez une tâche à Miya</h2>
        {manque && <p className="warn" role="alert">Ajoutez d'abord votre accès « {manque} » dans <Link href="/espace/acces">Sites et accès</Link>, puis relancez la tâche.</p>}
        {tachesMiya?.length ? (
          <div className="tuiles">
            {tachesMiya.map((t) => (
              <form key={t.id} action={lancerTacheMiya} className="tuile">
                <input type="hidden" name="tache_id" value={t.id} />
                <span className="tuile-icone"><ListChecks size={20} strokeWidth={1.75} aria-hidden /></span>
                <strong>{t.titre}</strong>
                <span className="muted">{t.description || (t.site ? `Sur ${t.site}` : "")}</span>
                <button className="secondary petit"><Play size={16} strokeWidth={1.75} aria-hidden />Lancer</button>
              </form>
            ))}
          </div>
        ) : <p className="muted">Aucune tâche disponible pour l'instant. Pour un client, passez par <Link href="/espace/vente">Nouvelle vente</Link> ou sa fiche dossier.</p>}
        <details className="card">
          <summary>Autres assistants (ordonnance, devis, dérogation, stock, courrier…)</summary>
          <div className="tuiles">
            {AGENTS.map((a) => (
              <Link key={a.id} href={`/espace/agents/${a.id}`} className="tuile">
                <span className="tuile-icone"><IconeMetier nom={a.icone} taille={24} /></span>
                <strong>{a.titre}</strong>
                <span className="muted">{a.description}</span>
              </Link>
            ))}
          </div>
        </details>
      </section>
    </div>
  );
}
