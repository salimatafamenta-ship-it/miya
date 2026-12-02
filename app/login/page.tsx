import { Connexion } from "./Connexion";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const { mode } = await searchParams;
  return <Connexion modeInitial={mode === "inscription" ? "signup" : "login"} />;
}
