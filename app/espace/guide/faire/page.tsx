import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import "@/components/guide/guide.css";

const CHOIX: [string, string, string][] = [
  ["Une nouvelle vente", "Confier un dossier à Miya, question par question", "/espace/vente?guide=1"],
  ["Un dossier en cours", "Le choisir dans la liste, puis ouvrir « Guide »", "/espace/dossiers"],
  ["Un site ou un mot de passe", "Ajouter ou changer un accès", "/espace/acces?guide=1"],
  ["Mes réponses à Miya", "Votre façon de travailler", "/espace/connaissances?guide=1"],
  ["Mon magasin", "Vos informations", "/espace/magasin?guide=1"],
  ["Mes mutuelles et plateformes", "Comment Miya travaille avec chacune", "/espace/mutuelles?guide=1"],
  ["Mes paramètres", "Délai, messagerie et préférences", "/espace/reglages?guide=1"],
  ["L’ordinateur du magasin", "Là où Miya travaille", "/espace/robot?guide=1"],
];

export default async function FaireOpticien() {
  await requireUser();
  return (
    <div className="page guide-page"><section>
      <p><Link className="guide-lien" href="/espace/guide">Tout le guide</Link></p>
      <h1>Que voulez-vous faire ?</h1>
      <p className="chapo">Le vrai écran s’ouvre. Miya vous montre chaque réglage, un par un, et c’est vous qui validez.</p>
      <ul className="guide-rangs">{CHOIX.map(([t, d, h]) => <li key={h}><Link href={h}><strong>{t}</strong><span>{d}</span></Link></li>)}</ul>
    </section></div>
  );
}
