"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function RaccourciRecherche() {
  const routeur = useRouter();
  useEffect(() => {
    const aller = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "k"
        || event.defaultPrevented || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      routeur.push("/espace/recherche");
    };
    window.addEventListener("keydown", aller);
    return () => window.removeEventListener("keydown", aller);
  }, [routeur]);
  return null;
}
