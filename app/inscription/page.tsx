import type { Metadata } from "next";
import { CreationCompte } from "./CreationCompte";
import "./creation.css";

export const metadata: Metadata = { title: "Essai gratuit 14 jours — Miya", description: "Créez votre compte Miya : 14 jours d'essai gratuit, sans engagement." };

/** Lien des publicités : ouvre directement la création de compte. ?erreur=lien : le lien de confirmation n'est plus valable. */
export default async function Inscription({ searchParams }: { searchParams: Promise<{ erreur?: string }> }) {
  const { erreur } = await searchParams;
  return <CreationCompte lienExpire={erreur === "lien"} />;
}
