import { Download } from "lucide-react";
import { headers } from "next/headers";
import { requireUser } from "@/lib/supabase/server";
import { reconnecterGoogle, revoquerRobot } from "../actions";
import { CodeJumelage } from "./CodeJumelage";

/** Robot Miya : installation sur le PC du magasin, jumelage, état et déconnexion. */
export default async function RobotPage() {
  const { supabase } = await requireUser();
  const [{ data: robots }, { data: vus }] = await Promise.all([
    supabase.from("robots_magasin").select("id, nom, created_at, vu_le").is("revoque_le", null).order("created_at"),
    supabase.from("robots_actifs").select("cle, vu_le").like("cle", "robot:%"),
  ]);
  const enLigne = (id: string) => (vus ?? []).some((v) => v.cle === `robot:${id}` && Date.now() - new Date(v.vu_le).getTime() < 60_000);
  const h = await headers();
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? `https://${h.get("host")}`;
  const commande = `powershell -ExecutionPolicy Bypass -Command "irm ${site}/robot/installer.ps1 | iex"`;

  return (
    <div className="stack-lg narrow">
      <h1>Robot du magasin</h1>
      <p className="muted">
        Le robot Miya travaille dans Google Chrome, sur un PC du magasin, avec le compte Google du magasin :
        il retrouve vos mots de passe enregistrés et se connecte depuis le magasin, comme vous.
      </p>

      <section className="card stack">
        <h2>Robots installés</h2>
        {(robots ?? []).map((r) => (
          <div key={r.id} className="row between lecon">
            <span>
              {enLigne(r.id) ? "" : ""} <strong>{r.nom}</strong>
              <br /><span className="muted">
                {enLigne(r.id) ? "En ligne" : r.vu_le ? `Vu le ${new Date(r.vu_le).toLocaleString("fr-FR")}` : "Jamais connecté"}
                {" · "}installé le {new Date(r.created_at).toLocaleDateString("fr-FR")}
              </span>
            </span>
            <span className="row">
              <form action={reconnecterGoogle.bind(null, r.id)}><button className="secondary">Reconnecter le compte Google</button></form>
              <form action={revoquerRobot.bind(null, r.id)}><button className="secondary">Déconnecter ce PC</button></form>
            </span>
          </div>
        ))}
        {!robots?.length && <p className="muted">Aucun robot installé pour l'instant.</p>}
      </section>

      <section className="card stack">
        <h2>Installer le robot sur un PC du magasin</h2>
        <ol className="stack">
          <li>Sur le PC du magasin (Windows, avec Google Chrome), téléchargez le robot :
            <p><a href="/robot/Installer-Robot-Miya.cmd" download className="btn"><Download size={18} strokeWidth={1.75} aria-hidden />Télécharger le robot Miya</a></p>
            <span className="muted">Ouvrez le fichier téléchargé. Si Windows affiche « Windows a protégé votre ordinateur »,
              cliquez sur <strong>Informations complémentaires</strong> puis <strong>Exécuter quand même</strong>.</span>
            <details><summary className="muted">Ou, à la place : installer en collant une ligne dans PowerShell</summary>
              <pre className="commande">{commande}</pre>
            </details>
          </li>
          <li>Quand l'installateur le demande, saisissez ce code :
            <CodeJumelage />
          </li>
          <li>Une fenêtre Chrome s'ouvre : connectez le <strong>compte Google du magasin</strong>, activez la
            <strong> synchronisation</strong> (mots de passe compris), puis fermez Chrome.</li>
        </ol>
        <p className="muted">
          Le robot démarre ensuite tout seul à chaque allumage du PC. Il ne voit que les données de votre magasin
          et s'arrête si l'abonnement est suspendu.
        </p>
        <p className="muted">Conseil : utilisez un compte Google dédié au magasin, qui ne contient que les mots de passe professionnels.</p>
      </section>
    </div>
  );
}
