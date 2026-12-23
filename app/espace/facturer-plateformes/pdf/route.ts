import { createClient } from "@/lib/supabase/server";
import { jourParis } from "@/lib/facture-logiciel";
import { confirmerFacturesEmises } from "@/lib/facture-emission";
import { lireChaine } from "@/lib/facturer-chaine-serveur";
import { groupesPourPapier } from "@/lib/facturer-chaine";
import { pdfAFacturer } from "@/lib/liste-facturer-plateformes";

/**
 * « Télécharger le PDF » de « À facturer sur les plateformes » : un A4 à imprimer, généré à la demande, jamais rangé.
 * Blocs « Saisie » comme avant, blocs « Dépôt » avec les pièces (lib/facturer-chaine.ts, groupesPourPapier), dans
 * l'ordre de l'écran. Lecture strictement limitée au magasin connecté.
 */
export async function GET() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return new Response(null, { status: 401 });
  const ownerId = auth.user.id;
  // Factures que le robot vient de faire dans le logiciel : enregistrées d'abord, pour un PDF complet
  await confirmerFacturesEmises(supabase, ownerId).catch(() => 0);
  const [chaine, { data: magasin }] = await Promise.all([
    lireChaine(supabase, ownerId),
    supabase.from("magasins").select("nom").eq("owner_id", ownerId).maybeSingle(),
  ]);
  const groupes = chaine ? groupesPourPapier(chaine.blocs) : null;
  if (!groupes) return new Response("La liste n’a pas pu être lue. Réessayez dans un instant.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const date = jourParis(new Date());
  const pdf = await pdfAFacturer({ magasin: String(magasin?.nom ?? "") || "Mon magasin", date, groupes });
  return new Response(Buffer.from(pdf), { headers: {
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="a-facturer-plateformes-${date}.pdf"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}
