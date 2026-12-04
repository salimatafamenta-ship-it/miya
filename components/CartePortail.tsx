import Link from "next/link";
import { ArrowRight, type LucideIcon } from "lucide-react";

export function CartePortail({ titre, description, href, icone: Icone, intention, action = "Accéder à cet espace" }: {
  titre: string; description: string; href?: string; icone: LucideIcon; intention?: string; action?: string;
}) {
  const contenu = <>
    <span className="portail-icone"><Icone size={24} strokeWidth={1.75} aria-hidden /></span>
    <h2>{titre}</h2>
    {intention && <p className="portail-intention">{intention}</p>}
    <p className="portail-description">{description}</p>
    <span className="portail-action">{href ? <>{action}<ArrowRight size={20} strokeWidth={1.75} aria-hidden /></> : "Prévu — non disponible actuellement"}</span>
  </>;
  return href ? <Link className="portail-carte" href={href}>{contenu}</Link> : <section className="portail-carte portail-a-venir">{contenu}</section>;
}
