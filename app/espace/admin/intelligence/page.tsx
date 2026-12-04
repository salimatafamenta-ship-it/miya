import Link from "next/link";
import { ArrowLeft, BookOpen, Brain, CalendarClock, CalendarDays, ClipboardList, FlaskConical, History, Lightbulb, ListChecks, ListTree, MonitorPlay, Settings2, ShieldCheck, Workflow } from "lucide-react";
import { CartePortail } from "@/components/CartePortail";
import type { ComponentProps } from "react";

type Carte = ComponentProps<typeof CartePortail>;
const espaces = [
  { id: "former", titre: "Former Miya", intention: "Je veux apprendre quelque chose à Miya.", description: "Créez une procédure, montrez vos gestes ou transmettez une nouvelle méthode de travail.", icone: Brain },
  { id: "tester", titre: "Tester Miya", intention: "Je veux vérifier que Miya sait travailler.", description: "Lancez un essai, observez son travail en direct et consultez ses résultats.", icone: FlaskConical },
  { id: "ameliorer", titre: "Améliorer Miya", intention: "Je veux que Miya fasse mieux son travail.", description: "Corrigez ses erreurs, examinez ses apprentissages et définissez les règles qu’elle doit respecter.", icone: Lightbulb },
  { id: "automatiser", titre: "Automatiser Miya", intention: "Je veux que Miya travaille toute seule.", description: "Programmez les tâches récurrentes et gérez leurs horaires d’exécution.", icone: CalendarClock },
] as const;
const cartes: Record<string, Carte[]> = {
  former: [
    { titre: "Tâches principales", description: "Créer, modifier, assembler et publier des procédures complètes.", href: "/espace/admin/taches?type=principales", icone: ListChecks },
    { titre: "Mini-tâches", description: "Organiser les étapes réutilisables et consulter leurs dépendances.", href: "/espace/admin/taches?type=mini", icone: ListTree },
    { titre: "Apprentissage par démonstration", description: "Montrer directement les gestes à effectuer sur un site.", href: "/espace/admin/taches?action=montrer", icone: MonitorPlay },
    { titre: "Bibliothèque des tâches", description: "Toutes les procédures écrites ou montrées, dans un seul catalogue.", href: "/espace/admin/taches", icone: BookOpen },
    { titre: "Règles de base Miya", description: "Transmettre les connaissances métier communes à tous les magasins.", icone: Brain },
  ],
  tester: [
    { titre: "Essais du robot", description: "Consulter les missions, les résultats et les essais à relancer.", href: "/espace/missions", icone: FlaskConical },
    { titre: "Miya Live Studio", description: "Le futur espace de supervision et de collaboration en direct. Les missions existantes restent accessibles dans Essais du robot.", icone: MonitorPlay },
    { titre: "Historique et rapports", description: "Retrouver les missions et ouvrir leurs rapports, captures et journaux.", href: "/espace/missions", icone: History },
  ],
  ameliorer: [
    { titre: "Leçons de Miya", description: "Examiner, valider ou rejeter les leçons proposées.", href: "/espace/admin?vue=lecons", icone: BookOpen },
    { titre: "Propositions des opticiens", description: "Vérifier les savoir-faire proposés avant leur diffusion.", href: "/espace/admin?vue=propositions", icone: ClipboardList },
    { titre: "Règles actives", description: "Consulter et gérer les règles appliquées.", href: "/espace/admin?vue=regles", icone: ShieldCheck },
    { titre: "Historique des corrections", description: "Retrouver les corrections des opticiens.", href: "/espace/admin?vue=corrections", icone: History },
  ],
  automatiser: [
    { titre: "Planifier une tâche", description: "Ouvrir une tâche et configurer son exécution récurrente.", href: "/espace/admin/automatisations?vue=planifier", icone: CalendarDays },
    { titre: "Mes automatisations", description: "Consulter les planifications existantes dans les savoir-faire et les gérer.", href: "/espace/admin/automatisations", icone: Settings2 },
  ],
};

export default async function IntelligenceMiya({ searchParams }: { searchParams: Promise<{ espace?: string }> }) {
  const { espace } = await searchParams;
  const selection = espaces.find(e => e.id === espace);
  return <div className="page portail-page">
    {selection && <Link className="retour" href="/espace/admin/intelligence"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden /> Intelligence Miya</Link>}
    <header className="page-tete"><div><h1>{selection?.titre ?? "Intelligence Miya"}</h1>
      <p className="page-sous">{selection?.intention ?? "Que souhaitez-vous apprendre, vérifier ou améliorer aujourd’hui ?"}</p>
      {selection && <p className="page-sous">{selection.description}</p>}</div></header>
    <div className="portail-grille">
      {selection ? cartes[selection.id].map(c => <CartePortail key={c.titre} {...c} />) : espaces.map(e => <CartePortail key={e.id} titre={e.titre} intention={e.intention} description={e.description} icone={e.icone} href={`/espace/admin/intelligence?espace=${e.id}`} />)}
    </div>
  </div>;
}
