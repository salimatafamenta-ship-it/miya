// « Changer de tâche » : rouvre « Nouvelle vente » sur ce dossier (/espace/vente?dossier=<id>), préremplie avec ce que
// le dossier sait déjà ; les boutons du récapitulatif agissent alors sur ce dossier, aucun nouveau dossier n'est créé.
import { ArrowLeftRight, Pencil } from "lucide-react";
import Link from "next/link";

/** Lien vers le changement de tâche ; `choix` présélectionne un point de départ, `page` ouvre une sous-page. */
export function lienChangerTache(dossierId: string, o: { choix?: string; page?: "recapitulatif.lancement" } = {}) {
  const q = new URLSearchParams({ dossier: dossierId, ...(o.choix ? { choix: o.choix } : {}), ...(o.page ? { page: o.page } : {}) });
  return `/espace/vente?${q.toString()}`;
}

export function ChangerTache({ dossierId, className = "btn secondaire", libelle = "Changer de tâche", choix, page }: {
  dossierId: string; className?: string; libelle?: string; choix?: string; page?: "recapitulatif.lancement";
}) {
  // « Modifier » (récapitulatif) : un crayon ; « Changer de tâche » : deux flèches
  const Icone = page ? Pencil : ArrowLeftRight;
  return <Link href={lienChangerTache(dossierId, { choix, page })} className={`${className} changer-tache`}>
    <Icone size={18} strokeWidth={1.75} aria-hidden />{libelle}
  </Link>;
}
