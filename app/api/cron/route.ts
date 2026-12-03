import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { distillerLecons, executerTachesPlanifiees, ordonnancesTemporaires } from "@/lib/jobs";
import { fermerTicketsInactifs } from "@/lib/tickets-serveur";
import { suivreDocumentsManquants } from "@/lib/attente";
import { executerPlanifications } from "@/lib/savoirs";

export const maxDuration = 300;

function autorise(req: NextRequest) {
  const attendu = Buffer.from(`Bearer ${process.env.CRON_SECRET ?? ""}`);
  const recu = Buffer.from(req.headers.get("authorization") ?? "");
  return process.env.CRON_SECRET && attendu.length === recu.length && timingSafeEqual(attendu, recu);
}

// Appelé toutes les heures (vercel.json, ou pg_cron + pg_net côté Supabase)
export async function GET(req: NextRequest) {
  if (!autorise(req)) return NextResponse.json({ error: "non autorisé" }, { status: 401 });
  const admin = createAdminClient();
  const bilan = await executerTachesPlanifiees(admin);
  bilan.push(`savoir-faire planifies:${await executerPlanifications(admin)}`);
  bilan.push(await ordonnancesTemporaires(admin));
  bilan.push(await fermerTicketsInactifs(admin));
  bilan.push(await suivreDocumentsManquants(admin));
  // Amélioration continue : une fois par jour, à 3 h (UTC)
  if (new Date().getUTCHours() === 3) bilan.push(`lecons:${await distillerLecons(admin)}`);
  return NextResponse.json({ bilan });
}
