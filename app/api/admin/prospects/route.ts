import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const COLONNES = ["email", "nom", "magasin", "telephone", "ville", "logiciel", "source", "liste", "statut", "consentement", "created_at"] as const;
// Une cellule qui commence par = + - @ serait exécutée comme formule par Excel
const cellule = (v: unknown) => {
  const s = String(v ?? "").replace(/"/g, '""');
  return `"${/^[=+\-@]/.test(s) ? `'${s}` : s}"`;
};

/** Export CSV des prospects (créateur uniquement), lisible dans Excel. */
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.app_metadata?.role !== "admin") return new Response("Réservé au créateur de Miya.", { status: 403 });
  const { data } = await createAdminClient().from("prospects").select(COLONNES.join(", ")).order("created_at", { ascending: false }).limit(50_000);
  const lignes = [COLONNES.join(";"), ...((data ?? []) as unknown as Record<string, unknown>[]).map((p) => COLONNES.map((c) => cellule(p[c])).join(";"))];
  return new Response("﻿" + lignes.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="prospects-miya-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
