import { readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@/lib/supabase/server";

/** Captures du guide, avec des données inventées. Celles de l'espace créateur ne sortent que pour la créatrice. */
export async function GET(_: Request, { params }: { params: Promise<{ nom: string }> }) {
  const { nom } = await params;
  const { data } = await (await createClient()).auth.getUser();
  const permis = /^(createur|magasin)-[a-z0-9-]+$/.test(nom) && data.user && (nom.startsWith("magasin-") || data.user.app_metadata?.role === "admin");
  if (!permis) return new Response("Image introuvable", { status: 404 });
  try {
    const image = await readFile(path.join(process.cwd(), "guide-captures", `${nom}.webp`));
    return new Response(new Uint8Array(image), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=3600" } });
  } catch { return new Response("Image introuvable", { status: 404 }); }
}
