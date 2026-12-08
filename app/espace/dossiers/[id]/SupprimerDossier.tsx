"use client";
// Bouton « Supprimer le dossier » : fenêtre de confirmation accessible (dialogue natif, focus géré, clavier).
// Le dossier part à la corbeille (restaurable). Bloqué si une mission du robot le concerne ; seconde
// confirmation si une prise en charge a déjà été envoyée ou une facture émise.
import { useId, useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { LoaderCircle, Trash2 } from "lucide-react";
import { etatSuppression, mettreALaCorbeille } from "../corbeille-actions";

type Etat = Awaited<ReturnType<typeof etatSuppression>>;

export function SupprimerDossier({ id, titre }: { id: string; titre: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const annuler = useRef<HTMLButtonElement>(null);
  const declencheur = useRef<HTMLButtonElement>(null);
  const [etat, setEtat] = useState<Etat | null>(null);
  const [confirme, setConfirme] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();
  const titreId = useId(), texteId = useId(), caseId = useId();

  function ouvrir() {
    setEtat(null); setConfirme(false); setMessage("");
    dialog.current?.showModal();
    annuler.current?.focus();
    start(async () => {
      try { setEtat(await etatSuppression(id)); }
      catch (e) { unstable_rethrow(e); setMessage("Impossible de vérifier le dossier. Réessayez."); }
    });
  }
  function supprimer() {
    start(async () => {
      try {
        const r = await mettreALaCorbeille(id, confirme);
        if (r && !r.ok) setMessage(r.message);
      } catch (e) { unstable_rethrow(e); setMessage("La suppression n'a pas abouti. Vérifiez le dossier avant de réessayer."); }
    });
  }
  const bloque = !!etat?.bloque;
  const aConfirmer = !!etat?.avertissements.length;
  const possible = !!etat && !bloque && (!aConfirmer || confirme) && !pending;

  return (
    <>
      <button ref={declencheur} type="button" className="btn secondaire danger-texte" onClick={ouvrir} aria-haspopup="dialog">
        <Trash2 size={18} strokeWidth={1.75} aria-hidden />Supprimer le dossier
      </button>
      <dialog ref={dialog} className="miya-confirmation" aria-labelledby={titreId} aria-describedby={texteId}
        onCancel={(e) => { if (pending) e.preventDefault(); }}
        onClose={() => declencheur.current?.focus()}
        onClick={(e) => { if (e.target === e.currentTarget && !pending) dialog.current?.close(); }}>
        <div className="miya-confirmation-corps" aria-busy={pending || undefined}>
          <div className="miya-confirmation-texte">
            <h2 id={titreId}>Supprimer le dossier « {titre} » ?</h2>
            <p id={texteId}>
              Le dossier{etat?.sousDossiers ? ` et ses ${etat.sousDossiers} sous-dossier(s)` : ""} vont à la corbeille : ils
              disparaissent des listes et peuvent être restaurés depuis la corbeille des dossiers.
            </p>
            {!etat && !message && <p role="status"><LoaderCircle size={16} className="vente-spinner" aria-hidden /> Vérification du dossier…</p>}
            {bloque && <p className="miya-confirmation-erreur" role="alert">{etat!.bloque}</p>}
            {!bloque && aConfirmer && (
              <div role="alert">
                <p>Attention, ce dossier contient : <strong>{etat!.avertissements.join(" et ")}</strong>. La suppression ne les annule pas auprès des organismes.</p>
                <label htmlFor={caseId} className="row">
                  <input id={caseId} type="checkbox" checked={confirme} onChange={(e) => setConfirme(e.target.checked)} />
                  Je confirme vouloir mettre ce dossier à la corbeille
                </label>
              </div>
            )}
            {message && <p className="miya-confirmation-erreur" role="alert">{message}</p>}
          </div>
          <div className="miya-confirmation-actions">
            <button ref={annuler} type="button" className="btn secondaire" disabled={pending && !!etat} onClick={() => dialog.current?.close()}>Annuler</button>
            <button type="button" className="btn primaire danger" disabled={!possible} onClick={supprimer}>
              {pending && etat ? "Suppression…" : "Mettre à la corbeille"}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
