import Anthropic from "@anthropic-ai/sdk";
import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { estBudgetAtteint } from "@/lib/ia/budget";
import { executerConfirme, reparerApresArret, tourDeConversation } from "@/lib/assistant-admin/agent";
import { DUREE_CONFIRMATION_MS, LIBELLE_OUTIL, type Bulle } from "@/lib/assistant-admin/affichage";

export const maxDuration = 300;

/**
 * Chat de l'espace Admin. Reçoit { conversation_id?, message } et renvoie un flux NDJSON :
 * {t:"conversation",id} puis les évènements du tour (texte, outil, resultat, erreur), puis {t:"fin"}.
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.app_metadata?.role !== "admin") return Response.json({ error: "Réservé au créateur de Miya." }, { status: 403 });

  const corps = await req.json().catch(() => null) as {
    conversation_id?: string; message?: string; confirmer?: { action_id?: string; accepte?: boolean };
  } | null;
  const db = createAdminClient();
  if (corps?.confirmer) return confirmer(db, user.id, String(corps.conversation_id ?? ""), String(corps.confirmer.action_id ?? ""), !!corps.confirmer.accepte);

  const texte = String(corps?.message ?? "").trim().slice(0, 20_000);
  if (!texte) return Response.json({ error: "Message vide." }, { status: 400 });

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
  // Bouton « Stop » : le navigateur coupe la requête, on arrête le tour proprement
  const arret = new AbortController();
  req.signal.addEventListener("abort", () => arret.abort());
  const entrees = new Map<string, unknown>();
  const flux = new ReadableStream({
    async start(ctrl) {
      const envoyer = (o: unknown) => { try { ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n")); } catch { /* navigateur parti */ } };
      envoyer({ t: "conversation", id: conv!.id });
      try {
        for await (const ev of tourDeConversation({ db, adminId: user.id }, messages, arret.signal)) {
          if (ev.t === "outil") { entrees.set(ev.id, ev.input); envoyer({ ...ev, input: undefined }); } else envoyer(ev);
          if (ev.t === "texte") bulle.texte += ev.v;
          else if (ev.t === "outil") bulle.actions.push({ id: ev.id, nom: ev.nom, ecriture: ev.ecriture });
          else if (ev.t === "resultat") Object.assign(bulle.actions.find((a) => a.id === ev.id) ?? {}, { ok: ev.ok, lien: ev.lien, erreur: ev.erreur });
          else if (ev.t === "confirmation") Object.assign(bulle.actions.find((a) => a.id === ev.id) ?? {}, {
            confirmation: { texte: ev.texte, etat: "attente", input: entrees.get(ev.id), cree: new Date().toISOString() },
          });
          else if (ev.t === "erreur") bulle.erreur = ev.v;
        }
        if (arret.signal.aborted) bulle.erreur = "Réponse arrêtée. Les actions déjà marquées restent faites ; aucune mission n'a été arrêtée.";
      } catch (e) {
        const v = arret.signal.aborted ? "Réponse arrêtée. Les actions déjà marquées restent faites ; aucune mission n'a été arrêtée."
          : estBudgetAtteint(e) ? `${e.message} (réglages : Pilotage › Consommation IA)`
          : e instanceof Anthropic.RateLimitError ? "Claude est très sollicité : réessayez dans un instant."
          : e instanceof Anthropic.AuthenticationError ? "Clé Claude manquante ou invalide (ANTHROPIC_API_KEY)."
          : e instanceof Anthropic.PermissionDeniedError ? "Accès refusé par Claude : vérifiez la clé et l'espace de travail Anthropic."
          : e instanceof Anthropic.APIError
            // Le message de l'API dit la vraie raison (ex. crédits épuisés) : on l'affiche tel quel
            ? `Erreur Claude (${e.status}) : ${(e.error as { error?: { message?: string } } | undefined)?.error?.message ?? e.message}`
          : "Erreur inattendue.";
        if (!arret.signal.aborted) console.error("assistant admin", e);
        bulle.erreur = v;
        envoyer({ t: "erreur", v });
      } finally {
        if (arret.signal.aborted) reparerApresArret(messages);
        await db.from("admin_conversations").update({ messages, affichage, updated_at: new Date().toISOString() }).eq("id", conv!.id);
        envoyer({ t: "fin" });
        try { ctrl.close(); } catch { /* déjà fermé */ }
      }
    },
    cancel() { arret.abort(); },
  });
  return new Response(flux, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}

