"use client";

import { useEffect, useState } from "react";
import { MissionDirect } from "@/components/MissionDirect";
import { etatMission, missionActiveDuDossier, type EtatMission } from "@/app/espace/actions";

/**
 * Même écran en direct que components/DirectDossier.tsx, utilisé seulement quand le dossier a une mission « besoin de
 * vous » réglée par l'opticien : missionActiveDuDossier la compte encore comme active, elle ne doit pas revenir en
 * direct quelques secondes après l'ouverture de la fiche. Les missions `ignorer` ne sont jamais affichées.
 */
export function DirectSansReglees({ dossierId, initial, ignorer }: {
  dossierId: string; initial: { id: string; etat: EtatMission } | null; ignorer: string[];
}) {
  const [mission, setMission] = useState(initial);
  const cle = ignorer.join(",");

  useEffect(() => {
    const ignorees = new Set(cle.split(","));
    const minuteur = setInterval(async () => {
      const id = await missionActiveDuDossier(dossierId);
      if (!id || id === mission?.id || ignorees.has(id)) return;
      const etat = await etatMission(id);
      if (etat) setMission({ id, etat });
    }, 4000);
    return () => clearInterval(minuteur);
  }, [dossierId, mission?.id, cle]);

  if (!mission) return null;
  return (
    <section className="card direct-dossier">
      <MissionDirect key={mission.id} id={mission.id} initial={mission.etat} />
    </section>
  );
}
