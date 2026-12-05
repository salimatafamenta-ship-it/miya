import { Bot, Download, Monitor, ShieldCheck } from "lucide-react";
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

  const quand = (iso: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date(iso));

  return (
    <div className="page page-formulaire">
      <header className="page-tete">
        <div>
          <h1>Robot du magasin</h1>
          <p className="page-sous">
            Le robot Miya travaille dans Google Chrome, sur un PC du magasin, avec le compte Google du magasin :
            il retrouve vos mots de passe enregistrés et se connecte depuis le magasin, comme vous.
          </p>
        </div>
      </header>

      <section className="section" aria-labelledby="titre-robots">
        <h2 id="titre-robots">Robots installés</h2>
        {robots?.length ? (
          <ul className="groupe-reglages">
            {robots.map((r) => (
              <li key={r.id} className="reglage">
                <span className="tuile-icone"><Monitor size={20} strokeWidth={1.75} aria-hidden /></span>
                <span className="ligne-texte">
                  <strong>{r.nom}</strong>
                  <small>{enLigne(r.id) ? "En ligne" : r.vu_le ? `Vu le ${quand(r.vu_le)}` : "Jamais connecté"} · installé le {new Date(r.created_at).toLocaleDateString("fr-FR")}</small>
                </span>
                <span className={`chip${enLigne(r.id) ? " succes" : ""}`}>{enLigne(r.id) ? "En ligne" : "Hors ligne"}</span>
                <span className="actions-ligne">
                  <form action={reconnecterGoogle.bind(null, r.id)}><button className="btn secondaire petit">Reconnecter le compte Google</button></form>
                  <form action={revoquerRobot.bind(null, r.id)}><button className="btn fantome petit">Déconnecter ce PC</button></form>
                </span>
              </li>
            ))}
          </ul>
        ) : <div className="etat"><Bot size={28} strokeWidth={1.75} aria-hidden /><h3>Aucun robot installé pour l&apos;instant.</h3><p>Suivez les trois étapes ci-dessous sur un PC du magasin.</p></div>}
      </section>

      <details className="depliable installation-repliee" open={!robots?.length}>
        <summary id="titre-installer">Installer le robot sur un PC du magasin</summary><div className="depliable-corps">
        <ol className="etapes-installation">
          <li>
            <strong>Téléchargez le robot</strong> sur le PC du magasin (Windows, avec Google Chrome).
            <p><a href="/robot/Installer-Robot-Miya.cmd" download className="btn primaire"><Download size={18} strokeWidth={1.75} aria-hidden />Télécharger le robot Miya</a></p>
            <span className="muted">Ouvrez le fichier téléchargé. Si Windows affiche « Windows a protégé votre ordinateur »,
              cliquez sur <strong>Informations complémentaires</strong> puis <strong>Exécuter quand même</strong>.</span>
            <details><summary className="muted">Ou, à la place : installer en collant une ligne dans PowerShell</summary>
              <pre className="commande">{commande}</pre>
            </details>
          </li>
          <li><strong>Saisissez ce code</strong> quand l&apos;installateur le demande :
            <CodeJumelage />
          </li>
          <li><strong>Connectez le compte Google du magasin</strong> dans la fenêtre Chrome qui s&apos;ouvre, activez la
            synchronisation (mots de passe compris), puis fermez Chrome.</li>
        </ol>
        <p className="notice"><ShieldCheck size={20} strokeWidth={1.75} aria-hidden /><span className="notice-texte">
          Le robot démarre ensuite tout seul à chaque allumage du PC. Il ne voit que les données de votre magasin
          et s&apos;arrête si l&apos;abonnement est suspendu. Conseil : utilisez un compte Google dédié au magasin, qui ne contient que les mots de passe professionnels.
        </span></p>
        </div></details>
    </div>
  );
}
