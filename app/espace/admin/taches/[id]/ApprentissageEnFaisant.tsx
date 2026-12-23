import { CheckCircle2 } from "lucide-react";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import type { ApprentissageSite } from "@/lib/apprentissage-site";
import { validerApprentissageSite } from "./versions-actions";

export type PropositionFaite = { missionId: string; client: string; a: ApprentissageSite };

const date = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : ` le ${new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeZone: "Europe/Paris" }).format(d)}`;
};

/**
 * Apprendre en faisant : ce que Miya a retenu en faisant elle-même, jusqu'à l'envoi, un vrai dossier sur un site pas
 * encore appris (lib/apprentissage-site.ts), avec le même « Valider l'apprentissage » que la démonstration. Rien n'est publié.
 */
export function ApprentissageEnFaisant({ pageId, propositions, note = false }: { pageId: string; propositions: PropositionFaite[]; note?: boolean }) {
  if (!propositions.length && !note) return null;
  return (
    <>
      {/* Séparation des magasins : ce que Miya fait sur les dossiers d'un autre magasin n'est montré nulle part */}
      <p className="muted">
        Seules les missions faites sur vos propres dossiers apparaissent ici : ce que Miya fait sur les dossiers des autres
        magasins ne vous est jamais proposé. Sur un site pas encore appris, Miya fait l’opération seule, envoi compris quand
        les réglages du magasin le permettent, et vous propose ses étapes ici.
      </p>
      {propositions.map((p) => (
        <div key={`${p.missionId}-${p.a.plateforme}`} className="stack apprise-en-faisant">
          <h3>Ce que Miya a retenu en faisant le dossier {p.client}</h3>
          <p className="muted">
            Sur {p.a.plateforme}{p.a.action ? `, pour « ${p.a.action} »` : ""}{date(p.a.le)}.{" "}
            {p.a.envoi_fait || p.a.envoi_valide ? "Miya a fait l’envoi elle-même pendant cette mission." : "Miya n’a pas repéré avec certitude d’envoi pendant cette mission : vérifiez sur le site avant de refaire quoi que ce soit, et relisez ces étapes, elles s’arrêtent peut-être avant l’envoi."}
            {" "}Les valeurs saisies, les choix dans les listes, les noms, les numéros, les dates et les montants sont masqués : relisez quand même chaque ligne avant de valider.
          </p>
          <ol>{p.a.etapes.map((e, i) => <li key={i}>{e}</li>)}</ol>
          <BoutonConfirmer action={validerApprentissageSite.bind(null, pageId, p.missionId, p.a.plateforme)} className="btn primaire"
            message={p.a.version_id
              ? `Ces étapes deviennent celles de la version ${p.a.plateforme}. Elle reste non publiée : vous la publiez quand vous voulez. Continuer ?`
              : `La version ${p.a.plateforme} est créée, non publiée, avec ces étapes. Vous la publiez quand vous voulez. Continuer ?`}>
            <CheckCircle2 size={16} aria-hidden />Valider l’apprentissage
          </BoutonConfirmer>
        </div>
      ))}
    </>
  );
}
