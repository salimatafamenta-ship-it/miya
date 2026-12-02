import { redirect } from "next/navigation";

/** La page d'accueil de l'espace, ce sont les dossiers clients. */
export default function Accueil() {
  redirect("/espace/dossiers");
}
