import { Plus, Trash2 } from "lucide-react";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import { enregistrerProcess, supprimerProcess } from "@/app/espace/mutuelles/actions";
import { ETAPES_PROCESS, MODES_PROCESS, PIECES_PROPOSEES, PORTAIL_IMPLICITE, processEnTexte, type Process } from "@/lib/cartes-plateformes";

/** Process décrits une fois (ex. « Facturation par portail ») puis choisis dans la carte de chaque plateforme. */
export function ProcessPartages({ process }: { process: Process[] }) {
  return (
    <div className="stack">
      <p className="muted">Sur le portail, Miya sait déjà ce qu&apos;il faut : {PORTAIL_IMPLICITE.facturation} pour la facturation, {PORTAIL_IMPLICITE.pec} pour la prise en charge. Par e-mail, cochez seulement les pièces à envoyer. Modifier un process change toutes les cartes qui l&apos;utilisent.</p>
      <ul className="mutuelles-liste">
        {process.map((p) => (
          <li key={p.id} className="mutuelles-ligne">
            <div className="row between">
              <span><strong>{p.nom}</strong> <span className="chip">{ETAPES_PROCESS[p.etape]}</span><br /><span className="muted">{processEnTexte(p)}</span></span>
              <BoutonConfirmer action={supprimerProcess.bind(null, p.id)} className="btn fantome petit"
                message={`Supprimer le process « ${p.nom} » ? Les cartes qui l'utilisent le perdent (leurs autres réponses restent).`}>
                <Trash2 size={16} aria-hidden />Supprimer
              </BoutonConfirmer>
            </div>
            <details><summary>Modifier</summary><FormProcess p={p} /></details>
          </li>
        ))}
        {!process.length && <li className="muted">Aucun process pour l&apos;instant.</li>}
      </ul>
      <details>
        <summary className="btn secondaire petit"><Plus size={16} aria-hidden />Nouveau process</summary>
        <FormProcess />
      </details>
    </div>
  );
}

function FormProcess({ p }: { p?: Process }) {
  return (
    <form action={enregistrerProcess.bind(null, p?.id ?? null)} className="stack">
      <div className="row">
        <label>Nom<input name="nom" required maxLength={120} defaultValue={p?.nom} placeholder="ex. Facturation par portail" /></label>
        <label>Étape<select name="etape" defaultValue={p?.etape ?? "facturation"}>
          {Object.entries(ETAPES_PROCESS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select></label>
        <label>Comment<select name="mode" defaultValue={p?.mode ?? "portail"}>
          {Object.entries(MODES_PROCESS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select></label>
      </div>
      <label>Adresse e-mail <span className="muted">(si par e-mail)</span><input name="email" type="email" maxLength={200} defaultValue={p?.email} /></label>
      <fieldset><legend>Pièces à joindre</legend><div className="mutuelles-cases">
        {[...new Set([...PIECES_PROPOSEES, ...(p?.pieces ?? [])])].map((x) => (
          <label key={x} className="choix"><input type="checkbox" name="pieces" value={x} defaultChecked={p?.pieces.includes(x)} />{x}</label>
        ))}
      </div></fieldset>
      <label>Précisions <span className="muted">(facultatif)</span><input name="details" maxLength={2000} defaultValue={p?.details} placeholder="ex. objet du mail : n° adhérent + nom" /></label>
      <button className="btn primaire petit">Enregistrer</button>
    </form>
  );
}
