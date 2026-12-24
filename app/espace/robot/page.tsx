import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { OngletsParametres } from "@/components/OngletsParametres";
import { affecterMissionPoste, deconnecterPoste, demanderReconnexionPoste, modifierPoste, recupererMissionPoste } from "./actions-postes";
import { choisirRobot } from "../actions";
import { Bot, Download, Monitor, ShieldCheck } from "lucide-react";
import { desktopAActualiser, lirePublicationDesktop } from "@/lib/desktop-publication";
import { etatVersion } from "@/lib/robots-version";
import { versionMoteurEnLigne } from "@/lib/robots-version-serveur";
import { headers } from "next/headers";
import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { CodeJumelage } from "./CodeJumelage";

/** Robot Miya : installation sur le PC du magasin, jumelage, état et déconnexion. */
export default async function RobotPage() {
  const { supabase, user } = await requireUser();
  const admin = user.app_metadata?.role === "admin";
  const [{ data: robots }, { data: vus }, { data: postes }, { data: magasin }, { data: missions }, { data: baux },
    { data: installations }, { data: historique }, publication] = await Promise.all([
    supabase.from("robots_magasin").select("id, nom, created_at, vu_le").is("revoque_le", null).order("created_at"),
    supabase.from("robots_actifs").select("cle, vu_le, version").like("cle", "robot:%"),
    supabase.from("robots_magasin").select("id, pause_demandee").eq("owner_id", user.id).is("revoque_le", null),
    supabase.from("magasins").select("robot_prefere_id, robot").eq("owner_id", user.id).maybeSingle(),
    supabase.from("missions").select("id, titre, robot_cible_id").eq("owner_id", user.id).in("statut", ["a_valider", "en_attente"]).limit(30),
    supabase.from("robot_executions").select("mission_id, robot_id, pris_le").eq("owner_id", user.id),
    supabase.from("robots_magasin").select("id, version_desktop, dernier_battement_le, demarre_le").eq("owner_id", user.id).is("revoque_le", null),
    supabase.from("robot_connexions").select("robot_id, connecte_le, version_robot, version_desktop").eq("owner_id", user.id)
      .order("connecte_le", { ascending: false }).limit(80),
    lirePublicationDesktop(),
  ]);
  const enLigne = (id: string) => (vus ?? []).some((v) => v.cle === `robot:${id}` && Date.now() - new Date(v.vu_le).getTime() < 60_000);
  const h = await headers();
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? `https://${h.get("host")}`;
  const commande = `powershell -ExecutionPolicy Bypass -Command "irm ${site}/robot/installer.ps1 | iex"`;

  const versionMoteur = versionMoteurEnLigne();
  const recetteDesktop = "https://github.com/salimatafamenta-ship-it/miya/releases/download/desktop-recette-2026-12-23";
  const nouveaux = installations?.filter((p) => Boolean(p.version_desktop)).length ?? 0;
  const quand = (iso: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date(iso));

  return (
    <div className="page page-formulaire">
      <header className="page-tete">
        <div>
          <h1>Paramètres · Robots</h1>
          <p className="page-sous">
            Voyez en un coup d’œil si vos ordinateurs sont prêts, installez Miya Desktop et choisissez où Miya travaille.
          </p>
        </div>
        {admin && <Link href="/espace/admin/robots" className="btn secondaire">Versions & santé technique</Link>}
      </header>
      <OngletsParametres actif="robots" admin={admin} />

      <section className="carte stack" aria-labelledby="titre-lieu-travail">
        <h2 id="titre-lieu-travail">Où Miya exécute vos tâches</h2>
        <p className="muted">Choisissez si Miya travaille directement dans le Chrome de votre PC magasin (recommandé pour vos logiciels métiers) ou sur le serveur cloud.</p>
        <div className="actions-ligne">
          <span className="chip succes">{magasin?.robot === "local" ? "PC du magasin (Miya Desktop / Chrome)" : "Serveur cloud"}</span>
          <form action={choisirRobot.bind(null, magasin?.robot === "local" ? "cloud" : "local")} className="actions-ligne">
            <button className="btn secondaire petit">
              {magasin?.robot === "local" ? "Basculer sur le serveur cloud" : "Basculer sur le PC du magasin"}
            </button>
          </form>
        </div>
      </section>

      <section className="carte stack" aria-labelledby="titre-desktop">
        <h2 id="titre-desktop">Miya Desktop pour Windows</h2>
        <p>Application Windows tout-en-un : vos tâches et le moteur du robot se synchronisent automatiquement entre deux missions.</p>
        <div className="actions-ligne">
          {publication ? <>
            <a href={publication.url} download className="btn primaire"><Download size={18} aria-hidden />Télécharger Miya Desktop</a>
            <span className="chip succes">Version {publication.version}</span>
          </> : <>
            <a href={`${recetteDesktop}/Miya-Desktop-Recette.exe`} className="btn primaire"><Download size={18} aria-hidden />Télécharger Miya Desktop</a>
            <span className="chip">Version test Windows</span>
          </>}
          {!!installations && <span className="muted">{nouveaux} poste{nouveaux === 1 ? "" : "s"} avec Desktop</span>}
        </div>
        {!publication && <p className="muted">Déjà installée ? Ouvrez l’installateur : il met Miya à jour et garde Google, vos sites connectés et vos réglages.</p>}
        {publication
          ? <details className="depliable"><summary>Guide d’installation et empreinte technique</summary><div className="depliable-corps">
            <ol>
              <li>Ouvrez l’installateur depuis le PC concerné, puis lancez Miya Desktop.</li>
              <li>Connectez ce poste à votre compte Miya et ouvrez l’espace Robot du magasin dans Desktop.</li>
              <li>Consultez les mises à jour dans Desktop. Attendez la fin de la mission en cours avant d’installer.</li>
            </ol>
            <p className="pre">Empreinte SHA-256 de l’installateur : <code style={{ overflowWrap: "anywhere" }}>{publication.sha256}</code></p>
          </div></details>
          : <details className="depliable"><summary>Détails techniques (empreinte de vérification)</summary><div className="depliable-corps">
            <p className="muted">Installez cette version sur votre PC Windows. <a href={`${recetteDesktop}/SHA256SUMS.txt`}>Consulter l’empreinte SHA-256</a>.</p>
          </div></details>}
      </section>

      <section className="section" aria-labelledby="titre-robots">
        <div className="actions-ligne">
          <h2 id="titre-robots">Ordinateurs du magasin</h2>
          <a className="btn secondaire petit" href="/espace/robot#titre-robots">Actualiser les états</a>
        </div>
        {robots?.length ? (
          <ul className="groupe-reglages">
            {robots.map((r) => {
              const signal = vus?.find((v) => v.cle === `robot:${r.id}`);
              const installation = installations?.find((i) => i.id === r.id);
              const connexions = (historique ?? []).filter((c) => c.robot_id === r.id).slice(0, 6);
              const desktop = installation?.version_desktop as string | null | undefined;
              const aActualiser = desktopAActualiser(desktop, publication?.version);
              const versionRobot = etatVersion(signal?.version, versionMoteur);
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
                  <small>
                    {aActualiser || versionRobot === "en_retard"
                      ? "Mise à jour automatique prévue après la mission"
                      : "À jour (tâches + moteur)"}
                    {desktop ? ` · Desktop ${desktop}` : ""}
                  </small>
                  {bail && <a href={`/espace/missions/${bail.mission_id}`}>Consulter la mission prise en charge</a>}
                  <small>{r.vu_le ? `Dernier signal le ${quand(r.vu_le)}` : "Jamais connecté"} · Jumelé le {quand(r.created_at)}</small>
                  <details className="depliable">
                    <summary>Diagnostic technique</summary>
                    <div className="depliable-corps">
                      <p>Identifiant : <code style={{ overflowWrap: "anywhere" }}>{r.id}</code></p>
                      {signal?.version && <p>Version moteur : <code>{String(signal.version).slice(0, 7)}</code></p>}
                      <p>Dernier démarrage connu : {installation?.demarre_le ? quand(installation.demarre_le) : "Non transmis"}</p>
                      {connexions.length ? <ul>{connexions.map((c) => <li key={c.connecte_le}>
                        {quand(c.connecte_le)}{c.version_desktop ? ` · Desktop ${c.version_desktop}` : ""}
                        {c.version_robot ? ` · Robot ${String(c.version_robot).slice(0, 7)}` : ""}
                      </li>)}</ul> : <p>Aucune connexion archivée pour l’instant.</p>}
                    </div>
                  </details>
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
                  <BoutonConfirmer action={deconnecterPoste.bind(null, r.id)} className="btn fantome petit" message={`Déconnecter « ${r.nom} » ? Miya ne pourra plus travailler sur ce PC tant qu'il n'aura pas été jumelé à nouveau.`}>Déconnecter ce PC</BoutonConfirmer>
                </span>
              </li>
            ); })}
          </ul>
        ) : <div className="etat"><Bot size={28} strokeWidth={1.75} aria-hidden /><h3>Aucun poste jumelé</h3><p>Installez Miya Desktop ou utilisez le robot historique.</p></div>}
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
      <details className="depliable installation-repliee">
        <summary id="titre-installer">Dépannage avancé : installer le robot de secours (sans Desktop)</summary><div className="depliable-corps">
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
