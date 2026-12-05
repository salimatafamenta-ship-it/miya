import { requireUser } from "@/lib/supabase/server";
import { CartePortail } from "@/components/CartePortail";
import { Receipt, Landmark, FileText, Wallet, Clock, CircleAlert, ChartNoAxesColumn, History } from "lucide-react";
import type { ComponentProps } from "react";
type Carte = ComponentProps<typeof CartePortail>;
const cartes: Carte[] = [
  { titre:"Factures et paiements", description:"Consulter les factures, enregistrer les règlements et suivre les soldes.", href:"/espace/factures", icone:Receipt },
  { titre:"Rapprochement bancaire", description:"Associer les encaissements bancaires aux factures. Connexion et rapprochement non disponibles actuellement.", icone:Landmark },
  { titre:"NOEMIE et décomptes", description:"Rassembler les retours des organismes payeurs. Import et traitement non disponibles actuellement.", icone:FileText },
  { titre:"Contrôle des paiements", description:"Analyser les paiements et les factures en attente avec l’assistant existant.", href:"/espace/agents/paiements", icone:Wallet },
  { titre:"Recouvrement", description:"Préparer les relances des impayés avec l’assistant existant.", href:"/espace/agents/relance", icone:Clock },
  { titre:"Rejets et litiges", description:"Centraliser les rejets et leur résolution. Espace dédié à venir.", icone:CircleAlert },
  { titre:"Analyse financière", description:"Consulter les indicateurs actuels dans le tableau de bord.", href:"/espace/tableau", icone:ChartNoAxesColumn },
  { titre:"Historique financier", description:"Retrouver les actions financières dans l’historique existant.", href:"/espace/historique?famille=finance", icone:History },
];
export default async function MiyaFinance() {
  await requireUser();
  return <div className="page portail-page"><header className="page-tete"><div><h1>Miya Finance</h1><p className="page-sous">Retrouvez les outils financiers de votre magasin. Les espaces à venir sont identifiés.</p></div></header>
    <div className="portail-grille">{cartes.map(c => <CartePortail key={c.titre} {...c} />)}</div>
  </div>;
}
