import Anthropic from "@anthropic-ai/sdk";
import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { tourDeConversation } from "@/lib/assistant-admin/agent";
import type { Bulle } from "@/lib/assistant-admin/affichage";

export const maxDuration = 300;

/**
 * Chat de l'espace Admin. Reçoit { conversation_id?, message } et renvoie un flux NDJSON :
 * {t:"conversation",id} puis les évènements du tour (texte, outil, resultat, erreur), puis {t:"fin"}.
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.app_metadata?.role !== "admin") return Response.json({ error: "Réservé au créateur de Miya." }, { status: 403 });

  const corps = await req.json().catch(() => null) as { conversation_id?: string; message?: string } | null;
  const texte = String(corps?.message ?? "").trim().slice(0, 20_000);
  if (!texte) return Response.json({ error: "Message vide." }, { status: 400 });

  const db = createAdminClient();
  type Conv = { id: string; messages: Anthropic.Beta.BetaMessageParam[]; affichage: Bulle[] };
  let conv: Conv | null = null;
  if (corps?.conversation_id) {
    const { data } = await db.from("admin_conversations").select("id, messages, affichage")
      .eq("id", corps.conversation_id).eq("owner_id", user.id).maybeSingle();
    if (!data) return Response.json({ error: "Conversation introuvable." }, { status: 404 });
    conv = data as Conv;
  } else {
    const { data, error } = await db.from("admin_conversations")
      .insert({ owner_id: user.id, titre: texte.replace(/\s+/g, " ").slice(0, 70) }).select("id").single();
    if (error) return Response.json({ error: "Impossible de créer la conversation : " + error.message }, { status: 500 });
    conv = { id: data.id, messages: [], affichage: [] };
  }

  const messages = conv!.messages;
  const affichage = conv!.affichage;
  messages.push({ role: "user", content: texte });
  affichage.push({ role: "user", texte, actions: [] });
  const bulle: Bulle = { role: "assistant", texte: "", actions: [] };
  affichage.push(bulle);

  const enc = new TextEncoder();
  const flux = new ReadableStream({
    async start(ctrl) {
      const envoyer = (o: unknown) => ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      envoyer({ t: "conversation", id: conv!.id });
      try {
        for await (const ev of tourDeConversation({ db, adminId: user.id }, messages)) {
          envoyer(ev);
          if (ev.t === "texte") bulle.texte += ev.v;
          else if (ev.t === "outil") bulle.actions.push({ id: ev.id, nom: ev.nom, ecriture: ev.ecriture });
          else if (ev.t === "resultat") Object.assign(bulle.actions.find((a) => a.id === ev.id) ?? {}, { ok: ev.ok, lien: ev.lien, erreur: ev.erreur });
          else if (ev.t === "erreur") bulle.erreur = ev.v;
        }
      } catch (e) {
        const v = e instanceof Anthropic.RateLimitError ? "Claude est très sollicité : réessayez dans un instant."
          : e instanceof Anthropic.AuthenticationError ? "Clé Claude manquante ou invalide (ANTHROPIC_API_KEY)."
          : e instanceof Anthropic.PermissionDeniedError ? "Accès refusé par Claude : vérifiez la clé et l'espace de travail Anthropic."
          : e instanceof Anthropic.APIError
            // Le message de l'API dit la vraie raison (ex. crédits épuisés) : on l'affiche tel quel
            ? `Erreur Claude (${e.status}) : ${(e.error as { error?: { message?: string } } | undefined)?.error?.message ?? e.message}`
          : "Erreur inattendue.";
        console.error("assistant admin", e);
        bulle.erreur = v;
        envoyer({ t: "erreur", v });
      } finally {
        await db.from("admin_conversations").update({ messages, affichage, updated_at: new Date().toISOString() }).eq("id", conv!.id);
        envoyer({ t: "fin" });
        ctrl.close();
      }
    },
  });
  return new Response(flux, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
