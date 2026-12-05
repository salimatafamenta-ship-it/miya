"use client";
import { sansEmoji } from "@/lib/affichage-texte";

import { ArrowDown, ArrowUp, FolderOpen, Hand, Square } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import { envoyerCommande, etatMission, type EtatMission } from "@/app/espace/actions";

const STATUT: Record<string, string> = {
  a_valider: "À valider", en_attente: "Miya se prépare…", en_cours: "En direct — Miya travaille",
  prise_en_main: "À vous : vous avez la main", terminee: "Terminée", echec: "Échec", annulee: "Arrêtée",
  besoin_humain: "Miya a besoin de vous",
  attente_document: "En attente d'un document",
  pause_budget: "En pause : plafond de dépense atteint",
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
  const fin = useRef<HTMLLIElement>(null);
  const aLaMain = etat.statut === "prise_en_main";

  useEffect(() => {
    if (!ACTIF.includes(etat.statut)) return;
    const minuteur = setInterval(async () => {
      const e = await etatMission(id);
      if (e) setEtat(e);
    }, aLaMain ? 1000 : 2000);
    return () => clearInterval(minuteur);
  }, [id, etat.statut, aLaMain]);

  useEffect(() => { fin.current?.scrollIntoView({ block: "nearest" }); }, [etat.etapes.length]);

  const commande = async (type: Parameters<typeof envoyerCommande>[1], donnees: Record<string, unknown> = {}) => {
    setEnvoi(true);
    try { await envoyerCommande(id, type, donnees); } finally { setEnvoi(false); }
  };

  // Convertit un clic sur l'image en coordonnées de l'écran du robot
  const clic = (e: MouseEvent<HTMLImageElement>, double = false) => {
    if (!aLaMain) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - r.left) / r.width) * LARGEUR_ROBOT);
    const y = Math.round(((e.clientY - r.top) / r.height) * HAUTEUR_ROBOT);
    commande(double ? "double_clic" : "clic", { x, y });
  };

  const demande = [...etat.etapes].reverse().find((e) => e.texte.startsWith("🙋"))?.texte.replace(/^🙋 (Claude|Miya) vous passe la main : /, "");
  const r = etat.resultat as { resume?: string; numero?: string; raison?: string; erreur?: string };

  return (
    <div className="page mission-direct">
      <header className="page-tete">
        <div>
          <h1>{sansEmoji(etat.titre)}</h1>
          <p className="page-sous actions-ligne">
            {etat.statut === "en_cours" && <span className="point-actif" aria-hidden />}
            <span className={`chip ${aLaMain ? "attention" : etat.statut === "terminee" ? "succes" : etat.statut === "echec" ? "danger" : ""}`}>{STATUT[etat.statut] ?? etat.statut}</span>
          </p>
        </div>
        <div className="actions-ligne">
          {etat.statut === "en_cours" && (
            <button className="btn primaire" disabled={envoi} onClick={() => commande("prendre")}><Hand size={18} strokeWidth={1.75} aria-hidden />Reprendre la main</button>
          )}
          {ACTIF.includes(etat.statut) && (
            <button className="btn secondaire" disabled={envoi}
              onClick={() => { if (confirm("Arrêter cette mission ?")) commande("arreter"); }}><Square size={16} strokeWidth={1.75} aria-hidden />Arrêter</button>
          )}
          {etat.dossierId && <Link href={`/espace/dossiers/${etat.dossierId}`} className="btn fantome"><FolderOpen size={18} strokeWidth={1.75} aria-hidden />Dossier</Link>}
        </div>
      </header>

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
          <span>Cliquez directement sur l'écran ci-dessous et tapez comme d'habitude. Miya enregistre vos gestes
            pour savoir le faire seul la prochaine fois. Quand c'est bon, rendez-lui la main.</span>
          <form className="actions-ligne" onSubmit={(e) => { e.preventDefault(); if (texte) { commande("texte", { texte }); setTexte(""); } }}>
            <input value={texte} onChange={(e) => setTexte(e.target.value)} placeholder="Texte à taper dans le champ sélectionné…" style={{ flex: 1 }} />
            <button className="btn secondaire" disabled={envoi || !texte}>Taper</button>
          </form>
          <div className="row">
            {[["Enter", "Entrée"], ["Tab", "Tab"], ["Backspace", "Effacer"], ["Escape", "Échap"]].map(([k, l]) => (
              <button key={k} className="secondary" disabled={envoi} onClick={() => commande("touche", { touche: k })}>{l}</button>
            ))}
            <button className="secondary" disabled={envoi} onClick={() => commande("defiler", { dy: -400 })}><ArrowUp size={16} strokeWidth={1.75} aria-hidden />Monter</button>
            <button className="secondary" disabled={envoi} onClick={() => commande("defiler", { dy: 400 })}><ArrowDown size={16} strokeWidth={1.75} aria-hidden />Descendre</button>
            <button className="btn primaire" disabled={envoi} onClick={() => commande("rendre")}>Rendre la main à Miya</button>
          </div>
        </div>
      )}

      <div className="direct-grille">
        <div className={`ecran ${aLaMain ? "pilotable" : ""}`}>
          {etat.image
            ? <img src={etat.image} alt="Écran du robot" onClick={(e) => clic(e)} onDoubleClick={(e) => clic(e, true)} draggable={false} />
            : <p className="muted">{etat.statut === "en_attente" ? "Miya ouvre la plateforme…" : "Pas encore d'image."}</p>}
        </div>
        <section className="carte etapes">
          <h2>Ce que fait Miya</h2>
          {ACTIF.includes(etat.statut) && (
            <form className="stack consigne" onSubmit={(e) => {
              e.preventDefault();
              if (consigne.trim()) { commande("consigne", { texte: consigne.trim() }); setConsigne(""); }
            }}>
              <textarea rows={2} value={consigne} onChange={(e) => setConsigne(e.target.value)}
                placeholder="Dire quelque chose à Miya… ex. « le client est en CSS, prends le tiers payant intégral »"
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
              <button className="btn primaire" disabled={envoi || !consigne.trim()}>Envoyer à Miya</button>
              <span className="muted">Miya la lit avant sa prochaine action et la retient pour les fois suivantes.</span>
            </form>
          )}
          <ol>
            {etat.etapes.map((e, i) => (
              <li key={i} ref={i === etat.etapes.length - 1 ? fin : undefined}>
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
