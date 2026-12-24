"use client";
import { sansEmoji } from "@/lib/affichage-texte";

import { ArrowDown, ArrowUp, CheckCircle2, FolderOpen, Hand, Maximize, Minimize, PanelRightClose, PanelRightOpen, Pause, Play, Square } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import { envoyerCommande, etatMission, reprendreMission, type EtatMission } from "@/app/espace/actions";
import { libelleMissionPrevue } from "@/app/espace/missions/prevue-actions";
import { ConfirmationMission } from "@/app/espace/missions/ConfirmationMission";
import { LIBELLE_EN_PAUSE, PAUSE_DEMANDEE, pauseDeLaMission, phrasePause, STATUT_EN_PAUSE } from "@/lib/mission-pause";

const STATUT: Record<string, string> = {
  a_valider: "À valider", en_attente: "Miya se prépare…", en_cours: "En direct — Miya travaille",
  prise_en_main: "À vous : vous avez la main", terminee: "Terminée", echec: "Échec", annulee: "Arrêtée",
  besoin_humain: "Miya a besoin de vous",
  attente_document: "En attente d'un document",
  pause_budget: "En pause : plafond de dépense atteint",
  [STATUT_EN_PAUSE]: LIBELLE_EN_PAUSE,
};
const ACTIF = ["en_attente", "en_cours", "prise_en_main"];
const LARGEUR_ROBOT = 1280; // résolution de l'écran du robot
const HAUTEUR_ROBOT = 800;

/**
 * Écran du robot en direct, comme le navigateur de Claude. Pendant une prise en main,
 * l'opticien clique et tape directement sur l'image : ses gestes sont rejoués dans le navigateur.
 */
