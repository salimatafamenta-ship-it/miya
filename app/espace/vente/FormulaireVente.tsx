"use client";

import { Check, ChevronRight, LoaderCircle } from "lucide-react";
import { useActionState, useState } from "react";
import { DEPART_VENTE, PLATEFORMES_VENTE, TYPES_DOSSIER } from "@/lib/dossiers";
import { lancerVente, type EtatVente } from "../actions";
import { PiecesJointes } from "@/components/PiecesJointes";

/** O03 — un formulaire en sections. Le contrat d'envoi existant est conservé. */
export function FormulaireVente() {
  const [etat, action, pending] = useActionState<EtatVente, FormData>(lancerVente, null);
  const [depart, setDepart] = useState("pec");
  const [type, setType] = useState("Lunettes");
  const [transition, setTransition] = useState("Non");
  const [avecLentilles, setAvecLentilles] = useState(false);
  const [od, setOd] = useState("");
  const [og, setOg] = useState("");
  const [couleur, setCouleur] = useState("Gris");
  const avecCorrection = depart === "devis" || depart === "ra";
  const I = { size: 20, strokeWidth: 1.75, "aria-hidden": true } as const;

  return (
    <form action={action} className="formulaire-sections vente-form" aria-busy={pending || undefined}>
      <fieldset className="carte vente-section">
        <legend>Client</legend>
        <div className="champs-2">
          <label>Nom du client *<input name="titre" placeholder="NOM Prénom" autoComplete="off" required /></label>
          <label>Téléphone<input name="telephone" type="tel" inputMode="tel" autoComplete="off" placeholder="06…" /></label>
          <label>Mutuelle / n° adhérent<input name="mutuelle" placeholder="ex. MGEN 123456789" /></label>
          <label>Plateforme de tiers payant
            <select name="plateforme" defaultValue="Je ne sais pas">{PLATEFORMES_VENTE.map(p => <option key={p}>{p}</option>)}</select>
          </label>
        </div>
      </fieldset>

      <fieldset className="carte vente-section">
        <legend>Point de départ</legend>
        <label>Étape
          <select name="depart" value={depart} onChange={e => setDepart(e.target.value)}>
            {DEPART_VENTE.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
        </label>
        <h3>Équipements</h3>
        <p className="vente-aide">Choisissez l’équipement principal. Vous pouvez également ajouter un sous-dossier lentilles.</p>
        <div className="vente-choix" role="group" aria-label="Équipement principal">
          {TYPES_DOSSIER.map(t => <label key={t} className={`vente-option${type === t ? " selectionnee" : ""}`}>
            <input type="radio" name="type" value={t} checked={type === t} onChange={() => setType(t)} />
            <span>{t}</span>{type === t && <Check size={18} strokeWidth={1.75} aria-hidden />}
          </label>)}
        </div>
        {type !== "Lentilles" && <label className="vente-case"><input type="checkbox" name="avec_lentilles" checked={avecLentilles} onChange={e => setAvecLentilles(e.target.checked)} /><span><strong>Ajouter des lentilles</strong><small>Créer un sous-dossier lentilles pour ce client.</small></span></label>}
        <div className="champs-2">
          {avecCorrection && <>
            <label>{depart === "ra" ? "Nouvelle correction OD" : "Correction OD"}<input name="od" value={od} onChange={e => setOd(e.target.value)} placeholder="ex. -2,25 (-0,50) 90° add +2,00" /></label>
            <label>{depart === "ra" ? "Nouvelle correction OG" : "Correction OG"}<input name="og" value={og} onChange={e => setOg(e.target.value)} placeholder="ex. -2,00 (-0,25) 85° add +2,00" /></label>
          </>}
          <label>Transition
            <select name="transition" value={transition} onChange={e => setTransition(e.target.value)}><option>Non</option><option>Oui</option></select>
          </label>
          {transition === "Oui" && <label>Couleur
            <select name="couleur" value={couleur} onChange={e => setCouleur(e.target.value)}><option>Gris</option><option>Brun</option><option>Vert</option><option>Autre</option></select>
          </label>}
        </div>
      </fieldset>

      <fieldset className="carte vente-section">
        <legend>Pièces jointes</legend>
        <PiecesJointes name="pieces" />
        <p className="vente-aide">L’ordonnance sert à Miya puis est rangée dans les scans de votre logiciel ; elle n’est pas gardée dans Miya (5 jours au plus si elle n’a pas pu être scannée).</p>
      </fieldset>
      <section className="carte vente-section">
        <h2>Notes pour Miya</h2>
        <label><span className="sr-only">Notes pour Miya</span><textarea name="notes" rows={3} placeholder="Monture choisie, budget, souhaits du client…" /></label>
      </section>
      <div className="vente-envoi">
        <label className="vente-case"><input type="checkbox" name="lancer" defaultChecked /><span><strong>Miya lance la suite tout de suite</strong><small>Décochez pour créer le dossier sans lancer l’opération.</small></span></label>
        {etat?.erreur && <p className="error" role="alert">{etat.erreur}</p>}
        <button type="submit" disabled={pending} aria-busy={pending || undefined} className="btn primaire big-btn">{pending ? <><LoaderCircle {...I} className="vente-spinner" /> Création en cours…</> : <>Créer le dossier <ChevronRight {...I} /></>}</button>
      </div>
    </form>
  );
}
