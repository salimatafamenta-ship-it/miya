"use client";

import { Check, ChevronRight, LoaderCircle } from "lucide-react";
import { useActionState, useState } from "react";
import { DEPART_VENTE, PLATEFORMES_VENTE } from "@/lib/dossiers";
import { lancerVente, type EtatVente } from "../actions";
import { COUVERTURES, EQUIPEMENTS_VENTE, TYPES_OPTIQUES } from "@/lib/vente";
import { CommandeVerres } from "./CommandeVerres";
import { cleExigence, exigencesPoints, INFOS_DEPART } from "@/lib/points-depart";
import { PiecesJointes } from "@/components/PiecesJointes";

/** O03 — un formulaire en sections. Le contrat d'envoi existant est conservé. */
export function FormulaireVente({ points = [], idVente }: { points?: { id: string; nom: string; description: string; objectif?: string; requis: string[]; documents: string[]; deja_realise: string }[]; idVente: string }) {
  const [etat, action, pending] = useActionState<EtatVente, FormData>(lancerVente, null);
  const [depart, setDepart] = useState(points.length ? "" : "pec");
  const [choisis, setChoisis] = useState<string[]>([]);
  const [type, setType] = useState("Lunettes");
  const [transition, setTransition] = useState("Non");
  const [avecLentilles, setAvecLentilles] = useState(false);
  const [od, setOd] = useState("");
  const [og, setOg] = useState("");
  const [couleur, setCouleur] = useState("Gris");
  const [optique, setOptique] = useState<string>(TYPES_OPTIQUES[0]);
  const [couverture, setCouverture] = useState<string>(COUVERTURES[1]);
  const [garanties, setGaranties] = useState("");
  const estRA = type === "Lunettes" && (optique === TYPES_OPTIQUES[2] || depart === "ra");
  const avecCorrection = depart === "devis" || estRA;
  const selection = points.filter((p) => choisis.includes(p.id));
  const exigences = exigencesPoints(selection);
  const I = { size: 20, strokeWidth: 1.75, "aria-hidden": true } as const;

  return (
    <form action={action} className="formulaire-sections vente-form" aria-busy={pending || undefined}>
      <input type="hidden" name="vente_id" value={idVente} />
      <fieldset className="carte vente-section">
        <legend>Client</legend>
        <div className="champs-2">
          <label>Nom du client *<input name="titre" placeholder="NOM Prénom" autoComplete="off" required /></label>
          <label>Téléphone<input name="telephone" required={exigences.informations.includes("telephone")} type="tel" inputMode="tel" autoComplete="off" placeholder="06…" /></label>
          <label>Mutuelle / n° adhérent<input name="mutuelle" required={exigences.informations.includes("mutuelle")} placeholder="ex. MGEN 123456789" /></label>
          <label>Plateforme de tiers payant
            <select name="plateforme" required={exigences.informations.includes("plateforme")} defaultValue="Je ne sais pas">{PLATEFORMES_VENTE.map(p => <option key={p}>{p}</option>)}</select>
          </label>
        </div>
      </fieldset>

      <fieldset className="carte vente-section">
        <legend>Point de départ</legend>
        {points.length > 0 && <div className="stack">
          {points.map((point) => <label key={point.id} className="vente-case">
            <input type="checkbox" name="points" value={point.id} checked={choisis.includes(point.id)}
              onChange={(e) => {
                if (e.target.checked) { setDepart(""); setChoisis([...choisis, point.id]); }
                else setChoisis(choisis.filter((id) => id !== point.id));
              }} />
            <span><strong>{point.nom}</strong>{(point.objectif || point.description) && <small>{point.objectif || point.description}</small>}
              {point.deja_realise && <small>Déjà réalisé · {point.deja_realise}</small>}</span>
          </label>)}
          {exigences.informations.filter((nom) => !INFOS_DEPART.some((cle) => cle === nom)).map((nom) =>
            <label key={nom}>{nom}<input name={cleExigence("information", nom)} required maxLength={1000} /></label>)}
          {exigences.documents.map((nom) =>
            <label key={nom}>{nom}<input type="file" name={cleExigence("document", nom)} /></label>)}
        </div>}
        <details open={points.length === 0}>
          <summary>Départs historiques</summary>
          <label>Étape<select name="depart" value={depart} onChange={(e) => {
            setDepart(e.target.value);
            if (e.target.value) setChoisis([]);
          }}>
            <option value="">Choisir un point de départ</option>
            {DEPART_VENTE.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select></label>
        </details>
        <h3>Équipements</h3>
        <p className="vente-aide">Choisissez l’équipement principal. Vous pouvez également ajouter un sous-dossier lentilles.</p>
        <div className="vente-choix" role="group" aria-label="Équipement principal">
          {EQUIPEMENTS_VENTE.map(t => <label key={t} className={`vente-option${type === t ? " selectionnee" : ""}`}>
            <input type="radio" name="type" value={t} checked={type === t} onChange={() => { setType(t); setAvecLentilles(false); if (t !== "Lunettes" && depart === "ra") setDepart("pec"); }} />
            <span>{t}</span>{type === t && <Check size={18} strokeWidth={1.75} aria-hidden />}
          </label>)}
        </div>
        {type === "Lunettes" && <label>Type de dossier lunettes<select name="type_optique" value={estRA ? TYPES_OPTIQUES[2] : optique}
          onChange={(e) => { setOptique(e.target.value); if (depart === "ra" && e.target.value !== TYPES_OPTIQUES[2]) setDepart("pec"); }}>
          {TYPES_OPTIQUES.map((o) => <option key={o}>{o}</option>)}
        </select></label>}
        {type === "Lunettes" && <label className="vente-case"><input type="checkbox" name="avec_lentilles" checked={avecLentilles} onChange={e => setAvecLentilles(e.target.checked)} /><span><strong>Ajouter un sous-dossier lentilles</strong><small>Créer un sous-dossier lentilles pour ce client.</small></span></label>}
        <div className="champs-2">
          {avecCorrection && <>
            <label>{estRA ? "Nouvelle correction OD" : "Correction OD"}<input name="od" value={od} onChange={e => setOd(e.target.value)} placeholder="ex. -2,25 (-0,50) 90° add +2,00" /></label>
            <label>{estRA ? "Nouvelle correction OG" : "Correction OG"}<input name="og" value={og} onChange={e => setOg(e.target.value)} placeholder="ex. -2,00 (-0,25) 85° add +2,00" /></label>
          </>}
          <label>Transition
            <select name="transition" value={transition} onChange={e => setTransition(e.target.value)}><option>Non</option><option>Oui</option></select>
          </label>
          {transition === "Oui" && <label>Couleur
            <select name="couleur" value={couleur} onChange={e => setCouleur(e.target.value)}><option>Gris</option><option>Brun</option><option>Vert</option><option>Autre</option></select>
          </label>}
        </div>
      </fieldset>

      <fieldset className="carte vente-section stack">
        <legend>Prise en charge</legend>
        <label>Type de dossier<select name="couverture" value={couverture} onChange={(e) => { setCouverture(e.target.value); setGaranties(""); }}>
          {COUVERTURES.map((c) => <option key={c}>{c}</option>)}
        </select></label>
        {couverture === COUVERTURES[2] && <label>Miya doit-elle rechercher les garanties de la mutuelle ?
          <select name="rechercher_garanties" required value={garanties} onChange={(e) => setGaranties(e.target.value)}>
            <option value="">Choisir…</option><option value="oui">Oui</option><option value="non">Non</option>
          </select>
        </label>}
        {couverture === COUVERTURES[2] && garanties === "oui" && <label>Une fois les garanties obtenues, que doit faire Miya ?
          <select name="apres_garanties" required defaultValue=""><option value="">Choisir…</option>
            <option value="directe">Facturer directement</option><option value="validation">Attendre la validation de l’opticien</option>
          </select>
        </label>}
      </fieldset>
      {type === "Lunettes" && <CommandeVerres />}
      <fieldset className="carte vente-section">
        <legend>Pièces jointes</legend>
        {type === "Lunettes" && avecLentilles && <div className="champs-2">
          <label>Ordonnance lunettes<input type="file" name="ordonnance_lunettes" accept="image/*,application/pdf" /></label>
          <label>Ordonnance lentilles<input type="file" name="ordonnance_lentilles" accept="image/*,application/pdf" /></label>
        </div>}
        <PiecesJointes name="pieces" />
        <p className="vente-aide">L’ordonnance sert à Miya puis est rangée dans les scans de votre logiciel ; elle n’est pas gardée dans Miya (5 jours au plus si elle n’a pas pu être scannée).</p>
      </fieldset>
      <section className="carte vente-section">
        <h2>Notes pour Miya</h2>
        <label><span className="sr-only">Notes pour Miya</span><textarea name="notes" required={exigences.informations.includes("notes")} rows={3} placeholder="Monture choisie, budget, souhaits du client…" /></label>
      </section>
      <div className="vente-envoi">
        <label className="vente-case"><input type="checkbox" name="lancer" defaultChecked /><span><strong>Miya lance la suite tout de suite</strong><small>Décochez pour créer le dossier sans lancer l’opération.</small></span></label>
        {etat?.erreur && <p className="error" role="alert">{etat.erreur}</p>}
        <button type="submit" disabled={pending} aria-busy={pending || undefined} className="btn primaire big-btn">{pending ? <><LoaderCircle {...I} className="vente-spinner" /> Création en cours…</> : <>Créer le dossier <ChevronRight {...I} /></>}</button>
      </div>
    </form>
  );
}
