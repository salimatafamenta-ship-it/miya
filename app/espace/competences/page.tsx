import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { AGENTS } from "@/lib/agents/definitions";
import { IconeMetier } from "@/components/IconeMetier";
const familles=[
  {titre:"Vente et équipement",ids:["ordonnance","devis","adaptation","commande_verres"]},
  {titre:"Tiers payant",ids:["prise_en_charge","derogation"]},
  {titre:"Gestion financière",ids:["facturation","paiements","relance"]},
  {titre:"Gestion du magasin",ids:["stock","courrier"]},
];
export default async function Competences(){
  await requireUser();
  return <div className="page portail-page"><Link href="/espace/tableau" className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden/>Tableau de bord</Link>
  <header className="page-tete"><div><h1>Compétences de Miya</h1><p className="page-sous">Retrouvez les assistants métier existants, regroupés par domaine.</p></div></header>
  {familles.map(f=><section key={f.titre} className="section"><h2>{f.titre}</h2><div className="portail-grille">{AGENTS.filter(a=>f.ids.includes(a.id)).map(a=><Link key={a.id} href={`/espace/agents/${a.id}`} className="portail-carte"><span className="portail-icone"><IconeMetier nom={a.icone} taille={24}/></span><h3>{a.titre}</h3><p className="portail-description">{a.description}</p><span className="portail-action">Ouvrir l’assistant</span></Link>)}</div></section>)}
  </div>;
}
