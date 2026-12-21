"use client";

import Link from "next/link";
import { useOptimistic, useTransition } from "react";
import { Bell, CornerDownRight } from "lucide-react";
import { COLONNES } from "@/lib/dossiers";
import { deplacerDossier } from "../actions";

export type CarteDossier = {
  id: string; titre: string; etape: string; resume: string;
  champs: Record<string, string>; updated_at: string; taches: number;
  type?: string; parent_id?: string | null;
  /** Étape « facture » dont la facture n'est pas encore envoyée à la mutuelle : libellé à afficher à la place. */
  libelleFacture?: string;
  /** État de traitement de la demande et file de Miya (calculés par la page). */
  suivi?: { libelle: string; ton: string; miya?: string };
};

/** Tableau par étape : on glisse une carte d'une colonne à l'autre (Miya apprend de la correction). */
export function Tableau({ dossiers }: { dossiers: CarteDossier[] }) {
  const [, demarrer] = useTransition();
  const [cartes, deplacer] = useOptimistic(dossiers, (etat, { id, etape }: { id: string; etape: string }) =>
    etat.map((d) => (d.id === id ? { ...d, etape } : d)));

  const deposer = (e: React.DragEvent, etape: string) => {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain");
    const carte = cartes.find((d) => d.id === id);
    if (!carte || carte.etape === etape) return;
    demarrer(async () => {
      deplacer({ id, etape });
      await deplacerDossier(id, etape);
    });
  };

  return (
    <div className="kanban">
      {COLONNES.map((col) => {
        const liste = cartes.filter((d) => col.etapes.includes(d.etape));
        return (
          <section key={col.id} className="colonne" onDragOver={(e) => e.preventDefault()} onDrop={(e) => deposer(e, col.id)}>
            <h3>{col.titre} <span className="muted">{liste.length}</span></h3>
            {liste.map((d) => (
              <Link key={d.id} href={`/espace/dossiers/${d.id}`} className="carte" draggable
                onDragStart={(e) => e.dataTransfer.setData("text/plain", d.id)}>
                <strong>{d.titre}</strong>
                {(d.parent_id || (d.type && d.type !== "Lunettes")) && <span className="muted carte-type">{d.parent_id && <CornerDownRight size={13} strokeWidth={1.6} aria-label="Sous-dossier" />}{d.type}</span>}
                {d.etape === "facture" && <span className="chip">{d.libelleFacture ?? "Facturé · attente paiement"}</span>}
                {d.suivi && (
                  <span className="carte-suivi-kanban">
                    <span className={`chip ${d.suivi.ton}`}>{d.suivi.libelle}</span>
                    {d.suivi.miya && <span className="muted">{d.suivi.miya}</span>}
                  </span>
                )}
                {(d.champs.mutuelle || d.champs.offre) && (
                  <span className="muted">{[d.champs.mutuelle, d.champs.offre && `offre ${d.champs.offre.slice(0, 1)}`].filter(Boolean).join(" · ")}</span>
                )}
                {d.resume && <span className="resume">{d.resume}</span>}
                <span className="muted row between">
                  <span>{new Date(d.updated_at).toLocaleDateString("fr-FR")}</span>
                  {d.taches > 0 && <span className="a-faire"><Bell size={13} strokeWidth={1.8} aria-hidden />{d.taches}</span>}
                </span>
              </Link>
            ))}
          </section>
        );
      })}
    </div>
  );
}
