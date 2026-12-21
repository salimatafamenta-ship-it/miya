import { redirect } from "next/navigation";
import { Connexion } from "./Connexion";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ mode?: string; erreur?: string }> }) {
  const { mode, erreur } = await searchParams;
  // La création de compte a sa propre page : confirmation du mot de passe, conditions, « Renvoyer le lien »
  if (mode === "inscription") redirect("/inscription");
  return <Connexion lienExpire={erreur === "lien"} />;
}
