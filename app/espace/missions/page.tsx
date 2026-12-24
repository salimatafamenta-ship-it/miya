import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import { ListePaginee } from "@/components/ListePaginee";
import { sansEmoji } from "@/lib/affichage-texte";
import Link from "next/link";
import { CheckCheck, ChevronDown, FolderOpen, Hand, Info, MonitorPlay, Play, Workflow } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { annulerMission, relancerMission, verifierEtReprendreMission } from "../actions";
import { lancerPrevueMaintenant } from "../confier/actions";
import { estPrevue, libellePrevue, lireLancement, maintenantParis } from "@/lib/tache-lancement";
import "../confier/confier.css";
import { EnvoyerApresPreparation } from "@/components/EnvoyerApresPreparation";
import { evaluerEnvoi, lireContexteEnvoi, propsBouton, type MissionLue } from "@/lib/envoi-apres-preparation";
import { estSansEnvoi } from "@/lib/robot-garde";
import { libelleReglee } from "@/lib/fiche-dossier";
import { regleesDesMissions, type MissionDeListe } from "@/lib/missions-reglees";
import { estEnPause, LIBELLE_EN_PAUSE, STATUT_EN_PAUSE } from "@/lib/mission-pause";

const STATUT: Record<string, string> = {
  a_valider: "À valider", en_attente: "En file", en_cours: "En cours", prise_en_main: "À vous la main",
  terminee: "Terminée", echec: "Échec", besoin_humain: "Besoin de vous", attente_document: "Attente document", annulee: "Arrêtée",
  pause_budget: "En pause (budget)", [STATUT_EN_PAUSE]: LIBELLE_EN_PAUSE,
};

const ATTENTION = ["a_valider", "prise_en_main", "besoin_humain", "attente_document", "pause_budget"];
const TON: Record<string, string> = { pause_budget: "attention", a_valider: "attention", prise_en_main: "attention", besoin_humain: "attention", attente_document: "attention", terminee: "succes", echec: "danger" };

