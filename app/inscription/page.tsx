import type { Metadata } from "next";
import { Connexion } from "../login/Connexion";

export const metadata: Metadata = { title: "Essai gratuit 14 jours — Miya", description: "Créez votre compte Miya : 14 jours d'essai gratuit, sans engagement." };

/** Lien des publicités : ouvre directement la création de compte. */
export default function Inscription() {
  return <Connexion modeInitial="signup" />;
}
