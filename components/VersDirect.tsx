"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { Resultat } from "@/lib/agents/run";

/** Dès qu'une action directe a lancé le robot, on ouvre sa vue « En direct ». */
export function useVersDirect(etat: Resultat | null) {
  const router = useRouter();
  useEffect(() => {
    if (etat?.ok && etat.missionId) router.push(`/espace/missions/${etat.missionId}`);
  }, [etat, router]);
}