type Db = ReturnType<typeof createAdminClient>;

/** Clic « Confirmer » / « Annuler » sous une action lourde : seul ce bouton l'exécute. */
async function confirmer(db: Db, ownerId: string, convId: string, actionId: string, accepte: boolean) {
  const { data } = await db.from("admin_conversations").select("id, messages, affichage").eq("id", convId).eq("owner_id", ownerId).maybeSingle();
  if (!data) return Response.json({ error: "Conversation introuvable." }, { status: 404 });
  const affichage = data.affichage as Bulle[];
  const messages = data.messages as Anthropic.Beta.BetaMessageParam[];
  const action = affichage.flatMap((b) => b.actions).find((a) => a.id === actionId);
  if (!action?.confirmation) return Response.json({ error: "Action introuvable." }, { status: 404 });
  if (action.confirmation.etat !== "attente") return Response.json({ action: { ...action, confirmation: { ...action.confirmation, input: undefined } } });

  const { texte, input, cree } = action.confirmation;
  const sansEntree = () => ({ ...action, confirmation: { ...action.confirmation!, input: undefined } });

  // Demande trop ancienne (ou d'avant la protection) : on ne l'exécute pas, il faut redemander
  if (accepte && (!cree || Date.now() - new Date(cree).getTime() > DUREE_CONFIRMATION_MS)) {
    action.confirmation = { texte, etat: "expiree", cree };
    Object.assign(action, { ok: false, erreur: "Demande expirée : redemandez à l'assistant. Rien n'a été fait." });
    messages.push({ role: "user", content: `[Bouton] La demande « ${texte} » a expiré avant d'être confirmée. Rien n'a été fait.` });
    await db.from("admin_conversations").update({ messages, affichage, updated_at: new Date().toISOString() }).eq("id", data.id);
    return Response.json({ action: sansEntree() });
  }

  // Un seul clic compte : la première décision enregistrée gagne (double clic, deux onglets, rejeu)
  const { error: dejaPris } = await db.from("assistant_confirmations")
    .insert({ action_id: actionId, conversation_id: data.id, owner_id: ownerId, decision: accepte ? "confirmee" : "annulee" });
  if (dejaPris) {
    if (dejaPris.code === "23505") return Response.json({ error: "Cette demande a déjà été traitée." }, { status: 409 });
    console.error("assistant admin : protection des confirmations indisponible", dejaPris.message);
    return Response.json({ error: "Protection contre le double clic indisponible : rien n'a été fait. Réessayez plus tard." }, { status: 503 });
  }

  let note: string;
  if (!accepte) {
    action.confirmation = { texte, etat: "annulee", cree };
    action.ok = false; action.erreur = "Annulé";
    note = `[Bouton] Le créateur a annulé : « ${texte} ». Rien n'a été fait.`;
  } else {
    try {
      const sortie = await executerConfirme({ db, adminId: ownerId }, action.nom, input);
      Object.assign(action, { ok: true, lien: sortie.lien, erreur: undefined });
      note = `[Bouton] Le créateur a confirmé : « ${texte} ». Fait. Résultat : ${JSON.stringify(sortie.donnees).slice(0, 4000)}`;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      Object.assign(action, { ok: false, erreur: msg });
      note = `[Bouton] Le créateur a confirmé « ${texte} », mais l'action a échoué : ${msg}`;
    }
    action.confirmation = { texte, etat: "confirmee", cree };
  }
  // Le modèle le saura au prochain message (deux messages « user » qui se suivent sont fusionnés par l'API)
  messages.push({ role: "user", content: note });
  await db.from("admin_conversations").update({ messages, affichage, updated_at: new Date().toISOString() }).eq("id", data.id);
  console.info("assistant admin : confirmation", LIBELLE_OUTIL[action.nom] ?? action.nom, accepte ? "acceptée" : "refusée");
  return Response.json({ action });
}
