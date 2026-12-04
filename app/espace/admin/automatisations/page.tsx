import Link from "next/link";
import { ArrowLeft, CalendarClock, Plus } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { basculerPlanification, supprimerPlanification } from "../../actions";
import { quand, type Plan } from "../taches/[id]/Planification";
export default async function Automatisations({searchParams}:{searchParams:Promise<{vue?:string}>}){
 const {vue}=await searchParams;const planifier=vue==="planifier";
 const {supabase,user}=await requireUser();
 const [ts,ps]=await Promise.all([
  supabase.from("savoir_faire").select("id,titre,site,declencheur,publie").eq("owner_id",user.id).order("titre"),
  supabase.from("planifications").select("id,savoir_faire_id,frequence,heure,jour_semaine,jour_mois,actif,derniere_execution").order("created_at")
 ]);
 const taches=ts.data??[];const ids=new Map(taches.map(t=>[t.id,t]));const plans=(ps.data??[]).filter(p=>ids.has(p.savoir_faire_id));
 return <div className="page automatisations-page">
  <Link href="/espace/admin/intelligence?espace=automatiser" className="retour"><ArrowLeft size={18} aria-hidden/>Automatiser Miya</Link>
  <header className="page-tete"><div><h1>{planifier?"Planifier une tâche":"Mes automatisations"}</h1><p className="page-sous">Gérer les exécutions récurrentes, indépendamment de l’apprentissage.</p></div>{!planifier&&<Link href="/espace/admin/automatisations?vue=planifier" className="btn primaire"><Plus size={18} aria-hidden/>Planifier une tâche</Link>}</header>
  <nav className="portail-filtres" aria-label="Automatisations"><Link href="/espace/admin/automatisations" className={"btn "+(!planifier?"primaire":"secondaire")}>Mes automatisations</Link><Link href="/espace/admin/automatisations?vue=planifier" className={"btn "+(planifier?"primaire":"secondaire")}>Planifier</Link></nav>
  {(ts.error||ps.error)&&<p className="error" role="alert">Les données n’ont pas pu être chargées entièrement.</p>}
  {planifier?<><section className="carte"><h2>Choisir une tâche récurrente</h2><p>Le moteur actuel ne distingue pas encore explicitement les tâches récurrentes des tâches à la demande. Les nouvelles planifications ne sont donc pas proposées ici tant que cette éligibilité n’est pas définie.</p><p className="muted">Les automatisations existantes restent consultables et modifiables depuis leur liste. Aucune planification n’a été supprimée.</p></section>
  <details className="depliable"><summary>Tâches à classifier ({taches.filter(t=>!t.declencheur||t.declencheur==="manuel").length})</summary><div className="depliable-corps"><ul className="lignes">{taches.filter(t=>!t.declencheur||t.declencheur==="manuel").map(t=><li key={t.id}><Link href={`/espace/admin/taches/${t.id}`}>{t.titre}</Link> · À vérifier</li>)}</ul></div></details>
  <details className="depliable"><summary>Tâches événementielles et mini-tâches ({taches.filter(t=>t.declencheur&&t.declencheur!=="manuel").length})</summary><div className="depliable-corps"><p className="muted">Ces tâches ne sont pas proposées à la planification horaire directe.</p><ul className="lignes">{taches.filter(t=>t.declencheur&&t.declencheur!=="manuel").map(t=><li key={t.id}><Link href={`/espace/admin/taches/${t.id}`}>{t.titre}</Link> · {t.declencheur==="etape"?"Mini-tâche":"Déclenchée par un dossier"}</li>)}</ul></div></details></>:<section className="carte"><h2>Planifications enregistrées ({plans.length})</h2>{!plans.length&&!ps.error&&<p className="muted">Aucune planification enregistrée.</p>}
  <ul className="lignes">{plans.map(p=><li key={p.id} className="automatisation-ligne"><CalendarClock size={20} aria-hidden/><div className="ligne-texte"><Link href={`/espace/admin/taches/${p.savoir_faire_id}`}><strong>{ids.get(p.savoir_faire_id)?.titre}</strong></Link><small>{quand(p as Plan)}</small><small>{p.derniere_execution?"Dernière exécution : "+new Date(p.derniere_execution).toLocaleString("fr-FR"):"Pas d’exécution enregistrée"}</small></div><span className="chip">{p.actif?"Active":"En pause"}</span><div className="actions-ligne"><FormulaireActionProtegee action={basculerPlanification.bind(null,p.id,!p.actif)} libelle={p.actif?"Pause":"Reprendre"} attente="Enregistrement…" bouton="btn secondaire petit"/><BoutonConfirmer action={supprimerPlanification.bind(null,p.id)} className="btn fantome petit" message="Supprimer cette planification ? La tâche sera conservée.">Supprimer</BoutonConfirmer></div></li>)}</ul></section>}
 </div>
}
