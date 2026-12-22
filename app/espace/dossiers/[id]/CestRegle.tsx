"use client";
// « C'est réglé » sur la carte d'une mission arrêtée : confirmation en deux clics (dialogue natif, focus géré,
// clavier), comme « Supprimer le document ». La carte disparaît après l'enregistrement ; rien n'est relancé.
import { useId, useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { Check } from "lucide-react";
import { reglerMission } from "./mission-actions";

export function CestRegle({ dossierId, missionId, titre }: { dossierId: string; missionId: string; titre: string }) {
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
  function confirmer() {
    start(async () => {
      try {
        const r = await reglerMission(dossierId, missionId);
        if (r.ok) dialog.current?.close(); else setMessage(r.message);
      } catch (e) { unstable_rethrow(e); setMessage("L’enregistrement n’a pas abouti. Rechargez la page pour voir l’état de la mission."); }
    });
  }

  return (
    <>
      <button ref={declencheur} type="button" className="btn secondaire" onClick={ouvrir} aria-haspopup="dialog"
        title="Vous l’avez fait vous-même : la carte disparaît, rien n’est relancé">
        <Check size={18} strokeWidth={1.75} aria-hidden />C&apos;est réglé
      </button>
      <dialog ref={dialog} className="miya-confirmation" aria-labelledby={titreId} aria-describedby={texteId}
        onCancel={(e) => { if (pending) e.preventDefault(); }}
        onClose={() => declencheur.current?.focus()}
        onClick={(e) => { if (e.target === e.currentTarget && !pending) dialog.current?.close(); }}>
        <div className="miya-confirmation-corps" aria-busy={pending || undefined}>
          <div className="miya-confirmation-texte">
            <h2 id={titreId}>« {titre} » : c&apos;est réglé{"\u00a0"}?</h2>
            <p id={texteId}>Vous l’avez fait vous-même : la carte disparaît, rien n’est relancé. La mission garde son historique.</p>
            {message && <p className="miya-confirmation-erreur" role="alert">{message}</p>}
          </div>
          <div className="miya-confirmation-actions">
            <button ref={annuler} type="button" className="btn secondaire" disabled={pending} onClick={() => dialog.current?.close()}>Annuler</button>
            <button type="button" className="btn primaire" disabled={pending} onClick={confirmer}>
              {pending ? "Enregistrement…" : "Oui, c’est réglé"}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
