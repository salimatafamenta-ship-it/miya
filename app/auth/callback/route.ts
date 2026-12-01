import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Retour des liens envoyés par email (confirmation d'inscription, mot de passe oublié) :
 * échange le code contre une session puis redirige vers la page demandée.
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const suite = url.searchParams.get("next") ?? "/espace";
  // Uniquement des chemins internes (pas de redirection vers un autre site)
  const destination = suite.startsWith("/") && !suite.startsWith("//") ? suite : "/espace";

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(destination, url.origin));
  }
  return NextResponse.redirect(new URL("/login?erreur=lien", url.origin));
}
