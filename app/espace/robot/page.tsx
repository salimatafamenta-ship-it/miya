import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { affecterMissionPoste, deconnecterPoste, demanderReconnexionPoste, modifierPoste, recupererMissionPoste } from "./actions-postes";
import { Bot, Download, Monitor, ShieldCheck } from "lucide-react";
import { headers } from "next/headers";
import { requireUser } from "@/lib/supabase/server";
import { CodeJumelage } from "./CodeJumelage";

/** Robot Miya : installation sur le PC du magasin, jumelage, état et déconnexion. */
export default async function RobotPage() {
  const { supabase, user } = await requireUser();
  const [{ data: robots }, { data: vus }, { data: postes }, { data: magasin }, { data: missions }, { data: baux }] = await Promise.all([
    supabase.from("robots_magasin").select("id, nom, created_at, vu_le").is("revoque_le", null).order("created_at"),
    supabase.from("robots_actifs").select("cle, vu_le, version").like("cle", "robot:%"),
    supabase.from("robots_magasin").select("id, pause_demandee").eq("owner_id", user.id).is("revoque_le", null),
    supabase.from("magasins").select("robot_prefere_id").eq("owner_id", user.id).maybeSingle(),
    supabase.from("missions").select("id, titre, robot_cible_id").eq("owner_id", user.id).in("statut", ["a_valider", "en_attente"]).limit(30),
    supabase.from("robot_executions").select("mission_id, robot_id, pris_le").eq("owner_id", user.id),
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
            {robots.map((r) => {
              const signal = vus?.find((v) => v.cle === `robot:${r.id}`);
              const bail = baux?.find((b) => b.robot_id === r.id);
              const pause = postes?.find((p) => p.id === r.id)?.pause_demandee === true;
              const enService = enLigne(r.id);
              const etat = bail ? (enService ? "Mission en cours" : "Signal perdu pendant la mission")
                : !enService ? "Hors ligne" : pause ? "En pause" : "Disponible";
              return (
              <li key={r.id} className="reglage">
                <span className="tuile-icone"><Monitor size={20} strokeWidth={1.75} aria-hidden /></span>
                <span className="ligne-texte">
                  <strong>{r.nom}{magasin?.robot_prefere_id === r.id && " · Poste préféré"}</strong>
                  {signal?.version && <small>Version {String(signal.version).slice(0, 7)}</small>}
                  {bail && <a href={`/espace/missions/${bail.mission_id}`}>Consulter la mission prise en charge</a>}
                  <small>{enLigne(r.id) ? "En ligne" : r.vu_le ? `Vu le ${quand(r.vu_le)}` : "Jamais connecté"} · installé le {new Date(r.created_at).toLocaleDateString("fr-FR")}</small>
                </span>
                <span className={`chip${enService && !pause && !bail ? " succes" : ""}`}>{etat}</span>
                <span className="actions-ligne">
                  {postes && <details className="depliable"><summary>Configurer le poste</summary>
                    <FormulaireActionProtegee action={modifierPoste.bind(null,r.id)} libelle="Enregistrer" attente="Enregistrement…">
                      <label>Nom du poste<input name="nom" required maxLength={60} defaultValue={r.nom} /></label>
                      <label>Action<select name="action"><option value="renommer">Renommer</option>
                        <option value="preferer">Définir comme poste préféré</option>
                        {pause ? <option value="reprendre">Reprendre</option> : <option value="pause">Mettre en pause après la mission</option>}
                      </select></label>
                    </FormulaireActionProtegee></details>}
                  <form action={demanderReconnexionPoste.bind(null, r.id)}><button className="btn secondaire petit">Reconnecter le compte Google</button></form>
                  <form action={deconnecterPoste.bind(null, r.id)}><button className="btn fantome petit">Déconnecter ce PC</button></form>
                </span>
              </li>
            ); })}
          </ul>
        ) : <div className="etat"><Bot size={28} strokeWidth={1.75} aria-hidden /><h3>Aucun robot installé pour l&apos;instant.</h3><p>Suivez les trois étapes ci-dessous sur un PC du magasin.</p></div>}
      </section>

      {!!postes && !!missions?.length && !!robots?.length && <section className="carte stack">
        <h2>Attribuer une mission en attente</h2>
        <FormulaireActionProtegee action={affecterMissionPoste} libelle="Attribuer" attente="Enregistrement…">
          <label>Mission<select name="mission" required>{missions.map((m) => <option key={m.id} value={m.id}>{m.titre}
            {m.robot_cible_id && ` · ${robots.find((r) => r.id === m.robot_cible_id)?.nom ?? "poste indisponible"}`}</option>)}</select></label>
          <label>Poste<select name="poste"><option value="">Choix automatique</option>{robots.map((r) => <option key={r.id} value={r.id}>{r.nom}</option>)}</select></label>
        </FormulaireActionProtegee>
      </section>}
      {!!baux?.length && <section className="carte stack">
        <h2>Vérifier une mission interrompue</h2>
        {baux.map((b) => {
          const nom = b.robot_id ? robots?.find((r) => r.id === b.robot_id)?.nom ?? "Poste retiré" : "Robot non jumelé";
          return <div key={b.mission_id} className="stack">
            <a href={`/espace/missions/${b.mission_id}`}>Consulter la mission · {nom}</a>
            <small>Prise en charge le {quand(b.pris_le)}.</small>
            <FormulaireActionProtegee action={recupererMissionPoste.bind(null, b.mission_id)} libelle="Débloquer la vérification" attente="Vérification…">
              <label><input type="checkbox" name="arret_confirme" required /> Le programme du poste est arrêté. Je vérifierai l’opération sur la plateforme avant de reprendre.</label>
            </FormulaireActionProtegee>
          </div>;
        })}
      </section>}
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
