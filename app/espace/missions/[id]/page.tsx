import Link from "next/link";
import { ArrowLeft, Info, Play } from "lucide-react";
import { notFound } from "next/navigation";
import { MissionDirect } from "@/components/MissionDirect";
import { BoutonAide } from "@/components/BoutonAide";
import { requireUser } from "@/lib/supabase/server";
import { estPrevue, libellePrevue, lireLancement, maintenantParis } from "@/lib/tache-lancement";
import { questionsAjouteesDeMission } from "@/lib/formulaire-taches";
import { etatMission } from "../../actions";
import { lancerPrevueMaintenant } from "../../confier/actions";
import "../../confier/confier.css";
import { EnvoyerApresPreparation } from "@/components/EnvoyerApresPreparation";
import { evaluerMission, propsBouton } from "@/lib/envoi-apres-preparation";
import { libelleReglee } from "@/lib/fiche-dossier";
import { regleesDesMissions, type MissionDeListe } from "@/lib/missions-reglees";

const dateCourte = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : ` le ${new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" }).format(d)}`;
};

export default async function MissionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ deja?: string }> }) {
  const { id } = await params;
  const { deja } = await searchParams;
  const etat = await etatMission(id);
  if (!etat) notFound();
  const { supabase, user } = await requireUser();
  const { data: m } = await supabase.from("missions").select("id, type, titre, dossier_id, statut, donnees, created_at, updated_at").eq("id", id).maybeSingle();
  // Mission prévue à une date : « à valider » tant que son jour n'est pas venu (le robot ne la prend pas)
  const lancement = m?.statut === "a_valider" && estPrevue(m.donnees, maintenantParis()) ? lireLancement(m.donnees) : null;
  // Réponses aux questions ajoutées par la créatrice (Dossier existant, Tâche du magasin) ; la consigne pour Miya n'est pas affichée
  const ajoutees = questionsAjouteesDeMission(m?.donnees);
  // Préparée sans envoyer : « C'est bon, envoyer » (ou la phrase qui dit pourquoi rien ne peut partir)
  const envoi = await evaluerMission(supabase, user.id, id);
  const bouton = envoi ? propsBouton(envoi.mission, envoi.evaluation) : null;
  const accorde = envoi?.evaluation.cas === "deja_accorde" ? envoi.evaluation.le : null;
  // Mission réglée (« C'est réglé », facture faite, dossier allé plus loin : même règle que la fiche du dossier) : son
  // statut reste, la mention le dit
  const reglee = m ? (await regleesDesMissions(supabase, user.id, [m as MissionDeListe]))?.get(m.id as string) ?? null : null;
  return (
    <div className="page">
      <div className="section-tete">
        <Link href="/espace/missions" className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Missions web</Link>
        {user.app_metadata?.role !== "admin" && <BoutonAide missionId={id} dossierId={(m?.dossier_id as string) ?? undefined} />}
      </div>
      {deja && <p className="notice" role="status"><Info size={20} strokeWidth={1.75} aria-hidden />
        <span className="notice-texte">Une demande identique était déjà en cours : Miya n’en a pas créé une deuxième. Voici la mission existante.</span></p>}
      {lancement && <div className="notice mission-prevue" role="status"><Info size={20} strokeWidth={1.75} aria-hidden />
        <span className="notice-texte"><strong>{libellePrevue(lancement)}.</strong> Elle part au début du jour choisi, avant l’ouverture du magasin. D’ici là, Miya n’y touche pas.</span>
        <form action={lancerPrevueMaintenant.bind(null, id)}><button className="btn secondaire petit"><Play size={16} strokeWidth={1.75} aria-hidden />Lancer maintenant</button></form>
      </div>}
      {reglee && <p className="notice" role="status"><Info size={20} strokeWidth={1.75} aria-hidden />
        <span className="notice-texte">Mission {libelleReglee(reglee)} : la fiche du dossier ne la montre plus comme bloquée, et rien n’est relancé. Si vous la relancez, elle repart et n’est plus réglée.</span></p>}
      {ajoutees.length > 0 && <section className="carte stack conf-infos" aria-labelledby="conf-infos-titre">
        <h2 id="conf-infos-titre">Informations ajoutées</h2>
        <dl className="conf-connu">{ajoutees.map((a, i) => <div key={i}><dt>{a.label}</dt><dd>{a.valeur}</dd></div>)}</dl>
      </section>}
      {bouton && <EnvoyerApresPreparation {...bouton} />}
      {accorde && <p className="notice" role="status"><Info size={20} strokeWidth={1.75} aria-hidden />
        <span className="notice-texte">Envoi accordé par vous après la préparation{dateCourte(accorde)}{["en_attente", "en_cours"].includes(etat.statut) ? " : Miya reprend cette mission, rien ne part deux fois" : ""}.</span></p>}
      {/* Remonté quand le statut change (après « Je confirme l'envoi ») : l'écran en direct se remet à suivre la mission */}
      <MissionDirect key={etat.statut} id={id} initial={etat} />
    </div>
  );
}
