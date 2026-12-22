"use client";
// Bouton « Supprimer » d'un document de l'onglet Documents : fenêtre de confirmation accessible (dialogue natif,
// focus géré, clavier), comme « Supprimer le dossier ». Refusé pendant une mission en cours (message clair).
import { useId, useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { Trash2 } from "lucide-react";
import { supprimerDocument } from "./document-actions";

export function SupprimerDocument({ dossierId, documentId, nom }: { dossierId: string; documentId: string; nom: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const annuler = useRef<HTMLButtonElement>(null);
  const declencheur = useRef<HTMLButtonElement>(null);
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();
  const titreId = useId(), texteId = useId();

  function ouvrir() {
    setMessage("");
    dialog.current?.showModal();
    annuler.current?.focus();
  }
  function supprimer() {
    start(async () => {
      try {
        const r = await supprimerDocument(dossierId, documentId);
        if (r.ok) dialog.current?.close(); else setMessage(r.message);
      } catch (e) { unstable_rethrow(e); setMessage("La suppression n’a pas abouti. Rechargez la page pour voir l’état du document."); }
    });
  }

  return (
    <>
      <button ref={declencheur} type="button" className="btn secondaire petit danger-texte" onClick={ouvrir} aria-haspopup="dialog">
        <Trash2 size={16} strokeWidth={1.75} aria-hidden />Supprimer
      </button>
      <dialog ref={dialog} className="miya-confirmation" aria-labelledby={titreId} aria-describedby={texteId}
        onCancel={(e) => { if (pending) e.preventDefault(); }}
        onClose={() => declencheur.current?.focus()}
        onClick={(e) => { if (e.target === e.currentTarget && !pending) dialog.current?.close(); }}>
        <div className="miya-confirmation-corps" aria-busy={pending || undefined}>
          <div className="miya-confirmation-texte">
            <h2 id={titreId}>Supprimer « {nom} » de ce dossier{"\u00a0"}?</h2>
            <p id={texteId}>Il ne sera plus joint aux envois.</p>
            {message && <p className="miya-confirmation-erreur" role="alert">{message}</p>}
          </div>
          <div className="miya-confirmation-actions">
            <button ref={annuler} type="button" className="btn secondaire" disabled={pending} onClick={() => dialog.current?.close()}>Annuler</button>
            <button type="button" className="btn primaire danger" disabled={pending} onClick={supprimer}>
              {pending ? "Suppression…" : "Supprimer le document"}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
