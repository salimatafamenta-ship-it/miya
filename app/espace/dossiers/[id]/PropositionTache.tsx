// Étape et tâche liées : l'étape du dossier a été changée (à la main, par glisser-déposer ou par la conversation) et ne
// correspond plus à la tâche de la vente. Si un point de départ proposé au magasin entre à cette nouvelle étape, la fiche
// propose de changer de tâche (« Changer de tâche », ce point déjà choisi) ou de garder la tâche (« Non, garder »).
// Rien n'est lancé d'ici : « Changer de tâche » rouvre la vente sur ce dossier, l'opticien confirme dans le récapitulatif.
import { Check, Shuffle } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { departsDuMagasin } from "@/lib/departs-serveur";
import { CLE_ETAPE_CHANGEE, propositionTache, questionProposition } from "@/lib/changer-tache";
import { ETAPE_LIBELLE } from "@/lib/dossiers";
import { ChangerTache } from "./ChangerTache";
import { garderTache } from "./proposition-actions";
import "./proposition-tache.css";

export async function PropositionTache({ dossierId, etape, champs }: { dossierId: string; etape: string | null; champs: unknown }) {
  // Sans changement d'étape noté pour l'étape actuelle, rien à proposer : la liste des départs n'est pas lue
  const marque = (champs as Record<string, unknown> | null)?.[CLE_ETAPE_CHANGEE] as { vers?: unknown; gardee?: unknown } | undefined;
  if (!etape || marque?.vers !== etape || marque.gardee === true) return null;
  const { user } = await requireUser();
  const p = propositionTache(champs, etape, await departsDuMagasin(user.id));
  if (!p) return null;
  const libelle = ETAPE_LIBELLE[etape] ?? etape;
  const seul = p.candidats.length === 1 ? p.candidats[0] : null;
  return <section className="notice proposition-tache" aria-label="Changer de tâche ?">
    <Shuffle size={20} strokeWidth={1.75} aria-hidden />
    <div className="proposition-tache-texte">
      <strong>{questionProposition(p, libelle)}</strong>
      {!seul && <ul className="proposition-tache-liste">
        {p.candidats.map((c) => <li key={c.id}>
          <span>« {c.label} »</span>
          <ChangerTache dossierId={dossierId} choix={c.id} />
        </li>)}
      </ul>}
      <span className="muted">Rien n’est lancé d’ici : vous relisez la vente sur ce dossier avant de la confier à Miya.</span>
    </div>
    <div className="actions-ligne proposition-tache-boutons">
      {seul && <ChangerTache dossierId={dossierId} choix={seul.id} className="btn primaire" />}
      <form action={garderTache.bind(null, dossierId, etape)}>
        <button className="btn secondaire"><Check size={18} strokeWidth={1.75} aria-hidden />Non, garder</button>
      </form>
    </div>
  </section>;
}
