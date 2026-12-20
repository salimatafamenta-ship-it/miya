"use client";

import { useEffect } from "react";

/** Après « Confier à Miya et créer le dossier suivant » : la nouvelle vente s'ouvre en haut, bandeau de confirmation visible. */
export function RetourEnHaut() {
  useEffect(() => { window.scrollTo(0, 0); }, []);
  return null;
}
