import { Trash2 } from "lucide-react";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import { basculerPlanification, planifierSavoirFaire, supprimerPlanification } from "../../../actions";

const JOURS = ["", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
export type Plan = { id: string; frequence: string; heure: number; jour_semaine: number | null; jour_mois: number | null; actif: boolean; derniere_execution: string | null };
export const quand = (p: Omit<Plan, "id" | "actif" | "derniere_execution">) =>
  p.frequence === "quotidien" ? `Tous les jours à ${p.heure} h`
  : p.frequence === "hebdomadaire" ? `Chaque ${JOURS[p.jour_semaine ?? 1]} à ${p.heure} h`
  : `Le ${p.jour_mois} de chaque mois à ${p.heure} h`;

/** Planifier une tâche de Miya (reprise de l'ancienne page « Savoir-faire du robot »). */
export function Planification({ tacheId, plans }: { tacheId: string; plans: Plan[] }) {
  return (
    <section className="carte planif">
      <h2>Planifier</h2>
      <p className="muted">Miya lance la tâche toute seule à l'heure dite (heure de Paris), avec votre robot.</p>
      {plans.map((p) => (
        <div key={p.id} className="row between">
          <span>{quand(p)}{!p.actif && " (en pause)"}
            {p.derniere_execution && <span className="muted"> · dernière fois le {new Date(p.derniere_execution).toLocaleString("fr-FR")}</span>}</span>
          <span className="row">
            <form action={basculerPlanification.bind(null, p.id, !p.actif)}>
              <button className="btn secondaire petit">{p.actif ? "Pause" : "Reprendre"}</button>
            </form>
            <BoutonConfirmer action={supprimerPlanification.bind(null, p.id)} className="btn secondaire petit" libelle="Supprimer ce planning"
              message="Supprimer ce planning ?"><Trash2 size={18} strokeWidth={1.75} aria-hidden /></BoutonConfirmer>
          </span>
        </div>
      ))}
      <form action={planifierSavoirFaire} className="actions-ligne">
        <input type="hidden" name="savoir_faire_id" value={tacheId} />
        <select name="frequence" defaultValue="quotidien" aria-label="Fréquence">
          <option value="quotidien">Tous les jours</option>
          <option value="hebdomadaire">Chaque semaine</option>
          <option value="mensuel">Chaque mois</option>
        </select>
        <select name="jour_semaine" defaultValue="1" title="Jour (si chaque semaine)" aria-label="Jour de la semaine">
          {JOURS.slice(1).map((j, i) => <option key={j} value={i + 1}>le {j}</option>)}
        </select>
        <select name="jour_mois" defaultValue="1" title="Jour du mois (si chaque mois)" aria-label="Jour du mois">
          {Array.from({ length: 28 }, (_, i) => <option key={i} value={i + 1}>le {i + 1}</option>)}
        </select>
        <select name="heure" defaultValue="9" aria-label="Heure">
          {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>à {h} h</option>)}
        </select>
        <button className="btn secondaire">Ajouter</button>
      </form>
      <span className="muted">Le jour de la semaine ne sert que pour « Chaque semaine », le jour du mois que pour « Chaque mois ».</span>
    </section>
  );
}
