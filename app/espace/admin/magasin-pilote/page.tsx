import Link from "next/link";
import { ArrowLeft, BookOpen, Bot, FolderOpen, LayoutDashboard, Mail, History, LifeBuoy, PackagePlus, Receipt, Settings, ShoppingBag, Workflow } from "lucide-react";
import { CartePortail } from "@/components/CartePortail";
import type { ComponentProps } from "react";

type Carte = ComponentProps<typeof CartePortail>;
const principales: Carte[] = [
  { titre: "Dossiers du magasin", description: "Consulter les dossiers et suivre leur traitement.", href: "/espace/dossiers", icone: FolderOpen },
  { titre: "Nouvelle vente", description: "Créer un dossier et confier une opération à Miya.", href: "/espace/vente", icone: ShoppingBag },
  { titre: "Robot du magasin", description: "Installer, connecter et vérifier le robot.", href: "/espace/robot", icone: Bot },
  { titre: "Ce que Miya sait", description: "Consulter les connaissances du magasin.", href: "/espace/connaissances", icone: BookOpen },
  { titre: "Réglages du magasin", description: "Gérer les paramètres et les informations du magasin.", href: "/espace/reglages", icone: Settings },
  { titre: "Autres outils du magasin", description: "Retrouver les outils administratifs et les compétences.", href: "/espace/admin/magasin-pilote?vue=outils", icone: LayoutDashboard },
];
const outils: Carte[] = [
  { titre: "Assistant du magasin", description: "Accéder à l’accueil et au compositeur de l’opticien.", href: "/espace/assistant", icone: Bot },
  { titre: "E-mails", description: "Consulter et traiter les messages.", href: "/espace/emails", icone: Mail },
  { titre: "Factures et paiements", description: "Consulter les factures et règlements.", href: "/espace/factures", icone: Receipt },
  { titre: "Tableau de bord", description: "Voir les indicateurs, tâches et compétences existantes.", href: "/espace/tableau", icone: LayoutDashboard },
  { titre: "Entrées en stock", description: "Accéder aux outils de stock existants.", href: "/espace/stock", icone: PackagePlus },
  { titre: "Historique", description: "Consulter les traitements précédents.", href: "/espace/historique", icone: History },
  { titre: "Support", description: "Accéder aux demandes d’aide.", href: "/espace/support", icone: LifeBuoy },
  { titre: "Missions web", description: "Consulter les missions et leurs résultats.", href: "/espace/missions", icone: Workflow },
];
export default async function MagasinPilote({ searchParams }: { searchParams: Promise<{ vue?: string }> }) {
  const { vue } = await searchParams;
  const autres = vue === "outils";
  return <div className="page portail-page">
    {autres && <Link className="retour" href="/espace/admin/magasin-pilote"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden /> Magasin pilote</Link>}
    <header className="page-tete"><div><h1>{autres ? "Autres outils du magasin" : "Magasin pilote"}</h1><p className="page-sous">Retrouvez les outils du magasin associé à votre compte créateur. Les opérations réelles restent soumises aux autorisations existantes.</p></div></header>
    <div className="portail-grille">{(autres ? outils : principales).map(c => <CartePortail key={c.titre} {...c} />)}</div>
  </div>;
}
