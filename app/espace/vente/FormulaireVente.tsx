"use client";

import { useActionState, useState } from "react";
import { DEPART_VENTE, PLATEFORMES_VENTE, TYPES_DOSSIER } from "@/lib/dossiers";
import { lancerVente, type EtatVente } from "../actions";

/** Un seul formulaire pour toute nouvelle vente : client, départ, équipement, pièces jointes. */
export function FormulaireVente() {
  const [etat, action, pending] = useActionState<EtatVente, FormData>(lancerVente, null);
  const [depart, setDepart] = useState("pec");
  const [transition, setTransition] = useState("Non");
  const [pieces, setPieces] = useState<string[]>([]);
  const avecCorrection = depart === "devis" || depart === "ra";

  return (
    <form action={action} className="card stack formulaire-vente">
      <fieldset>
        <legend>Client</legend>
        <div className="grille-2">
          <label>Nom du client *<input name="titre" placeholder="NOM Prénom" required /></label>
          <label>Téléphone<input name="telephone" type="tel" placeholder="06…" /></label>
          <label>Mutuelle / n° adhérent<input name="mutuelle" placeholder="ex. MGEN 123456789" /></label>
          <label>Plateforme de tiers payant
            <select name="plateforme" defaultValue="Je ne sais pas">{PLATEFORMES_VENTE.map((p) => <option key={p}>{p}</option>)}</select>
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>La vente</legend>
        <div className="grille-2">
          <label>Par quoi on commence
            <select name="depart" value={depart} onChange={(e) => setDepart(e.target.value)}>
              {DEPART_VENTE.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
          </label>
          <label>Équipement
            <select name="type" defaultValue="Lunettes">{TYPES_DOSSIER.map((t) => <option key={t}>{t}</option>)}</select>
          </label>
          {avecCorrection && <>
            <label>{depart === "ra" ? "Nouvelle correction OD" : "Correction OD"}<input name="od" placeholder="ex. -2,25 (-0,50) 90° add +2,00" /></label>
            <label>{depart === "ra" ? "Nouvelle correction OG" : "Correction OG"}<input name="og" placeholder="ex. -2,00 (-0,25) 85° add +2,00" /></label>
          </>}
          <label>Transition
            <select name="transition" value={transition} onChange={(e) => setTransition(e.target.value)}>
              <option>Non</option><option>Oui</option>
            </select>
          </label>
          {transition === "Oui" && (
            <label>Couleur
              <select name="couleur" defaultValue="Gris"><option>Gris</option><option>Brun</option><option>Vert</option><option>Autre</option></select>
            </label>
          )}
        </div>
        <label className="row"><input type="checkbox" name="avec_lentilles" /> Ajouter un sous-dossier lentilles</label>
        <label>Notes pour Miya<textarea name="notes" rows={2} placeholder="Monture choisie, budget, souhaits du client…" /></label>
      </fieldset>

      <fieldset>
        <legend>Pièces jointes</legend>
        <label className="dropzone">
          <input type="file" name="pieces" multiple accept="image/*,application/pdf"
            onChange={(e) => setPieces(Array.from(e.target.files ?? []).map((f) => f.name))} />
          <strong>{pieces.length ? pieces.join(", ") : "Ordonnance, carte mutuelle, devis signé…"}</strong>
          <span className="muted">Photo ou PDF. L'ordonnance est lue puis oubliée : elle reste seulement dans votre logiciel.</span>
        </label>
      </fieldset>

      <label className="row"><input type="checkbox" name="lancer" defaultChecked /> Miya lance la suite tout de suite</label>
      {etat?.erreur && <p className="error" role="alert">{etat.erreur}</p>}
      <button disabled={pending} className="big-btn">{pending ? "Miya crée le dossier…" : "Créer le dossier"}</button>
    </form>
  );
}
