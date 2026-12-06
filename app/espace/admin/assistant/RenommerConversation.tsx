"use client";

import { SquarePen } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { FenetreMiya } from "@/components/FenetreMiya";
import { renommerConversation } from "./actions-conversations";

export function RenommerConversation({ id, titre }: { id: string; titre: string }) {
  const titreId = useId();
  const [ouvert, setOuvert] = useState(false);
  const [enCours, demarrer] = useTransition();
  const [erreur, setErreur] = useState(false);

  return <>
    <button className="icone-btn renommer" type="button" aria-label={`Renommer « ${titre} »`} title="Renommer la conversation"
      onClick={() => { setErreur(false); setOuvert(true); }}>
      <SquarePen size={16} strokeWidth={1.75} aria-hidden />
    </button>
    {ouvert && <FenetreMiya titreId={titreId} fermer={() => setOuvert(false)} bloque={enCours}>
      <form className="miya-dialogue-corps stack" action={(form) => {
        if (enCours) return;
        demarrer(async () => {
          try {
            await renommerConversation(id, form);
            setOuvert(false);
          } catch {
            setErreur(true);
          }
        });
      }}>
        <h2 id={titreId}>Renommer la conversation</h2>
        <label>Titre<input name="titre" defaultValue={titre} maxLength={120} required autoFocus /></label>
        {erreur && <p className="error" role="alert">Impossible d’enregistrer ce titre.</p>}
        <div className="actions-ligne">
          <button type="button" className="btn secondaire" disabled={enCours} onClick={() => setOuvert(false)}>Annuler</button>
          <button type="submit" className="btn primaire" disabled={enCours}>Enregistrer</button>
        </div>
      </form>
    </FenetreMiya>}
  </>;
}
