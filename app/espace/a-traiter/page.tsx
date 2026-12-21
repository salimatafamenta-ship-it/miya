import Link from "next/link";
import { ChevronRight, CircleCheck, Clock, FileWarning, Hand, ListTodo } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { Tache, type TacheRow } from "@/components/Tache";
import { ListePaginee } from "@/components/ListePaginee";
import { prevueLe } from "@/lib/mission-prevue";
import { maintenantParis } from "@/lib/tache-lancement";
const I={size:20,strokeWidth:1.75,"aria-hidden":true} as const;
export default async function ATraiter() {
  const { supabase } = await requireUser();
  const [missions, dossiers, taches] = await Promise.all([
    supabase.from("missions").select("id,titre,statut,dossier_id,updated_at,lancement:donnees->lancement").in("statut",["a_valider","attente_document","besoin_humain","prise_en_main","pause_budget"]).order("updated_at",{ascending:false}).limit(100),
    supabase.from("dossiers").select("id,titre,attente,updated_at").eq("etape","attente_document").order("updated_at",{ascending:false}).limit(100),
    supabase.from("taches").select("id,titre,detail,type,lien,created_at,dossier_id").eq("statut","a_faire").order("created_at",{ascending:false}).limit(100),
  ]);
  // Une mission prévue à une date reste « à valider » jusqu'à son jour : elle n'attend pas l'opticien, elle est montrée à part
  const maintenant=maintenantParis();
  const prevues=(missions.data??[]).flatMap(m=>{const libelle=prevueLe({statut:m.statut,donnees:{lancement:m.lancement}},maintenant);return libelle?[{...m,libelle}]:[];});
  const validations=(missions.data??[]).filter(m=>m.statut==="a_valider"&&!prevues.some(p=>p.id===m.id));
  const interventions=(missions.data??[]).filter(m=>["besoin_humain","prise_en_main","pause_budget"].includes(m.statut));
  const dossierIds=new Set((dossiers.data??[]).map(d=>d.id));
  const documents=(missions.data??[]).filter(m=>m.statut==="attente_document"&&!dossierIds.has(m.dossier_id));
  const lienMission=(m:{id:string;titre:string;statut:string})=><li key={m.id}><Link href={`/espace/missions/${m.id}`} className="ligne-lien"><Hand {...I}/><span className="ligne-texte"><strong>{m.titre}</strong><small>{m.statut==="a_valider"?"À valider":m.statut==="attente_document"?"Document manquant":m.statut==="prise_en_main"?"À vous la main":m.statut==="pause_budget"?"Pause budgétaire":"Intervention nécessaire"}</small></span><ChevronRight {...I}/></Link></li>;
  return <div className="page a-traiter-page">
    <header className="page-tete"><div><h1>À traiter</h1><p className="page-sous">Les situations qui demandent votre intervention. Les missions du robot restent dans Missions web.</p></div><Link href="/espace/missions" className="btn secondaire">Missions web</Link></header>
    <div className="a-traiter-sections">
      <section className="carte"><h2 className="titre-icone"><CircleCheck {...I}/> Validations nécessaires</h2>{missions.error?<p role="alert" className="error">Chargement impossible.</p>:validations.length?<ListePaginee taille={5} libelle="Validations nécessaires">{validations.map(lienMission)}</ListePaginee>:<p className="muted">Aucune validation nécessaire.</p>}
        {prevues.length>0&&<details className="a-traiter-prevues"><summary>{prevues.length>1?`${prevues.length} missions prévues à une date`:"1 mission prévue à une date"} : rien à faire d’ici là</summary>
          <ul className="lignes">{prevues.map(m=><li key={m.id}><Link href={`/espace/missions/${m.id}`} className="ligne-lien"><Clock {...I}/><span className="ligne-texte"><strong>{m.titre}</strong><small>{m.libelle}</small></span><ChevronRight {...I}/></Link></li>)}</ul>
        </details>}</section>
      <section className="carte"><h2 className="titre-icone"><FileWarning {...I}/> Documents manquants</h2>{dossiers.error||missions.error?<p role="alert" className="error">Chargement incomplet.</p>:null}
        <ListePaginee taille={5} libelle="Documents manquants">{(dossiers.data??[]).map(d=><li key={d.id}><Link href={`/espace/dossiers/${d.id}#documents`} className="ligne-lien"><FileWarning {...I}/><span className="ligne-texte"><strong>{d.titre}</strong><small>{(d.attente as {documents?:string[]}|null)?.documents?.join(", ")||"Document attendu"}</small></span><ChevronRight {...I}/></Link></li>)}{documents.map(lienMission)}</ListePaginee>
        {!dossiers.error&&!missions.error&&!dossiers.data?.length&&!documents.length&&<p className="muted">Aucun document manquant.</p>}
      </section>
      <section className="carte"><h2 className="titre-icone"><Hand {...I}/> Interventions nécessaires</h2>{missions.error?<p role="alert" className="error">Chargement impossible.</p>:interventions.length?<ListePaginee taille={5} libelle="Interventions nécessaires">{interventions.map(lienMission)}</ListePaginee>:<p className="muted">Aucune intervention nécessaire.</p>}</section>
      <section className="carte"><h2 className="titre-icone"><ListTodo {...I}/> Liste de tâches</h2><p className="muted">Les tâches à faire déjà enregistrées, y compris celles liées à un dossier ou à une mission.</p>{taches.error?<p role="alert" className="error">Chargement impossible.</p>:taches.data?.length?<ListePaginee taille={8} className="taches" libelle="Liste de tâches">{(taches.data as TacheRow[]).map(t=><Tache key={t.id} t={t}/>)}</ListePaginee>:<p className="muted">Aucune tâche à faire.</p>}<Link className="btn secondaire" href="/espace/tableau#a-faire">Voir sur le tableau de bord</Link></section>
    </div>
    <p className="muted">Affichage limité aux 100 éléments les plus récents par source. Les tâches et les missions ne sont pas additionnées.</p>
  </div>;
}
