"use client";

import { unstable_rethrow } from "next/navigation";
import { useId, useRef, useState, useTransition, type ReactNode } from "react";

/**
 * Confirmation accessible : dialogue natif, présentation Miya, action inchangée.
 * Avec `formulaire` (identifiant d'un <form> de la page), « Confirmer » envoie ce formulaire au lieu d'appeler `action`.
 */
export function BoutonConfirmer({ action, formulaire, message, children, className = "secondary", libelle }: {
  action?: () => Promise<unknown>; formulaire?: string; message: string; children: ReactNode;
  className?: string; libelle?: string;
}) {
  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const annuler = useRef<HTMLButtonElement>(null);
  const declencheur = useRef<HTMLButtonElement>(null);
  const verrou = useRef(false);
  const titreId = useId();
  const messageId = useId();

  function ouvrir() {
    if (verrou.current || !dialog.current || dialog.current.open) return;
    setErreur("");
    dialog.current.showModal();
    annuler.current?.focus();
  }

  function fermer() {
    if (!verrou.current) dialog.current?.close();
  }

  function confirmer() {
    if (verrou.current) return;
    if (formulaire) {
      dialog.current?.close();
      const f = document.getElementById(formulaire);
      if (f instanceof HTMLFormElement) f.requestSubmit();
      return;
    }
    if (!action) return;
    verrou.current = true;
    setErreur("");
    start(async () => {
      try {
        await action();
        dialog.current?.close();
      } catch (e) {
        unstable_rethrow(e);
        setErreur("L'action n'a pas pu être confirmée. Vérifiez son état avant de réessayer.");
      } finally {
        verrou.current = false;
      }
    });
  }

  return (
    <>
      <button ref={declencheur} type="button" className={className} disabled={pending} aria-busy={pending || undefined}
        aria-label={libelle} title={libelle} aria-haspopup="dialog" onClick={ouvrir}>
        {pending && !libelle ? "En cours…" : children}
      </button>
      <dialog ref={dialog} className="miya-confirmation" aria-labelledby={titreId} aria-describedby={messageId}
        onCancel={(event) => { if (verrou.current) event.preventDefault(); }}
        onClose={() => { if (declencheur.current?.isConnected) declencheur.current.focus(); }}
        onClick={(event) => { if (event.target === event.currentTarget) fermer(); }}>
        <div className="miya-confirmation-corps" aria-busy={pending || undefined}>
          <div className="miya-confirmation-texte">
            <h2 id={titreId}>Confirmer l'action</h2>
            <p id={messageId}>{message}</p>
          </div>
          {erreur && <p className="miya-confirmation-erreur" role="alert">{erreur}</p>}
          <div className="miya-confirmation-actions">
            <button ref={annuler} type="button" className="btn secondaire" disabled={pending} onClick={fermer}>Annuler</button>
            <button type="button" className="btn primaire" disabled={pending || !!erreur} onClick={confirmer}>
              {pending ? "En cours…" : "Confirmer"}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
