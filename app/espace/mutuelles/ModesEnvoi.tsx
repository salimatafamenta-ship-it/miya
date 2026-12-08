import { Trash2 } from "lucide-react";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import { MODES_ENVOI_PEC, type LigneModeEnvoi } from "@/lib/mutuelles";

type Entree = { id: string; nom: string };
export type LigneMode = LigneModeEnvoi & { id: string };

/**
 * Mode d'envoi des prises en charge : liste des lignes enregistrées + formulaire pour en ajouter / modifier une.
 * Sert au défaut fixé par la créatrice et aux particularités d'un magasin (même écran, actions différentes).
 */
export function ModesEnvoi({ lignes, plateformes, mutuelles, enregistrer, supprimer, defauts, libelleAjout }: {
  lignes: LigneMode[]; plateformes: Entree[]; mutuelles: Entree[];
  enregistrer: (form: FormData) => Promise<void>; supprimer: (id: string) => Promise<void>;
  /** Côté magasin : défauts communs, affichés à titre d'information. */
  defauts?: LigneMode[]; libelleAjout: string;
}) {
  const noms = new Map([...plateformes, ...mutuelles].map((x) => [x.id, x.nom]));
  const nomDe = (l: LigneMode) => noms.get((l.plateforme_id ?? l.mutuelle_id) as string) ?? "Entrée retirée";
  const detail = (l: LigneMode) => [MODES_ENVOI_PEC[l.mode], l.mode === "email" && l.email ? `à ${l.email}` : "", l.pieces ? `pièces : ${l.pieces}` : "", l.note].filter(Boolean).join(" · ");
  return (
    <>
      {defauts && (
        <div className="stack">
          <p className="muted">Par défaut, Miya fait la prise en charge sur la plateforme.{defauts.length ? " Exceptions fixées par l'équipe Miya :" : ""}</p>
          {defauts.length > 0 && <ul className="mutuelles-liste">{defauts.map((l) => <li key={l.id} className="mutuelles-ligne"><strong>{nomDe(l)}</strong> <span className="chip">Commun</span><br /><span className="muted">{detail(l)}</span></li>)}</ul>}
        </div>
      )}
      <ul className="mutuelles-liste">
        {lignes.map((l) => (
          <li key={l.id} className="mutuelles-ligne row between">
            <span><strong>{nomDe(l)}</strong>{defauts && <> <span className="chip succes">Chez vous</span></>}<br /><span className="muted">{detail(l)}</span></span>
            <BoutonConfirmer action={supprimer.bind(null, l.id)} className="btn fantome petit" message={`Retirer ce réglage pour « ${nomDe(l)} » ?${defauts ? " Le réglage commun s'appliquera de nouveau." : ""}`}>
              <Trash2 size={16} aria-hidden />Retirer
            </BoutonConfirmer>
          </li>
        ))}
        {!lignes.length && <li className="muted">Aucun réglage pour l&apos;instant.</li>}
      </ul>
      <details>
        <summary className="btn secondaire petit">{libelleAjout}</summary>
        <form action={enregistrer} className="stack">
          <div className="row">
            <label>Plateforme ou mutuelle
              <select name="lien" required defaultValue="">
                <option value="" disabled>Choisir…</option>
                <optgroup label="Plateformes">{plateformes.map((p) => <option key={p.id} value={`p:${p.id}`}>{p.nom}</option>)}</optgroup>
                <optgroup label="Mutuelles">{mutuelles.map((m) => <option key={m.id} value={`m:${m.id}`}>{m.nom}</option>)}</optgroup>
              </select>
            </label>
            <label>Mode d&apos;envoi
              <select name="mode" defaultValue="email">
                {Object.entries(MODES_ENVOI_PEC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
          </div>
          <label>Adresse e-mail <span className="muted">(si par e-mail)</span><input name="email" type="email" maxLength={200} /></label>
          <label>Pièces à joindre <span className="muted">(facultatif)</span><input name="pieces" maxLength={300} placeholder="ordonnance, devis, carte mutuelle" /></label>
          <label>Note <span className="muted">(facultatif)</span><input name="note" maxLength={500} /></label>
          <p className="muted">Si un réglage existe déjà pour cette entrée, il est remplacé.</p>
          <button className="btn primaire petit">Enregistrer</button>
        </form>
      </details>
    </>
  );
}
