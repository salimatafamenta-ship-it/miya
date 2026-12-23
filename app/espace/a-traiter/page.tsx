import Link from "next/link";
import { ChevronRight, CircleCheck, Clock, FileWarning, Hand, ListTodo, Pause, Play } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { ListePaginee } from "@/components/ListePaginee";
import { grouperTaches, missionDeTache, type MissionTri } from "@/lib/taches-priorite";
import { TachesParPriorite, type TacheAffichee } from "./TachesParPriorite";
import { nettoyerTachesDuMagasin } from "./actions";
import "./a-traiter.css";
import { prevueLe } from "@/lib/mission-prevue";
import { maintenantParis } from "@/lib/tache-lancement";
import { COLONNES_REGLEE, sansMissionsReglees, type MissionDeListe } from "@/lib/missions-reglees";
import { estEnPause, LIBELLE_EN_PAUSE, STATUT_EN_PAUSE } from "@/lib/mission-pause";
import { relancerMission } from "../actions";
const I={size:20,strokeWidth:1.75,"aria-hidden":true} as const;
export default async function ATraiter() {
  const { supabase, user } = await requireUser();
  // Avant de lire : les tâches qui n'ont plus lieu d'être sont fermées (jamais supprimées, jamais celles de l'opticien)
  const fermees = await nettoyerTachesDuMagasin();
  const [missions, dossiers, taches] = await Promise.all([
    supabase.from("missions").select(`${COLONNES_REGLEE}, lancement:donnees->lancement, pause:resultat->>pause, pause_raison:resultat->>raison`).eq("owner_id",user.id).in("statut",["a_valider","attente_document","besoin_humain","prise_en_main","pause_budget",STATUT_EN_PAUSE]).order("updated_at",{ascending:false}).limit(100),
    supabase.from("dossiers").select("id,titre,attente,updated_at").eq("etape","attente_document").order("updated_at",{ascending:false}).limit(100),
    supabase.from("taches").select("id,titre,detail,type,source,lien,created_at,dossier_id").eq("owner_id",user.id).eq("statut","a_faire").order("created_at",{ascending:false}).limit(100),
  ]);
  // Priorité des tâches : les missions liées et celles des mêmes dossiers (quel essai est le dernier), les noms des dossiers
  const lues=(taches.data??[]) as TacheAffichee[];
  const idsMissions=[...new Set(lues.map(missionDeTache).filter((x):x is string=>!!x))];
  const idsDossiers=[...new Set(lues.map(t=>t.dossier_id).filter((x):x is string=>!!x))];
  const [liees, duDossier, nomsDossiers] = await Promise.all([
    idsMissions.length?supabase.from("missions").select("id,statut,dossier_id,titre,created_at,updated_at").eq("owner_id",user.id).in("id",idsMissions):Promise.resolve({data:[] as MissionTri[]}),
    idsDossiers.length?supabase.from("missions").select("id,statut,dossier_id,titre,created_at,updated_at").eq("owner_id",user.id).in("dossier_id",idsDossiers).order("created_at",{ascending:false}).limit(500):Promise.resolve({data:[] as MissionTri[]}),
    idsDossiers.length?supabase.from("dossiers").select("id,titre").eq("owner_id",user.id).in("id",idsDossiers):Promise.resolve({data:[] as {id:string;titre:string}[]}),
  ]);
  const missionsTri=new Map<string,MissionTri>([...(duDossier.data??[]),...(liees.data??[])].map(m=>[m.id as string,m as MissionTri]));
  const groupes=grouperTaches(lues,missionsTri);
  const dossiersNoms=Object.fromEntries((nomsDossiers.data??[]).map(d=>[d.id as string,String(d.titre??"Dossier")]));
  // Une mission prévue à une date reste « à valider » jusqu'à son jour : elle n'attend pas l'opticien, elle est montrée à part
  const maintenant=maintenantParis();
  // Une mission arrêtée réglée (même règle que la fiche du dossier) n'attend plus l'opticien : elle n'est pas listée
  const vues=await sansMissionsReglees(supabase,user.id,(missions.data??[]) as (MissionDeListe&{titre:string;lancement?:unknown;pause?:string|null;pause_raison?:string|null})[]);
  // Une mission en pause n'est ni bloquée ni urgente : une ligne « En pause » avec « Reprendre » (aussi le repli « besoin de vous » d'avant la mise à jour de la base)
  const enPause=vues.filter(m=>estEnPause({statut:m.statut,resultat:{pause:m.pause,raison:m.pause_raison}}));
  const prevues=(missions.data??[]).flatMap(m=>{const libelle=prevueLe({statut:m.statut,donnees:{lancement:m.lancement}},maintenant);return libelle?[{...m,libelle}]:[];});
  const validations=(missions.data??[]).filter(m=>m.statut==="a_valider"&&!prevues.some(p=>p.id===m.id));
  const interventions=vues.filter(m=>["besoin_humain","prise_en_main","pause_budget"].includes(m.statut)&&!enPause.includes(m));
  const dossierIds=new Set((dossiers.data??[]).map(d=>d.id));
  const documents=vues.filter(m=>m.statut==="attente_document"&&!dossierIds.has(m.dossier_id));
  const lienMission=(m:{id:string;titre:string;statut:string})=><li key={m.id}><Link href={`/espace/missions/${m.id}`} className="ligne-lien"><Hand {...I}/><span className="ligne-texte"><strong>{m.titre}</strong><small>{m.statut==="a_valider"?"À valider":m.statut==="attente_document"?"Document manquant":m.statut==="prise_en_main"?"À vous la main":m.statut==="pause_budget"?"Pause budgétaire":"Intervention nécessaire"}</small></span><ChevronRight {...I}/></Link></li>;
  return <div className="page a-traiter-page">
    <header className="page-tete"><div><h1>À traiter</h1><p className="page-sous">Les situations qui demandent votre intervention. Les missions du robot restent dans Missions web.</p></div><Link href="/espace/missions" className="btn secondaire">Missions web</Link></header>
    <div className="a-traiter-sections">
      <section className="carte att-taches"><h2 className="titre-icone"><ListTodo {...I}/> Tâches</h2><p className="muted">Classées par priorité, puis par dossier : la plus récente d’abord.</p>{fermees>0&&<p className="att-nettoyage">{fermees>1?`Miya vient de fermer ${fermees} tâches qui n’avaient plus lieu d’être`:"Miya vient de fermer 1 tâche qui n’avait plus lieu d’être"} (mission relancée, terminée ou arrêtée, essai dépassé, doublon). Rien n’est supprimé.</p>}{taches.error?<p role="alert" className="error">Chargement impossible.</p>:<TachesParPriorite groupes={groupes} dossiers={dossiersNoms}/>}<Link className="btn secondaire" href="/espace/tableau#a-faire">Voir sur le tableau de bord</Link></section>
      <section className="carte"><h2 className="titre-icone"><CircleCheck {...I}/> Validations nécessaires</h2>{missions.error?<p role="alert" className="error">Chargement impossible.</p>:validations.length?<ListePaginee taille={5} libelle="Validations nécessaires">{validations.map(lienMission)}</ListePaginee>:<p className="muted">Aucune validation nécessaire.</p>}
        {prevues.length>0&&<details className="a-traiter-prevues"><summary>{prevues.length>1?`${prevues.length} missions prévues à une date`:"1 mission prévue à une date"} : rien à faire d’ici là</summary>
          <ul className="lignes">{prevues.map(m=><li key={m.id}><Link href={`/espace/missions/${m.id}`} className="ligne-lien"><Clock {...I}/><span className="ligne-texte"><strong>{m.titre}</strong><small>{m.libelle}</small></span><ChevronRight {...I}/></Link></li>)}</ul>
        </details>}</section>
      <section className="carte"><h2 className="titre-icone"><FileWarning {...I}/> Documents manquants</h2>{dossiers.error||missions.error?<p role="alert" className="error">Chargement incomplet.</p>:null}
        <ListePaginee taille={5} libelle="Documents manquants">{(dossiers.data??[]).map(d=><li key={d.id}><Link href={`/espace/dossiers/${d.id}#documents`} className="ligne-lien"><FileWarning {...I}/><span className="ligne-texte"><strong>{d.titre}</strong><small>{(d.attente as {documents?:string[]}|null)?.documents?.join(", ")||"Document attendu"}</small></span><ChevronRight {...I}/></Link></li>)}{documents.map(lienMission)}</ListePaginee>
        {!dossiers.error&&!missions.error&&!dossiers.data?.length&&!documents.length&&<p className="muted">Aucun document manquant.</p>}
      </section>
      <section className="carte"><h2 className="titre-icone"><Hand {...I}/> Interventions nécessaires</h2>{missions.error?<p role="alert" className="error">Chargement impossible.</p>:interventions.length?<ListePaginee taille={5} libelle="Interventions nécessaires">{interventions.map(lienMission)}</ListePaginee>:<p className="muted">Aucune intervention nécessaire.</p>}</section>
      {enPause.length>0&&<section className="carte"><h2 className="titre-icone"><Pause {...I}/> {LIBELLE_EN_PAUSE}</h2><p className="muted">Ce que Miya a déjà fait est gardé : elle continue d’où elle s’est arrêtée.</p>
        <ul className="lignes att-pauses" aria-label="Missions en pause">{enPause.map(m=><li key={m.id}>
          <Link href={`/espace/missions/${m.id}`} className="ligne-lien"><Pause {...I}/><span className="ligne-texte"><strong>{m.titre}</strong><small>{LIBELLE_EN_PAUSE}</small></span></Link>
          <form action={relancerMission.bind(null,m.id)}><button className="btn secondaire"><Play size={18} strokeWidth={1.75} aria-hidden/>Reprendre</button></form>
        </li>)}</ul></section>}

    </div>
    <p className="muted">Affichage limité aux 100 éléments les plus récents par source. Les tâches et les missions ne sont pas additionnées.</p>
  </div>;
}
