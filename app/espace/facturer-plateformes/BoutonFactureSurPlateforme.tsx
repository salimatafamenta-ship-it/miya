"use client";
// « Facturé sur <Plateforme> » d'une ligne de la liste : une fenêtre de confirmation nomme le client et la facture
// avant d'enregistrer l'étape 2 (la ligne sort alors de la liste et rien ne la remet « à facturer »).
import { useId, useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { CheckCheck } from "lucide-react";
import type { RetourActionProtegee } from "@/components/FormulaireActionProtegee";
import { signalerAFacturer } from "@/lib/signal-a-facturer";

export function BoutonFactureSurPlateforme({ action, plateforme, client, numero, date, dateAffichee }: {
  action: (form: FormData) => Promise<RetourActionProtegee>;
  plateforme: string; client: string; numero: string; /** AAAA-MM-JJ */ date: string; /** JJ/MM/AAAA */ dateAffichee: string;
}) {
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
        const form = new FormData();
        form.set("envoyee_le", date);
        const r = await action(form);
        if (r.ok) { dialog.current?.close(); signalerAFacturer(); } else setMessage(r.message);
      } catch (e) { unstable_rethrow(e); setMessage("L’enregistrement n’a pas abouti. Rechargez la page pour voir l’état de la facture."); }
    });
  }

  return (
    <>
      <button ref={declencheur} type="button" className="btn secondaire petit" onClick={ouvrir} aria-haspopup="dialog">
        <CheckCheck size={16} strokeWidth={1.75} aria-hidden />Facturé sur {plateforme}
      </button>
      <dialog ref={dialog} className="miya-confirmation" aria-labelledby={titreId} aria-describedby={texteId}
        onCancel={(e) => { if (pending) e.preventDefault(); }}
        onClose={() => declencheur.current?.focus()}
        onClick={(e) => { if (e.target === e.currentTarget && !pending) dialog.current?.close(); }}>
        <div className="miya-confirmation-corps" aria-busy={pending || undefined}>
          <div className="miya-confirmation-texte">
            <h2 id={titreId}>{client} : facturé sur {plateforme}{"\u00a0"}?</h2>
            <p id={texteId}>Facture n°{numero}, facturée par vous sur {plateforme} le {dateAffichee}. Elle sort de la liste et le délai de paiement part de cette date.</p>
            {message && <p className="miya-confirmation-erreur" role="alert">{message}</p>}
          </div>
          <div className="miya-confirmation-actions">
            <button ref={annuler} type="button" className="btn secondaire" disabled={pending} onClick={() => dialog.current?.close()}>Annuler</button>
            <button type="button" className="btn primaire" disabled={pending} onClick={confirmer}>
              {pending ? "Enregistrement…" : "Oui, c’est facturé"}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