/** O05 — Ce que Miya fait seule sur le web : PEC, annulations, commandes, archivage. */
export default async function MissionsPage({ searchParams }: { searchParams: Promise<{ vue?: string; info?: string }> }) {
  const { vue = "toutes", info } = await searchParams;
  const { supabase, user } = await requireUser();
  const { data: missions, error } = await supabase.from("missions")
    .select("id, titre, type, statut, resultat, journal, capture, dossier_id, donnees, created_at, updated_at")
    .order("created_at", { ascending: false }).limit(100);

  const captures = new Map<string, string>();
  const avec = (missions ?? []).filter((m) => m.capture);
  if (avec.length) {
    const { data } = await supabase.storage.from("documents").createSignedUrls(avec.map((m) => m.capture), 3600);
    data?.forEach((s, i) => s.signedUrl && captures.set(avec[i].id, s.signedUrl));
  }

  // Une mission prévue à une date attend son jour (« à valider » pour que le robot ne la prenne pas) : elle n'attend pas l'opticien
  const maintenant = maintenantParis();
  const prevue = (m: { statut: string; donnees: unknown }) => m.statut === "a_valider" && estPrevue(m.donnees, maintenant);
  const liste = missions ?? [];
  // Une mission réglée (« C'est réglé », facture faite, dossier allé plus loin : même règle que la fiche du dossier)
  // n'attend plus rien de l'opticien ; son statut reste affiché, avec la mention
  const reglees = (await regleesDesMissions(supabase, user.id, liste as MissionDeListe[])) ?? new Map();
  // Une mission en pause n'attend pas d'action urgente : elle attend seulement « Reprendre » (vue « En pause »)
  const attend = (m: { id: string; statut: string; donnees: unknown; resultat: unknown }) =>
    ATTENTION.includes(m.statut) && !prevue(m) && !reglees.has(m.id) && !estEnPause(m);
  // Préparées sans envoyer, terminées : « C'est bon, envoyer » (le dossier est relu pour chacune, au plus 20)
  const candidates = liste.filter((m) => m.statut === "terminee" && estSansEnvoi(m.donnees as Record<string, unknown> | null)
    && !(m.donnees as { envoi_accorde?: unknown } | null)?.envoi_accorde).slice(0, 20);
  const envois = new Map((await Promise.all(candidates.map(async (m) => {
    const mission = m as MissionLue;
    const props = propsBouton(mission, evaluerEnvoi(mission, await lireContexteEnvoi(supabase, user.id, mission)));
    return [m.id as string, props] as const;
  }))).filter(([, p]) => !!p));
  const aEnvoyer = (m: { id: string }) => !envois.get(m.id)?.raison && envois.has(m.id);
  const aVous = liste.filter((m) => attend(m) || aEnvoyer(m)).length;
  const estEssai = (m: (typeof liste)[number]) =>
    m.type === "apprentissage" || Boolean((m.donnees as Record<string, unknown> | null)?.entrainement_rejeu) || Boolean((m.donnees as Record<string, unknown> | null)?.essai);
  const vues = [
    { id: "toutes", label: "Toutes", test: (_: (typeof liste)[number]) => true },
    { id: "intervention", label: "Besoin de vous", test: (m: (typeof liste)[number]) => attend(m) || aEnvoyer(m) },
    { id: "essais", label: "Essais de formation", test: (m: (typeof liste)[number]) => estEssai(m) },
    { id: "production", label: "Vraies tâches", test: (m: (typeof liste)[number]) => !estEssai(m) },
    { id: "actives", label: "En cours", test: (m: (typeof liste)[number]) => ["en_attente", "en_cours"].includes(m.statut) },
    { id: "pause", label: LIBELLE_EN_PAUSE, test: (m: (typeof liste)[number]) => estEnPause(m) },
    { id: "prevues", label: "Prévues", test: (m: (typeof liste)[number]) => prevue(m) },
    { id: "finies", label: "Terminées", test: (m: (typeof liste)[number]) => m.statut === "terminee" },
    { id: "echecs", label: "Échecs / arrêtées", test: (m: (typeof liste)[number]) => ["echec", "annulee"].includes(m.statut) },
  ];
  const filtre = vues.find(v=>v.id===vue) ?? vues[0];
  const visibles = liste.filter((m) => filtre.test(m));
  const quand = (iso: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date(iso));

  return (
    <div className="page">
      <header className="page-tete">
        <div>
          <h1>Essais &amp; activité du robot</h1>
          <p className="page-sous">Suivez en un seul endroit vos essais de formation (0 € d’IA) et les vraies tâches exécutées par Miya dans le navigateur, avec capture d’écran et journal.</p>
        </div>
      </header>

      {info === "budget" && (
        <p className="notice attention" role="status"><Info size={20} strokeWidth={1.75} aria-hidden />
          <span className="notice-texte">Cette mission a atteint son plafond de dépense : elle reprendra dès que l&apos;équipe Miya aura accordé un supplément. Rien n&apos;est perdu.</span></p>
      )}

      {aVous > 0 && (
        <p className="notice attention" role="status"><Hand size={20} strokeWidth={1.75} aria-hidden />
          <span className="notice-texte"><strong>{aVous} mission{aVous > 1 ? "s" : ""}</strong> attend{aVous > 1 ? "ent" : ""} une action de votre part.</span></p>
      )}

      {!error && <nav className="portail-filtres" aria-label="Filtrer les missions">{vues.map(v=><Link key={v.id} href={`/espace/missions?vue=${v.id}`} className={`btn ${v.id===filtre.id?"primaire":"secondaire"}`} aria-current={v.id===filtre.id?"page":undefined}>{v.label} · {liste.filter((m)=>v.test(m)).length}</Link>)}</nav>}
      {error ? <div className="etat erreur" role="alert"><h3>Impossible de charger les missions.</h3><Link className="btn secondaire" href="/espace/missions">Réessayer</Link></div> : !visibles.length ? (
        <div className="etat"><Workflow size={28} strokeWidth={1.75} aria-hidden /><h3>Aucune mission pour l&apos;instant.</h3></div>
      ) : (
        <ListePaginee className="liste-missions" taille={8} libelle="Missions">
          {visibles.map((m) => {
            const r = (m.resultat ?? {}) as { resume?: string; numero?: string; raison?: string; erreur?: string };
            const aVerifier = m.statut === "besoin_humain" && !!(m.donnees as { reprise?: { attente_verification?: boolean } } | null)?.reprise?.attente_verification;
            const lancement = prevue(m) ? lireLancement(m.donnees) : null;
            const envoi = envois.get(m.id);
            const reglee = reglees.get(m.id);
            const enPause = estEnPause(m);
            return (
              <li key={m.id}>
                <details className="depliable" open={attend(m) || aEnvoyer(m) || undefined}>
                  <summary>
                    <span className="mission-tete">
                      <span className={`chip ${lancement ? "" : aEnvoyer(m) ? "attention" : TON[m.statut] ?? ""}`}>{lancement ? "Prévue" : aEnvoyer(m) ? "Préparée, à envoyer" : enPause ? LIBELLE_EN_PAUSE : STATUT[m.statut] ?? m.statut}</span>
                      {reglee && <span className="chip succes">{libelleReglee(reglee)}</span>}
                      <span className="mission-titre">{sansEmoji(m.titre)}</span>
                      <small className="muted">{quand(m.updated_at)}</small>
                    </span>
                    <ChevronDown size={20} strokeWidth={1.75} aria-hidden />
                  </summary>
                  <div className="depliable-corps stack">
                    {lancement && <p className="notice mission-prevue" role="status"><span className="notice-texte"><strong>{libellePrevue(lancement)}.</strong> Elle part au début du jour choisi, avant l’ouverture du magasin. D’ici là, Miya n’y touche pas.</span></p>}
                    {(r.resume || r.raison || r.erreur) && <p className="pre">{r.resume ?? r.raison ?? r.erreur}{r.numero && `\nN° : ${r.numero}`}</p>}
                    {envoi && <EnvoyerApresPreparation {...envoi} compact />}
                    <div className="actions-ligne">
                      <Link href={`/espace/missions/${m.id}`} className="btn primaire">
                        <MonitorPlay size={18} strokeWidth={1.75} aria-hidden />{m.statut === "en_cours" ? "Regarder en direct" : "Voir l'écran et les étapes"}
                      </Link>
                      {aVerifier && (
                        <form action={verifierEtReprendreMission.bind(null, m.id)}>
                          <button className="btn primaire"><CheckCheck size={18} strokeWidth={1.75} aria-hidden />J&apos;ai vérifié, reprendre</button>
                        </form>
                      )}
                      {lancement && (
                        <form action={lancerPrevueMaintenant.bind(null, m.id)}>
                          <button className="btn secondaire"><Play size={18} strokeWidth={1.75} aria-hidden />Lancer maintenant</button>
                        </form>
                      )}
                      {!aVerifier && !lancement && ["a_valider", "echec", "besoin_humain", "attente_document", "pause_budget", STATUT_EN_PAUSE].includes(m.statut) && (
                        <form action={relancerMission.bind(null, m.id)}>
                          <button className={`btn ${reglee ? "fantome" : "secondaire"}`}><Play size={18} strokeWidth={1.75} aria-hidden />{m.statut === "a_valider" ? ((m.donnees as { tache?: { en_attente?: boolean } } | null)?.tache?.en_attente ? "Lancer" : "Valider et lancer") : m.statut === "pause_budget" || enPause ? "Reprendre" : "Relancer"}</button>
                        </form>
                      )}
                      {m.statut === "en_cours" || m.statut === "prise_en_main" || enPause
                        ? <BoutonConfirmer action={annulerMission.bind(null, m.id)} className="btn fantome" message={`Arrêter la mission « ${m.titre} » ? Miya s'arrête là ; le journal de la mission reste lisible.`}>Arrêter</BoutonConfirmer>
                        : <BoutonConfirmer action={annulerMission.bind(null, m.id)} className="btn fantome" message={`Supprimer la mission « ${m.titre} » ? Son journal et sa capture d'écran seront effacés.`}>Supprimer</BoutonConfirmer>}
                      {m.dossier_id && <Link href={`/espace/dossiers/${m.dossier_id}`} className="btn fantome"><FolderOpen size={18} strokeWidth={1.75} aria-hidden />Voir le dossier</Link>}
                    </div>
                    {captures.get(m.id) && <img src={captures.get(m.id)} alt="Capture finale de la mission" className="capture-mission" />}
                    {Array.isArray(m.journal) && m.journal.length > 0 && (
                      <details><summary className="muted">Journal détaillé ({m.journal.length} étapes)</summary>
                        <ol className="journal">{(m.journal as { texte: string }[]).map((j, i) => <li key={i} className="pre">{sansEmoji(j.texte)}</li>)}</ol>
                      </details>
                    )}
                  </div>
                </details>
              </li>
            );
          })}
        </ListePaginee>
      )}
    </div>
  );
}
