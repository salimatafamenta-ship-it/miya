import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { BUCKET_DOCUMENTATION, estPdfDocumentation } from "@/lib/documentation-miya";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return new Response(null, { status: 404 });
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return new Response(null, { status: 401 });
  const { data: doc } = await supabase.from("documentation_plateforme").select("owner_id, fichier").eq("id", id).maybeSingle();
  if (!doc || !doc.fichier || doc.fichier !== `${doc.owner_id}/${id}.pdf`) return new Response(null, { status: 404 });
  const { data } = await supabase.storage.from(BUCKET_DOCUMENTATION).download(doc.fichier);
  if (!data || !await estPdfDocumentation(data)) return new Response(null, { status: 404 });
  return new Response(data, { headers: {
    "Content-Type": "application/pdf",
    "Content-Disposition": 'attachment; filename="documentation-miya.pdf"',
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}
