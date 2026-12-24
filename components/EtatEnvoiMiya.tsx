// Une facture que Miya doit envoyer elle-même (lib/envoi-par-miya.ts) : la pastille de son état, la phrase qui va avec
// et le bon bouton (« Relancer l'envoi », « C'est déposé » / « Pas déposée », « Ajouter l'accès », lien vers la mission).
// Sur la fiche du dossier (zone Facturation) et sur la page Factures (colonne Statut, version courte).
import Link from "next/link";
import type { ReactNode } from "react";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { relancerEnvoi, verifierDepot } from "@/app/espace/factures/envoi-miya-actions";
import type { EtatAffiche } from "@/lib/envoi-par-miya-serveur";
import "./etat-envoi-miya.css";

/** Les états qui demandent quelque chose à l'opticien sont en couleur « attention ». */
const ATTENTION = new Set(["a_verifier", "acces_manquant", "attend_opticien"]);

export function PastilleEnvoiMiya({ etat }: { etat: EtatAffiche }) {
  return <span className={`chip envoi-miya-pastille${ATTENTION.has(etat.cas) ? " attention" : ""}`}>{etat.libelle}</span>;
}

/**
 * La phrase et le bouton de l'état. `envoyer` : le bouton « Envoyer » existant de la mission préparée (fiche du
 * dossier) ; sans lui, un lien vers le dossier. `compact` : la page Factures (phrase courte, boutons petits).
 */
export function EtatEnvoiMiya({ etat, aujourdhui, compact, envoyer }: { etat: EtatAffiche; aujourdhui: string; compact?: boolean; envoyer?: ReactNode }) {
  const mission = etat.mission ? `/espace/missions/${etat.mission.id}` : null;
  const dossier = `/espace/dossiers/${etat.dossierId}#facturation`;
  const petit = compact ? " petit" : "";
  return <div className={`envoi-miya${compact ? " envoi-miya-court" : ""}`}>
    {!compact && <p className="muted envoi-miya-detail">{etat.detail}</p>}
    {etat.cas === "en_route" && <p className="envoi-miya-ligne">
      <span className="muted">{compact ? "Miya s'en occupe." : null}</span>
      {mission && <Link href={mission}>Suivre la mission</Link>}
    </p>}
    {etat.cas === "attend_opticien" && <p className="envoi-miya-ligne">
      {compact && <span className="muted">Miya attend votre réponse sur le dossier.</span>}
      {mission && <Link href={mission}>Répondre à Miya</Link>}
    </p>}
    {/* « Je ne l'utilise pas » : l'accès existe, c'est la réponse du magasin qui l'écarte */}
    {etat.cas === "acces_manquant" && (compact ? <Link href="/espace/acces">{etat.accesMotif === "non_utilise" ? "Vérifier" : "Ajouter"} l&apos;accès dans Sites &amp; accès</Link>
      : <Link href="/espace/acces" className="btn secondaire">{etat.accesMotif === "non_utilise" ? "Vérifier" : "Ajouter"} l&apos;accès {etat.portail}</Link>)}
    {etat.cas === "a_envoyer" && <FormulaireActionProtegee action={relancerEnvoi.bind(null, etat.factureId)} libelle="Relancer l’envoi"
      attente="Relance…" className="envoi-miya-form" bouton={`btn secondaire${petit}`} />}
    {etat.cas === "preparee" && (envoyer ?? <Link href={dossier}>Envoyer depuis le dossier</Link>)}
    {etat.cas === "a_verifier" && (compact
      ? <Link href={dossier}>Vérifier dans le dossier</Link>
      : <div className="envoi-miya-verifier">
        <FormulaireActionProtegee action={verifierDepot.bind(null, etat.factureId)} libelle="C’est déposé" attente="Enregistrement…"
          className="envoi-miya-form" bouton="btn primaire petit">
          <input type="hidden" name="choix" value="deposee" />
          <label>Date du dépôt
            <input name="deposee_le" type="date" required defaultValue={aujourdhui} max={aujourdhui} />
          </label>
        </FormulaireActionProtegee>
        <FormulaireActionProtegee action={verifierDepot.bind(null, etat.factureId)} libelle="Pas déposée" attente="Enregistrement…"
          className="envoi-miya-form" bouton="btn secondaire petit">
          <input type="hidden" name="choix" value="pas_deposee" />
        </FormulaireActionProtegee>
      </div>)}
  </div>;
}
