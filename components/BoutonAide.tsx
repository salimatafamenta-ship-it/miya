"use client";
import { CircleHelp, X } from "lucide-react";
import { FenetreMiya } from "./FenetreMiya";

import { useActionState, useId, useState } from "react";
import { usePathname } from "next/navigation";
import { ouvrirTicket, type EtatTicket } from "@/app/espace/support/actions";
import { CATEGORIES_TICKET } from "@/lib/tickets";
import { PiecesJointes } from "@/components/PiecesJointes";

/**
 * Ouvre un ticket vers l'équipe Miya. `flottant` : bouton « ? Aide » en bas à droite de toutes les pages ;
 * sinon bouton « Signaler un problème » relié au dossier ou à la mission affichés.
 */
export function BoutonAide({ flottant = false, entete = false, dossierId, missionId, categorie }: {
  entete?: boolean;
  flottant?: boolean; dossierId?: string; missionId?: string; categorie?: string;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [etat, action, pending] = useActionState<EtatTicket, FormData>(ouvrirTicket, null);
  const page = usePathname();

  const titreId = useId();


  return (
    <>
      {entete ? <button type="button" className="icone-btn aide-entete" onClick={()=>setOuvert(true)} aria-label="Aide : écrire à l’équipe Miya" title="Aide" aria-haspopup="dialog"><CircleHelp size={20} strokeWidth={1.75} aria-hidden/></button> : flottant ? (
        <button type="button" className="aide-flottant" onClick={() => setOuvert(true)} aria-label="Aide : écrire à l'équipe Miya">
          <CircleHelp size={20} strokeWidth={1.75} aria-hidden /> Aide
        </button>
      ) : (
        <button type="button" className="secondary petit" onClick={() => setOuvert(true)}>Signaler un problème</button>
      )}

      {ouvert && (
        <FenetreMiya titreId={titreId} fermer={() => setOuvert(false)} bloque={pending}>
          <form action={action} className="miya-dialogue-corps" aria-busy={pending || undefined}>
            <div className="row between">
              <h2 id={titreId}>Écrire à l'équipe Miya</h2>
              <button type="button" className="secondary petit" disabled={pending} onClick={() => setOuvert(false)} aria-label="Fermer"><X size={18} strokeWidth={1.75} aria-hidden /></button>
            </div>
            <div className="fenetre-questions stack">
              <p className="muted">
                {dossierId || missionId
                  ? "Le ticket est relié à ce " + (missionId ? "travail du robot" : "dossier") + " : nous verrons tout de suite de quoi il s'agit."
                  : "La page où vous êtes est jointe automatiquement à votre demande."}
              </p>
              <input type="hidden" name="page" value={page} />
              {dossierId && <input type="hidden" name="dossier_id" value={dossierId} />}
              {missionId && <input type="hidden" name="mission_id" value={missionId} />}
              <label>Sujet
                <select name="categorie" defaultValue={categorie ?? (missionId ? "erreur_miya" : "question")}>
                  {CATEGORIES_TICKET.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              </label>
              <fieldset className="row">
                <legend>Urgence</legend>
                <label className="row"><input type="radio" name="urgence" value="normale" defaultChecked /> Normale</label>
                <label className="row"><input type="radio" name="urgence" value="urgente" /> Urgente (une vente est bloquée)</label>
              </fieldset>
              <label>Titre<input name="titre" maxLength={200} required placeholder="ex. La PEC de M. Dupont est restée bloquée" /></label>
              <label>Que se passe-t-il ?
                <textarea name="description" rows={5} required placeholder="Ce que vous faisiez, ce que vous attendiez, ce qui s'est passé…" />
              </label>
              <PiecesJointes name="pieces" sansType texte="Captures d'écran, documents… (facultatif)" />
            </div>
            {etat?.erreur && <p className="error" role="alert">{etat.erreur}</p>}
            <button disabled={pending}>{pending ? "Envoi…" : "Envoyer à l'équipe Miya"}</button>
          </form>
        </FenetreMiya>
      )}
    </>
  );
}
