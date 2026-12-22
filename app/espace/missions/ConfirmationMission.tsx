"use client";
// « Je valide ? » des anciennes missions. Miya ne pose plus cette question (22/12 : sur un site pas encore appris, elle
// fait l'envoi seule, selon les réglages du magasin) : une nouvelle mission ne porte jamais donnees.confirmation, et rien
// ne s'affiche. Une ancienne mission qui l'attend encore garde ses boutons « Valider » / « Ne pas valider ».
// Affiché dans l'écran en direct (components/MissionDirect.tsx), donc sur la page de la mission et dans le dossier.
import { useEffect, useState } from "react";
import { CheckCircle2, CircleSlash, ShieldQuestion } from "lucide-react";
import { lireConfirmation, repondreConfirmation } from "./confirmation-actions";
import "./confirmation.css";

type Lue = Awaited<ReturnType<typeof lireConfirmation>>;

export function ConfirmationMission({ id, maj, statut, onAttente }: {
  id: string; maj: string; statut: string;
  /** Prévient l'écran en direct qu'une question attend : « Reprendre » s'efface, la réponse se donne ici. */
  onAttente?: (attente: boolean) => void;
}) {
  const [c, setC] = useState<Lue>(null);
  const [commentaire, setCommentaire] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);

  // Relue à chaque actualisation de la mission (la vue en direct la relit toutes les 2 secondes pendant qu'elle travaille)
  useEffect(() => {
    let active = true;
    lireConfirmation(id).then((l) => { if (active) setC(l); }).catch(() => { /* rien à afficher */ });
    return () => { active = false; };
  }, [id, maj, statut]);
  const attente = c?.etat === "attente";
  useEffect(() => { onAttente?.(attente); }, [attente, onAttente]);

  if (!attente && !message) return null;
  const repondre = async (valide: boolean) => {
    if (envoi) return;
    setEnvoi(true);
    try {
      const r = await repondreConfirmation(id, valide, commentaire, c?.demandee_le);
      setMessage({ ok: r.ok, texte: r.message });
      if (r.ok) setC(await lireConfirmation(id));
    } catch {
      setMessage({ ok: false, texte: "La réponse n’a pas pu être envoyée. Vérifiez la connexion et réessayez." });
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <section className="carte stack confirmation-miya" aria-labelledby={`je-valide-${id}`}>
      {c && attente ? (
        <>
          <h2 id={`je-valide-${id}`}><ShieldQuestion size={20} strokeWidth={1.75} aria-hidden />Je valide ?</h2>
          <p className="confirmation-envoi">{c.envoi}</p>
          <p className="muted">
            Miya a posé cette question {c.site ? `sur ${c.site}` : "pour cette tâche"} avant sa mise à jour. Elle ne l’attend plus :
            elle envoie selon les réglages du magasin. « Ne pas valider » arrête la mission.
          </p>
          <label className="stack confirmation-commentaire">
            <span>Commentaire (facultatif)</span>
            <textarea rows={2} maxLength={500} value={commentaire} disabled={envoi} onChange={(e) => setCommentaire(e.target.value)}
              placeholder="Ex. le montant est bon ; ou : attendez, la date est fausse" />
          </label>
          <div className="actions-ligne">
            <button type="button" className="btn primaire" disabled={envoi} onClick={() => repondre(true)}>
              <CheckCircle2 size={18} strokeWidth={1.75} aria-hidden />Valider
            </button>
            <button type="button" className="btn secondaire" disabled={envoi} onClick={() => repondre(false)}>
              <CircleSlash size={18} strokeWidth={1.75} aria-hidden />Ne pas valider
            </button>
          </div>
        </>
      ) : <h2 id={`je-valide-${id}`}><ShieldQuestion size={20} strokeWidth={1.75} aria-hidden />Je valide ?</h2>}
      {message && <p className={`notice ${message.ok ? "succes" : "erreur"}`} role="status">{message.texte}</p>}
    </section>
  );
}
