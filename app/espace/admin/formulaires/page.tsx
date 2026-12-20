import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { baseFormulaire, lireFormulaire } from "@/lib/formulaires-serveur";
import { FORMULAIRES, differences } from "@/lib/formulaires";
import "./formulaires.css";

const dateFr = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

/** Formulaires : la liste de ceux que la créatrice peut régler elle-même. Un formulaire n'y figure que s'il marche. */
export default async function Formulaires() {
  const { user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  const lignes = await Promise.all(FORMULAIRES.map(async (f) => {
    const [lecture, b] = await Promise.all([lireFormulaire(f.cle), baseFormulaire(f.cle, user.id)]);
    const n = b ? differences(b.base, lecture.etat.publie, lecture.etat.brouillon).length : 0;
    return { f, lecture, n };
  }));
  return (
    <div className="fm-accueil stack">
      <div>
        <h1>Formulaires</h1>
        <p className="muted">Les questions que Miya pose aux opticiens. Vous changez les titres, l’ordre, les choix proposés et la présentation, vous ajoutez des blocs et des questions. Vos réglages restent un brouillon tant que vous ne les publiez pas.</p>
      </div>
      <ul className="fm-cartes">
        {lignes.map(({ f, lecture, n }) => (
          <li key={f.cle} className="card stack">
            <div className="row between">
              <h2>{f.titre}</h2>
              {lecture.etat.publieLe ? <span className="chip succes">Version publiée le {dateFr(lecture.etat.publieLe)}</span> : <span className="chip">Formulaire d’origine</span>}
            </div>
            <p className="muted">{f.description}</p>
            {!lecture.disponible && <p className="warn" role="alert">{lecture.probleme}</p>}
            {n > 0 && <p><strong>Brouillon : {n} modification{n > 1 ? "s" : ""} non publiée{n > 1 ? "s" : ""}</strong></p>}
            <div className="row"><Link className="btn" href={`/espace/admin/formulaires/${f.cle}`}>{lecture.disponible ? "Modifier ce formulaire" : "Voir ce formulaire"}</Link></div>
          </li>
        ))}
      </ul>
      <p className="muted">Les réglages publiés seront appliqués au formulaire que voient les opticiens lors de la prochaine mise à jour de Miya ; d’ici là, ils voient le formulaire d’origine.</p>
    </div>
  );
}