export function MissionDirect({ id, initial }: { id: string; initial: EtatMission }) {
  const [etat, setEtat] = useState(initial);
  const [texte, setTexte] = useState("");
  const [consigne, setConsigne] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [erreurCommande, setErreurCommande] = useState("");
  const [erreurActualisation, setErreurActualisation] = useState(false);
  const [journalOuvert, setJournalOuvert] = useState(true);
  const [agrandi, setAgrandi] = useState(false);
  const [doubleClic, setDoubleClic] = useState(false);
  // « Je valide ? » d'une ancienne mission en attente : la réponse se donne par « Valider » / « Ne pas valider », pas par « Reprendre »
  const [attenteConfirmation, setAttenteConfirmation] = useState(false);
  // « Mettre en pause » envoyé pendant que Miya travaille : réponse tout de suite, jusqu'à ce qu'elle soit en pause
  const [pauseDemandee, setPauseDemandee] = useState(false);
  const verrouCommande = useRef(false);
  const clicDiffere = useRef<ReturnType<typeof setTimeout> | null>(null);
  const zone = useRef<HTMLDivElement>(null);
  const journal = useRef<HTMLOListElement>(null);
  const suivreJournal = useRef(true);
  const aLaMain = etat.statut === "prise_en_main";
  // Mission « à valider » prévue à une date : la puce dit « Prévue » (elle attend son jour, pas votre validation)
  const [prevue, setPrevue] = useState<string | null>(null);
  useEffect(() => {
    if (etat.statut !== "a_valider") { setPrevue(null); return; }
    let active = true;
    libelleMissionPrevue(id).then((l) => { if (active) setPrevue(l); }).catch(() => { /* puce « À valider » gardée */ });
    return () => { active = false; };
  }, [id, etat.statut]);

  useEffect(() => {
    if (!ACTIF.includes(etat.statut) || etat.statut === "prise_en_main") setPauseDemandee(false);
  }, [etat.statut]);
  // Pause pas prise en compte après 90 s (robot d'une ancienne version, ou très occupé) : le bouton revient
  const [pauseSansEffet, setPauseSansEffet] = useState(false);
  useEffect(() => {
    if (!pauseDemandee) return;
    setPauseSansEffet(false);
    const minuteur = setTimeout(() => { setPauseDemandee(false); setPauseSansEffet(true); }, 90_000);
    return () => clearTimeout(minuteur);
  }, [pauseDemandee]);
  useEffect(() => { if (!ACTIF.includes(etat.statut)) setPauseSansEffet(false); }, [etat.statut]);

  useEffect(() => {
    if (!ACTIF.includes(etat.statut)) return;
    let active = true;
    let minuteur: ReturnType<typeof setTimeout>;
    async function actualiser() {
      try {
        const suivant = await etatMission(id);
        if (!active) return;
        setErreurActualisation(!suivant);
        if (suivant) setEtat(suivant);
      } catch {
        if (active) setErreurActualisation(true);
      } finally {
        if (active) minuteur = setTimeout(actualiser, aLaMain ? 1000 : 2000);
      }
    }
    minuteur = setTimeout(actualiser, aLaMain ? 1000 : 2000);
    return () => { active = false; clearTimeout(minuteur); };
  }, [id, etat.statut, aLaMain]);

  useEffect(() => {
    const element = journal.current;
    if (element && suivreJournal.current) element.scrollTop = element.scrollHeight;
  }, [journalOuvert, etat.etapes]);

  useEffect(() => {
    if (!aLaMain) { setDoubleClic(false); setTexte(""); }
    return () => {
      if (clicDiffere.current) clearTimeout(clicDiffere.current);
      clicDiffere.current = null;
    };
  }, [aLaMain]);

  useEffect(() => {
    const synchroniser = () => setAgrandi(document.fullscreenElement === zone.current);
    document.addEventListener("fullscreenchange", synchroniser);
    return () => document.removeEventListener("fullscreenchange", synchroniser);
  }, []);

  const changerTaille = async () => {
    try {
      if (document.fullscreenElement === zone.current) await document.exitFullscreen();
      else await zone.current?.requestFullscreen();
    } catch { setErreurCommande("Le plein écran est indisponible sur ce navigateur."); }
  };

  const commande = async (type: Parameters<typeof envoyerCommande>[1], donnees: Record<string, unknown> = {}) => {
    if (verrouCommande.current) return false;
    verrouCommande.current = true;
    if (clicDiffere.current) clearTimeout(clicDiffere.current);
    clicDiffere.current = null;
    setEnvoi(true);
    setErreurCommande("");
    try {
      const rep = await envoyerCommande(id, type, donnees);
      if (rep.ok) return true;
      setErreurCommande("Commande refusée. Vérifiez qui a la main et réessayez si nécessaire.");
    } catch {
      setErreurCommande("La transmission de la commande est incertaine. Vérifiez l’état avant de réessayer.");
    } finally {
      verrouCommande.current = false;
      setEnvoi(false);
    }
    return false;
  };

  // Le rendu en plein écran peut laisser des bandes autour de la capture.
  const clic = (e: MouseEvent<HTMLImageElement>) => {
    if (!aLaMain || e.detail > 2 || verrouCommande.current) return;
    const image = e.currentTarget;
    if (!image.naturalWidth || !image.naturalHeight) return;
    const r = image.getBoundingClientRect();
    const echelle = Math.min(r.width / image.naturalWidth, r.height / image.naturalHeight);
    const largeur = image.naturalWidth * echelle, hauteur = image.naturalHeight * echelle;
    if (largeur <= 0 || hauteur <= 0) return;
    const x = (e.clientX - r.left - (r.width - largeur) / 2) / largeur;
    const y = (e.clientY - r.top - (r.height - hauteur) / 2) / hauteur;
    if (x < 0 || x >= 1 || y < 0 || y >= 1) return;
    const point = { x: Math.floor(x * LARGEUR_ROBOT), y: Math.floor(y * HAUTEUR_ROBOT) };
    if (doubleClic || e.detail === 2) {
      // Un double-clic physique ne produit pas aussi deux clics simples côté robot.
      if (e.detail === 2 && !clicDiffere.current) return;
      if (clicDiffere.current) clearTimeout(clicDiffere.current);
      clicDiffere.current = null;
      setDoubleClic(false);
      void commande("double_clic", point);
    } else {
      if (clicDiffere.current) clearTimeout(clicDiffere.current);
      clicDiffere.current = setTimeout(() => {
        clicDiffere.current = null;
        void commande("clic", point);
      }, 450);
    }
  };

  const demande = [...etat.etapes].reverse().find((e) => e.texte.startsWith("🙋"))?.texte.replace(/^🙋 (Claude|Miya) vous passe la main : /, "");
  const formation = etat.type === "apprentissage" || Boolean(etat.modeFormation);
  const retourFormation = etat.tacheFormationId;
  const controle = aLaMain ? "Vous contrôlez le navigateur" : etat.statut === "en_cours" ? "Miya contrôle le navigateur" : null;
  const r = etat.resultat as { resume?: string; numero?: string; raison?: string; erreur?: string };
  // Mission en pause (ou son repli « besoin de vous » avant la mise à jour de la base) : « Reprendre » et « Arrêter »
  const pause = pauseDeLaMission(etat);
  const reprenable = ["echec", "besoin_humain", "attente_document", "pause_budget", "annulee", STATUT_EN_PAUSE].includes(etat.statut);
  const reprendre = async () => {
    if (envoi) return;
    setEnvoi(true);
    setErreurCommande("");
    try {
      // Reprise refusée (facture que Miya dit avoir déposée, accès manquant…) : le motif s'affiche, rien n'a changé
      const refus = await reprendreMission(id);
      if (refus) setErreurCommande(refus.message);
      const suivant = await etatMission(id);
      if (suivant) setEtat(suivant);
    } catch {
      setErreurCommande("Impossible de relancer la reprise pour le moment.");
    } finally {
      setEnvoi(false);
    }
  };
  const mettreEnPause = async () => {
    // Pendant une prise en main, la pause garde son rôle : elle met la session en pause
    const pendantLeTravail = etat.statut !== "prise_en_main";
    if (!(await commande("pause"))) {
      if (pendantLeTravail) setErreurCommande("Miya n’a pas pu recevoir la pause. Réessayez dans un instant, ou arrêtez la mission.");
      return;
    }
    if (pendantLeTravail) setPauseDemandee(true);
    // Mission pas encore partie : elle est déjà en pause
    if (etat.statut === "en_attente") {
      const suivant = await etatMission(id).catch(() => null);
      if (suivant) setEtat(suivant);
    }
  };
  const arreter = async () => {
    if (!confirm("Arrêter cette mission ?")) return;
    if (await commande("arreter")) {
      const suivant = await etatMission(id);
      if (suivant) setEtat(suivant);
    }
  };

  return (
    <div ref={zone} className="page mission-direct">
      <header className="page-tete live-entete">
        <div>
          <h1>{sansEmoji(etat.titre)}</h1>
          <p className="page-sous actions-ligne">
            {etat.statut === "en_cours" && <span className="point-actif" aria-hidden />}
            {formation && <span className="chip">Démonstration</span>}
            <span className={`chip ${aLaMain ? "attention" : etat.statut === "terminee" ? "succes" : etat.statut === "echec" ? "danger" : ""}`} title={prevue ?? undefined}>{prevue ? "Prévue" : pause ? LIBELLE_EN_PAUSE : pauseDemandee ? "Mise en pause…" : STATUT[etat.statut] ?? etat.statut}</span>
          </p>
          {controle && <p className="muted live-controle" role="status">{controle}</p>}
        </div>
        <div className="actions-ligne">
          {etat.statut === "en_cours" && (
            <button className="btn primaire" disabled={envoi} onClick={() => commande("prendre")}><Hand size={18} strokeWidth={1.75} aria-hidden />Prendre la main</button>
          )}
          {aLaMain && <button className="btn primaire" disabled={envoi} onClick={() => commande("rendre")}>Rendre la main</button>}
          {ACTIF.includes(etat.statut) && !pauseDemandee && (
            <button className="btn secondaire" disabled={envoi} onClick={mettreEnPause}><Pause size={16} strokeWidth={1.75} aria-hidden />Mettre en pause</button>
          )}
          {ACTIF.includes(etat.statut) && formation && (
            <button className="btn secondaire" disabled={envoi} onClick={() => commande("terminer")}><CheckCircle2 size={16} strokeWidth={1.75} aria-hidden />Terminer l’apprentissage</button>
          )}
          {reprenable && !attenteConfirmation && (
            <button className={`btn ${pause ? "primaire" : "secondaire"}`} disabled={envoi} onClick={reprendre}>
              <Play size={16} strokeWidth={1.75} aria-hidden />{pause ? "Reprendre" : "Reprendre d’où on s’est arrêté"}
            </button>
          )}
          {(ACTIF.includes(etat.statut) || pause) && (
            <button className="btn secondaire" disabled={envoi} onClick={arreter}><Square size={16} strokeWidth={1.75} aria-hidden />Arrêter</button>
          )}
          <button type="button" className="icone-btn" aria-label={journalOuvert ? "Masquer le journal" : "Afficher le journal"} title={journalOuvert ? "Masquer le journal" : "Afficher le journal"}
            aria-expanded={journalOuvert} aria-controls="journal-miya-live" onClick={() => setJournalOuvert(!journalOuvert)}>
            {journalOuvert ? <PanelRightClose size={18} aria-hidden /> : <PanelRightOpen size={18} aria-hidden />}
          </button>
          <button type="button" className="icone-btn" aria-label={agrandi ? "Quitter le plein écran" : "Plein écran"} title={agrandi ? "Quitter le plein écran" : "Plein écran"} onClick={changerTaille}>
            {agrandi ? <Minimize size={18} aria-hidden /> : <Maximize size={18} aria-hidden />}
          </button>
          {etat.dossierId && <Link href={`/espace/dossiers/${etat.dossierId}`} className="btn fantome"><FolderOpen size={18} strokeWidth={1.75} aria-hidden />Dossier</Link>}
          {retourFormation && <Link href={`/espace/admin/taches/${encodeURIComponent(retourFormation)}`} className="btn fantome">Compétence</Link>}
        </div>
      </header>
      {erreurCommande && <p className="error" role="alert">{erreurCommande}</p>}
      {pauseDemandee && !pause && <p className="notice" role="status">{PAUSE_DEMANDEE}</p>}
      {pauseSansEffet && !pauseDemandee && ACTIF.includes(etat.statut) && (
        <p className="notice attention" role="status">Miya ne s'est pas encore mise en pause. Vous pouvez réessayer, ou arrêter la mission.</p>
      )}
      {pause && <p className="notice" role="status"><span className="notice-texte"><strong>{LIBELLE_EN_PAUSE}.</strong> {phrasePause(pause)}</span></p>}
      {erreurActualisation && <p className="notice attention" role="status">L’actualisation a échoué. Vérifiez la connexion avant d’intervenir.</p>}

      {etat.robotAbsent === "local" && (
        <div className="notice attention bloc">
          <strong>Le robot du magasin n'est pas lancé sur votre PC.</strong>
          <span>La mission démarrera dès que le robot Miya sera allumé : vérifiez que le PC du magasin est allumé et
            que la fenêtre « Robot Miya » est ouverte dans la barre des tâches (elle se relance à chaque démarrage). S'il n'est pas encore installé, ou s'il apparaît hors ligne, ouvrez
            {" "}<Link href="/espace/robot">Robot du magasin</Link> (installation en 3 étapes).</span>
        </div>
      )}
      {etat.occupe && (
        <div className="notice attention bloc">
          <strong>Cette mission attend son tour : Miya est sur « {etat.occupe.titre} ».</strong>
          {etat.occupe.attendVous
            ? <span>Elle vous y attend{etat.occupe.demande ? ` : ${etat.occupe.demande}` : "."}</span>
            : <span>Elle démarrera celle-ci dès qu'elle aura fini.</span>}
          <Link href={`/espace/missions/${etat.occupe.id}`} className="btn secondaire">Voir la mission en cours</Link>
        </div>
      )}
      {etat.robotAbsent === "cloud" && (
        <div className="notice attention"><strong>Le robot serveur ne répond pas pour le moment. La mission démarrera dès son retour.</strong></div>
      )}

      {aLaMain && (
        <div className="notice attention bloc">
          <strong>Miya vous a passé la main{demande ? ` : ${demande}` : "."}</strong>
          <span>{formation
            ? "Effectuez uniquement l’étape à montrer sur l’écran (avec une référence fictive), puis cliquez sur « Rendre la main » ou « Terminer l’apprentissage »."
            : "Cliquez dans l’écran et utilisez les commandes de saisie, puis cliquez sur « Rendre la main »."}</span>
          <form className="actions-ligne" onSubmit={async (e) => { e.preventDefault(); if (texte && await commande("texte", { texte })) setTexte(""); }}>
            <input value={texte} disabled={envoi} aria-label="Texte à taper dans le champ sélectionné" autoComplete="off"
              onChange={(e) => setTexte(e.target.value)} placeholder="Texte à taper dans le champ sélectionné…" style={{ flex: 1 }} />
            <button className="btn secondaire" disabled={envoi || !texte}>Taper</button>
          </form>
          <div className="row">
            {[["Enter", "Entrée"], ["Tab", "Tab"], ["Backspace", "Effacer"], ["Escape", "Échap"]].map(([k, l]) => (
              <button key={k} className="secondary" disabled={envoi} onClick={() => commande("touche", { touche: k })}>{l}</button>
            ))}
            <button className="secondary" disabled={envoi} onClick={() => commande("defiler", { dy: -400 })}><ArrowUp size={16} strokeWidth={1.75} aria-hidden />Monter</button>
            <button className="secondary" disabled={envoi} onClick={() => commande("defiler", { dy: 400 })}><ArrowDown size={16} strokeWidth={1.75} aria-hidden />Descendre</button>
            <button type="button" className="secondary" disabled={envoi} aria-pressed={doubleClic}
              onClick={() => setDoubleClic(!doubleClic)}>Double-clic au prochain geste</button>
          </div>
        </div>
      )}

      {/* « Je valide ? » : seulement pour une ancienne mission qui attend encore la réponse (Miya ne pose plus la question) */}
      <ConfirmationMission id={id} maj={etat.maj} statut={etat.statut} onAttente={setAttenteConfirmation} />

      <div className={`direct-grille${journalOuvert ? "" : " direct-grille-compacte"}`}>
        <div className={`ecran ${aLaMain ? "pilotable" : ""}`}>
          {etat.image
            ? <img src={etat.image} alt="Écran du robot" onClick={clic} draggable={false} />
            : <p className="muted">{etat.statut === "en_attente" ? "Miya ouvre la plateforme…" : "Pas encore d'image."}</p>}
        </div>
        <section id="journal-miya-live" className="carte etapes" hidden={!journalOuvert}>
          <h2>Ce que fait Miya</h2>
          {ACTIF.includes(etat.statut) && (
            <form className="stack consigne" onSubmit={async (e) => {
              e.preventDefault();
              if (consigne.trim() && await commande("consigne", { texte: consigne.trim() })) setConsigne("");
            }}>
              <textarea rows={2} value={consigne} disabled={envoi} aria-label="Consigne pour la mission" onChange={(e) => setConsigne(e.target.value)}
                placeholder="Répondre à une question de Miya (client fictif, mutuelle, variable…) ou lui donner une consigne"
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
              <button className="btn primaire" disabled={envoi || !consigne.trim()}>Envoyer à Miya</button>
              <span className="muted">Utilisé uniquement comme variable ou consigne pour cet essai.</span>
            </form>
          )}
          <ol ref={journal} onScroll={(e) => {
            const vue = e.currentTarget;
            suivreJournal.current = vue.scrollHeight - vue.scrollTop - vue.clientHeight < 48;
          }} aria-label="Journal de la mission">
            {etat.etapes.map((e, i) => (
              <li key={`${e.t}-${i}`}>
                <span className="muted">{new Date(e.t).toLocaleTimeString("fr-FR")}</span>
                <p className="pre">{sansEmoji(e.texte)}</p>
              </li>
            ))}
          </ol>
          {!etat.etapes.length && <p className="muted">En attente des premières actions…</p>}
          {(r.resume || r.raison || r.erreur) && (
            <p className={`notice pre ${etat.statut === "terminee" ? "succes" : "attention"}`}>
              {r.resume ?? r.raison ?? r.erreur}{r.numero && `\nN° : ${r.numero}`}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
