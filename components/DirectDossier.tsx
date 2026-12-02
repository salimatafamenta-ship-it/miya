"use client";

import { useEffect, useState } from "react";
import { MissionDirect } from "./MissionDirect";
import { etatMission, missionActiveDuDossier, type EtatMission } from "@/app/espace/actions";

/**
 * Sur la fiche du dossier : dès qu'une mission du robot démarre (même lancée par un message
 * ou par le robot du magasin), son écran en direct s'affiche ici, sans recharger la page.
 */
export function DirectDossier({ dossierId, initial }: { dossierId: string; initial: { id: string; etat: EtatMission } | null }) {
  const [mission, setMission] = useState(initial);

  useEffect(() => {
    const minuteur = setInterval(async () => {
      const id = await missionActiveDuDossier(dossierId);
      if (!id || id === mission?.id) return;
      const etat = await etatMission(id);
      if (etat) setMission({ id, etat });
    }, 4000);
    return () => clearInterval(minuteur);
  }, [dossierId, mission?.id]);

  if (!mission) return null;
  return (
    <section className="card direct-dossier">
      <MissionDirect key={mission.id} id={mission.id} initial={mission.etat} />
    </section>
  );
}
