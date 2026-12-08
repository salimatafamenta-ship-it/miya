import { IconeMetier } from "@/components/IconeMetier";
import { AlarmClock, ChevronDown, ChevronRight, Clock, Euro, Glasses, Hand, ListChecks, ListTodo, Mail, Play, RefreshCw, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { AGENTS } from "@/lib/agents/definitions";
import { Depot } from "@/components/Depot";
import { ListePaginee } from "@/components/ListePaginee";
import { Tache, type TacheRow } from "@/components/Tache";
import { lancerTacheMiya, releverMaintenant, supprimerDoublons } from "../actions";

const euros = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

export default async function TableauDeBord({ searchParams }: { searchParams: Promise<{ manque?: string }> }) {
  const { manque } = await searchParams;
  const { supabase } = await requireUser();
  // Les tâches de Miya publiées « à la demande » : ce que l'opticien peut lancer d'ici
  const { data: tachesMiya } = await supabase.from("savoir_faire").select("id, titre, site, description")
    .eq("publie", true).eq("declencheur", "manuel").order("titre");

  const [{ data: taches, count: totalTaches, error: erreurTaches }, { data: impayes }, { data: stock }, { count: emailsATraiter }, { data: boite }, { data: enCours }] = await Promise.all([
    supabase.from("taches").select("id, titre, detail, type, lien, created_at, dossier_id", { count: "exact" }).eq("statut", "a_faire").order("created_at", { ascending: false }).limit(30),
    supabase.from("factures").select("montant_ttc, montant_paye, statut").in("statut", ["emise", "payee_partiel", "en_retard"]),
    supabase.from("montures").select("quantite"),
    supabase.from("emails").select("id", { count: "exact", head: true }).eq("statut", "a_traiter"),
    supabase.from("boites_mail").select("email").maybeSingle(),
    supabase.from("missions").select("id, titre, statut").in("statut", ["prise_en_main", "en_cours", "en_attente"]).order("created_at").limit(5),
  ]);

  const du = (impayes ?? []).reduce((s, f) => s + Number(f.montant_ttc) - Number(f.montant_paye), 0);
  const retard = (impayes ?? []).filter((f) => f.statut === "en_retard");
  const pieces = (stock ?? []).reduce((s, m) => s + m.quantite, 0);

  const I = { size: 20, strokeWidth: 1.75, "aria-hidden": true } as const;
  return (
    <div className="page tableau-travail">
      <header className="page-tete">
        <div>
          <h1>Tableau de bord</h1>
          <p className="page-sous">Ce qui demande votre attention aujourd&apos;hui, et ce que Miya peut faire pour vous.</p>
        </div>
      </header>

      {(enCours ?? []).map((m) => (
        <Link key={m.id} href={`/espace/missions/${m.id}`} className={`notice${m.statut === "prise_en_main" ? " attention" : ""}`}>
          {m.statut === "en_cours" ? <span className="point-actif" aria-hidden /> : m.statut === "prise_en_main" ? <Hand {...I} /> : <Clock {...I} />}
          <span className="notice-texte">
            <strong>{m.statut === "prise_en_main" ? "Miya a besoin de vous" : m.statut === "en_cours" ? "Miya travaille en ce moment" : "Bientôt"}</strong> · {m.titre}
          </span>
          <span className="muted">Regarder en direct</span>
          <ChevronRight {...I} />
        </Link>
      ))}

      <section className="stats" aria-label="Chiffres du jour">
        <Link href="/espace/a-traiter" className="stat"><span className="stat-libelle"><ListTodo size={16} strokeWidth={1.75} aria-hidden />Tâches à faire</span><span className="stat-valeur">{erreurTaches ? "—" : totalTaches ?? taches?.length ?? 0}</span></Link>
        <Link href="/espace/factures" className="stat"><span className="stat-libelle"><Euro size={16} strokeWidth={1.75} aria-hidden />En attente de paiement</span><span className="stat-valeur">{euros(du)}</span></Link>
        <Link href="/espace/factures" className={`stat${retard.length ? " attention" : ""}`}><span className="stat-libelle"><AlarmClock size={16} strokeWidth={1.75} aria-hidden />Factures en retard</span><span className="stat-valeur">{retard.length}</span></Link>
        <Link href="/espace/emails" className="stat"><span className="stat-libelle"><Mail size={16} strokeWidth={1.75} aria-hidden />E-mails à traiter</span><span className="stat-valeur">{emailsATraiter ?? 0}</span></Link>
        <Link href="/espace/stock" className="stat"><span className="stat-libelle"><Glasses size={16} strokeWidth={1.75} aria-hidden />Montures en stock</span><span className="stat-valeur">{pieces}</span></Link>
      </section>

      <div className="tableau-priorites">
        <section className="carte tableau-demande" aria-labelledby="titre-depot">
          <h2 id="titre-depot">Que puis-je faire pour vous ?</h2>
          <p className="page-sous">Décrivez votre demande ou joignez un document.</p>
          <Depot compact />
        </section>

        <section className="carte tableau-a-faire" id="a-faire" aria-labelledby="titre-a-faire">
          <div className="section-tete">
            <div><h2 id="titre-a-faire">À faire</h2><p className="page-sous">{erreurTaches ? "Chargement impossible" : `${totalTaches ?? taches?.length ?? 0} tâche(s) à traiter`}</p></div>
            <span className="actions-ligne">
              {boite && (
                <form action={releverMaintenant}><button className="secondary petit"><RefreshCw size={16} strokeWidth={1.75} aria-hidden />Relever les emails</button></form>
              )}
              {!!taches?.length && (
                <form action={supprimerDoublons}><button className="secondary petit">Supprimer les doublons</button></form>
              )}
            </span>
          </div>
          {!boite && (
            <p className="notice"><Mail {...I} /><span className="notice-texte"><Link href="/espace/reglages">Connectez votre boîte mail</Link> pour que j&apos;en assure le suivi automatiquement.</span></p>
          )}
          {erreurTaches ? <p className="error" role="alert">Impossible de charger les tâches.</p> : taches?.length ? (
            <ListePaginee taille={5} className="taches" libelle="Tâches à faire">{(taches as TacheRow[]).map((t) => <Tache key={t.id} t={t} />)}</ListePaginee>
          ) : (
            <p className="muted">Rien à faire pour l&apos;instant.</p>
          )}
          {totalTaches !== null && totalTaches > (taches?.length ?? 0) && <p className="muted">Les {taches?.length ?? 0} tâches les plus récentes sont affichées ici.</p>}
          <Link href="/espace/a-traiter" className="btn secondaire tableau-tout">Voir l’espace À traiter <ChevronRight {...I}/></Link>
        </section>
      </div>

      <section className="section tableau-taches-miya" aria-labelledby="titre-taches-miya">
        <div className="section-tete">
          <div>
            <h2 id="titre-taches-miya">Demander une tâche à Miya</h2>
            <p className="page-sous">Les tâches prêtes à lancer pour votre magasin.</p>
          </div>
        </div>
        {manque && <p className="notice attention" role="alert"><TriangleAlert {...I} /><span className="notice-texte">Ajoutez d&apos;abord votre accès « {manque} » dans <Link href="/espace/acces">Sites et accès</Link>, puis relancez la tâche.</span></p>}
        {tachesMiya?.length ? (
          <div className="cartes-action">
            {tachesMiya.map((t) => (
              <form key={t.id} action={lancerTacheMiya} className="carte-action">
                <input type="hidden" name="tache_id" value={t.id} />
                <span className="tuile-icone"><ListChecks {...I} /></span>
                <strong>{t.titre}</strong>
                <span className="muted">{t.description || (t.site ? `Sur ${t.site}` : "")}</span>
                <button className="secondary"><Play size={18} strokeWidth={1.75} aria-hidden />Lancer</button>
              </form>
            ))}
          </div>
        ) : <p className="muted">Aucune tâche disponible pour l&apos;instant. Pour un client, passez par <Link href="/espace/vente">Nouvelle vente</Link> ou sa fiche dossier.</p>}
      </section>

      <details className="depliable">
        <summary>Autres assistants : ordonnance, devis, dérogation, stock, courrier… <ChevronDown {...I} /></summary>
        <div className="depliable-corps">
          <div className="section-tete"><h3>Compétences de Miya</h3><Link href="/espace/competences" className="btn secondaire">Voir par famille <ChevronRight {...I} /></Link></div>
          <div className="cartes-action">
            {AGENTS.map((a) => (
              <Link key={a.id} href={`/espace/agents/${a.id}`} className="carte-action">
                <span className="tuile-icone"><IconeMetier nom={a.icone} /></span>
                <strong>{a.titre}</strong>
                <span className="muted">{a.description}</span>
              </Link>
            ))}
          </div>
        </div>
      </details>
    </div>
  );
}
