// Icônes Lucide des éléments métier (assistants, catégories d'accès, sujets de connaissance) :
// les définitions stockent un nom d'icône, jamais un emoji (design system §3).
import {
  Archive, Bell, ChartNoAxesColumn, Circle, CircleCheck, CreditCard, Euro, Eye, FilePen, FileText, FolderArchive, FolderOpen,
  Glasses, Landmark, Link, Mail, MessageCircle, Microscope, Monitor, MonitorCog, Package, PackagePlus, Receipt, ShieldPlus,
  Sparkles, Star, Store, type LucideIcon,
} from "lucide-react";

const ICONES: Record<string, LucideIcon> = {
  Archive, Bell, ChartNoAxesColumn, Circle, CircleCheck, CreditCard, Euro, Eye, FilePen, FileText, FolderArchive, FolderOpen,
  Glasses, Landmark, Link, Mail, MessageCircle, Microscope, Monitor, MonitorCog, Package, PackagePlus, Receipt, ShieldPlus,
  Sparkles, Star, Store,
};

export function IconeMetier({ nom, taille = 20, className }: { nom?: string | null; taille?: number; className?: string }) {
  const I = (nom && ICONES[nom]) || Sparkles;
  return <I size={taille} strokeWidth={1.75} aria-hidden className={className} />;
}
